import fs from 'node:fs';
const env = {};
for (const line of fs.readFileSync('.env.local','utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g,'');
}
const Stripe = (await import('stripe')).default;
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const ep = await stripe.webhookEndpoints.retrieve('we_1Uizcn2ctK45EjG7kSVmixFC');
const { secret, ...safe } = JSON.parse(JSON.stringify(ep));
console.log(JSON.stringify(safe, null, 1));
