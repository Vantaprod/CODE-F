import { createServer } from 'node:http';
import { parse } from 'node:url';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import next from 'next';
import { WebSocketServer } from 'ws';

const argv = process.argv.slice(2);
const dev = argv.includes('--dev');
const pIdx = argv.findIndex((a) => a === '-p' || a === '--port');
const port = pIdx >= 0 ? Number(argv[pIdx + 1]) : Number(process.env.PORT || 3000);
const hostname = process.env.HOSTNAME || 'localhost';

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();
const upgradeHandler = typeof app.getUpgradeHandler === 'function' ? app.getUpgradeHandler() : null;

await app.prepare();

/* ---------------- runtime DB ---------------- */

let _db = null;
function getRuntimeDb() {
  if (_db) return _db;
  try {
    const dbPath = path.join(process.cwd(), 'data', 'codef.db');
    _db = new DatabaseSync(dbPath);
    _db.exec('PRAGMA busy_timeout = 5000;');
    return _db;
  } catch (e) {
    console.warn('[server.mjs] runtime DB open failed:', e.message);
    _db = null;
    return null;
  }
}

function isSessionActive(jti) {
  if (!jti) return false;
  const db = getRuntimeDb();
  if (!db) return true;
  try {
    const row = db.prepare('SELECT revoked_at, expires_at FROM sessions WHERE id = ?').get(jti);
    if (!row) return false;
    if (row.revoked_at) return false;
    if (new Date(row.expires_at).getTime() < Date.now()) return false;
    return true;
  } catch (e) {
    console.warn('[server.mjs] session lookup failed:', e.message);
    return true;
  }
}

/* ---------------- AUTH ---------------- */

const AUTH_COOKIE = 'codef.sid';
const SIGN_KEY = 'codef-session-v1';

function authRequired() {
  return (process.env.CODEF_AUTH_PASSWORD_HASH || '').trim().length > 0;
}

function getSessionSecret() {
  const hash = process.env.CODEF_AUTH_PASSWORD_HASH || '';
  return createHmac('sha256', SIGN_KEY).update(hash).digest('hex');
}

function checkSession(token) {
  if (!token) return { valid: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'malformed' };
  const [b64, sig] = parts;
  const expected = createHmac('sha256', getSessionSecret()).update(b64).digest('hex');
  if (sig.length !== expected.length) return { valid: false, reason: 'sig_mismatch' };
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return { valid: false, reason: 'sig_invalid' };
    }
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return { valid: false, reason: 'expired' };
    if (!payload.jti || typeof payload.jti !== 'string') return { valid: false, reason: 'no_jti' };
    if (!isSessionActive(payload.jti)) return { valid: false, reason: 'revoked' };
    return { valid: true, jti: payload.jti, user: payload.u || 'local-user' };
  } catch {
    return { valid: false, reason: 'parse_error' };
  }
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

const OPEN_PATHS = new Set(['/login', '/api/auth/login', '/api/auth/logout', '/api/auth/session']);

function hasValidInternalSecret(req) {
  const secret = req.headers['x-internal-secret'];
  if (!secret) return false;
  const expected = process.env.CODEF_INTERNAL_SECRET || 'dev-internal-secret';
  return secret === expected;
}

function shouldPassThrough(pathname, req) {
  if (OPEN_PATHS.has(pathname)) return true;
  if (pathname.startsWith('/api/auth/')) return true;
  if (pathname.startsWith('/_next/')) return true;
  if (pathname.startsWith('/favicon') || pathname.startsWith('/static/')) return true;
  if (pathname === '/api/briefing' && hasValidInternalSecret(req)) return true;
  if (pathname === '/api/strategies/evaluate' && hasValidInternalSecret(req)) return true;
  // Phase 6R: API key auth — let x-api-key through to route handlers (route-level validation)
  if (req.headers['x-api-key']) return true;
  // Public market data — no user-specific info. Same feeds any public Binance/Yahoo
  // client can fetch directly. Keeps the WS server's internalJson() working
  // without needing a session cookie.
  if (
    pathname === '/api/quotes' ||
    pathname === '/api/quote' ||
    pathname === '/api/candles' ||
    pathname === '/api/orderbook' ||
    pathname === '/api/trades' ||
    pathname === '/api/capabilities'
  ) return true;
  return false;
}

/* ---------------- HTTP ---------------- */

