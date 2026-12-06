/**
 * Stripe Connect (Express) + store products + checkout orchestration.
 *
 * Route handlers import from here only. Pure validation/formatting lives in
 * ./connect-rules (importable by node tests); this file adds DB and Stripe.
 *
 * Money model: direct charges on each store's connected account. The store is
 * the seller of record, its Stripe balance absorbs refunds/chargebacks, and
 * payouts go straight to the owner's bank. The Mall stays a software platform,
 * not a money transmitter.
 */
import { getStripe } from "./stripe";
import { getSQL } from "./db";
import { generateOrderCode } from "./orders";
import {
  deriveConnectStatus,
  parsePriceToCents,
  parseQuantity,
  storeAllowsQuantity,
  validateProductName,
  validateProductDescription,
  MAX_PRODUCTS,
  type ConnectStatus,
} from "./connect-rules";

export * from "./connect-rules";

export interface OwnerStore {
  id: string;
  user_id: string;
  store_name: string;
  stripe_account_id: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  connect_details_submitted: boolean;
  email: string;
}

export interface StoreOrder {
  stripe_session_id: string;
  order_code: string | null;
  product_name: string | null;
  quantity: number;
  buyer_email: string | null;
  buyer_name: string | null;
  shipping_address: string | null;
  amount_cents: number;
  currency: string;
  created_at: string;
  shipped_at: string | null;
  source: string;
}

export interface StoreProduct {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  active: boolean;
  sort: number;
}

/* ── Runtime schema (idempotent; deploy self-creates tables) ── */

let schemaReady = false;

async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  const sql = getSQL();

  await sql`CREATE TABLE IF NOT EXISTS store_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
  )`;

  await sql`CREATE INDEX IF NOT EXISTS idx_store_products_store ON store_products(store_id)`;

  await sql`ALTER TABLE stores ADD COLUMN IF NOT EXISTS stripe_account_id TEXT`;
  await sql`ALTER TABLE stores ADD COLUMN IF NOT EXISTS charges_enabled BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE stores ADD COLUMN IF NOT EXISTS payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE`;
  await sql`ALTER TABLE stores ADD COLUMN IF NOT EXISTS connect_details_submitted BOOLEAN NOT NULL DEFAULT FALSE`;

  await sql`CREATE TABLE IF NOT EXISTS store_purchases (
    stripe_session_id TEXT PRIMARY KEY,
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id UUID,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    created_at TIMESTAMP DEFAULT NOW()
  )`;

  await sql`CREATE INDEX IF NOT EXISTS idx_store_purchases_store ON store_purchases(store_id)`;

  // Order fulfilment fields (added 2026-12-04): buyer receipt + shipping.
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS order_code TEXT`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS buyer_email TEXT`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS buyer_name TEXT`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS shipping_address TEXT`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS product_name TEXT`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMP`;
  await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'mall_checkout'`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_store_purchases_order_code ON store_purchases(order_code) WHERE order_code IS NOT NULL`;
  await sql`CREATE INDEX IF NOT EXISTS idx_store_purchases_store_created ON store_purchases(store_id, created_at DESC)`;

  schemaReady = true;
}

/* ── Reads ── */

export async function getOwnerStore(userId: string): Promise<OwnerStore | null> {
  await ensureSchema();
  const sql = getSQL();
  const rows = await sql`
    SELECT s.id, s.user_id, s.store_name, s.stripe_account_id, s.charges_enabled,
           s.payouts_enabled, s.connect_details_submitted, u.email
    FROM stores s
    JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ${userId}
    LIMIT 1
  `;
  return (rows[0] as OwnerStore) || null;
}

export async function listProducts(
  storeId: string,
  activeOnly = false
): Promise<StoreProduct[]> {
  await ensureSchema();
  const sql = getSQL();
  const rows = activeOnly
    ? await sql`
        SELECT id, store_id, name, description, price_cents, currency, active, sort
        FROM store_products
        WHERE store_id = ${storeId} AND active = TRUE
        ORDER BY sort ASC, created_at ASC
      `
    : await sql`
        SELECT id, store_id, name, description, price_cents, currency, active, sort
        FROM store_products
        WHERE store_id = ${storeId}
        ORDER BY sort ASC, created_at ASC
      `;
  return rows as StoreProduct[];
}

/* ── Connect account lifecycle ── */

