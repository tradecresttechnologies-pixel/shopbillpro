-- Rollback for 126_ensure_shop_staff_guard.sql
-- Drops the staff-guard wrapper and renames the original live
-- sbp_ensure_shop back to its original name, restoring grants.
-- Safe to run if 126 was never applied (no-ops with a NOTICE).

DO $$
BEGIN
  IF to_regprocedure('public.sbp_ensure_shop_impl_126(text,text,text,text)') IS NULL THEN
    RAISE NOTICE '126 rollback: impl not found, nothing to restore';
    RETURN;
  END IF;
  DROP FUNCTION IF EXISTS public.sbp_ensure_shop(text, text, text, text);
  ALTER FUNCTION public.sbp_ensure_shop_impl_126(text, text, text, text)
    RENAME TO sbp_ensure_shop;
  EXECUTE 'REVOKE ALL ON FUNCTION public.sbp_ensure_shop(text,text,text,text) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.sbp_ensure_shop(text,text,text,text) TO authenticated';
  RAISE NOTICE '126 rollback: original sbp_ensure_shop restored';
END $$;

NOTIFY pgrst, 'reload schema';
