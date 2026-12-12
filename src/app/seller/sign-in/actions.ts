"use server";

import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import type { SignInState } from "./types";

/** Only ever redirect inside the seller area. */
function safeSellerPath(value: FormDataEntryValue | null): string {
  const raw = typeof value === "string" ? value : "";
  if (raw === "/seller" || raw.startsWith("/seller/")) return raw;
  return "/seller";
}

/**
 * Seller sign-in with Supabase Auth email + password.
 *
 * Next.js server actions enforce the Origin/Host CSRF check itself (see the
 * local Next docs on Server Actions security); credentials are verified by
 * Supabase, and the session is written to cookies through @supabase/ssr.
 */
export async function signInAction(
  _previousState: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (email.length === 0 || password.length === 0) {
    return { error: "Enter your email and password." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      error:
        "Seller sign-in is not configured yet. Set the Supabase environment variables (see README).",
    };
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { error: "Those email and password details did not work." };
  }

  redirect(safeSellerPath(formData.get("next")));
}

/** Sign out and return to the sign-in page. Import from any seller screen. */
export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  redirect("/seller/sign-in");
}
