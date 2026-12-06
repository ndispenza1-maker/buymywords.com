"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { matchesShipFilter, summarizeOrders, type ShipFilter } from "@/lib/order-rules";

type Order = {
  orderCode: string | null;
  productName: string | null;
  quantity: number;
  buyerName: string | null;
  buyerEmail: string | null;
  shippingAddress: string | null;
  amountCents: number;
  amount: string;
  currency: string;
  createdAt: string | null;
  shippedAt: string | null;
  source: "mall_checkout" | "external_link";
};

interface OrdersPanelProps {
  storeUserId: string;
  storePath: string;
}

const TABS: { key: ShipFilter; label: string }[] = [
  { key: "to_ship", label: "To ship" },
  { key: "shipped", label: "Shipped" },
  { key: "all", label: "All" },
];

function shortDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function OrdersPanel({ storeUserId, storePath }: OrdersPanelProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ShipFilter>("to_ship");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/store/orders?status=all");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't load your orders.");
        return;
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch {
      setError("Couldn't load your orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(
    () => summarizeOrders(orders.map((o) => ({ amount_cents: o.amountCents, shipped_at: o.shippedAt }))),
    [orders]
  );
  const visible = useMemo(
    () =>
      orders.filter((o) =>
        matchesShipFilter({ amount_cents: o.amountCents, shipped_at: o.shippedAt }, tab)
      ),
    [orders, tab]
  );

  const toggle = (code: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const updateShipped = async (codes: string[], shipped: boolean) => {
    for (const code of codes) {
      const res = await fetch("/api/store/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_code: code, shipped }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't update that order.");
      setOrders((prev) =>
        prev.map((o) =>
          o.orderCode === code ? { ...o, shippedAt: data.shippedAt ?? null } : o
        )
      );
    }
  };

  const markOne = async (code: string, shipped: boolean) => {
    setBusyCode(code);
    setError("");
    try {
      await updateShipped([code], shipped);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(code);
        return next;
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyCode(null);
    }
  };

  const markSelected = async () => {
    if (!selected.size || bulkBusy) return;
    setBulkBusy(true);
    setError("");
    try {
      await updateShipped([...selected], true);
      setSelected(new Set());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBulkBusy(false);
    }
  };

  const selectedCodes = [...selected];
  const printSelectedUrl = `/store/${storeUserId}/orders/print?codes=${encodeURIComponent(
    selectedCodes.join(",")
  )}`;
  const printToShipUrl = `/store/${storeUserId}/orders/print?filter=to_ship`;

  const cardStyle = {
    background: "var(--bg-card)",
    border: "1px solid var(--border)",
    borderRadius: 16,
  } as const;

  if (loading) {
    return (
      <main className="max-w-3xl mx-auto px-6 pt-20 pb-10">
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Loading your orders…
        </p>
      </main>
    );
  }

  return (
    <main className="max-w-3xl mx-auto px-6 pt-20 pb-8">
      <div className="mb-6">
        <a
          href={storePath}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold no-underline"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text)" }}
        >
          ← Back to your store
        </a>
        <h1 className="text-2xl font-bold mt-4" style={{ color: "var(--text)" }}>
          Orders
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
          Print packing slips, mark orders shipped. Buyers get their order code by email.
        </p>
      </div>

      {error && (
        <div
          className="rounded-xl px-4 py-3 mb-5 text-sm"
          style={{ background: "var(--bg)", border: "1px solid var(--border)", color: "#E85D27" }}
        >
          {error}
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        {[
          { label: "To ship", value: String(summary.toShip) },
          { label: "Shipped", value: String(summary.shipped) },
          { label: "Total sales", value: (summary.revenueCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) },
        ].map((s) => (
          <div key={s.label} className="px-4 py-3" style={cardStyle}>
            <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              {s.label}
            </p>
            <p className="text-lg font-bold mt-0.5" style={{ color: "var(--text)" }}>
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Tabs + print-all */}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div className="flex items-center gap-1.5">
          {TABS.map((t) => {
            const n =
              t.key === "all"
                ? summary.count
                : t.key === "shipped"
                ? summary.shipped
                : summary.toShip;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold border-none cursor-pointer"
                style={{
                  background: active ? "var(--accent)" : "var(--bg-card)",
                  color: active ? "var(--text-inverse)" : "var(--text-muted)",
                  border: active ? "1px solid transparent" : "1px solid var(--border)",
                }}
              >
                {t.label} ({n})
              </button>
            );
          })}
        </div>
        {summary.toShip > 0 && (
          <a
            href={printToShipUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-1.5 rounded-full text-xs font-semibold no-underline"
            style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text)" }}
          >
            🖨 Print all to ship ({summary.toShip})
          </a>
        )}
      </div>

      {/* Bulk bar */}
      {selected.size > 0 && (
        <div
          className="flex items-center justify-between gap-3 flex-wrap rounded-xl px-4 py-3 mb-4"
          style={{ background: "var(--bg-card)", border: "1px solid var(--accent)" }}
        >
          <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            {selected.size} selected
          </p>
          <div className="flex items-center gap-2">
            <a
              href={printSelectedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-1.5 rounded-full text-xs font-semibold no-underline"
              style={{ background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
            >
              🖨 Print selected
            </a>
            <button
              onClick={markSelected}
              disabled={bulkBusy}
              className="px-4 py-1.5 rounded-full text-xs font-semibold border-none cursor-pointer disabled:opacity-50"
              style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
            >
              {bulkBusy ? "Marking…" : "Mark shipped"}
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="px-3 py-1.5 rounded-full text-xs font-semibold border-none cursor-pointer bg-transparent"
              style={{ color: "var(--text-muted)" }}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Orders */}
      {visible.length === 0 ? (
        <div className="p-6 text-center" style={cardStyle}>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {tab === "to_ship"
              ? "Nothing waiting to ship. Nice."
              : tab === "shipped"
              ? "No orders marked shipped yet."
              : "No orders yet. When someone buys, it lands here."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visible.map((o) => {
            const code = o.orderCode || "";
            const shipped = !!o.shippedAt;
            return (
              <li key={code || o.createdAt || Math.random()} className="p-4" style={cardStyle}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(code)}
                    onChange={() => toggle(code)}
                    className="mt-1.5 cursor-pointer"
                    aria-label={`Select order ${code}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span
                          className="text-base font-bold tracking-widest"
                          style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", color: "var(--text)" }}
                        >
                          {code || "—"}
                        </span>
                        <span
                          className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full"
                          style={{
                            background: shipped ? "rgba(47,158,68,0.14)" : "rgba(232,155,107,0.16)",
                            color: shipped ? "#2f9e44" : "var(--sunset-warm)",
                          }}
                        >
                          {shipped ? `Shipped ${shortDate(o.shippedAt)}` : "To ship"}
                        </span>
                        {o.source === "external_link" && (
                          <span
                            className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full"
                            style={{ background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text-muted)" }}
                          >
                            External link
                          </span>
                        )}
                      </div>
                      <span className="text-sm font-bold" style={{ color: "var(--text)" }}>
                        {o.amount}
                      </span>
                    </div>

                    <p className="text-sm mt-1" style={{ color: "var(--text)" }}>
                      {o.productName || "Order"}
                      {(o.quantity ?? 1) > 1 && ` × ${o.quantity}`}
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {" · "}
                        {shortDate(o.createdAt)}
                      </span>
                    </p>

                    <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
                      {o.buyerName || "Buyer"}
                      {o.buyerEmail ? ` · ${o.buyerEmail}` : ""}
                    </p>

                    {o.shippingAddress ? (
                      <pre
                        className="text-xs mt-2 whitespace-pre-wrap font-sans m-0 p-2.5 rounded-lg"
                        style={{ background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
                      >
                        {o.shippingAddress}
                      </pre>
                    ) : (
                      <p className="text-xs mt-2" style={{ color: "var(--sunset-warm)" }}>
                        No shipping address on this order.
                      </p>
                    )}

                    <div className="flex items-center gap-3 mt-3">
                      {code && (
                        <a
                          href={`/store/${storeUserId}/orders/print?codes=${encodeURIComponent(code)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold no-underline"
                          style={{ color: "var(--text)" }}
                        >
                          🖨 Print slip
                        </a>
                      )}
                      <button
                        onClick={() => markOne(code, !shipped)}
                        disabled={busyCode === code}
                        className="text-xs font-semibold bg-transparent border-none cursor-pointer disabled:opacity-50"
                        style={{ color: shipped ? "var(--text-muted)" : "var(--accent-text, var(--accent))" }}
                      >
                        {busyCode === code ? "…" : shipped ? "Undo shipped" : "✓ Mark shipped"}
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-8">
        <a
          href={storePath}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold no-underline"
          style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
        >
          Done — open your store →
        </a>
      </div>
    </main>
  );
}
