import { NextRequest, NextResponse } from "next/server";
import { createStoreCheckout } from "@/lib/connect";
import { checkUserAgent, isRateLimited } from "@/lib/security";

export const runtime = "nodejs";

const DEFAULT_ORIGIN = "https://www.themallofprojects.com";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public buyer path: create a Checkout Session on the store's connected account
 * and return its URL. No auth — anyone can buy from a live store.
 */
export async function POST(req: NextRequest) {
  const blocked = checkUserAgent(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const storeId = typeof body.store_id === "string" ? body.store_id : "";
  const productId = typeof body.product_id === "string" ? body.product_id : "";
  const quantity =
    typeof body.quantity === "number" || typeof body.quantity === "string"
      ? body.quantity
      : undefined;

  if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
    return NextResponse.json({ error: "Invalid product" }, { status: 400 });
  }

  if (isRateLimited(`store-checkout:${storeId}`, 40, 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many checkout attempts. Please wait a moment." },
      { status: 429 }
    );
  }

  const origin = req.headers.get("origin") || DEFAULT_ORIGIN;

  const result = await createStoreCheckout({ storeId, productId, origin, quantity });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status || 400 });
  }

  return NextResponse.json({ url: result.url });
}
