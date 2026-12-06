import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { getOwnerStore, listStoreOrders, setOrderShipped } from "@/lib/connect";
import { formatMoney } from "@/lib/orders";
import { parseShipFilter, normalizeOrderCode, summarizeOrders } from "@/lib/order-rules";
import { checkUserAgent, isRateLimited } from "@/lib/security";

export const runtime = "nodejs";

/** Owner-only: fulfilment list for the Orders tab. */
export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const store = await getOwnerStore(user.id);
    if (!store) {
      return NextResponse.json({ error: "No store found" }, { status: 404 });
    }

    const filter = parseShipFilter(req.nextUrl.searchParams.get("status"));
    // Always read everything for accurate summary counts; filter in the client.
    const orders = await listStoreOrders(store.id, "all", 500);

    return NextResponse.json({
      storeName: store.store_name,
      filter,
      summary: summarizeOrders(orders),
      orders: orders.map((o) => ({
        orderCode: o.order_code,
        productName: o.product_name,
        quantity: o.quantity ?? 1,
        buyerName: o.buyer_name,
        buyerEmail: o.buyer_email,
        shippingAddress: o.shipping_address,
        amountCents: o.amount_cents,
        amount: formatMoney(o.amount_cents, o.currency),
        currency: o.currency,
        createdAt: o.created_at,
        shippedAt: o.shipped_at,
        source: o.source === "external_link" ? "external_link" : "mall_checkout",
      })),
    });
  } catch (e) {
    console.error("Orders list failed:", e);
    return NextResponse.json({ error: "Couldn't load orders." }, { status: 500 });
  }
}

/** Owner-only: mark an order shipped (or undo). Body: { order_code, shipped } */
export async function PATCH(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blocked = checkUserAgent(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  if (isRateLimited(`order-ship:${user.id}`, 60, 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many updates. Please wait a moment." },
      { status: 429 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const code = normalizeOrderCode(body.order_code);
  if (!code) {
    return NextResponse.json({ error: "Invalid order code" }, { status: 400 });
  }
  const shipped = body.shipped !== false;

  try {
    const store = await getOwnerStore(user.id);
    if (!store) {
      return NextResponse.json({ error: "No store found" }, { status: 404 });
    }

    const result = await setOrderShipped(store.id, code, shipped);
    if (!result.ok) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, orderCode: code, shippedAt: result.shippedAt });
  } catch (e) {
    console.error("Order update failed:", e);
    return NextResponse.json({ error: "Couldn't update that order." }, { status: 500 });
  }
}
