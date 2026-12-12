import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Next 16 Proxy (formerly middleware). It refreshes the Supabase session
 * cookie for seller pages so Server Components can read a valid session.
 * Route handlers refresh their own cookies through the SSR client.
 *
 * Public Supabase values are read inline: this file must not import the
 * server-only env module, because Proxy is not a React Server Component.
 */
function readEnv(name: string): string | null {
  const value = process.env[name];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function proxy(request: NextRequest) {
  const supabaseUrl = readEnv("NEXT_PUBLIC_SUPABASE_URL");
  const publishableKey =
    readEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ??
    readEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");

  if (!supabaseUrl || !publishableKey) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // Refresh the session if needed; ignore the result on page navigation.
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  matcher: ["/seller/:path*"],
};
