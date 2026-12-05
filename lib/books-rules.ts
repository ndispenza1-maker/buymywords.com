/**
 * Pure "Manage Books" helpers: ET-aware periods, totals, breakdowns, CSV
 * layouts and export-safe text. No `@/` imports, no DB, no libraries —
 * importable by plain node tests (scripts/test-books.mts).
 *
 * Bookkeeping periods are calendar days in the store's timezone (default
 * America/New_York), not UTC. A 9pm ET sale on Dec 31 belongs to December;
 * a UTC cut would push it into January.
 */

export const BOOKS_TZ = "America/New_York";

export type PeriodPreset = "this_month" | "last_month" | "this_year" | "all" | "custom";

const PRESETS: PeriodPreset[] = ["this_month", "last_month", "this_year", "all", "custom"];

export function parsePeriodPreset(value: string | null | undefined): PeriodPreset {
  return value && (PRESETS as string[]).includes(value)
    ? (value as PeriodPreset)
    : "this_month";
}

export interface ResolvedPeriod {
  preset: PeriodPreset;
  /** ISO instant, inclusive. null = unbounded. */
  from: string | null;
  /** ISO instant, exclusive. null = unbounded. */
  to: string | null;
  label: string;
  valid: boolean;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function zonedParts(date: Date, tz = BOOKS_TZ): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  // Some ICU builds render midnight as 24.
  const hour = get("hour") % 24;
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour,
    minute: get("minute"),
    second: get("second"),
  };
}

/** How far ahead of UTC the zone is at that instant, in ms. */
function tzOffsetMs(date: Date, tz: string): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/** The UTC instant for a wall-clock time in `tz` (handles DST). */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  tz = BOOKS_TZ
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = tzOffsetMs(new Date(guess), tz);
  let ts = guess - first;
  const second = tzOffsetMs(new Date(ts), tz);
  if (second !== first) ts = guess - second;
  return new Date(ts);
}

function etMidnight(year: number, month: number, day: number, tz: string): Date {
  return zonedTimeToUtc(year, month, day, 0, 0, tz);
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const zero = year * 12 + (month - 1) + delta;
  return { year: Math.floor(zero / 12), month: (zero % 12) + 1 };
}

