-- Order fulfilment (Orders tab): shipped state + the lookup index behind it.
-- The runtime in lib/connect.ts ensureSchema() applies the same DDL idempotently;
-- this file is the record. Applied to prod 2026-12-04.

ALTER TABLE store_purchases ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_store_purchases_store_created
  ON store_purchases(store_id, created_at DESC);
