-- ════════════════════════════════════════════════════════════════════
-- 128_free_bill_quota.sql — Free plan 100 bills/month, server-enforced
-- Batch 1 pricing/payment/free-limit (2027-01-02)
--
-- Truth (lib/plan-truth.js): Free = 100 non-voided bills per IST
-- calendar month, warn at 80 (client), block the 101st (here).
-- Pro ₹99/mo · Business ₹499/mo · founding ₹4,999/yr — paid and
-- active-beta shops are exempt. No setup fee / add-ons (copy only).
--
-- Defensive + idempotent: checks tables/columns exist first, NOTICE
-- and no-op if the shape is not what migrations describe. Safe to
-- re-run. Rollback: 128_free_bill_quota_rollback.sql
--
-- Expected output on a normal DB:
--   NOTICE: 128: sbp_bill_quota_check + bills quota trigger installed
--   (then the verification SELECT at the end returns one row per shop
--    only if you uncomment it — it is commented to keep this quiet)
-- If bills/shops shape differs:
--   NOTICE: 128: SKIPPED ... (reason) — free limit NOT enforced
-- ════════════════════════════════════════════════════════════════════

DO $mig$
DECLARE
  v_has_bills   boolean;
  v_has_shops   boolean;
  v_void_pred   text := 'true';   -- non-voided predicate on alias b
  v_plan_expr   text;
  v_beta_expr   text;
  v_col         text;
BEGIN
  SELECT to_regclass('public.bills') IS NOT NULL INTO v_has_bills;
  SELECT to_regclass('public.shops') IS NOT NULL INTO v_has_shops;

  IF NOT v_has_bills OR NOT v_has_shops THEN
    RAISE NOTICE '128: SKIPPED — bills=% shops=% table missing; free limit NOT enforced', v_has_bills, v_has_shops;
    RETURN;
  END IF;

  -- Required columns
  FOREACH v_col IN ARRAY ARRAY['shop_id','created_at'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema='public' AND table_name='bills' AND column_name=v_col) THEN
      RAISE NOTICE '128: SKIPPED — bills.% missing; free limit NOT enforced', v_col;
      RETURN;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='shops' AND column_name='plan') THEN
    RAISE NOTICE '128: SKIPPED — shops.plan missing; free limit NOT enforced';
    RETURN;
  END IF;

  -- Optional void markers (009_loyalty: voided_at + status='voided')
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='bills' AND column_name='voided_at') THEN
    v_void_pred := v_void_pred || ' AND b.voided_at IS NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='bills' AND column_name='status') THEN
    v_void_pred := v_void_pred || ' AND COALESCE(lower(b.status),'''') NOT IN (''voided'',''draft'')';
  END IF;

  -- Paid = pro/business/enterprise, unexpired when expiry column exists
  v_plan_expr := 'lower(COALESCE(s.plan,''free'')) IN (''pro'',''business'',''enterprise'')';
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='shops' AND column_name='plan_expires_at') THEN
    v_plan_expr := '(' || v_plan_expr || ' AND (s.plan_expires_at IS NULL OR s.plan_expires_at > now()))';
  END IF;

  -- Active beta = is_beta_signup within expiry or grace (005_beta_logic)
  v_beta_expr := 'false';
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='shops' AND column_name='is_beta_signup') THEN
    v_beta_expr := 'COALESCE(s.is_beta_signup,false)';
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema='public' AND table_name='shops' AND column_name='plan_expires_at') THEN
      v_beta_expr := '(' || v_beta_expr || ' AND ((s.plan_expires_at IS NOT NULL AND s.plan_expires_at > now())';
      IF EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='shops' AND column_name='beta_grace_until') THEN
        v_beta_expr := v_beta_expr || ' OR (s.beta_grace_until IS NOT NULL AND s.beta_grace_until > now())';
      END IF;
      v_beta_expr := v_beta_expr || '))';
    END IF;
  END IF;

  -- ── RPC: client quota check (UX; trigger below is enforcement) ──
  EXECUTE format($fn$
    CREATE OR REPLACE FUNCTION public.sbp_bill_quota_check(p_shop_id uuid)
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $body$
    DECLARE
      v_plan text; v_exempt boolean; v_used int;
      v_month_start timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
    BEGIN
      SELECT lower(COALESCE(s.plan,'free')),
             (%s) OR (%s)
        INTO v_plan, v_exempt
        FROM public.shops s WHERE s.id = p_shop_id;
      IF NOT FOUND THEN
        RETURN jsonb_build_object('state','unknown','allowed',true,'used',NULL,'limit',100,'warn_at',80);
      END IF;
      SELECT count(*) INTO v_used
        FROM public.bills b
       WHERE b.shop_id = p_shop_id
         AND b.created_at >= v_month_start
         AND %s;
      RETURN jsonb_build_object(
        'plan', v_plan, 'is_beta', (%s), 'used', v_used,
        'limit', 100, 'warn_at', 80,
        'remaining', GREATEST(0, 100 - v_used),
        'state', CASE WHEN v_exempt THEN 'exempt'
                      WHEN v_used >= 100 THEN 'block'
                      WHEN v_used >= 80 THEN 'warn' ELSE 'ok' END,
        'allowed', v_exempt OR v_used < 100);
    END;
    $body$;
  $fn$, v_plan_expr, v_beta_expr, v_void_pred, v_beta_expr);

  -- ── Trigger: block the 101st non-voided bill in an IST month ──
  EXECUTE format($fn$
    CREATE OR REPLACE FUNCTION public.sbp_enforce_free_bill_quota()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $body$
    DECLARE
      v_exempt boolean; v_used int;
      v_month_start timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
    BEGIN
      IF NEW.shop_id IS NULL THEN RETURN NEW; END IF;
      -- Serialise concurrent inserts for this shop so two counters
      -- cannot both slip past 100 in the same instant.
      PERFORM pg_advisory_xact_lock(hashtext('sbp_quota_' || NEW.shop_id::text));
      SELECT (%s) OR (%s) INTO v_exempt
        FROM public.shops s WHERE s.id = NEW.shop_id;
      IF NOT FOUND OR v_exempt THEN RETURN NEW; END IF;
      SELECT count(*) INTO v_used
        FROM public.bills b
       WHERE b.shop_id = NEW.shop_id
         AND b.created_at >= v_month_start
         AND %s;
      IF v_used >= 100 THEN
        RAISE EXCEPTION 'FREE_BILL_LIMIT_REACHED: Free plan includes 100 bills per month. Upgrade to Pro or Business to keep billing.'
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END;
    $body$;
  $fn$, v_plan_expr, v_beta_expr, v_void_pred);

  DROP TRIGGER IF EXISTS trg_sbp_free_bill_quota ON public.bills;
  CREATE TRIGGER trg_sbp_free_bill_quota
    BEFORE INSERT ON public.bills
    FOR EACH ROW EXECUTE FUNCTION public.sbp_enforce_free_bill_quota();

  CREATE INDEX IF NOT EXISTS idx_bills_shop_created_quota
    ON public.bills (shop_id, created_at);

  RAISE NOTICE '128: sbp_bill_quota_check + bills quota trigger installed (free=100/IST-month, warn=80, paid/beta exempt)';
END
$mig$;

-- Verification (run manually after applying; expect state/used per shop):
--   SELECT public.sbp_bill_quota_check(id) FROM public.shops LIMIT 5;
--   SELECT tgname FROM pg_trigger WHERE tgname = 'trg_sbp_free_bill_quota';
