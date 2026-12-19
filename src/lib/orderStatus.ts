/**
 * Private buyer order-status link helpers.
 *
 * CLIENT-SAFE: pure functions and constants only. The capability itself is a
 * secret, so nothing here logs, formats into a message or sends it anywhere.
 */

import type { OrderStatus, OrderStatusSnapshot } from "./contracts";
import { isUuid } from "./validation";

/** Every private status page lives under this prefix. */
export const ORDER_STATUS_PATH_PREFIX = "/o/";

/**
 * A capability is a server-generated v4 UUID (122 bits of randomness) stored in
 * `orders.status_capability`. It is not the order id: no endpoint resolves an
 * order from its UUID or from a short id.
 */
export function isOrderCapability(value: unknown): value is string {
  return isUuid(value);
}

/** Site-relative link for a capability, e.g. `/o/<uuid>`. */
export function buildOrderStatusPath(capability: string): string {
  return `${ORDER_STATUS_PATH_PREFIX}${capability}`;
}

/**
 * Accepts only a site-relative `/o/<capability>` path. Used to validate the
 * checkout receipt without trusting anything the server did not build.
 */
export function parseOrderStatusPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith(ORDER_STATUS_PATH_PREFIX)) return null;
  const capability = value.slice(ORDER_STATUS_PATH_PREFIX.length);
  return isOrderCapability(capability) ? value : null;
}

/** Crawlers must never index, follow, archive or cache a private status page. */
export const ORDER_STATUS_ROBOTS = {
  index: false,
  follow: false,
  noarchive: true,
  nocache: true,
} as const;

/** The status URL itself is the secret, so it must never travel as a referrer. */
export const ORDER_STATUS_REFERRER = "no-referrer" as const;

/** Every status the order lifecycle can hold, in progression order. */
export const ORDER_STATUSES: readonly OrderStatus[] = [
  "pending",
  "confirmed",
  "ready_for_pickup",
  "completed",
  "rejected",
];

/**
 * Statuses that count as an accepted order: the shop took it, so its units and
 * money are real. `pending` is not accepted yet; `rejected` never was.
 */
export const ACCEPTED_ORDER_STATUSES: readonly OrderStatus[] = [
  "confirmed",
  "ready_for_pickup",
  "completed",
];

/**
 * Statuses the kitchen still has to prepare. `completed` is already handed
 * over and `pending` has not been accepted yet.
 */
export const PREPARING_ORDER_STATUSES: readonly OrderStatus[] = [
  "confirmed",
  "ready_for_pickup",
];

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && ORDER_STATUSES.includes(value as OrderStatus);
}

export function isAcceptedOrderStatus(status: OrderStatus): boolean {
  return ACCEPTED_ORDER_STATUSES.includes(status);
}

export function isPreparingOrderStatus(status: OrderStatus): boolean {
  return PREPARING_ORDER_STATUSES.includes(status);
}

/** The next fulfilment step, or null when the order cannot move forward. */
export function nextOrderStatus(status: OrderStatus): OrderStatus | null {
  switch (status) {
    case "pending":
      return "confirmed";
    case "confirmed":
      return "ready_for_pickup";
    case "ready_for_pickup":
      return "completed";
    case "completed":
    case "rejected":
      return null;
  }
}

function isShortText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

/**
 * Strict read of the lookup payload.
 *
 * Anything beyond the four documented keys is rejected, so a future server
 * change cannot accidentally start shipping buyer details to the status page.
 */
export function parseOrderStatusSnapshot(value: unknown): OrderStatusSnapshot | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const allowed = new Set(["status", "reference", "shopName", "createdAt"]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return null;
  }

  if (!isOrderStatus(record.status)) return null;
  if (!isShortText(record.reference, 16)) return null;
  if (!isShortText(record.shopName, 80)) return null;
  if (!isShortText(record.createdAt, 40)) return null;

  return {
    status: record.status,
    reference: record.reference,
    shopName: record.shopName,
    createdAt: record.createdAt,
  };
}

/** Human label for every seller-driven order state. */
export function orderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "Waiting for the shop";
    case "confirmed":
      return "Confirmed";
    case "ready_for_pickup":
      return "Ready for pickup";
    case "completed":
      return "Completed";
    case "rejected":
      return "Not accepted";
  }
}

/** One line telling the buyer what the current status means for them. */
export function orderStatusDetail(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "The shop has received your order and will confirm it shortly. This page updates when they do.";
    case "confirmed":
      return "The shop accepted your order and is preparing it. Keep this link to check again.";
    case "ready_for_pickup":
      return "Your order is ready. Collect it from the shop, or hand over to the delivery partner if you chose delivery.";
    case "completed":
      return "This order is complete. Thank you for ordering from the shop.";
    case "rejected":
      return "The shop could not accept this order. Contact the shop directly if you need details.";
  }
}