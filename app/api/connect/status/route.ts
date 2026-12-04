import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { getPaymentsView, formatCents } from "@/lib/connect";

export const runtime = "nodejs";

/** Owner-only: connect status + product list for the Payments page. */
export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";

  try {
    const view = await getPaymentsView(user.id, refresh);
    if (!view) {
      return NextResponse.json({ error: "No store found" }, { status: 404 });
    }

    return NextResponse.json({
      storeName: view.store.store_name,
      status: view.status,
      products: view.products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        priceCents: p.price_cents,
        price: formatCents(p.price_cents),
        active: p.active,
      })),
    });
  } catch (e) {
    console.error("Connect status failed:", e);
    return NextResponse.json({ error: "Couldn't load payment status." }, { status: 500 });
  }
}
