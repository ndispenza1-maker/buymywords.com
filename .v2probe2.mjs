import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const show = (e) => console.log('   ->', e.statusCode ?? '', e.code ?? e.type ?? '', String(e.message||e).split('\n')[0].slice(0,300));

const base = {
  contact_email: 'restorationgarage.io@gmail.com',
  display_name: 'Spinnlitz',
  identity: { country: 'US' },
  metadata: { mall_store_id: 'cbcba52a-41dd-4cc7-835e-fd7378aacb22', probe: 'v2-config-test' },
  include: ['configuration.merchant', 'configuration.recipient', 'requirements'],
};
const resp = { fees_collector: 'stripe', losses_collector: 'stripe' };
const merchantCP = { merchant: { capabilities: { card_payments: { requested: true } } } };
const recipientPayouts = { recipient: { capabilities: { stripe_balance: { payouts: { requested: true } } } } };

const attempts = [
  ['express + merchant only', { ...base, dashboard: 'express', defaults: { responsibilities: resp }, configuration: merchantCP }],
  ['express + merchant + recipient', { ...base, dashboard: 'express', defaults: { responsibilities: resp }, configuration: { ...merchantCP, ...recipientPayouts } }],
  ['full + merchant + recipient', { ...base, dashboard: 'full', defaults: { responsibilities: resp }, configuration: { ...merchantCP, ...recipientPayouts } }],
  ['express + platform losses', { ...base, dashboard: 'express', defaults: { responsibilities: { fees_collector: 'application', losses_collector: 'application' } }, configuration: { ...merchantCP, ...recipientPayouts } }],
];
for (const [name, args] of attempts) {
  try {
    const a = await stripe.v2.core.accounts.create(args);
    const caps = JSON.stringify({ merchant: a.configuration?.merchant?.capabilities, recipient: a.configuration?.recipient?.capabilities });
    console.log(name, 'SUCCESS ->', a.id, '| dashboard', a.dashboard, '| applied', (a.applied_configurations||[]).join(','));
    console.log('   caps:', caps.slice(0,400));
    fs.writeFileSync('/tmp/v2_account_id', a.id);
    process.exit(0);
  } catch (e) { console.log(name, 'failed'); show(e); }
}
