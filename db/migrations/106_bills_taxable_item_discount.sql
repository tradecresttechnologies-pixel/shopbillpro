-- SBP-01: store taxable value + item discount on bills so GSTR stops deriving.
-- Safe to run once; client also tolerates missing columns (strip-and-retry).
ALTER TABLE bills ADD COLUMN IF NOT EXISTS taxable_amount numeric;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS item_discount numeric NOT NULL DEFAULT 0;

-- Backfill only where empty: taxable = grand_total - gst_amount.
-- Historical discounted bills keep their stored grand/GST; do not rewrite
-- filed periods without CA decision (see Sprint 1 fix report).
UPDATE bills
SET taxable_amount = GREATEST(0, COALESCE(grand_total,0) - COALESCE(gst_amount,0))
WHERE taxable_amount IS NULL;
