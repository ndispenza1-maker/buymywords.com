import { NextRequest, NextResponse } from "next/server";
import { getStripe, PRICE_TIERS } from "@/lib/stripe";
import { LETTY_PRICE_CENTS, grantPaidCredit, recordPurchase } from "@/lib/letty-challenge";
import { recordStorePurchase, getStoreContact, getStoreByStripeAccountId, describeCheckoutSessionItems } from "@/lib/connect";
import { classifyCheckoutSession } from "@/lib/order-rules";
import { formatShippingAddress, sendOrderConfirmation } from "@/lib/orders";
import { getSQL } from "@/lib/db";
import Stripe from "stripe";

// Stripe sends raw body — disable Next.js body parsing
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const stripe = getStripe();
  const sql = getSQL();

  const body = await request.text();
  const sig = request.headers.get("stripe-signature");

  // Two endpoints point here: the platform endpoint (subscriptions) and the
  // Connect endpoint (connected-account events). Each has its own signing
  // secret, so try both and accept whichever verifies.
  const webhookSecrets = [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
  ].filter((s): s is string => !!s);

  if (!webhookSecrets.length) {
    console.error("No Stripe webhook secret configured — rejecting webhook");
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  if (!sig) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  let event: Stripe.Event | null = null;
  for (const secret of webhookSecrets) {
    try {
      event = stripe.webhooks.constructEvent(body, sig, secret);
      break;
    } catch {
      // try the next secret
    }
  }

  if (!event) {
    console.error("Webhook signature failed for all configured secrets");
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;

      // Connect store purchase: direct charge on a store's connected account.
      // Tagged sessions are the Mall's own checkout; untagged paid sessions on a
      // connected account are the store's own Stripe links. Record both — the
      // books must never silently undercount a sale.
      const purchaseSource = classifyCheckoutSession({
        hasConnectedAccount: !!event.account,
        metadataKind: session.metadata?.kind ?? null,
        mode: session.mode,
        paymentStatus: session.payment_status,
      });

      if (purchaseSource) {
        const accountId = event.account as string;
        const storeId =
          purchaseSource === "mall_checkout"
            ? session.metadata?.store_id ?? null
            : (await getStoreByStripeAccountId(accountId))?.id ?? null;

        if (storeId) {
          const shippingDetails = session.collected_information?.shipping_details ?? null;
          const shipping = formatShippingAddress(
            shippingDetails?.address ?? null,
            shippingDetails?.name ?? session.customer_details?.name ?? null
          );
          const buyerEmail = session.customer_details?.email ?? null;
          let productName = session.metadata?.product_name ?? null;
          if (!productName && purchaseSource === "external_link") {
            productName = (await describeCheckoutSessionItems(session.id, accountId)) ?? "External sale";
          }

          const result = await recordStorePurchase({
            sessionId: session.id,
            storeId,
            productId: session.metadata?.product_id ?? null,
            amountCents: session.amount_total ?? 0,
            currency: session.currency ?? "usd",
            buyerEmail,
            buyerName: session.customer_details?.name ?? null,
            shippingAddress: shipping,
            productName,
            quantity: Math.max(1, Number(session.metadata?.quantity) || 1),
            source: purchaseSource,
          });

          // Buyer receipts only for the Mall's own checkout. A store's own
          // Stripe links may already email their own receipt; a second one from
          // the Mall would confuse their customer.
          if (result.inserted && result.orderCode && purchaseSource === "mall_checkout") {
            const contact = await getStoreContact(storeId);
            await sendOrderConfirmation({
              to: buyerEmail,
              bcc: contact.email,
              storeName: contact.name,
              orderCode: result.orderCode,
              productName: productName ?? "Your order",
              amountCents: session.amount_total ?? 0,
              currency: session.currency ?? "usd",
              shippingAddress: shipping,
              buyerName: session.customer_details?.name ?? null,
            });
          }
        }
        break;
      }

      const userId = session.metadata?.mall_user_id;
      const tier = session.metadata?.tier;
      const subscriptionId = session.subscription as string;
      const customerId = session.customer as string;

      // Letty's Challenge: $1.99 one-time try. Idempotent with the return-trip verify.
      if (userId && session.metadata?.kind === "letty_credit" && session.payment_status === "paid") {
        const firstTime = await recordPurchase(session.id, userId, session.amount_total ?? LETTY_PRICE_CENTS);
        if (firstTime) await grantPaidCredit(userId);
        break;
      }

      if (userId && subscriptionId) {
        // Get the subscription to find the price
        const sub = await stripe.subscriptions.retrieve(subscriptionId);
        const priceId = sub.items.data[0]?.price.id || null;
        const resolvedTier = tier || (priceId && PRICE_TIERS[priceId]?.tier) || null;

        await sql`
          UPDATE users SET
            stripe_customer_id = ${customerId},
            subscription_id = ${subscriptionId},
            subscription_status = 'active',
            subscription_price_id = ${priceId},
            subscription_tier = ${resolvedTier},
            profile_complete = true
          WHERE id = ${userId}
        `;
      }
      break;
    }

    case "customer.subscription.updated": {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = sub.customer as string;
      const status = sub.status; // active, past_due, canceled, etc.
      const priceId = sub.items.data[0]?.price.id || null;
      const tier = priceId ? PRICE_TIERS[priceId]?.tier || null : null;

      await sql`
        UPDATE users SET
          subscription_status = ${status === "active" || status === "trialing" ? "active" : status},
          subscription_price_id = ${priceId},
          subscription_tier = ${tier},
          subscription_id = ${sub.id}
        WHERE stripe_customer_id = ${customerId}
      `;
      break;
    }

    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = sub.customer as string;

      await sql`
        UPDATE users SET
          subscription_status = 'canceled',
          subscription_tier = NULL,
          subscription_id = NULL,
          subscription_price_id = NULL
        WHERE stripe_customer_id = ${customerId}
      `;
      break;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId = invoice.customer as string;

      await sql`
        UPDATE users SET subscription_status = 'past_due'
        WHERE stripe_customer_id = ${customerId}
      `;
      break;
    }

    case "account.updated": {
      // Connect: keep the store row's payment flags in sync with Stripe.
      // v2 accounts don't expose the v1 boolean flags, so skip those — the
      // payments page refresh (/api/connect/status?refresh=1) is the source
      // of truth for v2 and reads the capability statuses directly.
      const account = event.data.object as Stripe.Account;
      if (typeof account.charges_enabled !== "boolean") break;
      await sql`
        UPDATE stores SET
          charges_enabled = ${!!account.charges_enabled},
          payouts_enabled = ${!!account.payouts_enabled},
          connect_details_submitted = ${!!account.details_submitted}
        WHERE stripe_account_id = ${account.id}
      `;
      break;
    }
  }

  return NextResponse.json({ received: true });
}
