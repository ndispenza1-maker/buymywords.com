/**
 * Pure order/fulfilment helpers. No `@/` imports, no DB, no Stripe —
 * importable by plain node tests (scripts/test-orders.mts).
 */

/** Same alphabet as the generator: no I/O/0/1. Uppercase only. */
export const ORDER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ORDER_CODE_LENGTH = 6;
const ORDER_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

export type ShipFilter = "to_ship" | "shipped" | "all";

/** Trim + uppercase; null when the value is not a well-formed order code. */
export function normalizeOrderCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return ORDER_CODE_RE.test(code) ? code : null;
}

export function isValidOrderCode(value: unknown): value is string {
  return normalizeOrderCode(value) !== null;
}

/**
 * Parse a comma/space separated `codes` query param for the print view.
 * Invalid codes and duplicates are dropped; order is preserved; capped.
 */
export function parseOrderCodes(input: string | null | undefined, max = 100): string[] {
  if (!input || max <= 0) return [];
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const raw of input.split(/[\s,]+/)) {
    const code = normalizeOrderCode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
    if (codes.length >= max) break;
  }
  return codes;
}

export function isShipFilter(value: unknown): value is ShipFilter {
  return value === "to_ship" || value === "shipped" || value === "all";
}

export function parseShipFilter(value: unknown): ShipFilter {
  return isShipFilter(value) ? value : "all";
}

export interface OrderSummaryInput {
  amount_cents: number;
  shipped_at?: string | Date | null;
}

export function isShipped(order: OrderSummaryInput): boolean {
  return order.shipped_at != null && order.shipped_at !== "";
}

export function matchesShipFilter(order: OrderSummaryInput, filter: ShipFilter): boolean {
  if (filter === "all") return true;
  return filter === "shipped" ? isShipped(order) : !isShipped(order);
}

export function summarizeOrders(orders: OrderSummaryInput[]): {
  count: number;
  toShip: number;
  shipped: number;
  revenueCents: number;
  toShipCents: number;
} {
  let toShip = 0;
  let shipped = 0;
  let revenueCents = 0;
  let toShipCents = 0;
  for (const order of orders) {
    revenueCents += order.amount_cents || 0;
    if (isShipped(order)) {
      shipped++;
    } else {
      toShip++;
      toShipCents += order.amount_cents || 0;
    }
  }
  return { count: orders.length, toShip, shipped, revenueCents, toShipCents };
}

/** Newest first; rows without a timestamp sink to the bottom. */
export function sortOrdersNewestFirst<T extends { created_at?: string | Date | null }>(
  orders: T[]
): T[] {
  const time = (v: string | Date | null | undefined) => {
    if (!v) return -Infinity;
    const t = v instanceof Date ? v.getTime() : Date.parse(v);
    return Number.isNaN(t) ? -Infinity : t;
  };
  return [...orders].sort((a, b) => time(b.created_at) - time(a.created_at));
}
