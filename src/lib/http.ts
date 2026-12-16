import { getConfiguredSiteOrigin } from "@/lib/env";
import { MAX_REQUEST_BYTES } from "@/lib/validation";

/** Error body shape shared by every endpoint: `{ error: string }`. */
export function jsonError(
  status: number,
  error: string,
  extraHeaders?: Record<string, string>,
): Response {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "cache-control": "private, no-store, max-age=0",
        ...extraHeaders,
      },
    },
  );
}

/** JSON success response. Seller data is never cached. */
export function jsonOk(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store, max-age=0" },
  });
}

/** Fresh, publicly cacheable-by-nobody menu response. */
export function jsonFresh(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/**
 * Same-origin check for seller writes.
 *
 * Browsers always send `Origin` on POST/PATCH; anything else is refused. The
 * request origin, the configured site origin and a proxy-forwarded host are
 * accepted so custom domains work behind Vercel.
 */
export function isSameOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  if (!originHeader) return false;

  let origin: string;
  try {
    origin = new URL(originHeader).origin;
  } catch {
    return false;
  }

  const allowed = new Set<string>();
  try {
    allowed.add(new URL(request.url).origin);
  } catch {
    // Ignore an unparseable request URL.
  }

  const configured = getConfiguredSiteOrigin();
  if (configured) allowed.add(configured);

  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedHost && forwardedProto) {
    allowed.add(`${forwardedProto}://${forwardedHost}`);
  }

  return allowed.has(origin);
}

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; response: Response };

/** Reads a bounded JSON body. Limits are enforced before parsing. */
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_REQUEST_BYTES,
): Promise<JsonBodyResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { ok: false, response: jsonError(400, "content_type_invalid") };
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, response: jsonError(400, "body_too_large") };
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, response: jsonError(400, "body_unreadable") };
  }

  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { ok: false, response: jsonError(400, "body_too_large") };
  }

  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: jsonError(400, "invalid_json") };
  }
}
