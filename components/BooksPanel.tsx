"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PeriodPreset } from "@/lib/books-rules";

type BooksData = {
  period: { preset: PeriodPreset; from: string | null; to: string | null; label: string; valid: boolean };
  currency: string;
  summary: { orders: number; grossCents: number; averageCents: number; toShip: number; shipped: number };
  products: { name: string; units: number; grossCents: number; share: number }[];
  months: { key: string; label: string; orders: number; grossCents: number }[];
  sources: { source: "mall_checkout" | "external_link"; orders: number; grossCents: number }[];
  multiCurrency: boolean;
};

interface BooksPanelProps {
  storeUserId: string;
  storePath: string;
}

const PRESETS: { key: PeriodPreset; label: string }[] = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "this_year", label: "This year" },
  { key: "all", label: "All time" },
  { key: "custom", label: "Custom" },
];

function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: (currency || "usd").toUpperCase(),
    }).format((cents || 0) / 100);
  } catch {
    return `$${((cents || 0) / 100).toFixed(2)}`;
  }
}

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function BooksPanel({ storeUserId, storePath }: BooksPanelProps) {
  const [preset, setPreset] = useState<PeriodPreset>("this_month");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [data, setData] = useState<BooksData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const query = useMemo(() => {
    const p = new URLSearchParams({ preset });
    if (preset === "custom") {
      p.set("from", fromDate);
      p.set("to", toDate);
    }
    return p.toString();
  }, [preset, fromDate, toDate]);

  const customIncomplete = preset === "custom" && (!fromDate || !toDate);

  const load = useCallback(async () => {
    if (customIncomplete) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/store/books?${query}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Couldn't load your books.");
        return;
      }
      setData(json);
    } catch {
      setError("Couldn't load your books.");
    } finally {
      setLoading(false);
    }
  }, [query, customIncomplete]);

  useEffect(() => {
    load();
  }, [load]);

  const choosePreset = (key: PeriodPreset) => {
    setPreset(key);
    if (key === "custom" && (!fromDate || !toDate)) {
      const now = new Date();
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      setFromDate(fmt(first));
      setToDate(todayInput());
    }
  };

  const cardStyle = {
    background: "var(--bg-card)",
    border: "1px solid var(--border)",
    borderRadius: 16,
  } as const;

  const currency = data?.currency || "usd";
  const exports: { format: string; label: string; primary?: boolean }[] = [
    { format: "xlsx", label: "XLSX", primary: true },
    { format: "pdf", label: "PDF statement", primary: true },
    { format: "csv", label: "CSV (full ledger)", primary: true },
    { format: "quickbooks", label: "QuickBooks CSV" },
    { format: "xero", label: "Xero CSV" },
  ];

  return (
    <main className="max-w-3xl mx-auto px-6 pt-20 pb-8">
      <div className="mb-6">
        <div className="flex items-center gap-2 flex-wrap">
          <a
            href={storePath}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold no-underline"
            style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text)" }}
          >
            ← Back to your store
          </a>
          <a
            href={`${storePath}/orders`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold no-underline"
            style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text)" }}
          >
            📦 Orders
          </a>
        </div>
        <h1 className="text-2xl font-bold mt-4" style={{ color: "var(--text)" }}>
          Books
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
          Your sales book: totals, product mix, and exports for your accountant.
        </p>
      </div>

      {/* Period */}
      <div className="p-4 mb-5" style={cardStyle}>
        <div className="flex items-center gap-1.5 flex-wrap">
          {PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                onClick={() => choosePreset(p.key)}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold border-none cursor-pointer"
                style={{
                  background: active ? "var(--accent)" : "var(--bg)",
                  color: active ? "var(--text-inverse)" : "var(--text-muted)",
                  border: active ? "1px solid transparent" : "1px solid var(--border)",
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        {preset === "custom" && (
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-3 py-2 rounded-lg text-sm outline-none"
              style={{ border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)" }}
            />
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-3 py-2 rounded-lg text-sm outline-none"
              style={{ border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)" }}
            />
          </div>
        )}
        {data?.period?.label && (
          <p className="text-xs mt-3" style={{ color: "var(--text-muted)" }}>
            {data.period.label} · dates in Eastern time
          </p>
        )}
      </div>

      {error && (
        <div
          className="rounded-xl px-4 py-3 mb-5 text-sm"
          style={{ background: "var(--bg)", border: "1px solid var(--border)", color: "#E85D27" }}
        >
          {error}
        </div>
      )}

      {customIncomplete ? (
        <div className="p-6 text-center" style={cardStyle}>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Pick a start and end date.
          </p>
        </div>
      ) : loading ? (
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Loading your books…
        </p>
      ) : data ? (
        <>
          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
            {[
              { label: "Gross sales", value: money(data.summary.grossCents, currency) },
              { label: "Orders", value: String(data.summary.orders) },
              { label: "Average order", value: money(data.summary.averageCents, currency) },
              { label: "To ship", value: String(data.summary.toShip) },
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

          {data.multiCurrency && (
            <p className="text-xs mb-4" style={{ color: "var(--sunset-warm)" }}>
              You have sales in more than one currency. Totals above use {currency.toUpperCase()}; the
              exports keep every currency.
            </p>
          )}

          {/* Where the numbers come from */}
          <div className="p-4 mb-5" style={cardStyle}>
            <p className="text-sm font-bold mb-2" style={{ color: "var(--text)" }}>
              Recorded from
            </p>
            {(data.sources || []).map((s) => (
              <div
                key={s.source}
                className="flex items-baseline justify-between gap-3 py-1.5"
                style={{ borderTop: "1px solid var(--border)" }}
              >
                <p className="text-sm" style={{ color: "var(--text)" }}>
                  {s.source === "external_link" ? "External Stripe links" : "Mall checkout"}
                </p>
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  {s.orders} order{s.orders === 1 ? "" : "s"}
                  <span className="font-semibold" style={{ color: "var(--text)" }}>
                    {" · "}
                    {money(s.grossCents, currency)}
                  </span>
                </p>
              </div>
            ))}
            <p className="text-[11px] mt-2" style={{ color: "var(--text-muted)" }}>
              External links are tracked when your Stripe account is connected to the Mall — we read
              the sale from Stripe, not from the link itself. Sales taken on a different Stripe account
              can&apos;t be seen here.
            </p>
          </div>

          {/* Exports */}
          <div className="p-4 mb-5" style={cardStyle}>
            <p className="text-sm font-bold mb-1" style={{ color: "var(--text)" }}>
              Export
            </p>
            <p className="text-xs mb-3" style={{ color: "var(--text-muted)" }}>
              {data.period.label}. Opening a file downloads it — nothing leaves the Mall.
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              {exports.map((e) => (
                <a
                  key={e.format}
                  href={`/api/store/books/export?${query}&format=${e.format}`}
                  className="px-4 py-2 rounded-full text-xs font-semibold no-underline"
                  style={
                    e.primary
                      ? { background: "var(--accent)", color: "var(--text-inverse)" }
                      : { background: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }
                  }
                >
                  {e.label}
                </a>
              ))}
            </div>
            <p className="text-[11px] mt-3" style={{ color: "var(--text-muted)" }}>
              QuickBooks and Xero files carry the columns their importers expect — fill
              AccountCode/TaxType from your chart of accounts before importing. These are gross sales:
              Stripe fees and refunds come out of your Stripe balance.
            </p>
          </div>

          {/* Product mix */}
          <div className="p-4 mb-5" style={cardStyle}>
            <p className="text-sm font-bold mb-3" style={{ color: "var(--text)" }}>
              Product mix
            </p>
            {data.products.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                No sales in this period.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {data.products.map((p) => (
                  <li key={p.name}>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm truncate" style={{ color: "var(--text)" }}>
                        {p.name}
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {" · "}
                          {p.units} sold
                        </span>
                      </p>
                      <p className="text-sm font-bold shrink-0" style={{ color: "var(--text)" }}>
                        {money(p.grossCents, currency)}
                      </p>
                    </div>
                    <div className="h-1.5 rounded-full mt-1.5" style={{ background: "var(--bg)" }}>
                      <div
                        className="h-1.5 rounded-full"
                        style={{
                          width: `${Math.max(2, Math.round(p.share * 100))}%`,
                          background: "var(--accent)",
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Monthly */}
          {data.months.length > 1 && (
            <div className="p-4" style={cardStyle}>
              <p className="text-sm font-bold mb-3" style={{ color: "var(--text)" }}>
                By month
              </p>
              <table className="w-full text-sm" style={{ color: "var(--text)" }}>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.key} style={{ borderTop: "1px solid var(--border)" }}>
                      <td className="py-2">{m.label}</td>
                      <td className="py-2 text-right" style={{ color: "var(--text-muted)" }}>
                        {m.orders} order{m.orders === 1 ? "" : "s"}
                      </td>
                      <td className="py-2 text-right font-semibold">{money(m.grossCents, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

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
