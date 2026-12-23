# CODE-F Deployment

Institutional-grade financial intelligence and paper-trading workstation.

## Local development

npm install
npm run dev -- -p 3005

`npm run dev` starts `server.mjs` (dev mode). Serves Next.js + WebSocket endpoint at `/ws`. SQLite persists to `data/codef.db`.

## Production

npm run build
npm run start -- -p 3005

`npm run start` runs `server.mjs` without `--dev`, serving the prebuilt `.next`.

## Environment

All secrets server-side, never in the browser.

| Variable | Purpose |
|---|---|
| CODEF_SMTP_URL | SMTP for email notification delivery |
| CODEF_TELEGRAM_BOT_TOKEN / CHAT_ID | Telegram delivery |
| CODEF_CORE_URL / SCOPE | XYROX Core integration (unset → NOT CONNECTED) |
| HOSTNAME / PORT | Bind address (default localhost:3000) |

## Storage

SQLite at `data/codef.db`. Back it up by copying `codef.db` + `codef.db-wal`.
Postgres swap path: implement async `getDb()` in `src/server/db-pg.ts`, set CODEF_DB_URL, migrate rows.
ClickHouse for time-series history — not implemented; candles fetched live per request.

## Service topology (target)

Frontend (Next) → CODE-F API gateway → Rust services (market-data, risk, execution) + Python (AI). Backing Postgres + ClickHouse + Redis. Same interfaces, split processes.

## Security checklist before any live broker

- User auth + MFA
- Session management
- API key vault (server-side only, never in frontend)
- Server-side risk authority (independent of strategies)
- Kill switch backend-enforced
- Separate execution engine that re-checks risk approval
- Immutable audit log (append-only)
- Rate limiting
- HTTPS / WSS
- CSRF / CSP headers

Never expose broker keys to frontend. Never let a strategy bypass risk rejection. Never allow autonomous live without explicit authorisation.

## Trading modes

| Mode | Order behaviour |
|---|---|
| observe | Rejected MODE_OBSERVE |
| paper | Accepted → paper broker, live quotes, fee/slippage |
| supervised | Rejected MODE_SUPERVISED_UNAVAILABLE |
| autonomous | Rejected MODE_AUTONOMOUS_NOT_GRANTED |

## Adapters

- Binance public API — live crypto (not licensed market data)
- Yahoo Finance — delayed indicative FX/equity/index/commodity
- ECB Frankfurter — daily FX fallback

Institutional deployment: swap `src/lib/adapters/*` for licensed vendors (Bloomberg B-PIPE, Refinitiv, ICE, CME MDP, EBS). `AdapterResult<T>` interface is stable; registry swap path.

## Auth, kill switch, and rate limiting (Phase 6A)

### Enabling authentication

By default the app is **open** — no login required (this matches the local dev mode of Phase 5). To require a password:

1. Generate a bcrypt hash:


2. Put it in `.env.local`:

3. Restart dev. From then on:
- HTML routes redirect to `/login` when no valid session cookie is present.
- API routes return `401 { "ok": false, "error": "Authentication required", "code": "AUTH_REQUIRED" }`.
- WebSocket upgrade fails when unauthenticated.
- The top bar shows a `SIGN OUT` button. `/login` bounces authenticated users back to `/`.

Sessions are 7-day HMAC-signed HttpOnly cookies. The signing secret is derived from the password hash — **rotating the password invalidates all existing sessions**.

Not yet implemented: MFA, session revocation list, per-user accounts. Single-user `local-user` only.

### Kill switch

State lives in SQLite `settings.kill_switch_state` (`ARMED` | `TRIGGERED`). The risk engine checks it **before any other check**. When `TRIGGERED`, every order is rejected with `KILL_SWITCH_ACTIVE`. Trigger and clear from the Risk page. Every change is audited.

The kill switch does **not** cancel OPEN orders — cancel those individually from the Execution page. It does **not** liquidate positions.

### Rate limiting

`/api/orders/submit` is limited to 5 orders per 10 seconds per (account, symbol) pair. 429 response on breach with retry-after seconds. In-memory — resets on server restart. For multi-process deployment, move to Redis.

### Cancel OPEN orders

`POST /api/orders/cancel { orderId }` cancels an OPEN limit order. Only OPEN orders can be cancelled; FILLED / REJECTED / CANCELLED rows return `Cannot cancel: order status is <X>`. Cancel button appears on the Execution page for OPEN orders. Audited as `ORDER_CANCELLED`.

## Known limitations

- No live broker — paper trading only
- No auth / no rate limiting / no HTTPS — localhost dev only
- No candle history archive (ClickHouse in Phase 6)
- Notification external delivery not deployed
- XYROX Core NOT CONNECTED

## Restart notes

- Restart `server.mjs` after changes to server.mjs itself; Next hot-reloads pages in dev
- Do not run `npm run build` while `npm run dev` is running
- Clean dev restart if styles break: stop dev, `Remove-Item -Recurse -Force .next`, restart

## Contact / governance

Research and paper-trading environment. Not investment advice. No live capital. Any deployment to real capital requires auth, risk authority, licensed data, kill switch, regulatory review, explicit authorisation.