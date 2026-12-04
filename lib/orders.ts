import crypto from "crypto";

/**
 * Buyer-facing order codes. Short, unambiguous, easy to read over the phone
 * or type on a packing slip: no I/O/0/1, uppercase only.
 */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateOrderCode(): string {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes)
    .map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length])
    .join("");
}

export interface ShippingAddress {
  name?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
}

/** Multi-line address for printing on a label / packing slip. */
export function formatShippingAddress(
  address: ShippingAddress | null | undefined,
  name?: string | null
): string | null {
  if (!address) return null;
  const cityLine = [address.city, address.state, address.postal_code]
    .filter(Boolean)
    .join(", ");
  const parts = [
    name || address.name,
    address.line1,
    address.line2,
    cityLine,
    address.country,
  ].filter((p): p is string => !!p && p.trim().length > 0);
  return parts.length ? parts.join("\n") : null;
}

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: (currency || "usd").toUpperCase(),
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${(currency || "usd").toUpperCase()}`;
  }
}

const EMAIL_FROM =
  process.env.EMAIL_FROM || "The Mall of Projects <noreply@themallofprojects.com>";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface OrderConfirmation {
  to: string | null;
  bcc?: string | null;
  storeName: string;
  orderCode: string;
  productName: string;
  amountCents: number;
  currency: string;
  shippingAddress: string | null;
  buyerName?: string | null;
}

/**
 * Buyer receipt with the order code. Never throws — a failed email must not
 * fail the Stripe webhook (the purchase row is already recorded).
 */
export async function sendOrderConfirmation(order: OrderConfirmation): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!order.to) {
    console.warn("Order confirmation skipped: no buyer email on session", order.orderCode);
    return false;
  }
  if (!apiKey) {
    console.log(
      `⚠️  ORDER CONFIRMATION (no RESEND_API_KEY)\n   Code: ${order.orderCode}\n   To: ${order.to}\n   ${order.productName} ${formatMoney(order.amountCents, order.currency)}`
    );
    return false;
  }

  const store = escapeHtml(order.storeName);
  const product = escapeHtml(order.productName);
  const address = order.shippingAddress
    ? escapeHtml(order.shippingAddress).replace(/\n/g, "<br/>")
    : null;

  const shipBlock = address
    ? `<p style="font-size:13px;line-height:1.6;color:rgba(232,221,211,0.75);margin:0;">${address}</p>`
    : `<p style="font-size:13px;color:#E89B6B;margin:0;">No shipping address was provided — ${store} will contact you.</p>`;

  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:36px 22px;background:#1a1412;color:#e8ddd3;">
    <p style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:rgba(232,221,211,0.45);margin:0 0 6px;">${store}</p>
    <h1 style="font-size:20px;font-weight:700;margin:0 0 4px;color:#e8ddd3;">Thanks for your order</h1>
    <p style="font-size:13px;color:rgba(232,221,211,0.6);margin:0 0 22px;">Keep this email — the code below is your order reference.</p>

    <div style="background:#231b18;border:1px solid rgba(232,221,211,0.14);border-radius:12px;padding:18px;text-align:center;margin-bottom:22px;">
      <p style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(232,221,211,0.45);margin:0 0 8px;">Order code</p>
      <p style="font-size:30px;font-weight:700;letter-spacing:0.18em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#E89B6B;margin:0;">${order.orderCode}</p>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:22px;">
      <tr>
        <td style="font-size:13px;color:rgba(232,221,211,0.75);padding:6px 0;">${product}</td>
        <td style="font-size:13px;color:#e8ddd3;text-align:right;padding:6px 0;">${formatMoney(order.amountCents, order.currency)}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#e8ddd3;font-weight:600;padding:10px 0 0;border-top:1px solid rgba(232,221,211,0.14);">Total</td>
        <td style="font-size:13px;color:#e8ddd3;font-weight:600;text-align:right;padding:10px 0 0;border-top:1px solid rgba(232,221,211,0.14);">${formatMoney(order.amountCents, order.currency)}</td>
      </tr>
    </table>

    <p style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(232,221,211,0.45);margin:0 0 6px;">Ship to</p>
    ${shipBlock}

    <p style="font-size:12px;color:rgba(232,221,211,0.4);margin:26px 0 0;line-height:1.6;">
      Payment was processed by ${store} through Stripe. Questions about your order? Reply to this email and it reaches the store.
    </p>
  </div>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: order.to,
        ...(order.bcc && order.bcc.toLowerCase() !== order.to.toLowerCase()
          ? { bcc: order.bcc }
          : {}),
        reply_to: order.bcc || undefined,
        subject: `Order ${order.orderCode} — ${order.storeName}`,
        html,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("Resend rejected order confirmation:", res.status, body.slice(0, 300));
      return false;
    }
    return true;
  } catch (e) {
    console.error("Order confirmation send failed:", e);
    return false;
  }
}
