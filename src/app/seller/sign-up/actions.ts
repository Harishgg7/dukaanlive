"use server";

import { redirect } from "next/navigation";

import { getConfiguredSiteOrigin } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  MAX_EMAIL,
  MAX_PASSWORD,
  MIN_PASSWORD,
  isEmailAddress,
} from "@/lib/validation";

import { signUpErrorMessage } from "./errors";
import type { SignUpState } from "./types";

/** The one confirmation route this app accepts. Never taken from input. */
const EMAIL_CALLBACK_PATH = "/auth/callback";

/**
 * Seller sign-up with Supabase Auth email + password.
 *
 * Next.js server actions enforce the Origin/Host CSRF check themselves (see the
 * installed Next docs on Server Actions security). The confirmation redirect is
 * a fixed same-origin `/auth/callback`: the path is a constant and the origin
 * comes from configuration, never from the form, a query string or the request
 * host. Email confirmation stays enabled when the Supabase project requires it.
 *
 * A restricted recipient or a failed confirmation send is reported as a
 * deployment that cannot send verification email yet (see ./errors), never as
 * an invalid address.
 */
export async function signUpAction(
  _previousState: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!isEmailAddress(email) || email.length > MAX_EMAIL) {
    return {
      status: "error",
      message: "Check the email address and try again.",
      fieldErrors: { email: "Enter a valid email address." },
    };
  }

  if (password.length < MIN_PASSWORD) {
    return {
      status: "error",
      message: `Choose a password with at least ${MIN_PASSWORD} characters.`,
      fieldErrors: { password: `Use at least ${MIN_PASSWORD} characters.` },
    };
  }

  if (password.length > MAX_PASSWORD) {
    return {
      status: "error",
      message: `Passwords can be at most ${MAX_PASSWORD} characters.`,
      fieldErrors: { password: `Use at most ${MAX_PASSWORD} characters.` },
    };
  }

  if (password !== confirmPassword) {
    return {
      status: "error",
      message: "The two passwords do not match.",
      fieldErrors: { confirmPassword: "The passwords do not match." },
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      status: "error",
      message:
        "Seller sign-up is not configured yet. Set the Supabase environment variables (see README).",
    };
  }

  const siteOrigin = getConfiguredSiteOrigin();
  const emailRedirectTo = siteOrigin
    ? `${siteOrigin}${EMAIL_CALLBACK_PATH}`
    : undefined;

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });

  if (error) {
    return { status: "error", message: signUpErrorMessage(error) };
  }

  // A session means email confirmation is disabled for this project: the
  // account is usable right away, so continue straight to the seller area.
  if (data.session) {
    redirect("/seller");
  }

  // Otherwise the account needs a confirmed email. Supabase may also return no
  // user for an existing address (enumeration protection); the same neutral
  // check-your-email state is correct for both cases.
  return { status: "verify-email", email };
}
