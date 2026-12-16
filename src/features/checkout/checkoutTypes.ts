import type {
  CartLine,
  FulfillmentType,
  OrderReceipt,
  OrderRequest,
  PaymentMethod,
  ShopItem,
} from "@/lib/contracts";

export type CheckoutProps = {
  shopSlug: string;
  items: ShopItem[];
  cart: CartLine[];
  onBack: () => void;
  onComplete: () => void;
  isOpen?: boolean;
  onSubmitOverride?: (order: OrderRequest) => Promise<OrderReceipt>;
};

export type CartDisplayLine = {
  itemId: string;
  name: string;
  description: string;
  imageUrl?: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  stock: number;
  soldOut: boolean;
  missingFromMenu: boolean;
  exceedsStock: boolean;
};

export type CartSummary = {
  lines: CartDisplayLine[];
  normalizedCart: CartLine[];
  estimatedSubtotalPaise: number;
  totalQuantity: number;
  hasMissingItems: boolean;
  hasUnavailableItems: boolean;
  hasQuantityLimitError: boolean;
  cartBlockingReason: string | null;
};

export type CheckoutFieldErrors = {
  buyerName?: string;
  flatNumber?: string;
  pickupSlot?: string;
  buyerNote?: string;
  buyerPhone?: string;
  paymentMethod?: string;
  cart?: string;
};

export type CheckoutSubmissionError = {
  title: string;
  message: string;
  status?: number;
  code?: string;
  canRetry: boolean;
  suggestBackToMenu: boolean;
  shouldRotateKey: boolean;
};

export type CheckoutReceiptSnapshot = {
  receipt: OrderReceipt;
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod;
  estimatedSubtotalPaise: number;
  fulfillmentType?: FulfillmentType;
  pickupSlot?: string;
  buyerNote?: string;
  buyerPhone?: string;
};
