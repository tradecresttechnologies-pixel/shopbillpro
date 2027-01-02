-- 129 rollback — removes ONLY what 129 added.
-- stock_movements itself is NOT dropped: it existed before 129
-- (stock.html manual moves + migration 118 role classification),
-- and dropping it would destroy that history. Snapshot data in the
-- dropped bill_items columns is lost — export first if P&L history
-- since 129 matters.

BEGIN;

DROP POLICY IF EXISTS r129_stock_movements_select ON public.stock_movements;
DROP POLICY IF EXISTS r129_stock_movements_insert ON public.stock_movements;
DROP POLICY IF EXISTS r129_stock_movements_update ON public.stock_movements;
DROP POLICY IF EXISTS r129_stock_movements_delete ON public.stock_movements;
-- RLS stays ENABLED (118 posture); disabling it would widen access.

DROP INDEX IF EXISTS public.uq_stock_movements_idempotency;
DROP INDEX IF EXISTS public.idx_stock_movements_shop_bill;
DROP INDEX IF EXISTS public.idx_bills_shop_customer;

DO $$
BEGIN
  IF to_regclass('public.stock_movements') IS NOT NULL THEN
    ALTER TABLE public.stock_movements DROP COLUMN IF EXISTS bill_id;
    ALTER TABLE public.stock_movements DROP COLUMN IF EXISTS item_key;
    ALTER TABLE public.stock_movements DROP COLUMN IF EXISTS qty_delta;
    ALTER TABLE public.stock_movements DROP COLUMN IF EXISTS idempotency_key;
    -- shop_id / reason / created_at kept: pre-129 shape may own them.
  END IF;
  IF to_regclass('public.bill_items') IS NOT NULL THEN
    ALTER TABLE public.bill_items DROP COLUMN IF EXISTS cost_price;
    ALTER TABLE public.bill_items DROP COLUMN IF EXISTS item_name_snapshot;
    ALTER TABLE public.bill_items DROP COLUMN IF EXISTS item_id;
    ALTER TABLE public.bill_items DROP COLUMN IF EXISTS medicine_id;
    ALTER TABLE public.bill_items DROP COLUMN IF EXISTS cost_source;
    ALTER TABLE public.bill_items DROP COLUMN IF EXISTS cost_estimated;
  END IF;
  IF to_regclass('public.bills') IS NOT NULL THEN
    ALTER TABLE public.bills DROP COLUMN IF EXISTS stock_void_restored_at;
    -- bills.customer_id kept: khata/loyalty depend on it and it may
    -- pre-date 129. Drop manually only if certain it was 129-born.
  END IF;
END $$;

COMMIT;
