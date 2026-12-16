import type { Metadata } from "next";
import type { ReactElement } from "react";

import { DemoWorkspace } from "@/features/demo/DemoWorkspace";

export const metadata: Metadata = {
  title: "Live Split-Screen Demo · DukaanLive",
  description:
    "Try the Seller Console and Buyer Storefront side-by-side without signing in. Test voice menu updates, UPI QR checkout, WhatsApp bills, and order confirmation.",
};

export default function DemoPage(): ReactElement {
  return <DemoWorkspace />;
}
