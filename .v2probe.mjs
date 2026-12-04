import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const show = (e) => console.log('   ->', e.statusCode ?? '', e.code ?? e.type ?? '', String(e.message||e).split('\n')[0].slice(0,220));

try {
  const l = await stripe.v2.core.accounts.list({ limit: 1 });
  console.log('v2 list OK, accounts:', l.data.length);
} catch (e) { console.log('v2 list FAILED'); show(e); }

const base = {
  contact_email: 'restorationgarage.io@gmail.com',
  display_name: 'Spinnlitz',
  identity: { country: 'US' },
  metadata: { mall_store_id: 'cbcba52a-41dd-4cc7-835e-fd7378aacb22', probe: 'v2-config-test' },
  include: ['configuration.merchant', 'requirements'],
};
const configs = [
  { name: 'express/stripe-losses', args: { ...base, dashboard: 'express',
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true }, stripe_balance: { payouts: { requested: true } } } } } } },
  { name: 'full/stripe-losses', args: { ...base, dashboard: 'full',
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true }, stripe_balance: { payouts: { requested: true } } } } } } },
];
for (const c of configs) {
  try {
    const acct = await stripe.v2.core.accounts.create(c.args);
    console.log(c.name, 'SUCCESS ->', acct.id, '| dashboard', acct.dashboard, '| applied', (acct.applied_configurations||[]).join(','));
    fs.writeFileSync('/tmp/v2_account_id', acct.id);
    break;
  } catch (e) { console.log(c.name, 'failed'); show(e); }
}
