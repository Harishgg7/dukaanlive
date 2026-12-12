import type { ReactElement } from "react";

import { Storefront } from "@/features/storefront/Storefront";

export default async function StorefrontPage({
  params,
}: {
  params: Promise<{ shopSlug: string }>;
}): Promise<ReactElement> {
  const { shopSlug } = await params;

  return <Storefront key={shopSlug} shopSlug={shopSlug} />;
}
