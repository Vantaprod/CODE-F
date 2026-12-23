'use client';

type Tone = 'pos' | 'warn' | 'neg' | 'muted' | 'accent';

function toneClass(t: Tone): string {
  switch (t) {
    case 'pos': return 'text-pos';
    case 'warn': return 'text-warn';
    case 'neg': return 'text-neg';
    case 'accent': return 'text-accent';
    default: return 'text-t2';
  }
}

const LOG_LINES: Array<{ t: string; tone: Tone }> = [
  { t: '> MARKET   BTCUSD   LIVE     2ms', tone: 'pos' },
  { t: '> MARKET   ETHUSD   LIVE     3ms', tone: 'pos' },
  { t: '> ADAPTER  BINANCE  REACHABLE', tone: 'pos' },
  { t: '> ADAPTER  YAHOO    DELAYED', tone: 'warn' },
  { t: '> ADAPTER  FRANKFURT DAILY', tone: 'warn' },
  { t: '> RISK     EVAL ORDER  PASS', tone: 'pos' },
  { t: '> RISK     EVAL ORDER  PASS', tone: 'pos' },
  { t: '> RISK     KILLSWITCH ARMED', tone: 'muted' },
  { t: '> PAPER    FILL BTCUSD  0.01', tone: 'pos' },
  { t: '> PAPER    BOOK ETHUSD  0.05', tone: 'pos' },
  { t: '> AUDIT    ORDER_SUBMITTED', tone: 'accent' },
  { t: '> AUDIT    RISK_APPROVED', tone: 'accent' },
  { t: '> MODE     PAPER TRADING  OK', tone: 'accent' },
  { t: '> STRATEGY BTC 1H SMA  SCAN', tone: 'muted' },
  { t: '> BACKTEST 800 BARS  COMPLETE', tone: 'pos' },
  { t: '> AI INTEL REGIME  TRENDING_UP', tone: 'accent' },
  { t: '> CORR     60 BARS  COMPUTED', tone: 'pos' },
  { t: '> POSITION BTCUSD  LONG  0.01', tone: 'pos' },
  { t: '> EQUITY   100,000.00  OK', tone: 'pos' },
  { t: '> NOTIFY   DASHBOARD  DELIVERED', tone: 'pos' },
  { t: '> NOTIFY   EMAIL  SKIPPED', tone: 'muted' },
  { t: '> SESSION  COOKIE  VALID', tone: 'pos' },
  { t: '> MODE     OBSERVE  STANDBY', tone: 'muted' },
  { t: '> SYSTEM   CHECK  OK', tone: 'pos' },
  { t: '> SYSTEM   CHECK  WARN', tone: 'warn' },
  { t: '> DATA     QUALITY  GOOD', tone: 'pos' },
  { t: '> DATA     GAP  DETECTED', tone: 'warn' },
  { t: '> DATA     FRESHNESS  OK', tone: 'pos' },
  { t: '> STORAGE  SQLITE  WAL', tone: 'muted' },
  { t: '> STORAGE  POSTGRES  PENDING', tone: 'muted' },
];

const GAUGES = [
  { label: 'MARKET DATA',   width: 78 },
  { label: 'RISK ENGINE',   width: 92 },
  { label: 'EXECUTION',     width: 65 },
  { label: 'AUDIT LOG',     width: 88 },
  { label: 'STRATEGY',      width: 42 },
  { label: 'AI INTEL',      width: 72 },
  { label: 'NOTIFICATIONS', width: 34 },
  { label: 'PORTFOLIO',     width: 55 },
];

const TELEMETRY: Array<{ label: string; value: string; tone: Tone }> = [
  { label: 'MARKET DATA',  value: 'CONNECTED', tone: 'pos' },
  { label: 'ADAPTERS',     value: '3 / 3',     tone: 'pos' },
  { label: 'RISK ENGINE',  value: 'ACTIVE',    tone: 'pos' },
  { label: 'KILL SWITCH',  value: 'ARMED',     tone: 'muted' },
  { label: 'PAPER BROKER', value: 'LIVE',      tone: 'pos' },
  { label: 'STRATEGY LAB', value: 'READY',     tone: 'accent' },
  { label: 'AI ENGINES',   value: '12',        tone: 'accent' },
  { label: 'AUDIT',        value: 'STREAMING', tone: 'accent' },
];

