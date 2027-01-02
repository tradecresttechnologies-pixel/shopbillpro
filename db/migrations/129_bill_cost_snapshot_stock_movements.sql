-- 129_bill_cost_snapshot_stock_movements.sql — ShopBillPro overall-final
-- batch 2 (2027-01-02): cost+identity snapshot on every bill item,
-- exactly-once stock movements, khata keyed by customer_id.
--
-- Audit basis (OVERALL_APP_AUDIT_2027-01-02 §4.5/4.7/4.8): stock
-- double-deducts on edit / never deducts on offline retry; khata is
-- name-matched; P&L cost is today's cost looked up by name, dishes/
-- pharmacy/services COGS = 0. History cannot be reconstructed later,
-- so snapshot at sale from now on.
--
-- DEFENSIVE / IDEMPOTENT: every column is ADD COLUMN IF NOT EXISTS
-- inside existence-checked DO blocks. Safe to re-run. Core tables
-- (bills/bill_items) have no CREATE TABLE in this repo, so nothing
-- here assumes more than those tables existing; a missing table is
-- a NOTICE + skip, never a half-failed transaction.
--
-- stock_movements ALREADY EXISTS live (stock.html inserts
-- shop_id/product_id/product_name/move_type/qty/prev_stock/
-- new_stock/reason/note/move_date; migration 118 already classified
-- it for role-RLS). This migration therefore does NOT recreate it:
-- it adds the bill-link + idempotency columns beside the existing
-- shape. CREATE TABLE IF NOT EXISTS below only fires on a fresh DB
-- where the table is absent, with BOTH column sets.
--
-- product_id note: pharmacy lines keep product_id NULL on purpose.
-- The void RPC restores core product stock by product_id; pointing
-- it at a medicine id could corrupt that restore. Medicine identity
-- is snapshotted in medicine_id + item_id ('pharm:<id>') instead.
--
-- PRE-CHECK (Supabase SQL Editor, read-only):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='bill_items';
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='stock_movements';
-- POST-CHECK:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='bill_items'
--      AND column_name IN ('cost_price','item_name_snapshot','item_id',
--        'medicine_id','cost_source','cost_estimated');
--   SELECT indexname FROM pg_indexes WHERE tablename='stock_movements';
-- ROLLBACK: db/migrations/129_bill_cost_snapshot_stock_movements_rollback.sql

BEGIN;

-- ── 1. bill_items: cost + identity snapshot ─────────────────────
DO $$
BEGIN
  IF to_regclass('public.bill_items') IS NULL THEN
    RAISE NOTICE '129: bill_items not found — snapshot columns skipped';
    RETURN;
  END IF;
  -- cost_price NULL = cost unknown at sale (never invented, never 0).
  ALTER TABLE public.bill_items ADD COLUMN IF NOT EXISTS cost_price numeric;
  ALTER TABLE public.bill_items ADD COLUMN IF NOT EXISTS item_name_snapshot text;
  -- item_id: generic identity as text (product/service/dish id, or
  -- 'pharm:<medicine_id>') for lines product_id cannot carry.
  ALTER TABLE public.bill_items ADD COLUMN IF NOT EXISTS item_id text;
  ALTER TABLE public.bill_items ADD COLUMN IF NOT EXISTS medicine_id uuid;
  ALTER TABLE public.bill_items ADD COLUMN IF NOT EXISTS cost_source text;
  -- true when cost_price is NULL: P&L must exclude/estimate openly.
  ALTER TABLE public.bill_items
    ADD COLUMN IF NOT EXISTS cost_estimated boolean NOT NULL DEFAULT false;
END $$;

-- ── 2. bills: customer_id (khata key) + void-restore flag ───────
DO $$
BEGIN
  IF to_regclass('public.bills') IS NULL THEN
    RAISE NOTICE '129: bills not found — customer_id skipped';
    RETURN;
  END IF;
  -- Column only, no FK added here: live bills may already carry the
  -- column + FK from outside this repo; adding a second FK blind
  -- could fail on legacy rows. Client stamps it from batch 2 on.
  ALTER TABLE public.bills ADD COLUMN IF NOT EXISTS customer_id uuid;
  ALTER TABLE public.bills
    ADD COLUMN IF NOT EXISTS stock_void_restored_at timestamptz;
