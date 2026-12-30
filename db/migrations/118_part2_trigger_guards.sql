BEGIN;

-- ── Trigger guards (staff operational column-only updates) ─────────────
-- Pharmacy batches: cashier qty-decrease only (billing deduction).
CREATE OR REPLACE FUNCTION public.sbp_pharmacy_batch_update_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE v_role text; v_expected_status text;
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  v_role := public.sbp_shop_role(OLD.shop_id);
  IF v_role IN ('owner','manager','pharmacist') THEN RETURN NEW; END IF;
  IF NEW.quantity_on_hand = 0 THEN
    v_expected_status := 'depleted';
  ELSE
    v_expected_status := 'available';
  END IF;
  IF v_role = 'cashier'
     AND NEW.shop_id = OLD.shop_id
     AND greatest(NEW.quantity_on_hand, OLD.quantity_on_hand) = OLD.quantity_on_hand
     AND NEW.status = v_expected_status
     AND (to_jsonb(NEW) - 'quantity_on_hand' - 'status' - 'updated_at')
       = (to_jsonb(OLD) - 'quantity_on_hand' - 'status' - 'updated_at')
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'pharmacy batch update not allowed for role %',
    coalesce(v_role,'none') USING ERRCODE = '42501';
END; $$;

-- Products: staff stock_qty only (POS deduct / stock adjust); price,
-- name, GST etc. stay manager+. Viewer/housekeeper: nothing.
CREATE OR REPLACE FUNCTION public.sbp_products_update_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE v_role text;
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  v_role := public.sbp_shop_role(OLD.shop_id);
  IF v_role IN ('owner','manager') THEN RETURN NEW; END IF;
  IF v_role IN ('cashier','pharmacist','receptionist','kitchen')
     AND NEW.shop_id = OLD.shop_id
     AND (to_jsonb(NEW) - 'stock_qty' - 'updated_at')
       = (to_jsonb(OLD) - 'stock_qty' - 'updated_at')
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'product update not allowed for role %',
    coalesce(v_role,'none') USING ERRCODE = '42501';
END; $$;

-- Shops: staff invoice_counter increase only (billing); settings, plan,
-- licence fields etc. stay owner/manager.
CREATE OR REPLACE FUNCTION public.sbp_shops_update_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE v_role text;
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  v_role := public.sbp_shop_role(OLD.id);
  IF v_role IN ('owner','manager') THEN RETURN NEW; END IF;
  IF v_role IN ('cashier','pharmacist','receptionist','kitchen')
     AND greatest(coalesce(NEW.invoice_counter,0), coalesce(OLD.invoice_counter,0)) = coalesce(NEW.invoice_counter,0)
     AND (to_jsonb(NEW) - 'invoice_counter' - 'updated_at')
       = (to_jsonb(OLD) - 'invoice_counter' - 'updated_at')
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'shop update not allowed for role %',
    coalesce(v_role,'none') USING ERRCODE = '42501';
END; $$;

DO $$
BEGIN
  IF to_regclass('public.pharmacy_batches') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_r118_pharmacy_batches_update_guard '
      || 'ON public.pharmacy_batches';
    EXECUTE 'CREATE TRIGGER trg_r118_pharmacy_batches_update_guard '
      || 'BEFORE UPDATE ON public.pharmacy_batches FOR EACH ROW '
      || 'EXECUTE FUNCTION public.sbp_pharmacy_batch_update_guard()';
  END IF;
  IF to_regclass('public.products') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='products'
                    AND column_name IN ('shop_id','stock_qty')
                  GROUP BY table_name HAVING count(*) = 2) THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_r118_products_update_guard '
      || 'ON public.products';
    EXECUTE 'CREATE TRIGGER trg_r118_products_update_guard '
      || 'BEFORE UPDATE ON public.products FOR EACH ROW '
      || 'EXECUTE FUNCTION public.sbp_products_update_guard()';
  ELSE
    RAISE NOTICE '118 skip products guard: shop_id/stock_qty not found';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema='public' AND table_name='shops'
                AND column_name='invoice_counter') THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_r118_shops_update_guard '
      || 'ON public.shops';
    EXECUTE 'CREATE TRIGGER trg_r118_shops_update_guard '
      || 'BEFORE UPDATE ON public.shops FOR EACH ROW '
      || 'EXECUTE FUNCTION public.sbp_shops_update_guard()';
  ELSE
    RAISE NOTICE '118 skip shops guard: invoice_counter not found';
  END IF;
END $$;

COMMIT;
