-- 128_free_bill_quota_rollback.sql — undo 128 (idempotent)
-- Removes server Free-quota enforcement; client warn/block UX remains
-- but nothing is blocked server-side after this runs.
DO $rb$
BEGIN
  IF to_regclass('public.bills') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_sbp_free_bill_quota ON public.bills;
    DROP INDEX IF EXISTS public.idx_bills_shop_created_quota;
  END IF;
  DROP FUNCTION IF EXISTS public.sbp_enforce_free_bill_quota();
  DROP FUNCTION IF EXISTS public.sbp_bill_quota_check(uuid);
  RAISE NOTICE '128 rollback: quota trigger/RPC removed';
END
$rb$;
