import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const keyId = (env.STRIPE_SECRET_KEY.match(/^(rk|sk)_(live|test)_(\w+)_/)||[]);
console.log('key mode:', keyId[2] || 'unknown');

try {
  const accts = await stripe.accounts.list({ limit: 20 });
  console.log('\nconnected accounts:', accts.data.length);
  for (const a of accts.data) {
    console.log(` - ${a.id} | ${a.country||'?'} | charges=${a.charges_enabled} payouts=${a.payouts_enabled} details=${a.details_submitted} | type=${a.type} | created=${new Date(a.created*1000).toISOString().slice(0,10)} | ${a.email||a.business_profile?.name||''}`);
    if (a.requirements?.disabled_reason) console.log('     disabled_reason:', a.requirements.disabled_reason);
    if (a.requirements?.currently_due?.length) console.log('     currently_due:', a.requirements.currently_due.join(','));
  }
} catch (e) {
  console.log('accounts.list ERROR:', e.statusCode, e.type, e.message);
}

try {
  const hooks = await stripe.webhookEndpoints.list({ limit: 20 });
  console.log('\nwebhook endpoints:', hooks.data.length);
  for (const h of hooks.data) {
    console.log(` - ${h.id} | ${h.url} | status=${h.status} | connect=${h.connect} | api=${h.api_version}`);
    console.log('     events:', (h.enabled_events||[]).join(','));
  }
} catch (e) {
  console.log('webhookEndpoints.list ERROR:', e.statusCode, e.type, e.message);
}