const CELLS: Array<{ id: string; state: string; tone: Tone }> = [
  { id: 'Y01', state: 'SCAN', tone: 'accent' },
  { id: 'Y02', state: 'IDLE', tone: 'muted' },
  { id: 'Y03', state: 'POLL', tone: 'accent' },
  { id: 'Y04', state: 'RCVC', tone: 'pos' },
  { id: 'Y05', state: 'XMIT', tone: 'pos' },
  { id: 'Y06', state: 'HOLD', tone: 'warn' },
  { id: 'Y07', state: 'WAIT', tone: 'warn' },
  { id: 'Y08', state: 'BUSY', tone: 'accent' },
  { id: 'Y09', state: 'SCAN', tone: 'accent' },
  { id: 'Y10', state: 'IDLE', tone: 'muted' },
  { id: 'Y11', state: 'ERR',  tone: 'neg' },
  { id: 'Y12', state: 'SYNC', tone: 'pos' },
  { id: 'Y13', state: 'HOLD', tone: 'warn' },
  { id: 'Y14', state: 'IDLE', tone: 'muted' },
  { id: 'Y15', state: 'POLL', tone: 'accent' },
  { id: 'Y16', state: 'WAIT', tone: 'warn' },
  { id: 'Y17', state: 'SCAN', tone: 'accent' },
  { id: 'Y18', state: 'RCVC', tone: 'pos' },
  { id: 'Y19', state: 'XMIT', tone: 'pos' },
  { id: 'Y20', state: 'IDLE', tone: 'muted' },
  { id: 'Y21', state: 'LOCK', tone: 'neg' },
  { id: 'Y22', state: 'BUSY', tone: 'accent' },
  { id: 'Y23', state: 'IDLE', tone: 'muted' },
  { id: 'Y24', state: 'SCAN', tone: 'accent' },
];

