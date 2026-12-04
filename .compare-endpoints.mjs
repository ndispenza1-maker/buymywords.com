import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
for (const id of ['we_1UXTxU2ctK45EjG7p7zTRid2','we_1Uizcn2ctK45EjG7kSVmixFC']) {
  const ep = await stripe.webhookEndpoints.retrieve(id);
  const j = JSON.parse(JSON.stringify(ep));
  console.log(id);
  console.log('  application:', j.application ?? null);
  console.log('  connect:', j.connect ?? '(absent)');
  console.log('  url:', j.url);
  console.log('  events:', j.enabled_events.join(','));
}
