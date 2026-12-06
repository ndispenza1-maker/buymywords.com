"use client";

import { useState } from "react";
import { MAX_STORE_QUANTITY, formatCents } from "@/lib/connect-rules";

export type ShopProduct = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  price: string;
};

interface StoreShopProps {
  storeId: string;
  storeName: string;
  products: ShopProduct[];
  allowQuantity?: boolean;
}

/**
 * A mall-native buy shelf rendered OUTSIDE the store's sandboxed iframe.
 * Buying creates a Checkout Session on the store's connected account.
 */
export default function StoreShop({ storeId, storeName, products, allowQuantity = false }: StoreShopProps) {
  const [open, setOpen] = useState(false);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [error, setError] = useState("");

  if (products.length === 0) return null;

  const quantityFor = (productId: string) => quantities[productId] ?? 1;
  const setQuantity = (productId: string, next: number) => {
    const clamped = Math.min(MAX_STORE_QUANTITY, Math.max(1, next));
    setQuantities((q) => ({ ...q, [productId]: clamped }));
  };

  const buy = async (productId: string) => {
    setBuyingId(productId);
    setError("");
    try {
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: storeId,
          product_id: productId,
          quantity: quantityFor(productId),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || "Couldn't start checkout.");
        setBuyingId(null);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Couldn't start checkout.");
      setBuyingId(null);
    }
  };

  return (
    <div style={{ position: "fixed", right: 20, bottom: 20, zIndex: 80 }}>
      {open && (
        <div
          style={{
            width: "min(340px, 88vw)",
            maxHeight: "60vh",
            overflowY: "auto",
            marginBottom: 10,
            background: "var(--bg-card)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            boxShadow: "0 8px 30px rgba(0,0,0,0.3)",
            padding: 14,
          }}
        >
          <p style={{ fontSize: 13, fontWeight: 700, marginBottom: 10, color: "var(--text)" }}>
            Shop {storeName}
          </p>
          {error && (
            <p style={{ fontSize: 12, marginBottom: 8, color: "#E85D27" }}>{error}</p>
          )}
          <ul style={{ display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0, listStyle: "none" }}>
            {products.map((p) => (
              <li
                key={p.id}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "8px 10px",
                  borderRadius: 10,
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text)", margin: 0 }}>
                    {p.name}
                  </p>
                  {p.description && (
                    <p style={{ fontSize: 11, color: "var(--text-muted)", margin: 0 }}>
                      {p.description}
                    </p>
                  )}
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>
                    {allowQuantity
                      ? formatCents(p.priceCents * quantityFor(p.id))
                      : p.price}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {allowQuantity && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          border: "1px solid var(--border)",
                          borderRadius: 999,
                          background: "var(--bg)",
                          overflow: "hidden",
                        }}
                      >
                        <button
                          type="button"
                          aria-label={`Decrease quantity for ${p.name}`}
                          onClick={() => setQuantity(p.id, quantityFor(p.id) - 1)}
                          disabled={quantityFor(p.id) <= 1 || buyingId === p.id}
                          style={{
                            width: 24,
                            height: 26,
                            border: "none",
                            background: "transparent",
                            color: "var(--text)",
                            cursor: quantityFor(p.id) <= 1 ? "default" : "pointer",
                            opacity: quantityFor(p.id) <= 1 ? 0.35 : 1,
                            fontSize: 14,
                            lineHeight: 1,
                          }}
                        >
                          −
                        </button>
                        <span
                          style={{
                            minWidth: 18,
                            textAlign: "center",
                            fontSize: 12,
                            fontWeight: 700,
                            color: "var(--text)",
                          }}
                        >
                          {quantityFor(p.id)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity for ${p.name}`}
                          onClick={() => setQuantity(p.id, quantityFor(p.id) + 1)}
                          disabled={quantityFor(p.id) >= MAX_STORE_QUANTITY || buyingId === p.id}
                          style={{
                            width: 24,
                            height: 26,
                            border: "none",
                            background: "transparent",
                            color: "var(--text)",
                            cursor: quantityFor(p.id) >= MAX_STORE_QUANTITY ? "default" : "pointer",
                            opacity: quantityFor(p.id) >= MAX_STORE_QUANTITY ? 0.35 : 1,
                            fontSize: 14,
                            lineHeight: 1,
                          }}
                        >
                          +
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => buy(p.id)}
                      disabled={buyingId === p.id}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 999,
                        border: "none",
                        cursor: "pointer",
                        fontSize: 12,
                        fontWeight: 700,
                        background: "var(--accent)",
                        color: "var(--text-inverse)",
                        opacity: buyingId === p.id ? 0.6 : 1,
                      }}
                    >
                      {buyingId === p.id ? "…" : "Buy"}
                    </button>
                  </div>
                  {allowQuantity && quantityFor(p.id) > 1 && (
                    <span style={{ fontSize: 10, color: "var(--text-muted)" }}>
                      {p.price} each
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 16px",
          borderRadius: 999,
          border: "none",
          cursor: "pointer",
          fontSize: 14,
          fontWeight: 700,
          background: "linear-gradient(135deg, var(--accent), var(--sunset-warm))",
          color: "var(--text-inverse)",
          boxShadow: "0 4px 20px rgba(0,0,0,0.25)",
        }}
      >
        🛍 {open ? "Close" : `Buy from ${storeName}`}
      </button>
    </div>
  );
}
