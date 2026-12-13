import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SellerSetupForm } from "@/features/seller-onboarding/SellerSetupForm";
import { getSellerShopSlug } from "@/lib/db";
import { getSellerSession } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Set up your shop · DukaanLive",
  description:
    "Name your shop, choose its public link and add the WhatsApp number orders are sent to.",
};

export const dynamic = "force-dynamic";

export default async function SellerSetupPage() {
  const session = await getSellerSession();

  if (session.status === "unconfigured") {
    redirect("/seller/sign-in");
  }

  if (session.status === "unauthenticated") {
    redirect("/seller/sign-in?next=/seller/setup");
  }

  let existingSlug: string | null = null;
  try {
    existingSlug = await getSellerShopSlug(session.userId);
  } catch {
    // Let the form report a save failure honestly rather than blocking setup.
    existingSlug = null;
  }

  // One shop per seller: an account that already has one belongs on the
  // dashboard, and a repeat submit from this page is harmless.
  if (existingSlug) {
    redirect("/seller");
  }

  return <SellerSetupForm />;
}
