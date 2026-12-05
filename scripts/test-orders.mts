/**
 * Node tests for lib/order-rules.ts (Orders tab / fulfilment).
 * Run: node --experimental-strip-types scripts/test-orders.mts
 */
import {
  normalizeOrderCode,
  isValidOrderCode,
  parseOrderCodes,
  isShipFilter,
  parseShipFilter,
  isShipped,
  matchesShipFilter,
  summarizeOrders,
  sortOrdersNewestFirst,
  classifyCheckoutSession,
  ORDER_CODE_ALPHABET,
  ORDER_CODE_LENGTH,
} from "../lib/order-rules.ts";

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

/* ── alphabet invariants ── */
ok("no I/O/0/1 in alphabet", !/[IO01]/.test(ORDER_CODE_ALPHABET));
eq("alphabet length", ORDER_CODE_ALPHABET.length, 32);
eq("code length", ORDER_CODE_LENGTH, 6);

/* ── normalizeOrderCode ── */
eq("valid code", normalizeOrderCode("SGMMGC"), "SGMMGC");
eq("lowercase → uppercase", normalizeOrderCode("sgmmgc"), "SGMMGC");
eq("whitespace trimmed", normalizeOrderCode("  SGMMGC  "), "SGMMGC");
eq("letter I rejected", normalizeOrderCode("SGIMGC"), null);
eq("letter O rejected", normalizeOrderCode("SGOMGC"), null);
eq("digit 0 rejected", normalizeOrderCode("SGM0GC"), null);
eq("digit 1 rejected", normalizeOrderCode("SGM1GC"), null);
eq("too short", normalizeOrderCode("SGM"), null);
eq("too long", normalizeOrderCode("SGMMGCX"), null);
eq("empty string", normalizeOrderCode(""), null);
eq("non-string number", normalizeOrderCode(123456), null);
eq("non-string null", normalizeOrderCode(null), null);
eq("non-string undefined", normalizeOrderCode(undefined), null);
eq("hyphenated code rejected", normalizeOrderCode("SGM-MGC"), null);
eq("numeric code allowed", normalizeOrderCode("234567"), "234567");

/* ── isValidOrderCode type guard ── */
ok("valid guard", isValidOrderCode("sgmmgc"));
ok("invalid guard", !isValidOrderCode("SGMMG"));
ok("guard on null", !isValidOrderCode(null));

/* ── parseOrderCodes ── */
eq("null input", parseOrderCodes(null), []);
eq("empty input", parseOrderCodes(""), []);
eq("single", parseOrderCodes("SGMMGC"), ["SGMMGC"]);
eq("comma list", parseOrderCodes("SGMMGC,ABCDEF"), ["SGMMGC", "ABCDEF"]);
eq("space list", parseOrderCodes("SGMMGC ABCDEF"), ["SGMMGC", "ABCDEF"]);
eq("mixed separators", parseOrderCodes("SGMMGC, ABCDEF ,234567"), ["SGMMGC", "ABCDEF", "234567"]);
eq("dedupe", parseOrderCodes("SGMMGC,SGMMGC,sgmmgc"), ["SGMMGC"]);
eq("drops invalid", parseOrderCodes("SGMMGC,NOPE,SGIMGC"), ["SGMMGC"]);
eq("preserves order", parseOrderCodes("234567,ABCDEF"), ["234567", "ABCDEF"]);
eq("cap honored", parseOrderCodes("AAAAAA,BBBBBB,CCCCCC,DDDDDD", 2), ["AAAAAA", "BBBBBB"]);
eq("cap zero", parseOrderCodes("AAAAAA", 0), []);
eq("only separators", parseOrderCodes(" , ,  "), []);

/* ── filters ── */
ok("isShipFilter to_ship", isShipFilter("to_ship"));
ok("isShipFilter shipped", isShipFilter("shipped"));
ok("isShipFilter all", isShipFilter("all"));
ok("isShipFilter junk", !isShipFilter("pending"));
ok("isShipFilter null", !isShipFilter(null));
eq("parseShipFilter fallback", parseShipFilter("nope"), "all");
eq("parseShipFilter keeps value", parseShipFilter("shipped"), "shipped");

