"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

type Status = {
  state: "none" | "pending" | "restricted" | "active";
  canSell: boolean;
  label: string;
  detail: string;
};

type Product = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  price: string;
  active: boolean;
};

interface ConnectPanelProps {
  storeId: string;
  storeName: string;
  storePath: string;
}

const STATUS_COLOR: Record<Status["state"], string> = {
  active: "#2f9e44",
  restricted: "var(--sunset-warm)",
  pending: "var(--sunset-warm)",
  none: "var(--text-muted)",
};

export default function ConnectPanel({ storeId, storeName, storePath }: ConnectPanelProps) {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [savingProduct, setSavingProduct] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async (refresh: boolean) => {
    try {
      const res = await fetch(`/api/connect/status${refresh ? "?refresh=1" : ""}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't load your payment status.");
        return;
      }
      setStatus(data.status);
      setProducts(Array.isArray(data.products) ? data.products : []);
    } catch {
      setError("Couldn't load your payment status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const refresh = !!params && (params.get("connected") === "1" || params.get("refresh") === "1");
    load(refresh);
  }, [load]);

  const connect = async () => {
    setConnecting(true);
    setError("");
    try {
      const res = await fetch("/api/connect/onboard", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || "Couldn't start payment setup.");
        setConnecting(false);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Couldn't start payment setup.");
      setConnecting(false);
    }
  };

  const addProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (savingProduct) return;
    setSavingProduct(true);
    setError("");
    try {
      const res = await fetch("/api/store/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: storeId,
          name,
          description,
          price,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't add that product.");
        return;
      }
      setName("");
      setDescription("");
      setPrice("");
      await load(false);
    } catch {
      setError("Couldn't add that product.");
    } finally {
      setSavingProduct(false);
    }
  };

  const removeProduct = async (id: string) => {
    setRemovingId(id);
    setError("");
    try {
      const res = await fetch(
        `/api/store/products?store_id=${encodeURIComponent(storeId)}&product_id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't remove that product.");
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== id));
    } catch {
      setError("Couldn't remove that product.");
    } finally {
      setRemovingId(null);
    }
  };

  const cardStyle = {
    background: "var(--bg-card)",
    border: "1px solid var(--border)",
    borderRadius: 16,
  } as const;

  if (loading) {
    return (
      <main className="max-w-2xl mx-auto px-6 pt-20 pb-10">
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Loading your payments…
        </p>
      </main>
    );
  }

  return (
    <main className="max-w-2xl mx-auto px-6 pt-20 pb-8">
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
          Get Paid
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
          Connect a bank account so shoppers can pay {storeName} directly. Payments go
          into your account and pay out to your bank — the Mall never holds your money.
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

      {/* Status */}
      <div className="p-5 mb-6" style={cardStyle}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              Payment status
            </p>
            <p className="text-lg font-bold mt-1" style={{ color: STATUS_COLOR[status?.state || "none"] }}>
              {status?.label || "…"}
            </p>
            <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
              {status?.detail}
            </p>
          </div>
          {!status?.canSell && (
            <button
              onClick={connect}
              disabled={connecting}
              className="px-5 py-2.5 rounded-full text-sm font-semibold border-none cursor-pointer disabled:opacity-50"
              style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
            >
              {connecting
                ? "Opening…"
                : status?.state === "none"
                ? "Connect your bank →"
                : "Finish setup →"}
            </button>
          )}
        </div>
        {status?.canSell && (
          <p className="text-xs mt-3" style={{ color: "var(--text-muted)" }}>
            Add products below and they’ll show up for shoppers on your store page.
          </p>
        )}
      </div>

      {/* Products — only meaningful once they can take payments */}
      {status?.canSell && (
        <>
          <div className="p-5 mb-6" style={cardStyle}>
            <p className="text-sm font-bold mb-3" style={{ color: "var(--text)" }}>
              Add a product
            </p>
            <form onSubmit={addProduct} className="space-y-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Product name (e.g. Handmade sign)"
                maxLength={80}
                className="w-full px-4 py-2.5 rounded-lg text-sm outline-none"
                style={{ border: "1px solid var(--border)", background: "var(--bg)" }}
              />
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short description (optional)"
                maxLength={500}
                className="w-full px-4 py-2.5 rounded-lg text-sm outline-none"
                style={{ border: "1px solid var(--border)", background: "var(--bg)" }}
              />
              <div className="flex items-center gap-3">
                <div className="flex items-center flex-1">
                  <span className="pl-3 pr-1 text-sm" style={{ color: "var(--text-muted)" }}>$</span>
                  <input
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="19.99"
                    inputMode="decimal"
                    className="flex-1 px-2 py-2.5 rounded-lg text-sm outline-none"
                    style={{ border: "1px solid var(--border)", background: "var(--bg)" }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-5 py-2.5 rounded-full text-sm font-semibold border-none cursor-pointer disabled:opacity-50"
                  style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
                >
                  {savingProduct ? "Adding…" : "Add product"}
                </button>
              </div>
            </form>
          </div>

          <div className="p-5" style={cardStyle}>
            <p className="text-sm font-bold mb-3" style={{ color: "var(--text)" }}>
              Your products
            </p>
            {products.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                No products yet. Add one above.
              </p>
            ) : (
              <ul className="space-y-2">
                {products.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5"
                    style={{ background: "var(--bg)", border: "1px solid var(--border)" }}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate" style={{ color: "var(--text)" }}>
                        {p.name}
                      </p>
                      {p.description && (
                        <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                          {p.description}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-bold" style={{ color: "var(--text)" }}>
                        {p.price}
                      </span>
                      <button
                        onClick={() => removeProduct(p.id)}
                        disabled={removingId === p.id}
                        className="text-xs bg-transparent border-none cursor-pointer disabled:opacity-50"
                        style={{ color: "var(--text-muted)" }}
                        title="Remove product"
                      >
                        {removingId === p.id ? "…" : "Remove"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <div className="mt-8 flex flex-col items-start gap-2">
        <a
          href={storePath}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold no-underline"
          style={{ background: "var(--accent)", color: "var(--text-inverse)" }}
        >
          Done — open your store →
        </a>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Buy buttons show to shoppers, not to you. Open your store link in a private
          window to see exactly what visitors see.
        </p>
      </div>
    </main>
  );
}
