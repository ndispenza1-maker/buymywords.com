import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { getOwnerStore, listStoreOrdersForPeriod } from "@/lib/connect";
import { buildBooksMeta, toBooksOrder } from "@/lib/books";
import { resolvePeriod, parsePeriodPreset } from "@/lib/books-rules";
import { checkUserAgent } from "@/lib/security";

export const runtime = "nodejs";

/** Owner-only: sales summary for the Books tab. */
export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blocked = checkUserAgent(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  const params = req.nextUrl.searchParams;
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

    return NextResponse.json({
      storeName: store.store_name,
      period,
      currency: meta.currency,
      summary: meta.summary,
      products: meta.products,
      months: meta.months,
      sources: meta.sources,
      multiCurrency:
        Object.keys(
          orders.reduce<Record<string, number>>((acc, o) => {
            acc[(o.currency || "usd").toLowerCase()] = 1;
            return acc;
          }, {})
        ).length > 1,
    });
  } catch (e) {
    console.error("Books summary failed:", e);
    return NextResponse.json({ error: "Couldn't load your books." }, { status: 500 });
  }
}