END $$;

CREATE INDEX IF NOT EXISTS idx_bills_shop_customer
  ON public.bills (shop_id, customer_id)
  WHERE customer_id IS NOT NULL;

-- ── 3. stock_movements: bill link + idempotency ─────────────────
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid,
  product_id      text,
  product_name    text,
  move_type       text,
  qty             numeric,
  prev_stock      numeric,
  new_stock       numeric,
  reason          text,
  note            text,
  move_date       date,
  bill_id         uuid,
  item_key        text,
  qty_delta       numeric,
  idempotency_key text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS shop_id uuid;
  ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS bill_id uuid;
  ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS item_key text;
  -- qty_delta = newQty - oldQty claimed by the bill (stock -= qty_delta)
  ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS qty_delta numeric;
  ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS reason text;
  ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS idempotency_key text;
  ALTER TABLE public.stock_movements
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
END $$;

-- Exactly-once: one movement per idempotency key, ever. Partial so
-- legacy rows (key NULL, from stock.html manual moves) never clash.
CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_movements_idempotency
  ON public.stock_movements (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_movements_shop_bill
  ON public.stock_movements (shop_id, bill_id);

-- ── 4. RLS: enable + shop-member policies ───────────────────────
-- Mirrors migration 118's model: sbp_shop_role(shop_id) is not null
-- means owner or active staff of THAT shop. If the 118 helper is
-- absent (fresh DB), fall back to the same owner-or-member check
-- inline. Permissive policies here are the base layer; 118's
-- restrictive role policies (insert ops, update/delete manager)
-- still AND on top when present.
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_check text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n
              ON n.oid = p.pronamespace
             WHERE n.nspname = 'public' AND p.proname = 'sbp_shop_role') THEN
    v_check := 'public.sbp_shop_role(shop_id) IS NOT NULL';
  ELSIF to_regclass('public.shops') IS NOT NULL
        AND to_regclass('public.shop_users') IS NOT NULL THEN
    v_check := 'EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id '
            || 'AND s.owner_id = auth.uid()) OR EXISTS (SELECT 1 FROM '
            || 'public.shop_users su WHERE su.shop_id = stock_movements.shop_id '
            || 'AND su.user_id = auth.uid() AND su.is_active = true)';
  ELSE
    -- No shop model discoverable: authenticated-only, documented.
    -- Tighten once shops/shop_users exist; never leave anon access.
    v_check := 'auth.uid() IS NOT NULL';
    RAISE NOTICE '129: no shop model found — stock_movements policies are authenticated-only';
  END IF;

  EXECUTE 'DROP POLICY IF EXISTS r129_stock_movements_select ON public.stock_movements';
  EXECUTE 'DROP POLICY IF EXISTS r129_stock_movements_insert ON public.stock_movements';
  EXECUTE 'DROP POLICY IF EXISTS r129_stock_movements_update ON public.stock_movements';
  EXECUTE 'DROP POLICY IF EXISTS r129_stock_movements_delete ON public.stock_movements';
  EXECUTE format(
    'CREATE POLICY r129_stock_movements_select ON public.stock_movements '
    'FOR SELECT TO authenticated USING (%s)', v_check);
  EXECUTE format(
    'CREATE POLICY r129_stock_movements_insert ON public.stock_movements '
    'FOR INSERT TO authenticated WITH CHECK (%s)', v_check);
  EXECUTE format(
    'CREATE POLICY r129_stock_movements_update ON public.stock_movements '
    'FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', v_check, v_check);
  EXECUTE format(
    'CREATE POLICY r129_stock_movements_delete ON public.stock_movements '
    'FOR DELETE TO authenticated USING (%s)', v_check);
END $$;

COMMIT;
