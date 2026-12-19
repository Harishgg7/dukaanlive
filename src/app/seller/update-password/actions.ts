"use server";

import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MAX_PASSWORD, MIN_PASSWORD } from "@/lib/validation";

import type { UpdatePasswordState } from "./types";

/**
 * Sets a new password for the signed-in seller.
 *
 * The session comes from the recovery link exchanged by `/auth/callback`; this
 * action only calls Supabase `updateUser`, so no credential is handled or
 * stored by the app. A visitor without that session is told to restart the
 * reset instead of being shown a password form that cannot work.
 */
export async function updatePasswordAction(
  _previousState: UpdatePasswordState,
  formData: FormData,
): Promise<UpdatePasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (password.length < MIN_PASSWORD) {
    return {
      status: "error",
      message: `Choose a password with at least ${MIN_PASSWORD} characters.`,
    };
  }
  if (password.length > MAX_PASSWORD) {
    return {
      status: "error",
      message: `Passwords can be at most ${MAX_PASSWORD} characters.`,
    };
  }
  if (password !== confirmPassword) {
    return { status: "error", message: "The two passwords do not match." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      status: "error",
      message:
        "Password reset is not configured yet. Set the Supabase environment variables (see README).",
    };
  }

  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    return {
      status: "error",
      message:
        "This reset link has expired or was opened in another browser. Request a new link and open it in the same browser.",
    };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      status: "error",
      message:
        "That password could not be saved. Use a different password, or request a new reset link.",
    };
  }

  redirect("/seller");
}
