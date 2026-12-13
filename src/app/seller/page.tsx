import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SellerDashboard } from "@/features/seller-dashboard/SellerDashboard";
import { getSellerShopSlug } from "@/lib/db";
import { getSellerSession } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Seller Dashboard · DukaanLive",
  description:
    "Review and publish menu updates and manage incoming buyer orders.",
};

export const dynamic = "force-dynamic";

export default async function SellerPage() {
  const session = await getSellerSession();

  if (session.status === "unauthenticated") {
    redirect("/seller/sign-in?next=/seller");
  }

  if (session.status === "authenticated") {
    let hasShop = true;
    try {
      hasShop = (await getSellerShopSlug(session.userId)) !== null;
    } catch {
      // A database hiccup is not "no shop": keep the dashboard, which shows a
      // retryable error instead of sending the seller back to setup.
      hasShop = true;
    }
    if (!hasShop) redirect("/seller/setup");
  }

  // "unconfigured" keeps the fixture-friendly preview used for local demos.
  return (
    <div className="min-h-dvh bg-[#FFF6E9] text-[#30180F] antialiased selection:bg-[#C58B45]/25 selection:text-[#30180F]">
      <SellerDashboard />
    </div>
  );
}
