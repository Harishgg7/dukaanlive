import "server-only";

/**
 * Server-only environment access.
 *
 * Only variable NAMES are documented (see .env.example). Values are read at
 * request time on the server and never bundled into client code.
 */

const DEFAULT_ADAPTION_ENDPOINT =
  "https://api.prod.adaptionlabs.ai/api/v1/chat/completions";
/** Documented Adaption default model. */
export const DEFAULT_ADAPTION_MODEL = "glm-5.2";
const DEFAULT_ADAPTION_IMAGE_MODEL = "glm-5.3-flash";

export function readEnv(name: string): string | null {
  const value = process.env[name];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export type PublicSupabaseConfig = {
  url: string;
  publishableKey: string;
};

/** Public Supabase settings used by the SSR (cookie) client. */
export function getPublicSupabaseConfig(): PublicSupabaseConfig | null {
  const url = readEnv("NEXT_PUBLIC_SUPABASE_URL");
  const publishableKey =
    readEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ??
    readEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

export type ServiceSupabaseConfig = {
  url: string;
  secretKey: string;
};

/** Server-only service settings. The secret key is never public. */
export function getServiceSupabaseConfig(): ServiceSupabaseConfig | null {
  const url = readEnv("NEXT_PUBLIC_SUPABASE_URL") ?? readEnv("SUPABASE_URL");
  const secretKey = readEnv("SUPABASE_SECRET_KEY");
  if (!url || !secretKey) return null;
  return { url, secretKey };
}

export type AdaptionConfig = {
  apiKey: string;
  model: string;
  endpoint: string;
};

/** Server-only Adaption settings; null when no key is configured. */
export function getAdaptionConfig(hasImage = false): AdaptionConfig | null {
  const apiKey = readEnv("ADAPTION_API_KEY");
  if (!apiKey) return null;
  return {
    apiKey,
    model: hasImage
      ? (readEnv("ADAPTION_IMAGE_MODEL") ?? DEFAULT_ADAPTION_IMAGE_MODEL)
      : (readEnv("ADAPTION_MODEL") ?? DEFAULT_ADAPTION_MODEL),
    endpoint: readEnv("ADAPTION_API_URL") ?? DEFAULT_ADAPTION_ENDPOINT,
  };
}

/**
 * Adaption request timeout. Defaults to 15s; only lower it in tests.
 */
export function getAdaptionTimeoutMs(): number {
  const raw = readEnv("ADAPTION_TIMEOUT_MS");
  const parsed = raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(parsed) || parsed < 10 || parsed > 60_000) return 15_000;
  return Math.round(parsed);
}

/** Optional configured site origin for same-origin seller write checks. */
export function getConfiguredSiteOrigin(): string | null {
  const raw = readEnv("NEXT_PUBLIC_SITE_URL");
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/** Opt-in evidence log file name inside outputs/. Empty means disabled. */
export function getEvidenceLogPath(): string | null {
  return readEnv("ADAPTION_EVIDENCE_LOG");
}
