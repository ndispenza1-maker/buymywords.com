/**
 * Node tests for lib/connect-rules.ts.
 * Run: node --experimental-strip-types scripts/test-connect.mts
 *
 * Relative import with explicit .ts extension — `@/` aliases do not resolve
 * under plain node.
 */
import {
  parsePriceToCents,
  formatCents,
  validateProductName,
  validateProductDescription,
  deriveConnectStatus,
  MAX_PRICE_CENTS,
  MAX_PRODUCTS,
  MAX_STORE_QUANTITY,
  parseQuantity,
  storeAllowsQuantity,
} from "../lib/connect-rules.ts";

let pass = 0;
let fail = 0;

function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass++;
  } else {
    fail++;
    console.error(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`);
  }
}

function ok(label: string, cond: boolean) {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.error(`FAIL ${label}`);
  }
}

/* ── parsePriceToCents: happy paths ── */
eq("number 19.99", parsePriceToCents(19.99), { ok: true, cents: 1999 });
eq("string 19.99", parsePriceToCents("19.99"), { ok: true, cents: 1999 });
eq("dollar-prefixed", parsePriceToCents("$19.99"), { ok: true, cents: 1999 });
eq("comma thousands", parsePriceToCents("1,299.50"), { ok: true, cents: 129950 });
eq("integer 5", parsePriceToCents("5"), { ok: true, cents: 500 });
eq("whitespace trimmed", parsePriceToCents("  42.00  "), { ok: true, cents: 4200 });
eq("one decimal", parsePriceToCents("2.5"), { ok: true, cents: 250 });

/* ── parsePriceToCents: rejections ── */
ok("empty string rejected", parsePriceToCents("").ok === false);
ok("null rejected", parsePriceToCents(null).ok === false);
ok("undefined rejected", parsePriceToCents(undefined).ok === false);
ok("zero rejected", parsePriceToCents(0).ok === false);
ok("negative rejected", parsePriceToCents(-5).ok === false);
ok("word rejected", parsePriceToCents("abc").ok === false);
ok("three decimals rejected", parsePriceToCents("1.999").ok === false);
ok("boolean rejected", parsePriceToCents(true as unknown).ok === false);
ok("NaN rejected", parsePriceToCents(Number.NaN).ok === false);
ok(
  "over max rejected",
  parsePriceToCents(MAX_PRICE_CENTS / 100 + 1).ok === false
);
eq(
  "exactly max accepted",
  parsePriceToCents(MAX_PRICE_CENTS / 100),
  { ok: true, cents: MAX_PRICE_CENTS }
);

/* ── formatCents ── */
eq("format 1999", formatCents(1999), "$19.99");
eq("format 0", formatCents(0), "$0.00");
eq("format 129950", formatCents(129950), "$1,299.50");
eq("format NaN", formatCents(Number.NaN), "$0.00");

/* ── validateProductName ── */
eq("name ok", validateProductName("  Handmade sign  "), {
  ok: true,
  value: "Handmade sign",
});
ok("name empty rejected", validateProductName("   ").ok === false);
ok("name non-string rejected", validateProductName(42 as unknown).ok === false);
ok(
  "name too long rejected",
  validateProductName("x".repeat(81)).ok === false
);
eq(
  "name 80 chars ok",
  validateProductName("x".repeat(80)),
  { ok: true, value: "x".repeat(80) }
);

/* ── validateProductDescription ── */
eq("desc empty → null", validateProductDescription(""), { ok: true, value: null });
eq("desc undefined → null", validateProductDescription(undefined), {
  ok: true,
  value: null,
});
eq("desc trimmed", validateProductDescription("  hi  "), { ok: true, value: "hi" });
ok(
  "desc too long rejected",
  validateProductDescription("x".repeat(501)).ok === false
);

/* ── deriveConnectStatus ── */
eq("no account", deriveConnectStatus({ hasAccount: false }).state, "none");
eq(
  "active",
  deriveConnectStatus({
    hasAccount: true,
    chargesEnabled: true,
    payoutsEnabled: true,
    detailsSubmitted: true,
  }).state,
  "active"
);
ok(
  "active can sell",
  deriveConnectStatus({
    hasAccount: true,
    chargesEnabled: true,
    payoutsEnabled: true,
  }).canSell === true
);
eq(
  "restricted when details submitted but not enabled",
  deriveConnectStatus({
    hasAccount: true,
    detailsSubmitted: true,
    chargesEnabled: false,
    payoutsEnabled: false,
  }).state,
  "restricted"
);
eq(
  "pending when no details yet",
  deriveConnectStatus({
    hasAccount: true,
    detailsSubmitted: false,
    chargesEnabled: false,
    payoutsEnabled: false,
  }).state,
  "pending"
);
ok(
  "charges but not payouts is not active",
  deriveConnectStatus({
    hasAccount: true,
    chargesEnabled: true,
    payoutsEnabled: false,
    detailsSubmitted: true,
  }).canSell === false
);

/* ── constants ── */
eq("max products", MAX_PRODUCTS, 50);

/* ── buy-button quantity ── */
eq("max store quantity", MAX_STORE_QUANTITY, 20);
eq("missing quantity defaults to 1", parseQuantity(undefined), { ok: true, quantity: 1 });
eq("null quantity defaults to 1", parseQuantity(null), { ok: true, quantity: 1 });
eq("quantity from number", parseQuantity(3), { ok: true, quantity: 3 });
eq("quantity from numeric string", parseQuantity("4"), { ok: true, quantity: 4 });
eq("quantity zero rejected", parseQuantity(0).ok, false);
eq("negative quantity rejected", parseQuantity(-2).ok, false);
eq("fractional quantity rejected", parseQuantity(1.5).ok, false);
eq("non-numeric quantity rejected", parseQuantity("three").ok, false);
eq("NaN quantity rejected", parseQuantity(Number.NaN).ok, false);
eq("quantity above max rejected", parseQuantity(MAX_STORE_QUANTITY + 1).ok, false);
eq("quantity at max allowed", parseQuantity(MAX_STORE_QUANTITY).ok, true);
const overMax = parseQuantity(MAX_STORE_QUANTITY + 1);
ok(
  "quantity error explains the limit",
  !overMax.ok && overMax.error.includes(String(MAX_STORE_QUANTITY))
);

ok("Spinnlitz allows quantity", storeAllowsQuantity("Spinnlitz"));
ok("Spinnlitz match is case/space insensitive", storeAllowsQuantity("  spinnlitz "));
ok("other stores do not allow quantity", storeAllowsQuantity("Cardboard Corner") === false);
ok("missing store name does not allow quantity", storeAllowsQuantity(null) === false);

const total = pass + fail;
console.log(`\n${pass}/${total} checks passed, ${fail} failed`);
if (fail > 0) process.exit(1);
