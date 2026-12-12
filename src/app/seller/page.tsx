import type { Metadata } from "next";

import { SellerDashboard } from "@/features/seller-dashboard/SellerDashboard";

export const metadata: Metadata = {
  title: "Seller Dashboard · DukaanLive",
  description:
    "Review and publish menu updates and manage incoming buyer orders.",
};

export default function SellerPage() {
  return <SellerDashboard />;
}
