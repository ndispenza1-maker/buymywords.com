/**
 * Node tests for lib/books-rules.ts (Manage Books).
 * Run: node --experimental-strip-types scripts/test-books.mts
 */
import {
  BOOKS_TZ,
  resolvePeriod,
  inPeriod,
  filterByPeriod,
  summarizeBooks,
  primaryCurrency,
  productBreakdown,
  sourceBreakdown,
  monthlyBreakdown,
  csvEscape,
  sanitizeCsvCell,
  buildCsv,
  buildOrdersCsv,
  buildQuickBooksCsv,
  buildXeroCsv,
  centsToAmount,
  isoDateEt,
  usDateEt,
  formatDayEt,
  exportFilename,
  toWinAnsi,
  zonedTimeToUtc,
  zonedParts,
  type BooksOrder,
} from "../lib/books-rules.ts";

let pass = 0;
let fail = 0;

function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass++;
  else {
    fail++;
    console.error(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`);
  }
}

function ok(label: string, cond: boolean) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`FAIL ${label}`);
  }
}

const NOW = new Date("2026-12-05T00:23:00Z"); // Dec 4, 19:23 in ET

/* ── timezone basics ── */
eq("tz default", BOOKS_TZ, "America/New_York");
eq(
  "ET parts for 2026-12-05T00:23Z",
  (() => {
    const p = zonedParts(new Date("2026-12-05T00:23:00Z"));
    return [p.year, p.month, p.day, p.hour, p.minute];
  })(),
  [2026, 12, 4, 19, 23]
);
eq(
  "ET midnight in winter = 05:00Z",
  zonedTimeToUtc(2026, 12, 1).toISOString(),
  "2026-12-01T05:00:00.000Z"
);
eq(
  "ET midnight in summer = 04:00Z",
  zonedTimeToUtc(2026, 7, 1).toISOString(),
  "2026-07-01T04:00:00.000Z"
);
eq(
  "ET midnight before spring-forward = 05:00Z",
  zonedTimeToUtc(2026, 3, 7).toISOString(),
  "2026-03-07T05:00:00.000Z"
);
eq(
  "ET midnight after spring-forward = 04:00Z",
  zonedTimeToUtc(2026, 3, 9).toISOString(),
  "2026-03-09T04:00:00.000Z"
);

/* ── resolvePeriod ── */
const thisMonth = resolvePeriod("this_month", { now: NOW });
eq("this_month from", thisMonth.from, "2026-12-01T05:00:00.000Z");
eq("this_month to", thisMonth.to, "2027-01-01T05:00:00.000Z");
eq("this_month label", thisMonth.label, "December 2026");
eq("this_month valid", thisMonth.valid, true);

const lastMonth = resolvePeriod("last_month", { now: NOW });
eq("last_month from (EST→EDT edge)", lastMonth.from, "2026-11-01T04:00:00.000Z");
eq("last_month to", lastMonth.to, "2026-12-01T05:00:00.000Z");
eq("last_month label", lastMonth.label, "November 2026");

const thisYear = resolvePeriod("this_year", { now: NOW });
eq("this_year from", thisYear.from, "2026-01-01T05:00:00.000Z");
eq("this_year to", thisYear.to, "2027-01-01T05:00:00.000Z");
eq("this_year label", thisYear.label, "2026");

const all = resolvePeriod("all", { now: NOW });
eq("all unbounded", [all.from, all.to, all.valid], [null, null, true]);
eq("all label", all.label, "All time");

const custom = resolvePeriod("custom", { now: NOW, fromDate: "2026-03-07", toDate: "2026-03-09" });
eq("custom across DST from", custom.from, "2026-03-07T05:00:00.000Z");
eq("custom across DST to", custom.to, "2026-03-10T04:00:00.000Z");
eq("custom label", custom.label, "Mar 7 – Mar 9, 2026");

const singleDay = resolvePeriod("custom", { now: NOW, fromDate: "2026-12-04", toDate: "2026-12-04" });
eq("single day from", singleDay.from, "2026-12-04T05:00:00.000Z");
eq("single day to", singleDay.to, "2026-12-05T05:00:00.000Z");
eq("single day label", singleDay.label, "Dec 4, 2026");

ok("custom missing dates invalid", !resolvePeriod("custom", { now: NOW }).valid);
ok("custom reversed invalid", !resolvePeriod("custom", { now: NOW, fromDate: "2026-12-05", toDate: "2026-12-01" }).valid);
ok("custom bad format invalid", !resolvePeriod("custom", { now: NOW, fromDate: "12/01/2026", toDate: "12/05/2026" }).valid);
ok("custom impossible date invalid", !resolvePeriod("custom", { now: NOW, fromDate: "2026-02-30", toDate: "2026-03-02" }).valid);

/* ── the ET edge that UTC would get wrong ── */
const newYearsEveEt = { createdAt: "2027-01-01T04:30:00.000Z" }; // Dec 31, 11:30pm ET
ok("11:30pm Dec 31 ET is in Dec 2026", inPeriod(newYearsEveEt, thisMonth));
ok("11:30pm Dec 31 ET is in 2026", inPeriod(newYearsEveEt, thisYear));
ok("11:30pm Dec 31 ET is not in Nov", !inPeriod(newYearsEveEt, lastMonth));

/* ── period filtering ── */
const orders: BooksOrder[] = [
  { orderCode: "AAAAAA", productName: "Charm", buyerName: "A", buyerEmail: "a@x.com", shippingAddress: "1 A St", amountCents: 999, currency: "usd", createdAt: "2026-12-02T15:00:00Z", shippedAt: null },
  { orderCode: "BBBBBB", productName: "Charm", buyerName: "B", buyerEmail: "b@x.com", shippingAddress: "2 B St", amountCents: 999, currency: "usd", createdAt: "2026-12-03T18:00:00Z", shippedAt: "2026-12-04T12:00:00Z" },
  { orderCode: "CCCCCC", productName: "Keychain", buyerName: "C", buyerEmail: "c@x.com", shippingAddress: "3 C St", amountCents: 1999, currency: "usd", createdAt: "2026-11-20T18:00:00Z", shippedAt: null },
  { orderCode: "DDDDDD", productName: "Charm", buyerName: "D", buyerEmail: "d@x.com", shippingAddress: null, amountCents: 500, currency: "usd", createdAt: "2027-01-02T15:00:00Z", shippedAt: null },
];
eq("filter December", filterByPeriod(orders, thisMonth).map((o) => o.orderCode), ["AAAAAA", "BBBBBB"]);
eq("filter November", filterByPeriod(orders, lastMonth).map((o) => o.orderCode), ["CCCCCC"]);
eq("filter all", filterByPeriod(orders, all).length, 4);
eq("invalid period filters everything", filterByPeriod(orders, { preset: "custom", from: null, to: null, label: "", valid: false }).length, 0);

/* ── summaries ── */
const december = filterByPeriod(orders, thisMonth);
const summary = summarizeBooks(december);
eq("summary orders", summary.orders, 2);
eq("summary gross", summary.grossByCurrency, { usd: 1998 });
eq("summary toShip/shipped", [summary.toShip, summary.shipped], [1, 1]);
eq("primary currency", primaryCurrency(summary), "usd");
eq("empty summary", summarizeBooks([]), { orders: 0, grossByCurrency: {}, toShip: 0, shipped: 0 });
eq("empty primary currency", primaryCurrency(summarizeBooks([])), "usd");

const mixed = summarizeBooks([
  { ...orders[0], currency: "usd", amountCents: 1000 },
  { ...orders[0], orderCode: "ZZZZZZ", currency: "eur", amountCents: 5000 },
]);
eq("mixed currencies kept separate", mixed.grossByCurrency, { usd: 1000, eur: 5000 });
eq("dominant currency wins", primaryCurrency(mixed), "eur");

/* ── product mix ── */
const mix = productBreakdown(december);
eq("mix lines", mix.length, 1);
eq("mix names", mix.map((l) => l.name), ["Charm"]);
eq("mix units", mix[0].units, 2);
eq("mix share", mix[0].share, 1);
eq("mix currency filter", productBreakdown([{ ...orders[0], currency: "usd", amountCents: 1000 }, { ...orders[0], orderCode: "ZZZZZZ", currency: "eur", amountCents: 5000 }], "usd").map((l) => l.name), ["Charm"]);

/* ── monthly ── */
const months = monthlyBreakdown(orders);
eq("months desc", months.map((m) => m.key), ["2027-01", "2026-12", "2026-11"]);
eq("month label", months[1].label, "Dec 2026");
eq("month orders", months[1].orders, 2);
eq("month gross", months[1].grossCents, 1998);

/* ── money & dates ── */
eq("centsToAmount 999", centsToAmount(999), "9.99");
eq("centsToAmount 0", centsToAmount(0), "0.00");
eq("centsToAmount 123456", centsToAmount(123456), "1234.56");
eq("isoDateEt Dec 31 11:30pm ET", isoDateEt("2027-01-01T04:30:00Z"), "2026-12-31");
eq("usDateEt", usDateEt("2026-12-04T15:00:00Z"), "12/04/2026");
eq("formatDayEt", formatDayEt("2026-12-04T15:00:00Z"), "Dec 4, 2026");
eq("isoDateEt empty", isoDateEt(null), "");
eq("formatDayEt bad", formatDayEt("nope"), "—");

/* ── CSV escaping & injection ── */
eq("plain cell", csvEscape("Charm"), "Charm");
eq("comma cell", csvEscape("Charm, large"), '"Charm, large"');
eq("quote cell", csvEscape('He said "hi"'), '"He said ""hi"""');
eq("newline cell", csvEscape("a\nb"), '"a\nb"');
eq("empty cell", csvEscape(null), "");
eq("leading space quoted", csvEscape(" x"), '" x"');
ok("formula = escaped", sanitizeCsvCell("=HYPERLINK(1)").startsWith("'="));
ok("formula + escaped", sanitizeCsvCell("+1").startsWith("'+"));
ok("formula - escaped", sanitizeCsvCell("-1").startsWith("'-"));
ok("formula @ escaped", sanitizeCsvCell("@x").startsWith("'@"));
ok("tab escaped", sanitizeCsvCell("\tx").startsWith("'\t"));
ok("normal not escaped", sanitizeCsvCell("Charm") === "Charm");
eq("buildCsv line endings", buildCsv([["a", "b"]]), "a,b\r\n");

/* ── source split ── */
const sourced: BooksOrder[] = [
  { ...orders[0], source: "mall_checkout" },
  { ...orders[1], source: "external_link" },
  { ...orders[1], orderCode: "EEEEEE", source: undefined },
];
const split = sourceBreakdown(sourced);
eq("source split counts", split.map((s) => s.orders), [2, 1]);
eq("source split gross", split.map((s) => s.grossCents), [1998, 999]);
eq("source split order", split.map((s) => s.source), ["mall_checkout", "external_link"]);
eq("empty split keeps both lines", sourceBreakdown([]).map((s) => s.orders), [0, 0]);
eq("split currency filter", sourceBreakdown(sourced, "eur").map((s) => s.orders), [0, 0]);
const externalCsv = buildOrdersCsv([{ ...orders[0], source: "external_link" }]);
ok("csv labels external", externalCsv.includes(",External link"));

/* ── export shapes ── */
const csv = buildOrdersCsv(december);
const csvLines = csv.trim().split("\r\n");
eq("orders csv header", csvLines[0], "Order Code,Date,Time,Product,Buyer,Buyer Email,Ship To,Amount,Currency,Status,Source");
eq("orders csv first row", csvLines[1], "AAAAAA,2026-12-02,10:00,Charm,A,a@x.com,1 A St,9.99,USD,To ship,Mall checkout");
ok("orders csv shipped status", csv.includes("Shipped 2026-12-04"));

eq(
  "quickbooks header",
  buildQuickBooksCsv(december).split("\r\n")[0],
  "Invoice No,Customer,Invoice Date,Due Date,Item,Item Description,Item Quantity,Item Rate,Item Amount"
);
ok("quickbooks us date", buildQuickBooksCsv(december).includes("12/02/2026"));

eq(
  "xero header",
  buildXeroCsv(december).split("\r\n")[0],
  "ContactName,InvoiceNumber,InvoiceDate,DueDate,Description,Quantity,UnitAmount,AccountCode,TaxType"
);
ok("xero leaves tax blank", buildXeroCsv(december).split("\r\n")[1].endsWith(",1,9.99,,"));

/* ── filenames ── */
eq(
  "csv filename",
  exportFilename("csv", thisMonth, "Spinnlitz Charms"),
  "spinnlitz-charms-books-2026-12-01-to-2026-12-31.csv"
);
eq(
  "xero filename",
  exportFilename("xero", thisMonth, "Spinnlitz"),
  "spinnlitz-books-2026-12-01-to-2026-12-31.xero.csv"
);
eq(
  "all-time filename",
  exportFilename("xlsx", all, "Store"),
  "store-books-start-to-now.xlsx"
);

/* ── PDF text safety ── */
eq("smart quotes", toWinAnsi("\u201CCharm\u201D"), '"Charm"');
eq("em dash", toWinAnsi("a\u2014b"), "a-b");
eq("accent kept", toWinAnsi("Caf\u00e9"), "Caf\u00e9");
eq("emoji replaced", toWinAnsi("Charm \u2728"), "Charm ?");
eq("cjk replaced", toWinAnsi("\u8cc7"), "?");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