/* ── shipping state ── */
ok("shipped when timestamp", isShipped({ amount_cents: 100, shipped_at: "2026-12-04T20:00:00Z" }));
ok("shipped when Date", isShipped({ amount_cents: 100, shipped_at: new Date() }));
ok("not shipped when null", !isShipped({ amount_cents: 100, shipped_at: null }));
ok("not shipped when missing", !isShipped({ amount_cents: 100 }));
ok("not shipped when empty string", !isShipped({ amount_cents: 100, shipped_at: "" }));

const toShip = { amount_cents: 999, shipped_at: null };
const done = { amount_cents: 1999, shipped_at: "2026-12-04T20:00:00Z" };
ok("to_ship matches unshipped", matchesShipFilter(toShip, "to_ship"));
ok("to_ship rejects shipped", !matchesShipFilter(done, "to_ship"));
ok("shipped matches shipped", matchesShipFilter(done, "shipped"));
ok("shipped rejects unshipped", !matchesShipFilter(toShip, "shipped"));
ok("all matches both", matchesShipFilter(done, "all") && matchesShipFilter(toShip, "all"));

/* ── summary ── */
eq(
  "summary mixed",
  summarizeOrders([
    { amount_cents: 999, shipped_at: null },
    { amount_cents: 1999, shipped_at: "2026-12-04T20:00:00Z" },
    { amount_cents: 500 },
  ]),
  { count: 3, toShip: 2, shipped: 1, revenueCents: 3498, toShipCents: 1499 }
);
eq(
  "summary empty",
  summarizeOrders([]),
  { count: 0, toShip: 0, shipped: 0, revenueCents: 0, toShipCents: 0 }
);

/* ── connect session classification (the byo-links bridge) ── */
eq(
  "tagged paid one-time on connected account",
  classifyCheckoutSession({ hasConnectedAccount: true, metadataKind: "store_purchase", mode: "payment", paymentStatus: "paid" }),
  "mall_checkout"
);
eq(
  "untagged paid one-time on connected account",
  classifyCheckoutSession({ hasConnectedAccount: true, metadataKind: null, mode: "payment", paymentStatus: "paid" }),
  "external_link"
);
eq(
  "untagged with other metadata kind",
  classifyCheckoutSession({ hasConnectedAccount: true, metadataKind: "letty_credit", mode: "payment", paymentStatus: "paid" }),
  "external_link"
);
eq(
  "platform account (no event.account)",
  classifyCheckoutSession({ hasConnectedAccount: false, metadataKind: "store_purchase", mode: "payment", paymentStatus: "paid" }),
  null
);
eq(
  "unpaid session",
  classifyCheckoutSession({ hasConnectedAccount: true, mode: "payment", paymentStatus: "unpaid" }),
  null
);
eq(
  "subscription mode skipped",
  classifyCheckoutSession({ hasConnectedAccount: true, mode: "subscription", paymentStatus: "paid" }),
  null
);
eq(
  "missing mode treated as one-time",
  classifyCheckoutSession({ hasConnectedAccount: true, metadataKind: null, paymentStatus: "paid" }),
  "external_link"
);
eq(
  "missing payment status",
  classifyCheckoutSession({ hasConnectedAccount: true, mode: "payment" }),
  null
);

/* ── sort ── */
const input = [
  { id: "old", created_at: "2026-12-01T10:00:00Z" },
  { id: "new", created_at: "2026-12-04T10:00:00Z" },
  { id: "none", created_at: null },
];
const sorted = sortOrdersNewestFirst(input);
eq("sorted newest first", sorted.map((o) => o.id), ["new", "old", "none"]);
eq("sort does not mutate", input.map((o) => o.id), ["old", "new", "none"]);
eq(
  "invalid date sinks",
  sortOrdersNewestFirst([
    { id: "bad", created_at: "not-a-date" },
    { id: "good", created_at: "2026-12-04T10:00:00Z" },
  ]).map((o) => o.id),
  ["good", "bad"]
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
