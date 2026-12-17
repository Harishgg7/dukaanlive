/**
 * Sliding-window in-memory rate limiter for checkout and AI routes.
 *
 * Zero external dependencies. Each instance keeps timestamps per key in a
 * bounded in-memory map, with a reset helper for deterministic unit tests.
 */

export type RateLimitOptions = {
  limit: number;
  windowMs: number;
  now?: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetAt: number;
  retryAfterSeconds: number;
};

export type RateLimiter = {
  check: (key: string, overrides?: Partial<RateLimitOptions>) => RateLimitResult;
  reset: (key?: string) => void;
  size: () => number;
};

const MAX_TRACKED_KEYS = 10_000;

export function createRateLimiter(
  defaults: RateLimitOptions = { limit: 20, windowMs: 60_000 },
): RateLimiter {
  const buckets = new Map<string, number[]>();

  function pruneAll(now: number, windowMs: number): void {
    const cutoff = now - windowMs;
    for (const [bucketKey, timestamps] of buckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        buckets.delete(bucketKey);
      } else {
        buckets.set(bucketKey, active);
      }
    }
  }

  function check(
    key: string,
    overrides: Partial<RateLimitOptions> = {},
  ): RateLimitResult {
    const limit = Math.max(0, Math.floor(overrides.limit ?? defaults.limit));
    const windowMs = Math.max(1, Math.floor(overrides.windowMs ?? defaults.windowMs));
    const now = overrides.now ?? Date.now();
    const cutoff = now - windowMs;

    if (buckets.size >= MAX_TRACKED_KEYS && !buckets.has(key)) {
      pruneAll(now, windowMs);
      if (buckets.size >= MAX_TRACKED_KEYS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
    }

    const existing = buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (limit === 0 || active.length >= limit) {
      if (active.length > 0) {
        buckets.set(key, active);
      } else {
        buckets.delete(key);
      }
      const oldest = active[0] ?? now;
      const resetAt = oldest + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      return {
        allowed: false,
        remaining: 0,
        limit,
        resetAt,
        retryAfterSeconds,
      };
    }

    active.push(now);
    buckets.set(key, active);
    const resetAt = (active[0] ?? now) + windowMs;
    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      limit,
      resetAt,
      retryAfterSeconds: 0,
    };
  }

  function reset(key?: string): void {
    if (key === undefined) {
      buckets.clear();
    } else {
      buckets.delete(key);
    }
  }

  function size(): number {
    return buckets.size;
  }

  return { check, reset, size };
}

const defaultLimiter = createRateLimiter();

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): RateLimitResult {
  return defaultLimiter.check(key, options);
}

export function resetRateLimit(key?: string): void {
  defaultLimiter.reset(key);
}

/** Extracts a best-effort client IP for rate-limit keys. */
export function getClientIp(request: Request): string {
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const parts = vercelForwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = parts.at(-1);
    if (last) return last;
  }

  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = parts.at(-1);
    if (last) return last;
  }

  return "unknown";
}
