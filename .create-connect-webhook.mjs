import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const URL_ = 'https://www.themallofprojects.com/api/webhooks/stripe';
const EVENTS = ['checkout.session.completed', 'account.updated'];

const existing = await stripe.webhookEndpoints.list({ limit: 100 });
const already = existing.data.find(h => h.url === URL_ && h.connect === true);
if (already) {
  console.log('connect endpoint already exists:', already.id, 'status', already.status);
  process.exit(0);
}
const ep = await stripe.webhookEndpoints.create({ url: URL_, enabled_events: EVENTS, connect: true, description: 'Mall Connect: store purchases + account status' });
console.log('created:', ep.id, '| connect:', ep.connect, '| status:', ep.status, '| events:', ep.enabled_events.join(','));
fs.writeFileSync('/tmp/.mall_whsec', ep.secret, { mode: 0o600 });
console.log('secret captured to temp file (not printed)');
