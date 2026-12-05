-- BYO-links bridge: record where a sale came from.
-- mall_checkout = the Mall's own checkout (metadata-tagged session)
-- external_link = the store's own Stripe checkout / Payment Link, observed on
--                 the connected account. Applied to prod 2026-12-05.
-- Runtime ensureSchema() applies the same DDL idempotently.

ALTER TABLE store_purchases
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'mall_checkout';
