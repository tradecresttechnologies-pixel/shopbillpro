-- 119_pharmacy_photos_bucket.sql
-- Pharmacist photographs for the public pharmacy page.
--
-- Root cause of the live bug (2026-12-31): bucket 'pharmacy-photos'
-- was never created by any migration, so uploads fell back to
-- 'shop-gallery' (3 MB limit) with a raw phone photo and failed with
-- "The object exceeded the maximum allowed size", blocking the whole
-- profile save. The app now compresses photos client-side to
-- <= 200 KB / 800px before upload; this migration creates the proper
-- bucket so the primary path works too.
--
-- Design (matches existing public-page design):
--   * public = true: pharmacist photo is shown on the public page
--     (only with consent; publish is blocked until primary photo set).
--   * 1 MB limit, JPEG/PNG/WebP only.
--   * Anon read only. Write (insert/update/delete) only for the shop
--     owner or an active manager of the shop in the first path folder
--     (<shop_id>/pharmacist-....jpg) — role-RLS spirit of migration 118.
--   * Private prescription bucket (115) is NOT touched.
-- Idempotent: safe to re-run. Run in Supabase SQL Editor.

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE '119: storage schema not found; create bucket pharmacy-photos (PUBLIC, 1 MB) in Dashboard -> Storage.';
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('pharmacy-photos', 'pharmacy-photos', true,
          1048576, ARRAY['image/jpeg','image/png','image/webp'])
  ON CONFLICT (id) DO UPDATE
    SET public = true,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;
END $$;

DO $$
DECLARE
  owner_or_manager text :=
    '(storage.foldername(name))[1] IN (SELECT id::text FROM shops WHERE owner_id = auth.uid()) '
    || 'OR (storage.foldername(name))[1] IN (SELECT shop_id::text FROM shop_users '
    || 'WHERE user_id = auth.uid() AND is_active = true '
    || 'AND lower(role) IN (''manager'',''admin'',''superadmin''))';
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE '119: storage.objects not found; add policies in Dashboard -> Storage -> Policies.';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS p_pharmacy_photos_public_read ON storage.objects;
  DROP POLICY IF EXISTS p_pharmacy_photos_insert ON storage.objects;
  DROP POLICY IF EXISTS p_pharmacy_photos_update ON storage.objects;
  DROP POLICY IF EXISTS p_pharmacy_photos_delete ON storage.objects;
  EXECUTE 'CREATE POLICY p_pharmacy_photos_public_read ON storage.objects '
    || 'FOR SELECT TO anon, authenticated USING (bucket_id = ''pharmacy-photos'')';
  EXECUTE format('CREATE POLICY p_pharmacy_photos_insert ON storage.objects '
    || 'FOR INSERT TO authenticated WITH CHECK (bucket_id = ''pharmacy-photos'' AND (%s))',
    owner_or_manager);
  EXECUTE format('CREATE POLICY p_pharmacy_photos_update ON storage.objects '
    || 'FOR UPDATE TO authenticated USING (bucket_id = ''pharmacy-photos'' AND (%s)) '
    || 'WITH CHECK (bucket_id = ''pharmacy-photos'' AND (%s))',
    owner_or_manager, owner_or_manager);
  EXECUTE format('CREATE POLICY p_pharmacy_photos_delete ON storage.objects '
    || 'FOR DELETE TO authenticated USING (bucket_id = ''pharmacy-photos'' AND (%s))',
    owner_or_manager);
END $$;

-- Verify after running:
--   SELECT id, public, file_size_limit FROM storage.buckets
--    WHERE id IN ('pharmacy-photos','pharmacy-prescriptions-private');
--   -- pharmacy-photos public=true, prescriptions public=false
--   SELECT policyname, cmd, roles FROM pg_policies
--    WHERE schemaname='storage' AND policyname LIKE 'p_pharmacy_photos%';
