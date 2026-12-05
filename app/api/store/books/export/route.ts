import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { getOwnerStore, listStoreOrdersForPeriod } from "@/lib/connect";
import { buildBooksMeta, toBooksOrder } from "@/lib/books";
import {
  resolvePeriod,
  parsePeriodPreset,
  buildOrdersCsv,
  buildQuickBooksCsv,
  buildXeroCsv,
  exportFilename,
  type ExportKind,
} from "@/lib/books-rules";
import { buildBooksXlsx, buildStatementPdf } from "@/lib/books-export";
import { checkUserAgent, isRateLimited } from "@/lib/security";

export const runtime = "nodejs";

const FORMATS: ExportKind[] = ["xlsx", "pdf", "csv", "quickbooks", "xero"];

const CONTENT_TYPES: Record<ExportKind, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  csv: "text/csv; charset=utf-8",
  quickbooks: "text/csv; charset=utf-8",
  xero: "text/csv; charset=utf-8",
};

/** Owner-only: download the books in the requested format. */
export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blocked = checkUserAgent(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  if (isRateLimited(`books-export:${user.id}`, 30, 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many exports. Please wait a minute." },
      { status: 429 }
    );
  }

  const params = req.nextUrl.searchParams;
  const format = (params.get("format") || "csv") as ExportKind;
  if (!FORMATS.includes(format)) {
    return NextResponse.json({ error: "Unknown export format" }, { status: 400 });
  }

  const period = resolvePeriod(parsePeriodPreset(params.get("preset")), {
    fromDate: params.get("from"),
    toDate: params.get("to"),
  });
  if (!period.valid) {
    return NextResponse.json({ error: "Pick a valid start and end date." }, { status: 400 });
  }

  try {
    const store = await getOwnerStore(user.id);
    if (!store) {
      return NextResponse.json({ error: "No store found" }, { status: 404 });
    }

    const rows = await listStoreOrdersForPeriod(store.id, period.from, period.to);
    const orders = rows.map(toBooksOrder);
    const meta = buildBooksMeta(store.store_name, period, orders);
    const filename = exportFilename(format, period, store.store_name);

    const headers = {
      "Content-Type": CONTENT_TYPES[format],
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    };

    if (format === "csv") {
      // BOM keeps Excel from mangling accents on Windows.
      const body = "\uFEFF" + buildOrdersCsv(orders);
      return new NextResponse(body, { status: 200, headers });
    }

    if (format === "quickbooks") {
      return new NextResponse(buildQuickBooksCsv(orders), { status: 200, headers });
    }

    if (format === "xero") {
      return new NextResponse(buildXeroCsv(orders), { status: 200, headers });
    }

    if (format === "xlsx") {
      const buffer = await buildBooksXlsx(orders, meta);
      return new NextResponse(new Uint8Array(buffer), { status: 200, headers });
    }

    const pdf = await buildStatementPdf(orders, meta);
    // pdf-lib returns Uint8Array<ArrayBufferLike>; Next's BodyInit types want a
    // narrower view. The bytes are a plain PDF document.
    return new NextResponse(pdf as unknown as BodyInit, { status: 200, headers });
  } catch (e) {
    console.error("Books export failed:", e);
    return NextResponse.json({ error: "Couldn't build that export." }, { status: 500 });
  }
}
