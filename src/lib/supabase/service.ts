import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getServiceSupabaseConfig } from "@/lib/env";

/** Thrown when a required external service is not configured. */
export class ServiceUnavailableError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "ServiceUnavailableError";
    this.code = code;
  }
}

/**
 * Server-only Supabase client using the secret key. This client bypasses RLS
 * by design; every caller must verify the seller session first, and the
 * mutating SQL functions re-check shop ownership themselves.
 */
export function createServiceClient() {
  const config = getServiceSupabaseConfig();
  if (!config) {
    throw new ServiceUnavailableError("supabase_unconfigured");
  }

  return createClient(config.url, config.secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "x-application-name": "dukaanlive-server" },
    },
  });
}
