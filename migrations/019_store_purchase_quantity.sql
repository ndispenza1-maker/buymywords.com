-- Buy-button quantity: record how many units the buyer ordered.
-- Applied to prod 2026-12-06. Runtime ensureSchema() applies the same DDL.

ALTER TABLE store_purchases
  ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
