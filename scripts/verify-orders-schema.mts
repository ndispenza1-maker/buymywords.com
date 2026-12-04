/**
 * Apply + verify the order-fulfilment schema against the configured database.
 * Idempotent. Read-only afterwards except for one no-op UPDATE probe.
 *
 *   node --experimental-strip-types scripts/verify-orders-schema.mts
 */
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal(): Record<string, string> {
  const env: Record<string, string> = {};
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = { ...loadEnvLocal(), ...process.env } as Record<string, string>;
const { neon } = await import("@neondatabase/serverless");

if (!env.DATABASE_URL) {
  console.error("Missing DATABASE_URL (.env.local).");
  process.exit(1);
}

const sql = neon(env.DATABASE_URL);

/* 1. Apply DDL (same statements as ensureSchema / migration 017). */
await sql`ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMP`;
await sql`CREATE INDEX IF NOT EXISTS idx_store_purchases_store_created ON store_purchases(store_id, created_at DESC)`;
console.log("✓ DDL applied (shipped_at + store_created index)");

/* 2. Column must exist with the right type. */
const cols = await sql`
  SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
  WHERE table_name = 'store_purchases' AND column_name IN ('shipped_at','order_code','buyer_email','shipping_address')
  ORDER BY column_name
`;
console.table(cols);

/* 3. ANY(text[]) lookup — exact code from the backfilled test order. */
const byCode = await sql`
  SELECT order_code, product_name, buyer_email, amount_cents, created_at, shipped_at
  FROM store_purchases
  WHERE order_code = ANY(${["SGMMGC"]}::text[])
`;
console.log("✓ ANY(text[]) lookup rows:", byCode.length);
console.table(byCode);

/* 4. Store list query shape (newest first, limit). */
const recent = await sql`
  SELECT order_code, amount_cents, created_at, shipped_at
  FROM store_purchases
  WHERE store_id = ${"cbcba52a-41dd-4cc7-835e-fd7378aacb22"}
  ORDER BY created_at DESC NULLS LAST
  LIMIT 5
`;
console.log("✓ Spinnlitz recent orders:", recent.length);
console.table(recent);

/* 5. UPDATE syntax on a code that cannot exist — expect 0 rows, no mutation. */
const noop = await sql`
  UPDATE store_purchases SET shipped_at = NOW()
  WHERE store_id = ${"cbcba52a-41dd-4cc7-835e-fd7378aacb22"} AND order_code = ${"ZZZZZZ"}
  RETURNING shipped_at
`;
console.log("✓ update probe rows (expected 0):", noop.length);

/* 6. Counts the Orders tab will show. */
const counts = await sql`
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE shipped_at IS NULL)::int AS to_ship,
    COUNT(*) FILTER (WHERE shipped_at IS NOT NULL)::int AS shipped
  FROM store_purchases
  WHERE store_id = ${"cbcba52a-41dd-4cc7-835e-fd7378aacb22"}
`;
console.log("✓ Spinnlitz counts:", counts[0]);
