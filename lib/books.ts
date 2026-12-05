import type { StoreOrder } from "./connect";
import {
  primaryCurrency,
  productBreakdown,
  monthlyBreakdown,
  sourceBreakdown,
  summarizeBooks,
  type BooksOrder,
  type ResolvedPeriod,
} from "./books-rules";
import type { BooksReportMeta } from "./books-export";

export function toBooksOrder(o: StoreOrder): BooksOrder {
  return {
    orderCode: o.order_code,
    productName: o.product_name,
    buyerName: o.buyer_name,
    buyerEmail: o.buyer_email,
    shippingAddress: o.shipping_address,
    amountCents: o.amount_cents,
    currency: o.currency || "usd",
    createdAt: o.created_at,
    shippedAt: o.shipped_at,
    source: o.source === "external_link" ? "external_link" : "mall_checkout",
  };
}

export function buildBooksMeta(
  storeName: string,
  period: ResolvedPeriod,
  orders: BooksOrder[]
): BooksReportMeta {
  const summary = summarizeBooks(orders);
  const currency = primaryCurrency(summary);
  const grossCents = summary.grossByCurrency[currency] || 0;
  return {
    storeName,
    period,
    currency,
    summary: {
      orders: summary.orders,
      grossCents,
      averageCents: summary.orders ? Math.round(grossCents / summary.orders) : 0,
      toShip: summary.toShip,
      shipped: summary.shipped,
    },
    products: productBreakdown(orders, currency),
    months: monthlyBreakdown(orders, undefined, currency),
    sources: sourceBreakdown(orders, currency),
  };
}
