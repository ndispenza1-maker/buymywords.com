import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const { neon } = await import('@neondatabase/serverless');
const sql = neon(env.DATABASE_URL);

// Exact DDL from migrations/016_store_connect.sql, comment-free.
const stmts = [
`ALTER TABLE stores ADD COLUMN IF NOT EXISTS stripe_account_id TEXT`,
`ALTER TABLE stores ADD COLUMN IF NOT EXISTS charges_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
`ALTER TABLE stores ADD COLUMN IF NOT EXISTS payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
`ALTER TABLE stores ADD COLUMN IF NOT EXISTS connect_details_submitted BOOLEAN NOT NULL DEFAULT FALSE`,
`CREATE TABLE IF NOT EXISTS store_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  price_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
)`,
`CREATE INDEX IF NOT EXISTS idx_store_products_store ON store_products(store_id)`,
`CREATE TABLE IF NOT EXISTS store_purchases (
  stripe_session_id TEXT PRIMARY KEY,
  store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  product_id UUID,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  created_at TIMESTAMP DEFAULT NOW()
)`,
`CREATE INDEX IF NOT EXISTS idx_store_purchases_store ON store_purchases(store_id)`,
];
for (const s of stmts) {
  await sql.query(s);
  console.log('ok:', s.split('\n')[0].slice(0,72));
}
const cols = await sql`SELECT column_name FROM information_schema.columns WHERE table_name='stores' ORDER BY ordinal_position`;
console.log('\nstores columns:', cols.map(c=>c.column_name).join(', '));
const t = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'store_%' ORDER BY table_name`;
console.log('store tables:', t.map(x=>x.table_name).join(', '));
