"use server";

import { getConfiguredSiteOrigin } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MAX_EMAIL, isEmailAddress } from "@/lib/validation";

import type { ForgotPasswordState } from "./types";

/** The one callback this app accepts for a recovery link. Never from input. */
const RECOVERY_CALLBACK_PATH = "/auth/callback?recovery=1";

/**
 * Seller "forgot password" request.
 *
 * Uses the existing Supabase reset API (`resetPasswordForEmail`) with the fixed
 * same-origin `/auth/callback` route, so no credential handling is added here:
 * Supabase owns the reset token and the new password is set on
 * `/seller/update-password` with `updateUser`. The response is deliberately
 * neutral — it never says whether the address has an account.
 */
export async function requestPasswordResetAction(
  _previousState: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const email = String(formData.get("email") ?? "").trim();

  if (!isEmailAddress(email) || email.length > MAX_EMAIL) {
    return {
      status: "error",
      message: "Enter the email address you use to sign in.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      status: "error",
      message:
        "Password reset is not configured yet. Set the Supabase environment variables (see README).",
    };
  }

  const siteOrigin = getConfiguredSiteOrigin();
  const redirectTo = siteOrigin
    ? `${siteOrigin}${RECOVERY_CALLBACK_PATH}`
    : undefined;

  const { error } = await supabase.auth.resetPasswordForEmail(
    email,
    redirectTo ? { redirectTo } : undefined,
  );

  if (error) {
    return {
      status: "error",
      message:
        "We could not send that reset email right now. Try again in a moment.",
    };
  }

  return { status: "sent", email };
}
