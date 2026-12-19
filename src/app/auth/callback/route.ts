import { NextResponse, type NextRequest } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Supabase PKCE email confirmation endpoint.
 *
 * The sign-up action always sends `emailRedirectTo` to this fixed path on the
 * configured site origin, and this handler always ends at a fixed seller path.
 * No `next`, `redirect_to` or other caller-supplied destination is trusted, and
 * nothing about the code or the session is logged.
 *
 * The code verifier lives in a cookie in the browser that started sign-up, so a
 * link opened elsewhere fails here; that case points at sign-in, where the
 * seller can use the password they just chose.
 */

export const dynamic = "force-dynamic";

const SIGN_IN_FAILURE = "/seller/sign-in?notice=confirm_failed";
/** Fixed destination for a password-recovery link; never taken from input. */
const RECOVERY_TARGET = "/seller/update-password";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const providerError = params.get("error");
  // The reset action appends a fixed `recovery=1`; the destination itself is a
  // constant below, so this flag cannot redirect anywhere else.
  const successTarget = params.get("recovery") === "1" ? RECOVERY_TARGET : "/seller";

  const redirectTo = (path: string) =>
    NextResponse.redirect(new URL(path, request.url), 303);

  if (providerError || !code) return redirectTo(SIGN_IN_FAILURE);

  const supabase = await createSupabaseServerClient();
  if (!supabase) return redirectTo(SIGN_IN_FAILURE);

  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    // A re-used link fails to exchange but the browser may already hold a valid
    // session. That session is the honest success signal.
    const { data } = await supabase.auth.getClaims();
    if (data?.claims) return redirectTo(successTarget);
    return redirectTo(SIGN_IN_FAILURE);
  }

  return redirectTo(successTarget);
}