async function ensureConnectedAccount(store: OwnerStore): Promise<string> {
  if (store.stripe_account_id) return store.stripe_account_id;

  const stripe = getStripe();

  // Accounts v2: the legacy `type: "express"` field is gone. Dashboard access,
  // responsibilities and configurations are explicit. Stripe collects fees and
  // losses (Managed Risk) — the store's balance is its own, our fee is $0.
  //
  // Dashboard must be `full`: this API version rejects `express` when Stripe
  // collects losses (account_controller_unsupported_configuration). Express +
  // platform-collected losses would put chargebacks on the Mall, which is not
  // the money model — the store is the seller of record.
  const account = await stripe.v2.core.accounts.create({
    contact_email: store.email,
    display_name: store.store_name,
    identity: { country: "US" },
    dashboard: "full",
    defaults: {
      responsibilities: {
        fees_collector: "stripe",
        losses_collector: "stripe",
      },
    },
    configuration: {
      merchant: { capabilities: { card_payments: { requested: true } } },
    },
    metadata: {
      mall_store_id: store.id,
      mall_user_id: store.user_id,
      store_name: store.store_name,
    },
    include: ["configuration.merchant", "requirements"],
  });

  const sql = getSQL();
  await sql`UPDATE stores SET stripe_account_id = ${account.id} WHERE id = ${store.id}`;
  store.stripe_account_id = account.id;
  await enableExtraPaymentMethods(account.id);
  return account.id;
}

/**
 * Turn on the payment methods shoppers expect beyond cards (wallets ride on
 * cards for free). Best-effort: an ineligible capability must never block a
 * store from being created. Some only surface above a cart minimum — Affirm
 * ~$50, Afterpay ~$35 — so a $10 item may still show only card/Klarna/Link.
 */
const EXTRA_CAPABILITIES = [
  "link_payments",
  "cashapp_payments",
  "klarna_payments",
  "affirm_payments",
  "afterpay_clearpay_payments",
  "ach_debit_payments",
] as const;

async function enableExtraPaymentMethods(accountId: string): Promise<void> {
  const stripe = getStripe();
  for (const cap of EXTRA_CAPABILITIES) {
    try {
      const patch = {
        configuration: { merchant: { capabilities: { [cap]: { requested: true } } } },
      } as unknown as Parameters<typeof stripe.v2.core.accounts.update>[1];
      await stripe.v2.core.accounts.update(accountId, patch);
    } catch (e) {
      // Not available for this country/entity/cart profile — skip quietly.
      console.warn(
        "Payment capability unavailable:",
        cap,
        (e as { code?: string }).code ?? (e as { message?: string }).message
      );
    }
  }
}

/**
 * Create (or reuse) the store's Express account and return a hosted onboarding
 * URL. Stripe collects the business + bank details there; we never touch them.
 */
export async function createOnboardingLink(
  userId: string,
  origin: string
): Promise<
  | { ok: true; url: string }
  | { ok: false; error: string; status: number }
> {
  const store = await getOwnerStore(userId);
  if (!store) {
    return { ok: false, error: "No store found for this account.", status: 404 };
  }

  try {
    const accountId = await ensureConnectedAccount(store);
    const stripe = getStripe();
    const link = await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          refresh_url: `${origin}/store/${userId}/payments?refresh=1`,
          return_url: `${origin}/store/${userId}/payments?connected=1`,
        },
      },
    });
    return { ok: true, url: link.url };
  } catch (e) {
    console.error("Connect onboarding link failed:", e);
    const code = (e as { code?: string }).code;
    const hint =
      code === "forbidden" || (e as { statusCode?: number }).statusCode === 403
        ? "Stripe is rejecting the platform key — it needs Accounts v2 write permission."
        : "Couldn't start payment setup. If this keeps happening, the platform may need Stripe Connect enabled.";
    return { ok: false, error: hint, status: 502 };
  }
}

/** Store contact + display name for receipts and owner notifications. */
export async function getStoreContact(
  storeId: string
): Promise<{ email: string | null; name: string }> {
  const sql = getSQL();
  const rows = await sql`
    SELECT s.store_name, u.email
    FROM stores s LEFT JOIN users u ON u.id = s.user_id
    WHERE s.id = ${storeId}
    LIMIT 1
  `;
  const row = rows[0] as { store_name?: string; email?: string | null } | undefined;
  return { email: row?.email ?? null, name: row?.store_name ?? "A store on the Mall" };
}