const server = createServer((req, res) => {
  const parsedUrl = parse(req.url || '', true);
  const pathname = parsedUrl.pathname || '/';

  if (authRequired() && !shouldPassThrough(pathname, req)) {
    const cookies = parseCookies(req.headers.cookie);
    const check = checkSession(cookies[AUTH_COOKIE]);
    if (!check.valid) {
      if (pathname.startsWith('/api/')) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' }));
      } else {
        res.statusCode = 302;
        res.setHeader('Location', '/login');
        res.end();
      }
      return;
    }
    if (pathname === '/login') {
      res.statusCode = 302;
      res.setHeader('Location', '/');
      res.end();
      return;
    }
  }

  handle(req, res, parsedUrl);
});

/* ---------------- WEBSOCKET ---------------- */

const wss = new WebSocketServer({ noServer: true });
const clients = new Set();

function makeClient(ws) {
  return { ws, quoteSymbols: [], bookSymbol: null, tradesSymbol: null, quoteTimer: null, bookTimer: null, tradesTimer: null };
}

function stopTimers(c) {
  if (c.quoteTimer) clearInterval(c.quoteTimer);
  if (c.bookTimer) clearInterval(c.bookTimer);
  if (c.tradesTimer) clearInterval(c.tradesTimer);
  c.quoteTimer = c.bookTimer = c.tradesTimer = null;
}

async function internalJson(p) {
  try {
    const res = await fetch('http://' + hostname + ':' + port + p);
    const text = await res.text();
    if (!res.ok) {
      console.warn('[internalJson] ' + p + ' -> HTTP ' + res.status + ' body=' + text.slice(0, 200));
    }
    try {
      return JSON.parse(text);
    } catch {
      console.warn('[internalJson] non-JSON from ' + p + ' status=' + res.status + ' body=' + text.slice(0, 200));
      return null;
    }
  } catch (e) {
    console.warn('[internalJson] fetch failed for ' + p + ':', e.message);
    return null;
  }
}

function startQuotes(c) {
  if (c.quoteTimer) clearInterval(c.quoteTimer);
  const tick = async () => {
    if (c.ws.readyState !== 1 || c.quoteSymbols.length === 0) return;
    try {
      const body = await internalJson('/api/quotes?symbols=' + encodeURIComponent(c.quoteSymbols.join(',')));
      if (body && body.ok && body.data) c.ws.send(JSON.stringify({ type: 'quotes', data: body.data, ts: Date.now() }));
    } catch {}
  };
  tick();
  c.quoteTimer = setInterval(tick, 3000);
}

function startBook(c) {
  if (c.bookTimer) clearInterval(c.bookTimer);
  const tick = async () => {
    if (c.ws.readyState !== 1 || !c.bookSymbol) return;
    try {
      const body = await internalJson('/api/orderbook?symbol=' + encodeURIComponent(c.bookSymbol) + '&depth=20');
      if (body && body.ok && body.data) {
        c.ws.send(JSON.stringify({ type: 'book', symbol: c.bookSymbol, data: body.data, provenance: body.provenance, asOf: body.asOf, ts: Date.now() }));
      } else if (body && body.error) {
        c.ws.send(JSON.stringify({ type: 'book', symbol: c.bookSymbol, error: body.error, provenance: body.provenance, ts: Date.now() }));
      } else {
        console.warn('[startBook] unexpected body for ' + c.bookSymbol + ':', JSON.stringify(body).slice(0, 200));
        c.ws.send(JSON.stringify({ type: 'book', symbol: c.bookSymbol, error: 'No book data received from adapter', ts: Date.now() }));
      }
    } catch (e) {
      console.warn('[startBook] exception:', e.message);
      c.ws.send(JSON.stringify({ type: 'book', symbol: c.bookSymbol, error: 'Book fetch failed', ts: Date.now() }));
    }
  };
  tick();
  c.bookTimer = setInterval(tick, 2000);
}

function startTrades(c) {
  if (c.tradesTimer) clearInterval(c.tradesTimer);
  const tick = async () => {
    if (c.ws.readyState !== 1 || !c.tradesSymbol) return;
    try {
      const body = await internalJson('/api/trades?symbol=' + encodeURIComponent(c.tradesSymbol) + '&limit=20');
      if (body && body.ok && body.data) {
        c.ws.send(JSON.stringify({ type: 'trades', symbol: c.tradesSymbol, data: body.data, provenance: body.provenance, asOf: body.asOf, ts: Date.now() }));
      } else if (body && body.error) {
        c.ws.send(JSON.stringify({ type: 'trades', symbol: c.tradesSymbol, error: body.error, provenance: body.provenance, ts: Date.now() }));
      } else {
        console.warn('[startTrades] unexpected body for ' + c.tradesSymbol + ':', JSON.stringify(body).slice(0, 200));
        c.ws.send(JSON.stringify({ type: 'trades', symbol: c.tradesSymbol, error: 'No trades data received from adapter', ts: Date.now() }));
      }
    } catch (e) {
      console.warn('[startTrades] exception:', e.message);
      c.ws.send(JSON.stringify({ type: 'trades', symbol: c.tradesSymbol, error: 'Trades fetch failed', ts: Date.now() }));
    }
  };
  tick();
  c.tradesTimer = setInterval(tick, 2000);
}

