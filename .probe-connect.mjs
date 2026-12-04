import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const { neon } = await import('@neondatabase/serverless');
const Stripe = (await import('stripe')).default;
const sql = neon(env.DATABASE_URL);
const stripe = new Stripe(env.STRIPE_SECRET_KEY);

const stores = await sql`SELECT id, store_name, stripe_account_id, charges_enabled, payouts_enabled, connect_details_submitted FROM stores WHERE stripe_account_id IS NOT NULL`;
console.log('stores with connect account:', stores.length);
for (const s of stores) {
  console.log('\n--- store', s.id, '|', s.store_name);
  console.log('db flags: charges', s.charges_enabled, 'payouts', s.payouts_enabled, 'details_submitted', s.connect_details_submitted);
  try {
    const a = await stripe.accounts.retrieve(s.stripe_account_id);
    console.log('acct', a.id, 'charges', a.charges_enabled, 'payouts', a.payouts_enabled, 'details_submitted', a.details_submitted);
    console.log('requirements.disabled_reason:', a.requirements?.disabled_reason || 'none');
    console.log('currently_due:', JSON.stringify(a.requirements?.currently_due || []));
    console.log('past_due:', JSON.stringify(a.requirements?.past_due || []));
    console.log('payouts_schedule:', a.settings?.payouts?.schedule?.interval);
    const changed = s.charges_enabled !== a.charges_enabled || s.payouts_enabled !== a.payouts_enabled || s.connect_details_submitted !== !!a.details_submitted;
    if (changed) {
      await sql`UPDATE stores SET charges_enabled=${!!a.charges_enabled}, payouts_enabled=${!!a.payouts_enabled}, connect_details_submitted=${!!a.details_submitted} WHERE id=${s.id}`;
      console.log('>> synced DB flags');
    }
  } catch (e) {
    console.log('ERROR retrieving:', e.type || '', e.message);
  }
}
const counts = await sql`SELECT (SELECT count(*) FROM store_products)::int AS products, (SELECT count(*) FROM store_purchases)::int AS purchases`;
console.log('\nrows: products', counts[0].products, 'purchases', counts[0].purchases);
