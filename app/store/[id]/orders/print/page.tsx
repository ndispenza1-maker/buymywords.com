import { getAuthUser } from "@/lib/auth";
import { getSQL } from "@/lib/db";
import { redirect, notFound } from "next/navigation";
import { getStoreOrdersByCodes, listStoreOrders } from "@/lib/connect";
import { parseOrderCodes, parseShipFilter } from "@/lib/order-rules";
import { formatMoney } from "@/lib/orders";
import PrintButton from "@/components/PrintButton";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function printDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default async function PrintOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ codes?: string; filter?: string }>;
}) {
  const { id } = await params;
  const { codes: codesParam, filter: filterParam } = await searchParams;

  const user = await getAuthUser();
  if (!user) redirect("/login");

  if (!UUID_RE.test(id)) notFound();

  const sql = getSQL();
  const stores = await sql`
    SELECT id, user_id, store_name
    FROM stores
    WHERE user_id = ${id} OR id = ${id}
    LIMIT 1
  `;

  if (!stores[0]) notFound();
  const store = stores[0];

  if (store.user_id !== user.id) {
    redirect(`/store/${store.user_id}`);
  }

  const codes = parseOrderCodes(codesParam, 100);
  const orders = codes.length
    ? await getStoreOrdersByCodes(store.id as string, codes)
    : await listStoreOrders(store.id as string, parseShipFilter(filterParam), 100);

  const storeName = store.store_name as string;
  const backHref = `/store/${store.user_id}/orders`;

  return (
    <div className="print-page">
      <style>{`
        .print-page { background: #fff; color: #111; min-height: 100vh; }
        .print-wrap { max-width: 760px; margin: 0 auto; padding: 28px 24px 60px; }
        .slip {
          background: #fff; color: #111;
          border: 1px solid #e2e2e2; border-radius: 10px;
          padding: 26px 28px; margin-bottom: 22px;
        }
        .slip-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
        .slip-address { white-space: pre-line; line-height: 1.55; }
        @media print {
          @page { margin: 14mm; }
          html, body { background: #fff !important; color: #111 !important; }
          [data-no-print] { display: none !important; }
          .print-wrap { max-width: none; padding: 0; }
          .slip {
            border: none; border-radius: 0; padding: 0 0 20mm 0;
            margin: 0; page-break-after: always; break-after: page;
          }
          .slip:last-child { page-break-after: auto; break-after: auto; padding-bottom: 0; }
        }
      `}</style>

      <div className="print-wrap">
        <div
          data-no-print
          style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            gap: 12, flexWrap: "wrap", marginBottom: 24,
          }}
        >
          <div>
            <a href={backHref} style={{ fontSize: 13, color: "#555", textDecoration: "none" }}>
              ← Back to orders
            </a>
            <h1 style={{ fontSize: 20, fontWeight: 700, margin: "6px 0 0" }}>
              {codes.length ? `${orders.length} packing slip${orders.length === 1 ? "" : "s"}` : "Packing slips"}
            </h1>
            <p style={{ fontSize: 13, color: "#666", margin: "2px 0 0" }}>
              {storeName} — {orders.length} order{orders.length === 1 ? "" : "s"}
            </p>
          </div>
          <PrintButton label="🖨 Print" />
        </div>

        {orders.length === 0 ? (
          <p style={{ fontSize: 14, color: "#666" }}>No orders to print.</p>
        ) : (
          orders.map((o) => (
            <section className="slip" key={o.order_code || o.stripe_session_id}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "2px solid #111", paddingBottom: 10 }}>
                <p style={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", margin: 0 }}>
                  {storeName}
                </p>
                <p style={{ fontSize: 11, color: "#555", margin: 0 }}>Packing slip · {printDate(o.created_at)}</p>
              </div>

              <div style={{ margin: "20px 0 6px" }}>
                <p style={{ fontSize: 10, letterSpacing: "0.16em", textTransform: "uppercase", color: "#666", margin: "0 0 4px" }}>
                  Order code
                </p>
                <p className="slip-code" style={{ fontSize: 34, fontWeight: 700, letterSpacing: "0.16em", margin: 0 }}>
                  {o.order_code || "—"}
                </p>
              </div>

              <div style={{ display: "flex", gap: 40, flexWrap: "wrap", marginTop: 22 }}>
                <div style={{ minWidth: 240, flex: 1 }}>
                  <p style={{ fontSize: 10, letterSpacing: "0.16em", textTransform: "uppercase", color: "#666", margin: "0 0 6px" }}>
                    Ship to
                  </p>
                  <p className="slip-address" style={{ fontSize: 14, margin: 0 }}>
                    {o.shipping_address || "No shipping address provided"}
                  </p>
                </div>
                <div style={{ minWidth: 200 }}>
                  <p style={{ fontSize: 10, letterSpacing: "0.16em", textTransform: "uppercase", color: "#666", margin: "0 0 6px" }}>
                    Contact
                  </p>
                  <p style={{ fontSize: 13, margin: 0 }}>{o.buyer_name || "Buyer"}</p>
                  <p style={{ fontSize: 13, margin: 0, color: "#444" }}>{o.buyer_email || "—"}</p>
                </div>
              </div>

              <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 26 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "#666", borderBottom: "1px solid #ddd", padding: "0 0 6px" }}>
                      Item
                    </th>
                    <th style={{ textAlign: "center", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "#666", borderBottom: "1px solid #ddd", padding: "0 0 6px", width: 60 }}>
                      Qty
                    </th>
                    <th style={{ textAlign: "right", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "#666", borderBottom: "1px solid #ddd", padding: "0 0 6px", width: 90 }}>
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ fontSize: 14, padding: "10px 0" }}>{o.product_name || "Order"}</td>
                    <td style={{ fontSize: 14, textAlign: "center", padding: "10px 0" }}>{o.quantity ?? 1}</td>
                    <td style={{ fontSize: 14, textAlign: "right", padding: "10px 0" }}>
                      {formatMoney(o.amount_cents, o.currency)}
                    </td>
                  </tr>
                </tbody>
              </table>

              <p style={{ fontSize: 11, color: "#777", margin: "22px 0 0", borderTop: "1px solid #eee", paddingTop: 10 }}>
                Paid — no amount due. Questions? Reply to the order email and it reaches the store.
              </p>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
