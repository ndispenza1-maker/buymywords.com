import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { createProduct, deleteProduct } from "@/lib/connect";
import { checkUserAgent, isRateLimited } from "@/lib/security";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner: add a product. */
export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blocked = checkUserAgent(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  if (isRateLimited(`product-create:${user.id}`, 20, 5 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many changes. Please wait a minute." },
      { status: 429 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const storeId = typeof body.store_id === "string" ? body.store_id : "";
  if (!UUID_RE.test(storeId)) {
    return NextResponse.json({ error: "Invalid store" }, { status: 400 });
  }

  const result = await createProduct(user.id, storeId, {
    name: body.name,
    description: body.description,
    price: body.price,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, id: result.id }, { status: 201 });
}

/** Owner: remove a product. Query: ?store_id=...&product_id=... */
export async function DELETE(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const storeId = req.nextUrl.searchParams.get("store_id") || "";
  const productId = req.nextUrl.searchParams.get("product_id") || "";
  if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
    return NextResponse.json({ error: "Invalid product" }, { status: 400 });
  }

  const result = await deleteProduct(user.id, storeId, productId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}
