import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  BOOKS_TZ,
  formatDateTimeEt,
  isoDateEt,
  toWinAnsi,
  centsToAmount,
  type BooksOrder,
  type MonthLine,
  type ProductLine,
  type ResolvedPeriod,
  type SourceLine,
} from "./books-rules";

export interface BooksReportMeta {
  storeName: string;
  period: ResolvedPeriod;
  summary: {
    orders: number;
    grossCents: number;
    averageCents: number;
    toShip: number;
    shipped: number;
  };
  currency: string;
  products: ProductLine[];
  months: MonthLine[];
  sources: SourceLine[];
}

function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: (currency || "usd").toUpperCase(),
    }).format(cents / 100);
  } catch {
    return `${centsToAmount(cents)} ${(currency || "usd").toUpperCase()}`;
  }
}

/* ── XLSX ── */

export async function buildBooksXlsx(
  orders: BooksOrder[],
  meta: BooksReportMeta
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "The Mall of Projects";
  wb.created = new Date();

  const moneyFmt = '"$"#,##0.00';
  const headFill = {
    type: "pattern" as const,
    pattern: "solid" as const,
    fgColor: { argb: "FF1F1A17" },
  };
  const headFont = { bold: true, color: { argb: "FFE8DDD3" } };

  /* Summary */
  const s = wb.addWorksheet("Summary");
  s.columns = [{ width: 26 }, { width: 34 }];
  s.getCell("A1").value = meta.storeName;
  s.getCell("A1").font = { size: 18, bold: true };
  s.getCell("A2").value = "Sales statement";
  s.getCell("A2").font = { size: 12, color: { argb: "FF666666" } };

  const rows: [string, string | number, string?][] = [
    ["Period", meta.period.label],
    ["Generated", formatDateTimeEt(new Date())],
    ["Currency", meta.currency.toUpperCase()],
    ["", ""],
    ["Gross sales", meta.summary.grossCents / 100, moneyFmt],
    ["Orders", meta.summary.orders],
    ["Mall checkout orders", meta.sources.find((s) => s.source === "mall_checkout")?.orders ?? 0],
    ["External link orders", meta.sources.find((s) => s.source === "external_link")?.orders ?? 0],
    ["Average order", meta.summary.averageCents / 100, moneyFmt],
    ["To ship", meta.summary.toShip],
    ["Shipped", meta.summary.shipped],
  ];
  let r = 4;
  for (const [label, value, fmt] of rows) {
    if (label) {
      const c = s.getCell(`A${r}`);
      c.value = label;
      c.font = { bold: true, color: { argb: "FF444444" } };
      const v = s.getCell(`B${r}`);
      v.value = value;
      if (fmt) v.numFmt = fmt;
    }
    r++;
  }
  s.getCell(`A${r + 1}`).value =
    "Gross sales only. Stripe processing fees and refunds are deducted from your Stripe balance — see your Stripe dashboard.";
  s.getCell(`A${r + 1}`).font = { size: 10, italic: true, color: { argb: "FF777777" } };

  /* Orders */
  const o = wb.addWorksheet("Orders");
  o.columns = [
    { header: "Order Code", key: "code", width: 13 },
    { header: "Date (ET)", key: "date", width: 12 },
    { header: "Time (ET)", key: "time", width: 9 },
    { header: "Product", key: "product", width: 28 },
    { header: "Buyer", key: "buyer", width: 22 },
    { header: "Buyer Email", key: "email", width: 28 },
    { header: "Ship To", key: "address", width: 42 },
    { header: "Amount", key: "amount", width: 12 },
    { header: "Currency", key: "currency", width: 9 },
    { header: "Status", key: "status", width: 16 },
    { header: "Source", key: "source", width: 16 },
  ];
  o.getRow(1).font = headFont;
  o.getRow(1).fill = headFill;
  o.views = [{ state: "frozen", ySplit: 1 }];
  o.autoFilter = { from: "A1", to: "K1" };

  for (const order of orders) {
    const created = order.createdAt ? new Date(order.createdAt) : null;
    const time =
      created && !Number.isNaN(created.getTime())
        ? new Intl.DateTimeFormat("en-US", {
            timeZone: BOOKS_TZ,
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(created)
        : "";
    const row = o.addRow({
      code: order.orderCode || "",
      date: isoDateEt(order.createdAt),
      time,
      product: order.productName || "Order",
      buyer: order.buyerName || "",
      email: order.buyerEmail || "",
      address: (order.shippingAddress || "").replace(/\r?\n/g, ", "),
      amount: order.amountCents / 100,
      currency: (order.currency || "usd").toUpperCase(),
      status: order.shippedAt ? `Shipped ${isoDateEt(order.shippedAt)}` : "To ship",
      source: order.source === "external_link" ? "External link" : "Mall checkout",
    });
    row.getCell("amount").numFmt = moneyFmt;
    row.alignment = { vertical: "top", wrapText: false };
  }

  /* Products */
  const p = wb.addWorksheet("Products");
  p.columns = [
    { header: "Product", key: "name", width: 34 },
    { header: "Units", key: "units", width: 10 },
    { header: "Gross", key: "gross", width: 14 },
    { header: "Share", key: "share", width: 10 },
  ];
  p.getRow(1).font = headFont;
  p.getRow(1).fill = headFill;
  p.views = [{ state: "frozen", ySplit: 1 }];
  for (const line of meta.products) {
    const row = p.addRow({
      name: line.name,
      units: line.units,
      gross: line.grossCents / 100,
      share: line.share,
    });
    row.getCell("gross").numFmt = moneyFmt;
    row.getCell("share").numFmt = "0.0%";
  }

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

/* ── PDF statement ── */

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;
const INK = rgb(0.09, 0.08, 0.07);
const MUTED = rgb(0.42, 0.4, 0.38);
const RULE = rgb(0.85, 0.84, 0.82);
const ACCENT = rgb(0.91, 0.61, 0.42);

function clip(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, maxWidth: number): string {
  const value = toWinAnsi(text || "");
  if (font.widthOfTextAtSize(value, size) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && font.widthOfTextAtSize(out + "…", size) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + "…";
}

export async function buildStatementPdf(
  orders: BooksOrder[],
  meta: BooksReportMeta
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${meta.storeName} — Sales statement`);
  doc.setCreator("The Mall of Projects");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pages: PDFPageLike[] = [];
  let page = doc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let y = PAGE_H - MARGIN;

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    y = PAGE_H - MARGIN;
  };

  const rule = (yy: number, width = 1) => {
    page.drawLine({
      start: { x: MARGIN, y: yy },
      end: { x: PAGE_W - MARGIN, y: yy },
      thickness: width,
      color: RULE,
    });
  };

  /* Header */
  page.drawText(clip(meta.storeName, bold, 20, 380), { x: MARGIN, y: y - 20, size: 20, font: bold, color: INK });
  const rightTitle = "SALES STATEMENT";
  page.drawText(rightTitle, {
    x: PAGE_W - MARGIN - bold.widthOfTextAtSize(rightTitle, 9),
    y: y - 14,
    size: 9,
    font: bold,
    color: ACCENT,
  });
  y -= 34;
  page.drawText(`Period: ${toWinAnsi(meta.period.label)}`, { x: MARGIN, y, size: 11, font: regular, color: MUTED });
  const generated = `Generated ${formatDateTimeEt(new Date())}`;
  page.drawText(generated, {
    x: PAGE_W - MARGIN - regular.widthOfTextAtSize(generated, 9),
    y: y + 1,
    size: 9,
    font: regular,
    color: MUTED,
  });
  y -= 18;
  rule(y, 1.5);
  y -= 34;

  /* Stats */
  const stats = [
    ["Gross sales", money(meta.summary.grossCents, meta.currency)],
    ["Orders", String(meta.summary.orders)],
    ["Average order", money(meta.summary.averageCents, meta.currency)],
    ["To ship", String(meta.summary.toShip)],
  ];
  const colW = (PAGE_W - MARGIN * 2) / 4;
  stats.forEach(([label, value], i) => {
    const x = MARGIN + i * colW;
    page.drawText(toWinAnsi(label).toUpperCase(), { x, y: y, size: 7.5, font: bold, color: MUTED });
    page.drawText(toWinAnsi(value), { x, y: y - 20, size: 16, font: bold, color: INK });
  });
  y -= 54;
  rule(y);
  y -= 26;

  /* Product mix */
  page.drawText("PRODUCT MIX", { x: MARGIN, y, size: 8.5, font: bold, color: MUTED });
  y -= 18;
  const nameW = 320;
  const unitsW = 50;
  const grossW = 90;
  const shareW = 40;
  const header = (text: string, x: number, rightEdge?: number) => {
    const w = bold.widthOfTextAtSize(text, 7.5);
    page.drawText(text, { x: rightEdge ? rightEdge - w : x, y, size: 7.5, font: bold, color: MUTED });
  };
  header("ITEM", MARGIN);
  header("UNITS", PAGE_W - MARGIN - grossW - shareW - unitsW);
  header("GROSS", PAGE_W - MARGIN - shareW, PAGE_W - MARGIN - shareW);
  header("SHARE", PAGE_W - MARGIN, PAGE_W - MARGIN);
  y -= 6;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.5, color: RULE });
  y -= 16;

  const maxProducts = 18;
  for (const line of meta.products.slice(0, maxProducts)) {
    if (y < MARGIN + 60) newPage();
    page.drawText(clip(line.name, regular, 10, nameW), { x: MARGIN, y, size: 10, font: regular, color: INK });
    const units = String(line.units);
    page.drawText(units, {
      x: PAGE_W - MARGIN - grossW - shareW + unitsW - regular.widthOfTextAtSize(units, 10),
      y,
      size: 10,
      font: regular,
      color: INK,
    });
    const gross = money(line.grossCents, meta.currency);
    page.drawText(gross, {
      x: PAGE_W - MARGIN - shareW - bold.widthOfTextAtSize(gross, 10),
      y,
      size: 10,
      font: bold,
      color: INK,
    });
    const share = `${Math.round(line.share * 100)}%`;
    page.drawText(share, {
      x: PAGE_W - MARGIN - regular.widthOfTextAtSize(share, 9),
      y,
      size: 9,
      font: regular,
      color: MUTED,
    });
    y -= 17;
  }
  if (meta.products.length > maxProducts) {
    page.drawText(`+ ${meta.products.length - maxProducts} more products (see the spreadsheet export)`, {
      x: MARGIN,
      y,
      size: 9,
      font: regular,
      color: MUTED,
    });
    y -= 17;
  }

  if (meta.months.length > 1) {
    y -= 12;
    if (y < MARGIN + 80) newPage();
    page.drawText("MONTHLY", { x: MARGIN, y, size: 8.5, font: bold, color: MUTED });
    y -= 16;
    for (const m of meta.months.slice(0, 24)) {
      if (y < MARGIN + 60) newPage();
      page.drawText(m.label, { x: MARGIN, y, size: 9.5, font: regular, color: INK });
      const n = `${m.orders} order${m.orders === 1 ? "" : "s"}`;
      page.drawText(n, { x: MARGIN + 90, y, size: 9, font: regular, color: MUTED });
      const g = money(m.grossCents, meta.currency);
      page.drawText(g, {
        x: PAGE_W - MARGIN - bold.widthOfTextAtSize(g, 9.5),
        y,
        size: 9.5,
        font: bold,
        color: INK,
      });
      y -= 15;
    }
  }

  /* Orders */
  y -= 14;
  if (y < MARGIN + 120) newPage();
  page.drawText("ORDERS", { x: MARGIN, y, size: 8.5, font: bold, color: MUTED });
  y -= 18;
  const orderCols = { date: MARGIN, code: MARGIN + 70, item: MARGIN + 140, buyer: MARGIN + 300, amount: PAGE_W - MARGIN };
  const drawOrderHeader = () => {
    const hy = y;
    const put = (text: string, x: number, rightEdge?: number) => {
      const w = bold.widthOfTextAtSize(text, 7);
      page.drawText(text, { x: rightEdge ? rightEdge - w : x, y: hy, size: 7, font: bold, color: MUTED });
    };
    put("DATE", orderCols.date);
    put("CODE", orderCols.code);
    put("ITEM", orderCols.item);
    put("BUYER", orderCols.buyer);
    put("AMOUNT", orderCols.amount, orderCols.amount);
    page.drawLine({ start: { x: MARGIN, y: hy - 5 }, end: { x: PAGE_W - MARGIN, y: hy - 5 }, thickness: 0.5, color: RULE });
    y -= 18;
  };
  drawOrderHeader();

  for (const o of orders) {
    if (y < MARGIN + 70) {
      newPage();
      drawOrderHeader();
    }
    page.drawText(isoDateEt(o.createdAt), { x: orderCols.date, y, size: 8.5, font: regular, color: INK });
    const codeLabel = `${toWinAnsi(o.orderCode || "—")}${o.source === "external_link" ? "*" : ""}`;
    page.drawText(codeLabel, { x: orderCols.code, y, size: 8.5, font: regular, color: INK });
    page.drawText(clip(o.productName || "Order", regular, 8.5, 150), { x: orderCols.item, y, size: 8.5, font: regular, color: INK });
    page.drawText(clip(o.buyerName || o.buyerEmail || "—", regular, 8.5, 150), { x: orderCols.buyer, y, size: 8.5, font: regular, color: MUTED });
    const amt = money(o.amountCents, o.currency);
    page.drawText(amt, {
      x: orderCols.amount - regular.widthOfTextAtSize(amt, 8.5),
      y,
      size: 8.5,
      font: bold,
      color: INK,
    });
    y -= 15;
  }

  /* Footers */
  const total = pages.length;
  pages.forEach((pg, index) => {
    pg.drawText(
      "Amounts are gross sales. Stripe fees and refunds appear in your Stripe dashboard.",
      { x: MARGIN, y: 36, size: 7, font: regular, color: MUTED }
    );
    pg.drawText(
      "* Sale completed on the store's own Stripe checkout (Payment Link), recorded via the connected account.",
      { x: MARGIN, y: 24, size: 7, font: regular, color: MUTED }
    );
    const label = `Page ${index + 1} of ${total}`;
    pg.drawText(label, {
      x: PAGE_W - MARGIN - regular.widthOfTextAtSize(label, 7),
      y: 24,
      size: 7,
      font: regular,
      color: MUTED,
    });
  });

  return doc.save();
}

type PDFPageLike = ReturnType<PDFDocument["addPage"]>;