function parseDateParam(value: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const m = DATE_RE.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function weekdayYearDay(date: Date, tz: string): { year: number; month: number; day: number } {
  const p = zonedParts(date, tz);
  return { year: p.year, month: p.month, day: p.day };
}

export function formatDayEt(iso: string | Date | null | undefined, tz = BOOKS_TZ): string {
  if (!iso) return "—";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeEt(iso: string | Date | null | undefined, tz = BOOKS_TZ): string {
  if (!iso) return "—";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** YYYY-MM-DD in the store timezone (dates for CSV/imports). */
export function isoDateEt(iso: string | Date | null | undefined, tz = BOOKS_TZ): string {
  if (!iso) return "";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = zonedParts(date, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** MM/DD/YYYY for QuickBooks (US). */
export function usDateEt(iso: string | Date | null | undefined, tz = BOOKS_TZ): string {
  if (!iso) return "";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = zonedParts(date, tz);
  return `${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}/${p.year}`;
}

export function resolvePeriod(
  preset: PeriodPreset,
  opts: { now?: Date; fromDate?: string | null; toDate?: string | null; tz?: string } = {}
): ResolvedPeriod {
  const tz = opts.tz || BOOKS_TZ;
  const now = opts.now || new Date();
  const today = weekdayYearDay(now, tz);

  if (preset === "all") {
    return { preset, from: null, to: null, label: "All time", valid: true };
  }

  if (preset === "this_month") {
    const from = etMidnight(today.year, today.month, 1, tz);
    const next = addMonths(today.year, today.month, 1);
    const to = etMidnight(next.year, next.month, 1, tz);
    return {
      preset,
      from: from.toISOString(),
      to: to.toISOString(),
      label: `${MONTH_NAMES[today.month - 1]} ${today.year}`,
      valid: true,
    };
  }

  if (preset === "last_month") {
    const prev = addMonths(today.year, today.month, -1);
    const from = etMidnight(prev.year, prev.month, 1, tz);
    const to = etMidnight(today.year, today.month, 1, tz);
    return {
      preset,
      from: from.toISOString(),
      to: to.toISOString(),
      label: `${MONTH_NAMES[prev.month - 1]} ${prev.year}`,
      valid: true,
    };
  }

  if (preset === "this_year") {
    const from = etMidnight(today.year, 1, 1, tz);
    const to = etMidnight(today.year + 1, 1, 1, tz);
    return {
      preset,
      from: from.toISOString(),
      to: to.toISOString(),
      label: String(today.year),
      valid: true,
    };
  }

  // custom
  const fromParts = parseDateParam(opts.fromDate);
  const toParts = parseDateParam(opts.toDate);
  if (!fromParts || !toParts) {
    return { preset: "custom", from: null, to: null, label: "Custom range", valid: false };
  }
  const from = etMidnight(fromParts.year, fromParts.month, fromParts.day, tz);
  const dayAfter = new Date(Date.UTC(toParts.year, toParts.month - 1, toParts.day + 1));
  const to = etMidnight(dayAfter.getUTCFullYear(), dayAfter.getUTCMonth() + 1, dayAfter.getUTCDate(), tz);
  if (to.getTime() <= from.getTime()) {
    return { preset: "custom", from: null, to: null, label: "Custom range", valid: false };
  }
  const label =
    isoDateEt(from, tz) === isoDateEt(new Date(to.getTime() - 1), tz)
      ? formatDayEt(from, tz)
      : (() => {
          const start = zonedParts(from, tz);
          const end = zonedParts(new Date(to.getTime() - 1), tz);
          const short = (p: { month: number; day: number }) =>
            `${MONTH_NAMES[p.month - 1].slice(0, 3)} ${p.day}`;
          return start.year === end.year
            ? `${short(start)} – ${short(end)}, ${start.year}`
            : `${short(start)}, ${start.year} – ${short(end)}, ${end.year}`;
        })();
  return { preset: "custom", from: from.toISOString(), to: to.toISOString(), label, valid: true };
}

export interface BooksOrder {
  orderCode: string | null;
  productName: string | null;
  buyerName: string | null;
  buyerEmail: string | null;
  shippingAddress: string | null;
  amountCents: number;
  currency: string;
  createdAt: string;
  shippedAt: string | null;
  source?: "mall_checkout" | "external_link";
}

export type SourceKind = "mall_checkout" | "external_link";

export interface SourceLine {
  source: SourceKind;
  orders: number;
  grossCents: number;
}

/** Always returns both lines (zeros included) so the UI never hides a channel. */
export function sourceBreakdown(orders: BooksOrder[], currency?: string): SourceLine[] {
  const lines: Record<SourceKind, SourceLine> = {
    mall_checkout: { source: "mall_checkout", orders: 0, grossCents: 0 },
    external_link: { source: "external_link", orders: 0, grossCents: 0 },
  };
  for (const o of orders) {
    if (currency && (o.currency || "usd").toLowerCase() !== currency) continue;
    const key: SourceKind = o.source === "external_link" ? "external_link" : "mall_checkout";
    lines[key].orders += 1;
    lines[key].grossCents += o.amountCents || 0;
  }
  return [lines.mall_checkout, lines.external_link];
}

export function inPeriod(order: { createdAt: string }, period: ResolvedPeriod): boolean {
  if (!period.valid) return false;
  const t = Date.parse(order.createdAt);
  if (Number.isNaN(t)) return false;
  if (period.from && t < Date.parse(period.from)) return false;
  if (period.to && t >= Date.parse(period.to)) return false;
  return true;
}

export function filterByPeriod<T extends { createdAt: string }>(
  orders: T[],
  period: ResolvedPeriod
): T[] {
  return orders.filter((o) => inPeriod(o, period));
}

export interface BooksSummary {
  orders: number;
  grossByCurrency: Record<string, number>;
  toShip: number;
  shipped: number;
}

export function summarizeBooks(orders: BooksOrder[]): BooksSummary {
  const grossByCurrency: Record<string, number> = {};
  let toShip = 0;
  let shipped = 0;
  for (const o of orders) {
    const currency = (o.currency || "usd").toLowerCase();
    grossByCurrency[currency] = (grossByCurrency[currency] || 0) + (o.amountCents || 0);
    if (o.shippedAt) shipped++;
    else toShip++;
  }
  return { orders: orders.length, grossByCurrency, toShip, shipped };
}

/** Currency with the largest total — what the UI leads with. */
export function primaryCurrency(summary: BooksSummary): string {
  const entries = Object.entries(summary.grossByCurrency);
  if (!entries.length) return "usd";
  entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries[0][0];
}

export interface ProductLine {
  name: string;
  units: number;
  grossCents: number;
  share: number; // 0..1 of the primary currency gross
}

export function productBreakdown(orders: BooksOrder[], currency?: string): ProductLine[] {
  const map = new Map<string, { units: number; grossCents: number }>();
  let total = 0;
  for (const o of orders) {
    if (currency && (o.currency || "usd").toLowerCase() !== currency) continue;
    const name = (o.productName || "").trim() || "Unnamed item";
    const row = map.get(name) || { units: 0, grossCents: 0 };
    row.units += 1;
    row.grossCents += o.amountCents || 0;
    map.set(name, row);
    total += o.amountCents || 0;
  }
  const lines = [...map.entries()].map(([name, v]) => ({
    name,
    units: v.units,
    grossCents: v.grossCents,
    share: total > 0 ? v.grossCents / total : 0,
  }));
  lines.sort((a, b) => b.grossCents - a.grossCents || a.name.localeCompare(b.name));
  return lines;
}

export interface MonthLine {
  key: string; // YYYY-MM (ET)
  label: string; // Dec 2026
  orders: number;
  grossCents: number;
}

export function monthlyBreakdown(
  orders: BooksOrder[],
  tz = BOOKS_TZ,
  currency?: string
): MonthLine[] {
  const map = new Map<string, { orders: number; grossCents: number }>();
  for (const o of orders) {
    if (currency && (o.currency || "usd").toLowerCase() !== currency) continue;
    const p = zonedParts(new Date(o.createdAt), tz);
    if (!Number.isFinite(p.year)) continue;
    const key = `${p.year}-${String(p.month).padStart(2, "0")}`;
    const row = map.get(key) || { orders: 0, grossCents: 0 };
    row.orders += 1;
    row.grossCents += o.amountCents || 0;
    map.set(key, row);
  }
  return [...map.entries()]
    .map(([key, v]) => {
      const [y, m] = key.split("-").map(Number);
      return {
        key,
        label: `${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`,
        orders: v.orders,
        grossCents: v.grossCents,
      };
    })
    .sort((a, b) => b.key.localeCompare(a.key));
}

export function centsToAmount(cents: number): string {
  return ((cents || 0) / 100).toFixed(2);
}

/**
 * Neutralize CSV formula injection: buyer-supplied names starting with
 * = + - @ (or tab/CR) must not execute when opened in Excel/Sheets.
 */
export function sanitizeCsvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

export function csvEscape(value: unknown): string {
  const s = sanitizeCsvCell(value);
  if (/[",\n\r]/.test(s) || /^\s|\s$/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvEscape).join(",");
}

export function buildCsv(rows: unknown[][]): string {
  return rows.map(csvRow).join("\r\n") + "\r\n";
}

function singleLine(value: string | null | undefined): string {
  return (value || "").replace(/\r?\n/g, ", ").trim();
}

/** Full ledger — the universal file. */
export function buildOrdersCsv(orders: BooksOrder[], tz = BOOKS_TZ): string {
  const rows: unknown[][] = [
    ["Order Code", "Date", "Time", "Product", "Buyer", "Buyer Email", "Ship To", "Amount", "Currency", "Status", "Source"],
  ];
  for (const o of orders) {
    let time = "";
    if (o.createdAt) {
      const p = zonedParts(new Date(o.createdAt), tz);
      time = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
    }
    rows.push([
      o.orderCode || "",
      isoDateEt(o.createdAt, tz),
      time,
      o.productName || "Order",
      o.buyerName || "",
      o.buyerEmail || "",
      singleLine(o.shippingAddress),
      centsToAmount(o.amountCents),
      (o.currency || "usd").toUpperCase(),
      o.shippedAt ? `Shipped ${isoDateEt(o.shippedAt, tz)}` : "To ship",
      o.source === "external_link" ? "External link" : "Mall checkout",
    ]);
  }
  return buildCsv(rows);
}

/**
 * QuickBooks Online sales-receipt import layout. Dates are US format because
 * the Mall's accounts are US; amount columns are plain decimals.
 */
export function buildQuickBooksCsv(orders: BooksOrder[], tz = BOOKS_TZ): string {
  const rows: unknown[][] = [
    ["Invoice No", "Customer", "Invoice Date", "Due Date", "Item", "Item Description", "Item Quantity", "Item Rate", "Item Amount"],
  ];
  for (const o of orders) {
    const date = usDateEt(o.createdAt, tz);
    rows.push([
      o.orderCode || "",
      o.buyerName || o.buyerEmail || "Online customer",
      date,
      date,
      o.productName || "Order",
      `Mall order ${o.orderCode || ""}`.trim(),
      1,
      centsToAmount(o.amountCents),
      centsToAmount(o.amountCents),
    ]);
  }
  return buildCsv(rows);
}

/**
 * Xero sales-invoice import layout. AccountCode and TaxType are left blank on
 * purpose — they depend on the seller's chart of accounts, and guessing tax
 * treatment would be worse than a blank cell.
 */
export function buildXeroCsv(orders: BooksOrder[], tz = BOOKS_TZ): string {
  const rows: unknown[][] = [
    ["ContactName", "InvoiceNumber", "InvoiceDate", "DueDate", "Description", "Quantity", "UnitAmount", "AccountCode", "TaxType"],
  ];
  for (const o of orders) {
    const date = isoDateEt(o.createdAt, tz);
    rows.push([
      o.buyerName || o.buyerEmail || "Online customer",
      o.orderCode || "",
      date,
      date,
      o.productName || "Order",
      1,
      centsToAmount(o.amountCents),
      "",
      "",
    ]);
  }
  return buildCsv(rows);
}

/** Map common typographic characters into WinAnsi; replace anything unmappable. */
export function toWinAnsi(text: string): string {
  const map: Record<string, string> = {
    "\u2018": "'", "\u2019": "'", "\u201A": ",", "\u201B": "'",
    "\u201C": '"', "\u201D": '"', "\u201E": '"', "\u201F": '"',
    "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u2022": "*",
    "\u00A0": " ", "\u2032": "'", "\u2033": '"',
  };
  let out = "";
  for (const ch of text) {
    if (ch in map) {
      out += map[ch];
      continue;
    }
    const code = ch.codePointAt(0) || 0;
    out += code <= 0xff ? ch : "?";
  }
  return out;
}

export type ExportKind = "xlsx" | "pdf" | "csv" | "quickbooks" | "xero";

export function exportFilename(
  kind: ExportKind,
  period: ResolvedPeriod,
  storeName?: string | null
): string {
  const slug = (storeName || "books")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "books";
  const from = period.from ? isoDateEt(period.from) : "start";
  const to = period.to ? isoDateEt(new Date(Date.parse(period.to) - 1)) : "now";
  const ext = kind === "quickbooks" ? "quickbooks.csv" : kind === "xero" ? "xero.csv" : `${kind}`;
  return `${slug}-books-${from}-to-${to}.${ext}`;
}
