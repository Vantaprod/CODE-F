import type { Candle } from './types';

export function aggregateCandles(rows: Candle[], seconds: number): Candle[] {
  if (seconds >= 7_000_000) {
    return aggregateByCalendar(rows, seconds >= 25_000_000 ? 'year' : 'quarter');
  }
  const bucketMs = seconds * 1000;
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let curB = -1;
  for (const r of rows) {
    const b = Math.floor(r.t / bucketMs) * bucketMs;
    if (!cur || b !== curB) {
      if (cur) out.push(cur);
      cur = { t: b, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v };
      curB = b;
    } else {
      cur.h = Math.max(cur.h, r.h);
      cur.l = Math.min(cur.l, r.l);
      cur.c = r.c;
      cur.v += r.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function aggregateByCalendar(rows: Candle[], unit: 'quarter' | 'year'): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let curKey = '';
  for (const r of rows) {
    const d = new Date(r.t);
    const y = d.getUTCFullYear();
    const key = unit === 'year' ? `${y}` : `${y}-Q${Math.floor(d.getUTCMonth() / 3)}`;
    if (!cur || key !== curKey) {
      if (cur) out.push(cur);
      cur = { t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v };
      curKey = key;
    } else {
      cur.h = Math.max(cur.h, r.h);
      cur.l = Math.min(cur.l, r.l);
      cur.c = r.c;
      cur.v += r.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}