/** Pull fresh flags from Stripe and persist them on the store row. */
export async function refreshConnectStatus(store: OwnerStore): Promise<ConnectStatus> {
  if (!store.stripe_account_id) {
    return deriveConnectStatus({ hasAccount: false });
  }

  const stripe = getStripe();
  const account = await stripe.v2.core.accounts.retrieve(store.stripe_account_id, {
    include: ["configuration.merchant", "requirements"],
  });

  // v2 account object: capabilities carry status, not booleans.
  const caps = account.configuration?.merchant?.capabilities;
  const charges = caps?.card_payments?.status === "active";
  const payouts = caps?.stripe_balance?.payouts?.status === "active";
  const deadline = account.requirements?.summary?.minimum_deadline?.status;
  const details = deadline === undefined || deadline === "eventually_due";

  const sql = getSQL();
  await sql`
    UPDATE stores
    SET charges_enabled = ${charges},
        payouts_enabled = ${payouts},
        connect_details_submitted = ${details}
    WHERE id = ${store.id}
  `;

  return deriveConnectStatus({
    hasAccount: true,
    chargesEnabled: charges,
    payoutsEnabled: payouts,
    detailsSubmitted: details,
  });
}

export interface PaymentsView {
  store: OwnerStore;
  status: ConnectStatus;
  products: StoreProduct[];
}

/**
 * Everything the owner's Payments page needs. Pass refresh=true after returning
 * from Stripe onboarding so the flags reflect reality immediately.
 */
export async function getPaymentsView(
  userId: string,
  refresh = false
): Promise<PaymentsView | null> {
  const store = await getOwnerStore(userId);
  if (!store) return null;

  let status = deriveConnectStatus({
    hasAccount: !!store.stripe_account_id,
    chargesEnabled: store.charges_enabled,
    payoutsEnabled: store.payouts_enabled,
    detailsSubmitted: store.connect_details_submitted,
  });

  if (refresh && store.stripe_account_id) {
    try {
      status = await refreshConnectStatus(store);
    } catch (e) {
      console.error("Connect status refresh failed:", e);
      // keep the stored status
    }
  }

  const products = await listProducts(store.id);
  return { store, status, products };
}

/* ── Product management ── */

export async function createProduct(
  userId: string,
  storeId: string,
  input: { name: unknown; description: unknown; price: unknown }
): Promise<
  | { ok: true; id: string }
  | { ok: false; error: string; status: number }
> {
  const store = await getOwnerStore(userId);
  if (!store || store.id !== storeId) {
    return { ok: false, error: "Store not found.", status: 404 };
  }

  const name = validateProductName(input.name);
  if (!name.ok) return { ok: false, error: name.error, status: 400 };

  const description = validateProductDescription(input.description);
  if (!description.ok) {
    return { ok: false, error: description.error, status: 400 };
  }

  const price = parsePriceToCents(input.price);
  if (!price.ok) return { ok: false, error: price.error, status: 400 };

  await ensureSchema();
  const sql = getSQL();

  const counts = await sql`SELECT COUNT(*)::int AS n FROM store_products WHERE store_id = ${store.id}`;
  const count = (counts[0]?.n as number) || 0;
  if (count >= MAX_PRODUCTS) {
    return {
      ok: false,
      error: `You can add up to ${MAX_PRODUCTS} products.`,
      status: 400,
    };
  }

  const rows = await sql`
    INSERT INTO store_products (store_id, name, description, price_cents, sort)
    VALUES (${store.id}, ${name.value}, ${description.value}, ${price.cents}, ${count})
    RETURNING id
  `;

  return { ok: true, id: rows[0].id as string };
}

export async function deleteProduct(
  userId: string,
  storeId: string,
  productId: string
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const store = await getOwnerStore(userId);
  if (!store || store.id !== storeId) {
    return { ok: false, error: "Store not found.", status: 404 };
  }
  await ensureSchema();
  const sql = getSQL();
  await sql`DELETE FROM store_products WHERE id = ${productId} AND store_id = ${store.id}`;
  return { ok: true };
}

/* ── Checkout (public buyer path) ── */

export interface CheckoutResult {
  ok: boolean;
  url?: string;
  sessionId?: string;
  error?: string;
  status?: number;
}

/**
 * Create a Stripe Checkout Session ON the store's connected account (direct
 * charge). Only allowed when the store has finished onboarding (charges_enabled).
 */
