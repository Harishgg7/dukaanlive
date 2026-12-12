import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { getPublicSupabaseConfig } from "@/lib/env";

export type SellerSession =
  | { status: "authenticated"; userId: string }
  | { status: "unauthenticated" }
  | { status: "unconfigured" };

/**
 * SSR Supabase client bound to the request cookies.
 * Creates a new client per request, as required by @supabase/ssr.
 */
export async function createSupabaseServerClient() {
  const config = getPublicSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();

  return createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot write cookies; src/proxy.ts refreshes
          // sessions for page routes, route handlers write them here.
        }
      },
    },
  });
}

/**
 * Verified seller identity from Supabase Auth claims.
 * Never trust a user id from the request body or headers.
 */
export async function getSellerSession(): Promise<SellerSession> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "unconfigured" };

  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data?.claims) return { status: "unauthenticated" };
    const subject = data.claims.sub;
    if (typeof subject !== "string" || subject.length === 0) {
      return { status: "unauthenticated" };
    }
    return { status: "authenticated", userId: subject };
  } catch {
    return { status: "unauthenticated" };
  }
}
