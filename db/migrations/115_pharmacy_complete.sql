-- ════════════════════════════════════════════════════════════════════════
-- 115_pharmacy_complete.sql — ShopBillPro pharmacy completion
-- Run in: Supabase Dashboard → SQL Editor (NOT PowerShell).
-- Idempotent: safe to re-run. Review live pg_policies first (query at end).
--
-- Adds:
--   1. pharmacy_medicines.dpco_ceiling_price (owner-entered, never invented)
--   2. pharmacy_prescriptions repeat + private image path columns
--   3. pharmacy_sales_register.repeat_number
--   4. pharmacy_pharmacists photo_url / public_consent / is_primary
--   5. pharmacy_inspections (Inspection Book, Form 35 log) + RLS
--   6. PRIVATE storage bucket pharmacy-prescriptions-private + policies
--      (shop-scoped by first path folder = shop_id; NO anon/public read)
-- Cold chain already exists from 108 (cold_chain, storage_requirement).
-- ════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE pharmacy_medicines
  ADD COLUMN IF NOT EXISTS dpco_ceiling_price numeric(12,2)
    CHECK (dpco_ceiling_price IS NULL OR dpco_ceiling_price >= 0);

ALTER TABLE pharmacy_prescriptions
  ADD COLUMN IF NOT EXISTS repeat_allowed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repeat_limit   integer NOT NULL DEFAULT 1
    CHECK (repeat_limit >= 1),
  ADD COLUMN IF NOT EXISTS repeat_number  integer NOT NULL DEFAULT 1
    CHECK (repeat_number >= 1),
  ADD COLUMN IF NOT EXISTS image_path     text;
-- image_path is a PRIVATE storage path (bucket pharmacy-prescriptions-private).
-- It must never hold a public URL and never be copied into public snapshots.

ALTER TABLE pharmacy_sales_register
  ADD COLUMN IF NOT EXISTS repeat_number integer NOT NULL DEFAULT 1
    CHECK (repeat_number >= 1);

ALTER TABLE pharmacy_pharmacists
  ADD COLUMN IF NOT EXISTS photo_url      text,
  ADD COLUMN IF NOT EXISTS public_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_primary     boolean NOT NULL DEFAULT false;

-- ── Inspection Book (Form 35) ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pharmacy_inspections (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id               uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  inspection_date       date NOT NULL,
  inspector_name        text NOT NULL CHECK (length(trim(inspector_name)) > 0),
  inspector_designation text,
  remarks               text,
  action_taken          text,
  next_inspection_date  date,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  CHECK (next_inspection_date IS NULL OR next_inspection_date >= inspection_date)
);
CREATE INDEX IF NOT EXISTS idx_pharmacy_inspections_shop_date
  ON pharmacy_inspections(shop_id, inspection_date);

DO $$
DECLARE
  shop_access text :=
    'shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid()) '
    || 'OR shop_id IN (SELECT shop_id FROM shop_users '
    || 'WHERE user_id = auth.uid() AND is_active = true)';
BEGIN
  -- updated_at trigger helper was created in 108; guard if absent.
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sbp_pharmacy_set_updated_at') THEN
    DROP TRIGGER IF EXISTS trg_pharmacy_inspections_updated_at ON pharmacy_inspections;
    CREATE TRIGGER trg_pharmacy_inspections_updated_at
      BEFORE UPDATE ON pharmacy_inspections
      FOR EACH ROW EXECUTE FUNCTION sbp_pharmacy_set_updated_at();
  END IF;
  ALTER TABLE pharmacy_inspections ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS p_pharmacy_inspections_shop_access ON pharmacy_inspections;
  EXECUTE format(
    'CREATE POLICY p_pharmacy_inspections_shop_access ON pharmacy_inspections '
    || 'FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
    shop_access, shop_access);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON pharmacy_inspections TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON pharmacy_inspections FROM anon;
  END IF;
END $$;

COMMIT;

-- ── Private prescription-image bucket (outside txn; storage schema) ────
-- public = false. Access only for the shop that owns the first path
-- folder (<shop_id>/YYYY/MM/rx-....jpg), authenticated users only.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE '115: storage schema not found; create bucket pharmacy-prescriptions-private (PRIVATE) in Dashboard → Storage.';
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('pharmacy-prescriptions-private', 'pharmacy-prescriptions-private', false,
          10485760, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
  ON CONFLICT (id) DO UPDATE
    SET public = false,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;
END $$;

DO $$
DECLARE
  shop_folder text :=
    '(storage.foldername(name))[1] IN (SELECT id::text FROM shops WHERE owner_id = auth.uid()) '
    || 'OR (storage.foldername(name))[1] IN (SELECT shop_id::text FROM shop_users '
    || 'WHERE user_id = auth.uid() AND is_active = true)';
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE '115: storage.objects not found; add shop-scoped policies in Dashboard → Storage → Policies.';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS p_rx_images_select ON storage.objects;
  DROP POLICY IF EXISTS p_rx_images_insert ON storage.objects;
  DROP POLICY IF EXISTS p_rx_images_update ON storage.objects;
  DROP POLICY IF EXISTS p_rx_images_delete ON storage.objects;
  EXECUTE format('CREATE POLICY p_rx_images_select ON storage.objects '
    || 'FOR SELECT TO authenticated USING (bucket_id = ''pharmacy-prescriptions-private'' AND (%s))', shop_folder);
  EXECUTE format('CREATE POLICY p_rx_images_insert ON storage.objects '
    || 'FOR INSERT TO authenticated WITH CHECK (bucket_id = ''pharmacy-prescriptions-private'' AND (%s))', shop_folder);
  EXECUTE format('CREATE POLICY p_rx_images_update ON storage.objects '
    || 'FOR UPDATE TO authenticated USING (bucket_id = ''pharmacy-prescriptions-private'' AND (%s)) '
    || 'WITH CHECK (bucket_id = ''pharmacy-prescriptions-private'' AND (%s))', shop_folder, shop_folder);
  EXECUTE format('CREATE POLICY p_rx_images_delete ON storage.objects '
    || 'FOR DELETE TO authenticated USING (bucket_id = ''pharmacy-prescriptions-private'' AND (%s))', shop_folder);
END $$;

-- ════════════════════════════════════════════════════════════════════════
-- AFTER RUNNING — verify in SQL Editor:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name IN ('pharmacy_medicines','pharmacy_prescriptions',
--      'pharmacy_sales_register','pharmacy_pharmacists')
--      AND column_name IN ('dpco_ceiling_price','repeat_allowed','repeat_limit',
--        'repeat_number','image_path','photo_url','public_consent','is_primary')
--    ORDER BY table_name, column_name;
--   SELECT id, public FROM storage.buckets
--    WHERE id = 'pharmacy-prescriptions-private';  -- public must be false
--   SELECT tablename, policyname, roles, cmd FROM pg_policies
--    WHERE schemaname IN ('public','storage')
--      AND (tablename = 'pharmacy_inspections' OR policyname LIKE 'p_rx_images%')
--    ORDER BY tablename, policyname;
-- Logged out / another shop: prescription images must NOT open.
-- ════════════════════════════════════════════════════════════════════════
