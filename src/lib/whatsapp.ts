import type { FulfillmentType, OrderLine, PaymentMethod } from "@/lib/contracts";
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
  fulfillmentType?: FulfillmentType;
  pickupSlot?: string;
  buyerNote?: string;
  buyerPhone?: string;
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
    .map(
      (line) =>
        `• ${line.quantity} × ${line.name} — ${formatPaise(line.unitPricePaise * line.quantity)}`,
    )
    .join("\n");

  const lines: string[] = [
    `Hi ${input.shopName}, here is my order ${input.orderId.slice(0, 8)}.`,
    items,
    `Total: ${formatPaise(input.totalPaise)}`,
    `Name: ${input.buyerName}`,
  ];

  if (input.fulfillmentType === "pickup") {
    const slot = input.pickupSlot?.trim();
    lines.push(slot ? `Pickup: ${slot}` : "Pickup: Self-pickup");
    if (
      input.flatNumber.trim().length > 0 &&
      input.flatNumber.trim().toLowerCase() !== "pickup"
    ) {
      lines.push(`Flat: ${input.flatNumber}`);
    }
  } else {
    lines.push(`Flat: ${input.flatNumber}`);
    const slot = input.pickupSlot?.trim();
    if (slot) lines.push(`Delivery slot: ${slot}`);
  }

  lines.push(`Payment: ${paymentLabel}`);

  const buyerPhone = input.buyerPhone?.trim();
  if (buyerPhone) lines.push(`Phone: ${buyerPhone}`);

  const buyerNote = input.buyerNote?.trim();
  if (buyerNote) lines.push(`Note: ${buyerNote}`);

  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(lines.join("\n"))}`;
}
