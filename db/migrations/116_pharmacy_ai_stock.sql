-- ════════════════════════════════════════════════════════════════════════
-- 116_pharmacy_ai_stock.sql — ShopBillPro Pharmacy AI Stock Update
-- Run in: Supabase Dashboard → SQL Editor (NOT PowerShell).
-- Idempotent: safe to re-run. Review live pg_policies first (query at end).
--
-- Adds:
--   1. pharmacy_medicines.barcode (already in 108; IF NOT EXISTS guard
--      for shops where 108 variant differed) + per-shop unique index
--   2. pharmacy_ai_stock_imports — scan/apply log, daily quota counting,
--      undo payload (batch ids + qty deltas). NO photo is stored:
--      photos are processed by the edge function and discarded.
--   3. RLS: shop owner or active staff only, authenticated only.
-- ════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE pharmacy_medicines
  ADD COLUMN IF NOT EXISTS barcode text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_medicines_barcode
  ON pharmacy_medicines(shop_id, barcode) WHERE barcode IS NOT NULL;

CREATE TABLE IF NOT EXISTS pharmacy_ai_stock_imports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  mode            text NOT NULL DEFAULT 'purchase_bill'
                    CHECK (mode IN ('purchase_bill','medicine_box','shelf_list','expiry_check')),
  apply_mode      text NOT NULL DEFAULT 'add'
                    CHECK (apply_mode IN ('add','set','expiry')),
  status          text NOT NULL DEFAULT 'scanned'
                    CHECK (status IN ('scanned','applied','undone','failed')),
  model           text,
  photo_count     integer NOT NULL DEFAULT 0 CHECK (photo_count >= 0),
  item_count      integer NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  new_count       integer NOT NULL DEFAULT 0 CHECK (new_count >= 0),
  update_count    integer NOT NULL DEFAULT 0 CHECK (update_count >= 0),
  duplicate_count integer NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  blocked_count   integer NOT NULL DEFAULT 0 CHECK (blocked_count >= 0),
  document        jsonb NOT NULL DEFAULT '{}'::jsonb,
  undo_payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  undone_at       timestamptz,
  UNIQUE (shop_id, id)
);
CREATE INDEX IF NOT EXISTS idx_pharmacy_ai_stock_imports_shop_day
  ON pharmacy_ai_stock_imports(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pharmacy_ai_stock_imports_shop_status
  ON pharmacy_ai_stock_imports(shop_id, status, created_at DESC);

DO $$
DECLARE
  shop_access text :=
    'shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid()) '
    || 'OR shop_id IN (SELECT shop_id FROM shop_users '
    || 'WHERE user_id = auth.uid() AND is_active = true)';
BEGIN
  ALTER TABLE pharmacy_ai_stock_imports ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS p_pharmacy_ai_stock_imports_shop_access
    ON pharmacy_ai_stock_imports;
  EXECUTE format(
    'CREATE POLICY p_pharmacy_ai_stock_imports_shop_access '
    || 'ON pharmacy_ai_stock_imports '
    || 'FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
    shop_access, shop_access);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON pharmacy_ai_stock_imports TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON pharmacy_ai_stock_imports FROM anon;
  END IF;
END $$;

-- If 116 v1 was already run, widen the mode checks for Expiry Check.
DO $$
BEGIN
  ALTER TABLE pharmacy_ai_stock_imports
    DROP CONSTRAINT IF EXISTS pharmacy_ai_stock_imports_mode_check;
  ALTER TABLE pharmacy_ai_stock_imports
    ADD CONSTRAINT pharmacy_ai_stock_imports_mode_check
    CHECK (mode IN ('purchase_bill','medicine_box','shelf_list','expiry_check'));
  ALTER TABLE pharmacy_ai_stock_imports
    DROP CONSTRAINT IF EXISTS pharmacy_ai_stock_imports_apply_mode_check;
  ALTER TABLE pharmacy_ai_stock_imports
    ADD CONSTRAINT pharmacy_ai_stock_imports_apply_mode_check
    CHECK (apply_mode IN ('add','set','expiry'));
END $$;

COMMIT;

-- ════════════════════════════════════════════════════════════════════════
-- AFTER RUNNING — verify in SQL Editor:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'pharmacy_medicines' AND column_name = 'barcode';
--   SELECT tablename, policyname, roles, cmd FROM pg_policies
--    WHERE schemaname = 'public'
--      AND tablename = 'pharmacy_ai_stock_imports';
--   SELECT count(*) FROM pharmacy_ai_stock_imports;  -- 0 before first scan
-- Another shop / logged out: rows must NOT be visible.
-- Then deploy edge function pharmacy-ai-stock (Dashboard → Edge Functions)
-- and set secret PHARMACY_AI_VISION_MODEL only if the default model fails.
-- ════════════════════════════════════════════════════════════════════════
