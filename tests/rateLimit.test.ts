import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  checkRateLimit,
  createRateLimiter,
  getClientIp,
  resetRateLimit,
} from "@/lib/rateLimit";

afterEach(() => {
  resetRateLimit();
});

describe("sliding-window rate limiter", () => {
  it("allows requests up to the threshold and blocks at threshold", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 10_000 });
    const t0 = 1_000_000;

    const r1 = limiter.check("buyer:1", { now: t0 });
    assert.deepEqual(r1, {
      allowed: true,
      remaining: 2,
      limit: 3,
      resetAt: t0 + 10_000,
      retryAfterSeconds: 0,
    });

    const r2 = limiter.check("buyer:1", { now: t0 + 1_000 });
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 1);
    assert.equal(r2.resetAt, t0 + 10_000);

    const r3 = limiter.check("buyer:1", { now: t0 + 2_000 });
    assert.equal(r3.allowed, true);
    assert.equal(r3.remaining, 0);
    assert.equal(r3.retryAfterSeconds, 0);

    const blocked = limiter.check("buyer:1", { now: t0 + 2_500 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal(blocked.limit, 3);
    assert.equal(blocked.resetAt, t0 + 10_000);
    assert.equal(blocked.retryAfterSeconds, 8);
  });

  it("slides the window and allows new requests as old timestamps expire", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 1_000 });
    const t0 = 50_000;

    // 2 requests at t0, 1 request at t0 + 400 -> full at 3
    assert.equal(limiter.check("k", { now: t0 }).allowed, true);
    assert.equal(limiter.check("k", { now: t0 }).allowed, true);
    assert.equal(limiter.check("k", { now: t0 + 400 }).allowed, true);

    // At t0 + 999, none have expired (cutoff = t0 - 1)
    const stillBlocked = limiter.check("k", { now: t0 + 999 });
    assert.equal(stillBlocked.allowed, false);
    assert.equal(stillBlocked.retryAfterSeconds, 1);

    // At t0 + 1000, cutoff is t0, so the 2 entries at t0 expire (strictly > cutoff)
    const reopened1 = limiter.check("k", { now: t0 + 1_000 });
    assert.equal(reopened1.allowed, true);
    assert.equal(reopened1.remaining, 1);
    assert.equal(reopened1.resetAt, t0 + 400 + 1_000);

    const reopened2 = limiter.check("k", { now: t0 + 1_000 });
    assert.equal(reopened2.allowed, true);
    assert.equal(reopened2.remaining, 0);

    // Now 3 active (t0+400, t0+1000, t0+1000) -> next at t0+1000 is blocked
    const blockedAgain = limiter.check("k", { now: t0 + 1_000 });
    assert.equal(blockedAgain.allowed, false);
    assert.equal(blockedAgain.resetAt, t0 + 1_400);
  });

  it("isolates keys independently and supports targeted or global reset", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const now = 10_000;

    assert.equal(limiter.check("shop-a:1.1.1.1", { now }).allowed, true);
    assert.equal(limiter.check("shop-a:1.1.1.1", { now }).allowed, true);
    assert.equal(limiter.check("shop-a:1.1.1.1", { now }).allowed, false);

    // Separate key is untouched
    const other = limiter.check("shop-b:1.1.1.1", { now });
    assert.equal(other.allowed, true);
    assert.equal(other.remaining, 1);
    assert.equal(limiter.size(), 2);

    // Resetting one key leaves the other key intact
    limiter.reset("shop-a:1.1.1.1");
    assert.equal(limiter.size(), 1);
    assert.equal(limiter.check("shop-a:1.1.1.1", { now }).allowed, true);
    assert.equal(limiter.check("shop-b:1.1.1.1", { now }).remaining, 0);

    // Global reset clears everything
    limiter.reset();
    assert.equal(limiter.size(), 0);
  });

  it("blocks immediately when limit is 0", () => {
    const limiter = createRateLimiter({ limit: 0, windowMs: 5_000 });
    const res = limiter.check("zero", { now: 1_000 });
    assert.equal(res.allowed, false);
    assert.equal(res.remaining, 0);
    assert.equal(res.limit, 0);
    assert.equal(res.retryAfterSeconds, 5);
  });
});

describe("shared checkRateLimit / resetRateLimit and getClientIp", () => {
  it("tracks limits via the shared default limiter and clears via resetRateLimit", () => {
    const now = 200_000;
    assert.equal(
      checkRateLimit("shared:key", { limit: 2, windowMs: 1_000, now }).allowed,
      true,
    );
    assert.equal(
      checkRateLimit("shared:key", { limit: 2, windowMs: 1_000, now }).allowed,
      true,
    );
    assert.equal(
      checkRateLimit("shared:key", { limit: 2, windowMs: 1_000, now }).allowed,
      false,
    );

    resetRateLimit("shared:key");
    assert.equal(
      checkRateLimit("shared:key", { limit: 2, windowMs: 1_000, now }).allowed,
      true,
    );
  });

  it("extracts client IP with anti-spoofing priority (vercel, cf, x-real-ip, rightmost x-forwarded-for)", () => {
    // 1. x-vercel-forwarded-for takes highest priority (rightmost entry)
    const vercel = new Request("http://localhost/api", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.1, 203.0.113.5",
        "cf-connecting-ip": "198.51.100.2",
        "x-real-ip": "10.0.0.2",
        "x-forwarded-for": "192.0.2.1, 10.0.0.1",
      },
    });
    assert.equal(getClientIp(vercel), "203.0.113.5");

    // 2. cf-connecting-ip takes priority over x-real-ip and x-forwarded-for
    const cloudflare = new Request("http://localhost/api", {
      headers: {
        "cf-connecting-ip": " 198.51.100.2 ",
        "x-real-ip": "10.0.0.2",
        "x-forwarded-for": "192.0.2.1, 10.0.0.1",
      },
    });
    assert.equal(getClientIp(cloudflare), "198.51.100.2");

    // 3. x-real-ip takes priority over x-forwarded-for
    const realIp = new Request("http://localhost/api", {
      headers: {
        "x-real-ip": "198.51.100.42",
        "x-forwarded-for": "203.0.113.9, 10.0.0.1",
      },
    });
    assert.equal(getClientIp(realIp), "198.51.100.42");

    // 4. x-forwarded-for uses the rightmost entry to prevent client-header spoofing
    const forwarded = new Request("http://localhost/api", {
      headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.77" },
    });
    assert.equal(getClientIp(forwarded), "198.51.100.77");

    // 5. Fallback when no IP headers are present
    const none = new Request("http://localhost/api");
    assert.equal(getClientIp(none), "unknown");
  });
});
