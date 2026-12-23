// In-memory sliding-window rate limiter.
// Scoped per key (e.g. symbol, endpoint). Resets on server restart — fine for local/single-process.
// For multi-process deployment use Redis; see DEPLOYMENT.md.

type Bucket = number[];

const hits = new Map<string, Bucket>();

export function rateLimit(key: string, limit: number, windowMs: number): {
  allowed: boolean;
  remaining: number;
  retryAfterSec?: number;
} {
  const now = Date.now();
  const cutoff = now - windowMs;
  const arr = (hits.get(key) ?? []).filter((t) => t > cutoff);
  if (arr.length >= limit) {
    const oldest = arr[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    hits.set(key, arr);
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  arr.push(now);
  hits.set(key, arr);
  return { allowed: true, remaining: limit - arr.length };
}

export function clearRateLimits(): void {
  hits.clear();
}