-- 118 ROLLBACK (overall role-RLS) — drops ONLY what 118 added:
-- r118_* restrictive policies, the three update-guard triggers and
-- functions, sbp_shop_role/sbp_has_role. Existing policies untouched.
-- Run in Supabase SQL Editor only if 118 misbehaves.

BEGIN;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT tablename, policyname FROM pg_policies
     WHERE schemaname = 'public' AND policyname LIKE 'r118_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   r.policyname, r.tablename);
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regclass('public.pharmacy_batches') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_r118_pharmacy_batches_update_guard ON public.pharmacy_batches';
  END IF;
  IF to_regclass('public.products') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_r118_products_update_guard ON public.products';
  END IF;
  IF to_regclass('public.shops') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_r118_shops_update_guard ON public.shops';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.sbp_pharmacy_batch_update_guard();
DROP FUNCTION IF EXISTS public.sbp_products_update_guard();
DROP FUNCTION IF EXISTS public.sbp_shops_update_guard();
DROP FUNCTION IF EXISTS public.sbp_has_role(uuid, text[]);
DROP FUNCTION IF EXISTS public.sbp_shop_role(uuid);

COMMIT;