wss.on('connection', (ws) => {
  const client = makeClient(ws);
  clients.add(client);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'subscribe-quotes' && Array.isArray(msg.symbols)) {
        client.quoteSymbols = msg.symbols.map((s) => String(s).toUpperCase()).slice(0, 20);
        startQuotes(client);
        ws.send(JSON.stringify({ type: 'subscribed-quotes', symbols: client.quoteSymbols }));
      } else if (msg.type === 'subscribe-book' && msg.symbol) {
        client.bookSymbol = String(msg.symbol).toUpperCase();
        startBook(client);
        ws.send(JSON.stringify({ type: 'subscribed-book', symbol: client.bookSymbol }));
      } else if (msg.type === 'subscribe-trades' && msg.symbol) {
        client.tradesSymbol = String(msg.symbol).toUpperCase();
        startTrades(client);
        ws.send(JSON.stringify({ type: 'subscribed-trades', symbol: client.tradesSymbol }));
      } else if (msg.type === 'unsubscribe-book') {
        client.bookSymbol = null;
        if (client.bookTimer) clearInterval(client.bookTimer);
        client.bookTimer = null;
      } else if (msg.type === 'unsubscribe-trades') {
        client.tradesSymbol = null;
        if (client.tradesTimer) clearInterval(client.tradesTimer);
        client.tradesTimer = null;
      } else if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      }
    } catch {}
  });

  ws.on('close', () => { stopTimers(client); clients.delete(client); });
  ws.on('error', () => { stopTimers(client); clients.delete(client); });
});

server.on('upgrade', (req, socket, head) => {
  const pathname = parse(req.url || '').pathname;
  if (pathname === '/ws') {
    if (authRequired()) {
      const cookies = parseCookies(req.headers.cookie);
      const check = checkSession(cookies[AUTH_COOKIE]);
      if (!check.valid) {
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  } else if (upgradeHandler) {
    upgradeHandler(req, socket, head);
  } else {
    socket.destroy();
  }
});

/* ---------------- BRIEFING SCHEDULER ---------------- */

async function checkBriefingDue() {
  try {
    const db = getRuntimeDb();
    if (!db) return;
    let lastAt = 0;
    try {
      const row = db.prepare('SELECT generated_at FROM briefings ORDER BY generated_at DESC LIMIT 1').get();
      if (row) lastAt = new Date(row.generated_at).getTime();
    } catch {
      return;
    }
    const daysSince = (Date.now() - lastAt) / (24 * 60 * 60 * 1000);
    if (daysSince < 7) return;

    const secret = process.env.CODEF_INTERNAL_SECRET || 'dev-internal-secret';
    const res = await fetch('http://' + hostname + ':' + port + '/api/briefing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
      body: JSON.stringify({ triggeredBy: 'scheduler' }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) {
      console.log('[scheduler] weekly briefing generated id=' + (body.data && body.data.briefing ? body.data.briefing.id : 'unknown'));
    } else {
      console.warn('[scheduler] briefing generation failed:', res.status, body);
    }
  } catch (e) {
    console.warn('[scheduler] check failed:', e.message);
  }
}

setTimeout(() => { checkBriefingDue(); }, 5000);
setInterval(checkBriefingDue, 6 * 60 * 60 * 1000);

/* ---------------- STRATEGY SCHEDULER ---------------- */

async function runStrategyTick() {
  try {
    const secret = process.env.CODEF_INTERNAL_SECRET || 'dev-internal-secret';
    const res = await fetch('http://' + hostname + ':' + port + '/api/strategies/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
      body: JSON.stringify({}),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) {
      const evaluated = body.data?.evaluated ?? 0;
      const errors = body.data?.errors ?? 0;
      if (evaluated > 0) console.log('[strategy] evaluated ' + evaluated + ' deployment(s), ' + errors + ' error(s)');
    } else {
      console.warn('[strategy] tick failed:', res.status, body);
    }
  } catch (e) {
    console.warn('[strategy] tick exception:', e.message);
  }
}

setTimeout(() => { runStrategyTick(); }, 10000);
setInterval(runStrategyTick, 60 * 1000);

server.listen(port, hostname, () => {
  console.log('> CODE-F ready on http://' + hostname + ':' + port + ' (WS /ws)');
  if (authRequired()) console.log('  auth: REQUIRED -- log in at /login');
  else console.log('  auth: OPEN (dev mode) -- set CODEF_AUTH_PASSWORD_HASH to require login');
});