export async function createStoreCheckout(params: {
  storeId: string;
  productId: string;
  origin: string;
  quantity?: unknown;
}): Promise<CheckoutResult> {
  await ensureSchema();
  const sql = getSQL();

  const parsedQuantity = parseQuantity(params.quantity);
  if (!parsedQuantity.ok) {
    return { ok: false, error: parsedQuantity.error, status: 400 };
  }
  const quantity = parsedQuantity.quantity;

  const rows = await sql`
    SELECT s.id, s.user_id, s.store_name, s.stripe_account_id, s.charges_enabled,
           p.id AS product_id, p.name, p.description, p.price_cents, p.currency, p.active
    FROM stores s
    JOIN store_products p ON p.store_id = s.id
    WHERE s.id = ${params.storeId} AND p.id = ${params.productId}
    LIMIT 1
  `;

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Product not found.", status: 404 };
  }
  if (!row.active) {
    return { ok: false, error: "That product isn't available.", status: 400 };
  }
  if (!row.stripe_account_id || !row.charges_enabled) {
    return {
      ok: false,
      error: "This store isn't taking payments yet.",
      status: 400,
    };
  }
  if (quantity > 1 && !storeAllowsQuantity(row.store_name)) {
    return {
      ok: false,
      error: "Quantity isn't available for this store.",
      status: 400,
    };
  }

  try {
    const stripe = getStripe();
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency: (row.currency as string) || "usd",
              unit_amount: row.price_cents as number,
              product_data: {
                name: row.name as string,
                ...(row.description
                  ? { description: row.description as string }
                  : {}),
              },
            },
            quantity,
          },
        ],
        success_url: `${params.origin}/store/${row.user_id}?paid=1`,
        cancel_url: `${params.origin}/store/${row.user_id}?canceled=1`,
        // Physical goods: the seller needs an address to print a label.
        shipping_address_collection: { allowed_countries: ["US", "CA"] },
        metadata: {
          kind: "store_purchase",
          store_id: params.storeId,
          product_id: params.productId,
          product_name: String(row.name),
          quantity: String(quantity),
        },
      },
      { stripeAccount: row.stripe_account_id as string }
    );

    return { ok: true, url: session.url ?? undefined, sessionId: session.id };
  } catch (e) {
    console.error("Store checkout creation failed:", e);
    return {
      ok: false,
      error: "Couldn't start checkout. Try again in a moment.",
      status: 502,
    };
  }
}

/* ── Fulfilment (Orders tab) ── */

const ORDER_COLUMNS = `
  stripe_session_id, order_code, product_name, quantity, buyer_email, buyer_name,
  shipping_address, amount_cents, currency, created_at, shipped_at, source
`;

/** Owner's orders, newest first. `filter` defaults to everything. */
export async function listStoreOrders(
  storeId: string,
  filter: "to_ship" | "shipped" | "all" = "all",
  limit = 200
): Promise<StoreOrder[]> {
  await ensureSchema();
  const sql = getSQL();
  const cap = Math.min(Math.max(1, limit), 500);

  const rows =
    filter === "to_ship"
      ? await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId} AND shipped_at IS NULL
          ORDER BY created_at DESC NULLS LAST
          LIMIT ${cap}
        `
      : filter === "shipped"
      ? await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId} AND shipped_at IS NOT NULL
          ORDER BY shipped_at DESC NULLS LAST
          LIMIT ${cap}
        `
      : await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId}
          ORDER BY created_at DESC NULLS LAST
          LIMIT ${cap}
        `;

  return rows as StoreOrder[];
}

/** Exact lookup for the print view (packing slips selected by code). */
export async function getStoreOrdersByCodes(
  storeId: string,
  codes: string[]
): Promise<StoreOrder[]> {
  await ensureSchema();
  if (!codes.length) return [];
  const sql = getSQL();
  const rows = await sql`
    SELECT ${sql.unsafe(ORDER_COLUMNS)}
    FROM store_purchases
    WHERE store_id = ${storeId} AND order_code = ANY(${codes}::text[])
    ORDER BY created_at DESC NULLS LAST
  `;
  return rows as StoreOrder[];
}

/**
 * Books: every order whose ET-day falls inside the period. `created_at` is a
 * naive UTC timestamp, so compare against the ISO instant converted back to
 * naive UTC — `timestamptz AT TIME ZONE 'UTC'` does exactly that.
 */
export async function listStoreOrdersForPeriod(
  storeId: string,
  fromIso: string | null,
  toIso: string | null,
  limit = 20000
): Promise<StoreOrder[]> {
  await ensureSchema();
  const sql = getSQL();
  const cap = Math.min(Math.max(1, limit), 50000);

  const rows =
    fromIso && toIso
      ? await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId}
            AND created_at >= (${fromIso}::timestamptz AT TIME ZONE 'UTC')
            AND created_at <  (${toIso}::timestamptz AT TIME ZONE 'UTC')
          ORDER BY created_at DESC NULLS LAST
          LIMIT ${cap}
        `
      : fromIso
      ? await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId}
            AND created_at >= (${fromIso}::timestamptz AT TIME ZONE 'UTC')
          ORDER BY created_at DESC NULLS LAST
          LIMIT ${cap}
        `
      : toIso
      ? await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId}
            AND created_at < (${toIso}::timestamptz AT TIME ZONE 'UTC')
          ORDER BY created_at DESC NULLS LAST
          LIMIT ${cap}
        `
      : await sql`
          SELECT ${sql.unsafe(ORDER_COLUMNS)}
          FROM store_purchases
          WHERE store_id = ${storeId}
          ORDER BY created_at DESC NULLS LAST
          LIMIT ${cap}
        `;

  return rows as StoreOrder[];
}

