import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "DukaanLive",
  description:
    "Voice-first storefronts and a seller console for neighbourhood tiffin shops.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
