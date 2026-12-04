/**
 * Connect doctor — one-command diagnosis for a store's payment rails.
 *
 *   npm run connect:doctor -- <store-id | user-id | owner-email>
 *   npm run connect:doctor                    # every store, summary
 *
 * Prints: store row → connected account flags → exactly what Stripe still
 * wants (requirements.currently_due) → products → recent purchases →
 * webhook endpoint health. Read-only; never prints secrets.
 */
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal(): Record<string, string> {
  const env: Record<string, string> = {};
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = { ...loadEnvLocal(), ...process.env } as Record<string, string>;
const { neon } = await import("@neondatabase/serverless");
const Stripe = (await import("stripe")).default;

if (!env.DATABASE_URL || !env.STRIPE_SECRET_KEY) {
  console.error("Missing DATABASE_URL or STRIPE_SECRET_KEY (.env.local).");
  process.exit(1);
}

const sql = neon(env.DATABASE_URL);
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const target = process.argv[2];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const stores = await sql`
  SELECT s.id, s.store_name, s.user_id, s.stripe_account_id, s.charges_enabled,
         s.payouts_enabled, s.connect_details_submitted, s.assistant_enabled,
         u.email
  FROM stores s LEFT JOIN users u ON u.id = s.user_id
  ${target
    ? UUID_RE.test(target)
      ? sql`WHERE s.id = ${target} OR s.user_id = ${target}`
      : sql`WHERE u.email = ${target}`
    : sql``}
  ORDER BY s.created_at ASC
`;

if (!stores.length) {
  console.log("No store matched:", target ?? "(none)");
  process.exit(0);
}

for (const s of stores) {
  console.log("\n═══", s.store_name, "│ store", s.id);
  console.log("owner:", s.email, "│ user", s.user_id, "│ assistant:", s.assistant_enabled);
  console.log(
    "db flags: charges", s.charges_enabled,
    "│ payouts", s.payouts_enabled,
    "│ details_submitted", s.connect_details_submitted,
    "│ account", s.stripe_account_id ?? "—"
  );

  if (s.stripe_account_id) {
    try {
      const a = await stripe.accounts.retrieve(s.stripe_account_id);
      console.log(
        "stripe:   charges", a.charges_enabled,
        "│ payouts", a.payouts_enabled,
        "│ details_submitted", a.details_submitted,
        "│ disabled_reason", a.requirements?.disabled_reason ?? "none"
      );
      const caps = Object.entries(a.capabilities ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join(" ");
      if (caps) console.log("caps:    ", caps);
      const due = a.requirements?.currently_due ?? [];
      const past = a.requirements?.past_due ?? [];
      const pending = a.requirements?.pending_verification ?? [];
      if (due.length) console.log("NEEDS NOW:", due.join(", "));
      if (past.length) console.log("PAST DUE: ", past.join(", "));
      if (pending.length) console.log("pending verification:", pending.join(", "));
      const mismatch =
        s.charges_enabled !== a.charges_enabled ||
        s.payouts_enabled !== a.payouts_enabled ||
        s.connect_details_submitted !== a.details_submitted;
      if (mismatch) {
        await sql`UPDATE stores SET charges_enabled=${!!a.charges_enabled},
          payouts_enabled=${!!a.payouts_enabled},
          connect_details_submitted=${!!a.details_submitted}
          WHERE id=${s.id}`;
        console.log(">> db flags were stale — synced to Stripe truth");
      }
    } catch (e: any) {
      console.log("stripe retrieve FAILED:", e?.statusCode ?? "", e?.message ?? e);
    }
  } else {
    console.log("stripe:   no connected account yet (onboarding never started)");
  }

  const products = await sql`
    SELECT name, price_cents, active, currency FROM store_products
    WHERE store_id = ${s.id} ORDER BY sort ASC, created_at ASC`;
  console.log("products:", products.length
    ? products.map((p: any) => `${p.name} ${(p.price_cents / 100).toFixed(2)} ${p.currency}${p.active ? "" : " (inactive)"}`).join(" · ")
    : "none");

  const purchases = await sql`
    SELECT stripe_session_id, amount_cents, currency, created_at FROM store_purchases
    WHERE store_id = ${s.id} ORDER BY created_at DESC LIMIT 5`;
  const totals = await sql`
    SELECT count(*)::int AS n, COALESCE(sum(amount_cents),0)::int AS cents
    FROM store_purchases WHERE store_id = ${s.id}`;
  console.log(
    "purchases:", totals[0].n, "│ gross", (totals[0].cents / 100).toFixed(2),
    purchases.length ? "│ latest " + purchases.map((p: any) => `${(p.amount_cents / 100).toFixed(2)} ${new Date(p.created_at).toISOString().slice(0, 16)}`).join(", ") : ""
  );

  const verdict = !s.stripe_account_id
    ? "NOT CONNECTED — click Get Paid → Connect your bank"
    : !s.charges_enabled
      ? "ONBOARDING INCOMPLETE — finish the Stripe form"
      : products.length === 0
        ? "CAN CHARGE but no products — add one on the Payments page"
        : "LIVE — shop should render for visitors";
  console.log("verdict: ", verdict);
}

const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
console.log("\nwebhook endpoints:");
for (const h of hooks.data) {
  const scope = (h as any).application ? "connected accounts" : "platform";
  console.log(` - ${scope.padEnd(17)} ${h.status.padEnd(8)} ${h.url}  [${h.enabled_events.join(",")}]`);
}
