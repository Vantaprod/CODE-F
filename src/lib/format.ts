export function fmtPrice(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtSigned(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  const s = fmtPrice(Math.abs(v), digits);
  return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + s;
}

export function fmtPct(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  const s = fmtPrice(Math.abs(v), digits) + '%';
  return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + s;
}

export function fmtCompact(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e12) return (v / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return v.toFixed(2);
}

export function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().replace('T', ' ').slice(0, 16) + 'Z';
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function toneClass(tone: 'pos' | 'neg' | 'warn' | 'accent' | 'muted'): string {
  switch (tone) {
    case 'pos': return 'text-pos';
    case 'neg': return 'text-neg';
    case 'warn': return 'text-warn';
    case 'accent': return 'text-accent';
    default: return 'text-t2';
  }
}

export function signedTone(v: number): 'pos' | 'neg' | 'muted' {
  if (v > 0) return 'pos';
  if (v < 0) return 'neg';
  return 'muted';
}