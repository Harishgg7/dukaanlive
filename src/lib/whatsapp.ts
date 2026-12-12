import type { OrderLine, PaymentMethod } from "@/lib/contracts";
import { formatPaise } from "@/lib/money";

export type WhatsAppBillInput = {
  phone: string;
  shopName: string;
  orderId: string;
  buyerName: string;
  flatNumber: string;
  paymentMethod: PaymentMethod;
  lines: OrderLine[];
  totalPaise: number;
};

/**
 * Builds a WhatsApp click-to-chat link with the itemised bill.
 *
 * The buyer decides whether to send it: nothing is sent automatically, and the
 * link is only returned in the private checkout response.
 */
export function buildWhatsAppUrl(input: WhatsAppBillInput): string {
  const phoneDigits = input.phone.replace(/[^0-9]/g, "");
  const paymentLabel = input.paymentMethod === "upi" ? "UPI" : "Cash on delivery";
  const items = input.lines
    .map((line) => `• ${line.quantity} × ${line.name} — ${formatPaise(line.unitPricePaise * line.quantity)}`)
    .join("\n");

  const message = [
    `Hi ${input.shopName}, here is my order ${input.orderId.slice(0, 8)}.`,
    items,
    `Total: ${formatPaise(input.totalPaise)}`,
    `Name: ${input.buyerName}`,
    `Flat: ${input.flatNumber}`,
    `Payment: ${paymentLabel}`,
  ].join("\n");

  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}
