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

import type { SignUpState } from "./types";

/** The one confirmation route this app accepts. Never taken from input. */
const EMAIL_CALLBACK_PATH = "/auth/callback";

/** Maps provider wording to a clear message without echoing provider details. */
function signUpErrorMessage(raw: string | undefined): string {
  const message = (raw ?? "").toLowerCase();
  if (message.includes("already registered") || message.includes("already exists")) {
    return "An account with this email already exists. Sign in instead.";
  }
  if (message.includes("password")) {
    return `Choose a password with at least ${MIN_PASSWORD} characters.`;
  }
  if (message.includes("rate limit") || message.includes("too many")) {
    return "Too many attempts just now. Wait a minute and try again.";
  }
  if (message.includes("signups not allowed") || message.includes("signup is disabled")) {
    return "New seller accounts are closed on this deployment.";
  }
  if (message.includes("invalid email") || message.includes("email address")) {
    return "Enter a valid email address.";
  }
  return "We could not create your account. Please try again.";
}

/**
 * Seller sign-up with Supabase Auth email + password.
 *
 * Next.js server actions enforce the Origin/Host CSRF check themselves (see the
 * installed Next docs on Server Actions security). The confirmation redirect is
 * a fixed same-origin `/auth/callback`: the path is a constant and the origin
 * comes from configuration, never from the form, a query string or the request
 * host. Email confirmation stays enabled when the Supabase project requires it.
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
    return { status: "error", message: signUpErrorMessage(error.message) };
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
