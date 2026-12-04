import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const { neon } = await import('@neondatabase/serverless');
const sql = neon(env.DATABASE_URL);
const host = (env.DATABASE_URL.match(/@([^/]+)\//)||[])[1] || 'unknown';
console.log('db host:', host);
const cols = await sql`SELECT column_name, data_type FROM information_schema.columns WHERE table_name='stores' ORDER BY ordinal_position`;
console.log('stores columns:', cols.map(c=>c.column_name).join(', '));
const tables = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name`;
console.log('tables:', tables.map(t=>t.table_name).join(', '));
const stores = await sql`SELECT id, store_name FROM stores ORDER BY id LIMIT 20`;
console.log('store count:', stores.length);
for (const s of stores) console.log(' -', s.id, '|', s.store_name);
