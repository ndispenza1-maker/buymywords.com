import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
// Safe permission probe: invalid URL => 400 if allowed, 403 if key lacks write.
try {
  await stripe.webhookEndpoints.create({ url: 'not-a-url', enabled_events: [] });
  console.log('UNEXPECTED: endpoint created');
} catch (e) {
  console.log('webhook write probe:', e.statusCode, e.type, e.message);
}
// Can we read the platform balance / account? (sanity)
try {
  const acct = await stripe.accounts.retrieve();
  console.log('platform acct:', acct.id, 'charges', acct.charges_enabled, 'payouts', acct.payouts_enabled, 'country', acct.country, 'type', acct.type);
  console.log('platform capabilities:', Object.keys(acct.capabilities||{}).join(','));
} catch (e) { console.log('platform retrieve ERROR:', e.statusCode, e.message); }
