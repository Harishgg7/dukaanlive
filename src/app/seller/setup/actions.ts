"use server";

import { redirect } from "next/navigation";

import { createShopForOwner } from "@/lib/db";
import { getSellerSession } from "@/lib/supabase/server";
import { parseShopSetupInput } from "@/lib/validation";

import type { SetupState } from "./types";

/**
 * Creates the signed-in seller's shop.
 *
 * The owner id comes only from the verified Supabase session; no form field can
 * set it. The service-only `create_shop` RPC takes a per-seller lock and reports
 * a taken shop link instead of throwing, so a double submit or a repeated retry
 * ends at the dashboard rather than creating a second shop.
 */
export async function createShopAction(
  _previousState: SetupState,
  formData: FormData,
): Promise<SetupState> {
  const session = await getSellerSession();

  if (session.status === "unconfigured") {
    return {
      status: "error",
      message:
        "Seller setup is not configured yet. Set the Supabase environment variables (see README).",
    };
  }

  if (session.status === "unauthenticated") {
    redirect("/seller/sign-in?next=/seller/setup");
  }

  const parsed = parseShopSetupInput({
    name: formData.get("name"),
    slug: formData.get("slug"),
    phone: formData.get("phone"),
  });

  if (!parsed.ok) {
    switch (parsed.error) {
      case "name_invalid":
        return {
          status: "error",
          message: "Give your shop a name of up to 80 characters.",
          fieldErrors: { name: "Enter your business name." },
        };
      case "slug_invalid":
        return {
          status: "error",
          message: "Choose a shop link using lowercase letters, numbers and dashes.",
          fieldErrors: { slug: "Use 1–40 lowercase letters, numbers or dashes." },
        };
      case "phone_invalid":
        return {
          status: "error",
          message:
            "Enter your WhatsApp number with the country code, for example +919876543210.",
          fieldErrors: { phone: "Use the full number including the country code." },
        };
      default:
        return { status: "error", message: "Check the form and try again." };
    }
  }

  let outcome: Awaited<ReturnType<typeof createShopForOwner>>;
  try {
    outcome = await createShopForOwner({
      ownerUserId: session.userId,
      ...parsed.value,
    });
  } catch {
    return {
      status: "error",
      message: "We could not save your shop just now. Please try again in a moment.",
    };
  }

  if (outcome.status === "slug_taken") {
    return {
      status: "error",
      message: "That shop link is already taken. Try a slightly different one.",
      fieldErrors: { slug: "This link is already taken." },
    };
  }

  if (outcome.status === "invalid") {
    return {
      status: "error",
      message: "Those shop details were not accepted. Check the values and try again.",
    };
  }

  // "created" and "existing" both end at the dashboard: a repeat submit from an
  // account that already has a shop is a safe no-op.
  redirect("/seller");
}