/** Mark shipped (or undo). Returns the new shipped_at, or null if not found. */
export async function setOrderShipped(
  storeId: string,
  orderCode: string,
  shipped: boolean
): Promise<{ ok: true; shippedAt: string | null } | { ok: false }> {
  await ensureSchema();
  const sql = getSQL();
  const rows = shipped
    ? await sql`
        UPDATE store_purchases SET shipped_at = NOW()
        WHERE store_id = ${storeId} AND order_code = ${orderCode}
        RETURNING shipped_at
      `
    : await sql`
        UPDATE store_purchases SET shipped_at = NULL
        WHERE store_id = ${storeId} AND order_code = ${orderCode}
        RETURNING shipped_at
      `;
  if (!rows.length) return { ok: false };
  return { ok: true, shippedAt: (rows[0].shipped_at as string) ?? null };
}

/** Store that owns a connected account — used to attribute untagged sessions. */
export async function getStoreByStripeAccountId(
  accountId: string
): Promise<{ id: string; store_name: string; user_id: string } | null> {
  await ensureSchema();
  const sql = getSQL();
  const rows = await sql`
    SELECT id, store_name, user_id FROM stores WHERE stripe_account_id = ${accountId} LIMIT 1
  `;
  return (rows[0] as { id: string; store_name: string; user_id: string }) || null;
}

/**
 * Product names for a session we did not create (the store's own Payment
 * Links). Best-effort: a failed lookup must never block recording the sale.
 */
export async function describeCheckoutSessionItems(
  sessionId: string,
  accountId: string
): Promise<string | null> {
  try {
    const stripe = getStripe();
    const items = await stripe.checkout.sessions.listLineItems(
      sessionId,
      { limit: 20 },
      { stripeAccount: accountId }
    );
    const names = items.data.map((item) => {
      const name = item.description || "Item";
      return item.quantity && item.quantity > 1 ? `${name} × ${item.quantity}` : name;
    });
    if (!names.length) return null;
    return names.length === 1 ? names[0] : `${names[0]} + ${names.length - 1} more`;
  } catch (e) {
    console.error("Couldn't read line items for external session:", e);
    return null;
  }
}

/** Idempotent purchase record + buyer-facing order code — the seed for "Manage Books". */
export async function recordStorePurchase(p: {
  sessionId: string;
  storeId: string;
  productId: string | null;
  amountCents: number;
  currency: string;
  buyerEmail?: string | null;
  buyerName?: string | null;
  shippingAddress?: string | null;
  productName?: string | null;
  quantity?: number;
  source?: "mall_checkout" | "external_link";
}): Promise<{ inserted: boolean; orderCode: string | null }> {
  await ensureSchema();
  const sql = getSQL();

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateOrderCode();
    try {
      const rows = await sql`
        INSERT INTO store_purchases (
          stripe_session_id, store_id, product_id, amount_cents, currency,
          order_code, buyer_email, buyer_name, shipping_address, product_name,
          quantity, source
        )
        VALUES (
          ${p.sessionId}, ${p.storeId}, ${p.productId}, ${p.amountCents}, ${p.currency},
          ${code}, ${p.buyerEmail ?? null}, ${p.buyerName ?? null},
          ${p.shippingAddress ?? null}, ${p.productName ?? null},
          ${p.quantity ?? 1}, ${p.source ?? "mall_checkout"}
        )
        ON CONFLICT (stripe_session_id) DO NOTHING
        RETURNING order_code
      `;
      if (rows.length) {
        return { inserted: true, orderCode: rows[0].order_code as string };
      }
      // Session already recorded — return its code (idempotent webhook retries).
      const existing = await sql`
        SELECT order_code FROM store_purchases WHERE stripe_session_id = ${p.sessionId} LIMIT 1
      `;
      return {
        inserted: false,
        orderCode: (existing[0]?.order_code as string) ?? null,
      };
    } catch (e) {
      // Unique order_code collision — regenerate and retry.
      if ((e as { code?: string }).code === "23505") continue;
      throw e;
    }
  }
  return { inserted: false, orderCode: null };
}
