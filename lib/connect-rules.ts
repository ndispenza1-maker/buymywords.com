/**
 * Pure rules for the store payments layer (Stripe Connect + products).
 *
 * No `@/` imports and nothing from `next/headers` — this file must import
 * cleanly under `node --experimental-strip-types` for the node tests.
 * Parsers, validation, money formatting and status derivation live here.
 */

export const MAX_PRICE_CENTS = 5_000_000; // $50,000.00
export const MAX_PRODUCTS = 50;

/** Per-item cap on the buy button's quantity stepper. */
export const MAX_STORE_QUANTITY = 20;

/**
 * Stores that show a quantity stepper on the buy shelf (lowercase names).
 * Rollout is deliberate: only Spinnlitz for now.
 */
export const QUANTITY_STORE_NAMES = ["spinnlitz"];

export function storeAllowsQuantity(storeName: unknown): boolean {
  if (typeof storeName !== "string") return false;
  return QUANTITY_STORE_NAMES.includes(storeName.trim().toLowerCase());
}

export type QuantityResult =
  | { ok: true; quantity: number }
  | { ok: false; error: string };

/**
 * Parses the buyer's requested quantity. Missing/blank means 1 (the old
 * behaviour). Whole numbers only, 1..MAX_STORE_QUANTITY.
 */
export function parseQuantity(input: unknown): QuantityResult {
  if (input === null || input === undefined || input === "") {
    return { ok: true, quantity: 1 };
  }

  let quantity: number;
  if (typeof input === "number") {
    quantity = input;
  } else if (typeof input === "string" && /^\d+$/.test(input.trim())) {
    quantity = Number(input.trim());
  } else {
    return { ok: false, error: "Quantity must be a whole number." };
  }

  if (!Number.isInteger(quantity) || quantity < 1) {
    return { ok: false, error: "Quantity must be at least 1." };
  }
  if (quantity > MAX_STORE_QUANTITY) {
    return {
      ok: false,
      error: `Quantity must be ${MAX_STORE_QUANTITY} or less.`,
    };
  }

  return { ok: true, quantity };
}

export type PriceResult =
  | { ok: true; cents: number }
  | { ok: false; error: string };

/**
 * Accepts dollars as a number (19.99) or a string ("$19.99", "19.99", "1,299.50")
 * and returns integer cents. Rejects zero, negatives, non-numeric input and
 * prices above MAX_PRICE_CENTS. More than two decimal places is rejected for
 * strings; numbers are rounded to the nearest cent.
 */
export function parsePriceToCents(input: unknown): PriceResult {
  if (input === null || input === undefined) {
    return { ok: false, error: "Enter a price." };
  }

  let amount: number;

  if (typeof input === "number") {
    amount = input;
  } else if (typeof input === "string") {
    const cleaned = input.trim().replace(/^\$/, "").replace(/,/g, "");
    if (!cleaned) return { ok: false, error: "Enter a price." };
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      return { ok: false, error: "Use a price like 19.99." };
    }
    amount = Number(cleaned);
  } else {
    return { ok: false, error: "Enter a price." };
  }

  if (!Number.isFinite(amount)) {
    return { ok: false, error: "Enter a price." };
  }

  const cents = Math.round(amount * 100);

  if (cents <= 0) {
    return { ok: false, error: "Price must be more than $0." };
  }
  if (cents > MAX_PRICE_CENTS) {
    return {
      ok: false,
      error: `Price must be $${(MAX_PRICE_CENTS / 100).toLocaleString("en-US")} or less.`,
    };
  }

  return { ok: true, cents };
}

/** Integer cents → "$19.99". Safe for non-finite input. */
export function formatCents(cents: number): string {
  if (!Number.isFinite(cents)) return "$0.00";
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

export type TextResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function validateProductName(input: unknown): TextResult {
  if (typeof input !== "string") {
    return { ok: false, error: "Give your product a name." };
  }
  const value = input.trim();
  if (!value) return { ok: false, error: "Give your product a name." };
  if (value.length > 80) {
    return { ok: false, error: "Keep the name under 80 characters." };
  }
  return { ok: true, value };
}

export type DescriptionResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

export function validateProductDescription(input: unknown): DescriptionResult {
  if (input === undefined || input === null || input === "") {
    return { ok: true, value: null };
  }
  if (typeof input !== "string") {
    return { ok: false, error: "Description must be text." };
  }
  const value = input.trim();
  if (value.length > 500) {
    return { ok: false, error: "Keep the description under 500 characters." };
  }
  return { ok: true, value: value || null };
}

export interface ConnectStatusInput {
  hasAccount: boolean;
  detailsSubmitted?: boolean;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
}

export type ConnectState = "none" | "pending" | "restricted" | "active";

export interface ConnectStatus {
  state: ConnectState;
  canSell: boolean;
  label: string;
  detail: string;
}

/**
 * Turns raw Stripe account flags into the one status the UI shows.
 * - no account                        → none
 * - charges + payouts enabled         → active (can sell)
 * - details submitted but restricted  → restricted (Stripe needs more info)
 * - otherwise                         → pending (setup incomplete)
 */
export function deriveConnectStatus(input: ConnectStatusInput): ConnectStatus {
  if (!input.hasAccount) {
    return {
      state: "none",
      canSell: false,
      label: "Not connected",
      detail: "Connect a bank account to start accepting payments.",
    };
  }

  if (input.chargesEnabled && input.payoutsEnabled) {
    return {
      state: "active",
      canSell: true,
      label: "Live — taking payments",
      detail: "Payments land in your account and payouts go straight to your bank.",
    };
  }

  if (input.detailsSubmitted) {
    return {
      state: "restricted",
      canSell: false,
      label: "Almost there",
      detail: "Stripe needs a little more information before you can get paid.",
    };
  }

  return {
    state: "pending",
    canSell: false,
    label: "Setup incomplete",
    detail: "Finish connecting your bank to start accepting payments.",
  };
}
