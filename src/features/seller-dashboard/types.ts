import type {
  CatalogUpdateInput,
  DietaryTag,
  MenuProposal,
  OrderStatus,
  SellerOrder,
  ShopMenu,
} from "@/lib/contracts";

export type DashboardTab =
  | "menu"
  | "orders"
  | "insights"
  | "customers"
  | "supply";

export type DashboardMode =
  | "loading"
  | "live"
  | "fixture"
  | "unauthenticated"
  | "no_shop"
  | "error";

export type MenuItemDraft = {
  priceInput: string;
  costPriceInput: string;
  stockInput: string;
  soldOut: boolean;
  nameInput: string;
  descriptionInput: string;
  categoryInput: string;
  dietary: DietaryTag;
  imageUrlInput: string;
  archived: boolean;
  /** True when the current field values came from an AI/voice proposal. */
  hasProposalPrice: boolean;
  hasProposalStock: boolean;
  hasProposalSoldOut: boolean;
};

export type MenuDraftMap = Record<string, MenuItemDraft>;

export type ItemFieldErrors = {
  price?: string;
  costPrice?: string;
  stock?: string;
  name?: string;
  description?: string;
  category?: string;
  imageUrl?: string;
};

export type ChangedItemSummary = {
  itemId: string;
  itemName: string;
  details: string[];
};

export type DraftEvaluation = {
  proposal: MenuProposal | null;
  catalogUpdate: CatalogUpdateInput | null;
  hasMetadataChanges: boolean;
  orderChanged: boolean;
  fieldErrors: Record<string, ItemFieldErrors>;
  hasErrors: boolean;
  changedItems: ChangedItemSummary[];
  tooManyChanges: boolean;
};

export type ConflictAlert = {
  title: string;
  message: string;
  source: "menu" | "order";
  orderId?: string;
};

export type OrderFilter = "all" | OrderStatus;

export type SellerApiResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "unauthenticated" }
  | { kind: "no_shop" }
  | { kind: "fixture_fallback"; reason: string }
  | { kind: "conflict"; code: string; message: string }
  | { kind: "error"; status: number; code: string; message: string };

export type SellerDashboardState = {
  mode: DashboardMode;
  shop: { menu: ShopMenu; orders: SellerOrder[] } | null;
};
