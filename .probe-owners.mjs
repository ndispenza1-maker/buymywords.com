import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const { neon } = await import('@neondatabase/serverless');
const sql = neon(env.DATABASE_URL);
const rows = await sql`SELECT s.id, s.store_name, u.email FROM stores s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.store_name`;
for (const r of rows) console.log(`${r.store_name} | ${r.id} | ${r.email||'?'}`);