export function SystemHud() {
  return (
    <div
      aria-hidden="true"
      className="cf-hud pointer-events-none absolute inset-0 -z-20 select-none overflow-hidden"
    >
      <div className="cf-hud-grid" />
      <div className="cf-hud-scanline" />

      {/* Log column */}
      <div className="cf-hud-log absolute left-0 top-0 h-[88%] w-[280px]">
        <div className="cf-hud-log-inner">
          {[...LOG_LINES, ...LOG_LINES].map((l, i) => (
            <div key={i} className={`cf-hud-log-line ${toneClass(l.tone)}`}>
              {l.t}
            </div>
          ))}
        </div>
      </div>

      {/* Radar sweep */}
      <div className="cf-hud-radar absolute left-[300px] top-1/2 -translate-y-1/2">
        <svg width="220" height="220" viewBox="-110 -110 220 220">
          {[20, 40, 60, 80, 100].map((r) => (
            <circle key={r} cx="0" cy="0" r={r} fill="none" stroke="currentColor" strokeWidth="0.5" opacity="0.6" />
          ))}
          <line x1="-110" y1="0" x2="110" y2="0" stroke="currentColor" strokeWidth="0.4" opacity="0.4" />
          <line x1="0" y1="-110" x2="0" y2="110" stroke="currentColor" strokeWidth="0.4" opacity="0.4" />
          <g className="cf-hud-radar-sweep">
            <line x1="0" y1="0" x2="105" y2="0" stroke="currentColor" strokeWidth="1" />
            <path d="M 0 0 L 105 0 A 105 105 0 0 0 74 74 Z" fill="currentColor" opacity="0.16" />
          </g>
        </svg>
      </div>

      {/* Wireframe globe */}
      <div className="cf-hud-globe absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <svg width="500" height="500" viewBox="-250 -250 500 500">
          <circle cx="0" cy="0" r="238" fill="none" stroke="currentColor" strokeWidth="0.7" opacity="0.7" />
          <circle cx="0" cy="0" r="230" fill="none" stroke="currentColor" strokeWidth="0.4" strokeDasharray="2 5" opacity="0.5" />
          <g className="cf-hud-globe-spin">
            {[0, 30, 60, 90, 120, 150].map((a) => (
              <ellipse key={a} cx="0" cy="0" rx="238" ry="80" transform={`rotate(${a})`} fill="none" stroke="currentColor" strokeWidth="0.45" opacity="0.75" />
            ))}
            {[15, 45, 75, 105, 135, 165].map((a) => (
              <ellipse key={a} cx="0" cy="0" rx="238" ry="40" transform={`rotate(${a})`} fill="none" stroke="currentColor" strokeWidth="0.35" opacity="0.5" />
            ))}
          </g>
          <circle cx="0" cy="0" r="4" className="cf-hud-globe-core" fill="currentColor" />
          <circle cx="0" cy="0" r="12" fill="none" stroke="currentColor" strokeWidth="0.6" opacity="0.5" />
          <path d="M -244 -244 L -228 -244 M -244 -244 L -244 -228" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <path d="M 244 -244 L 228 -244 M 244 -244 L 244 -228" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <path d="M -244 244 L -228 244 M -244 244 L -244 228" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <path d="M 244 244 L 228 244 M 244 244 L 244 228" stroke="currentColor" strokeWidth="1" opacity="0.7" />
        </svg>
      </div>

      {/* Waveform */}
      <div className="cf-hud-wave absolute left-1/2 top-8 w-[420px] -translate-x-1/2">
        <svg width="420" height="64" viewBox="0 0 420 64">
          <polyline
            points="0,32 20,28 40,38 60,24 80,42 100,30 120,46 140,22 160,36 180,28 200,44 220,30 240,40 260,26 280,38 300,32 320,44 340,28 360,40 380,30 400,36 420,32"
            fill="none" stroke="currentColor" strokeWidth="0.8" opacity="0.9"
          />
          <polyline
            points="0,40 20,36 40,46 60,32 80,50 100,38 120,54 140,30 160,44 180,36 200,52 220,38 240,48 260,34 280,46 300,40 320,52 340,36 360,48 380,38 400,44 420,40"
            fill="none" stroke="currentColor" strokeWidth="0.5" opacity="0.5"
          />
        </svg>
      </div>

      {/* Bar metrics */}
      <div className="cf-hud-bars absolute right-6 top-6 flex h-[160px] items-end gap-1">
        {[0.55, 0.85, 0.4, 0.95, 0.7, 0.5, 0.9, 0.65, 0.45, 0.8, 0.6, 0.95, 0.7, 0.4, 0.85, 0.6, 0.75, 0.5, 0.9, 0.6].map((h, i) => (
          <div key={i} className="cf-hud-bar w-2.5" style={{ height: `${h * 100}%`, animationDelay: `${i * 0.25}s` }} />
        ))}
      </div>

      {/* Gauges */}
      <div className="cf-hud-gauges absolute right-6 top-1/2 w-[200px] -translate-y-1/2">
        {GAUGES.map((g, i) => (
          <div key={g.label} className="cf-hud-gauge">
            <div className="cf-hud-gauge-label"><span>{g.label}</span></div>
            <div className="cf-hud-gauge-track">
              <div className="cf-hud-gauge-fill" style={{ width: `${g.width}%`, animationDelay: `${i * 0.5}s` }} />
            </div>
          </div>
        ))}
      </div>

      {/* Telemetry */}
      <div className="cf-hud-telemetry absolute left-1/2 bottom-16 w-[360px] -translate-x-1/2">
        {TELEMETRY.map((t) => (
          <div key={t.label} className="cf-hud-telemetry-row">
            <span className="cf-hud-telemetry-label">{t.label}</span>
            <span className={`cf-hud-telemetry-value ${toneClass(t.tone)}`}>{t.value}</span>
          </div>
        ))}
      </div>

      {/* Status cells */}
      <div className="cf-hud-grid-cells absolute bottom-6 right-6">
        {CELLS.map((c, i) => (
          <div key={c.id} className="cf-hud-cell" style={{ animationDelay: `${i * 0.37}s` }}>
            <span className="cf-hud-cell-id">{c.id}</span>
            <span className={`cf-hud-cell-state ${toneClass(c.tone)}`}>{c.state}</span>
          </div>
        ))}
      </div>
    </div>
  );
}