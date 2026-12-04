"use client";

import { useState } from "react";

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
}

/**
 * A mall-native buy shelf rendered OUTSIDE the store's sandboxed iframe.
 * Buying creates a Checkout Session on the store's connected account.
 */
export default function StoreShop({ storeId, storeName, products }: StoreShopProps) {
  const [open, setOpen] = useState(false);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (products.length === 0) return null;

  const buy = async (productId: string) => {
    setBuyingId(productId);
    setError("");
    try {
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store_id: storeId, product_id: productId }),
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
                  alignItems: "center",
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
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>
                    {p.price}
                  </span>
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
