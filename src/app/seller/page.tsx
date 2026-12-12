import type { Metadata } from "next";

import { SellerDashboard } from "@/features/seller-dashboard/SellerDashboard";

export const metadata: Metadata = {
  title: "Seller Dashboard · DukaanLive",
  description:
    "Review and publish menu updates and manage incoming buyer orders.",
};

export default function SellerPage() {
  return (
    <div className="min-h-dvh bg-[#FFF6E9] text-[#30180F] antialiased selection:bg-[#C58B45]/25 selection:text-[#30180F]">
      <SellerDashboard />
    </div>
  );
}
