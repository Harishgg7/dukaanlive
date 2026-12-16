import "server-only";

import { MenuAiUnavailableError } from "@/lib/adaption";
import { isSameOrigin, jsonError } from "@/lib/http";
import { checkRateLimit, type RateLimitOptions } from "@/lib/rateLimit";
import { getSellerSession } from "@/lib/supabase/server";
import { ServiceUnavailableError } from "@/lib/supabase/service";

/**
 * Maps known server failures to the documented error body `{ error: string }`.
 * Unexpected errors are logged by name only: never buyer details, transcripts
 * or secrets.
 */
export function apiErrorResponse(error: unknown): Response {
  if (error instanceof ServiceUnavailableError) {
    return jsonError(503, error.code);
  }
  if (error instanceof MenuAiUnavailableError) {
    return jsonError(503, error.code);
  }

  const name = error instanceof Error ? error.name : "unknown";
  console.error("[dukaanlive] request failed", { name });
  return jsonError(503, "service_unavailable");
}

export type SellerGuard =
  | { ok: true; userId: string }
  | { ok: false; response: Response };

/** Authenticates a seller read from Supabase SSR verified claims. */
export async function requireSellerSession(): Promise<SellerGuard> {
  const session = await getSellerSession();

  if (session.status === "unconfigured") {
    return { ok: false, response: jsonError(503, "supabase_unconfigured") };
  }
  if (session.status === "unauthenticated") {
    return { ok: false, response: jsonError(401, "unauthenticated") };
  }
  return { ok: true, userId: session.userId };
}

/** Same-origin check plus authentication, for seller writes. */
export async function requireSellerWrite(request: Request): Promise<SellerGuard> {
  if (!isSameOrigin(request)) {
    return { ok: false, response: jsonError(403, "cross_origin") };
  }
  return requireSellerSession();
}

/** Enforces an in-memory sliding-window rate limit, returning a 429 response when exceeded. */
export function rateLimitResponse(
  key: string,
  options: RateLimitOptions = { limit: 20, windowMs: 60_000 },
): Response | null {
  const result = checkRateLimit(key, options);
  if (result.allowed) return null;
  return jsonError(429, "rate_limited", {
    "retry-after": String(result.retryAfterSeconds),
  });
}
