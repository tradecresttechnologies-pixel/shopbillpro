-- 118_role_rls_overall.sql — ShopBillPro SERVER role enforcement, WHOLE
-- software, all categories (retail, restaurant, hotel, pharmacy, salon/
-- services, website, loyalty, support). Vinay 2026-12-31: "we should
-- build this system for overall software" + "no risk".
--
-- Problem: role gates were UI-only; live policies are shop-level
-- permissive (owner OR any active shop_users member). A technical
-- cashier/viewer could call the REST API directly and write/delete
-- things the UI never shows them (licence, purchases, team, plans...).
--
-- Design (NO LOCKOUT):
--   * Existing permissive policies NOT dropped/changed. New RESTRICTIVE
--     policies AND with them (permissive would OR = useless), writes
--     only, TO authenticated only. SELECT untouched; anon public reads
--     (shop page, pharmacy snapshot, guest QR) untouched.
--   * Shop owner ALWAYS passes; admin/superadmin membership = owner.
--   * service_role/SQL Editor bypass RLS; SECURITY DEFINER RPCs (void/
--     PIN, tables/KOT, folio...) bypass as function owner; triggers
--     exempt non-authenticated current_user so void stock-restore works.
--   * Every table is existence + shop_id-column checked in a DO block:
--     missing/different live table = NOTICE + skip, never half-fail.
--     Whole file is one transaction; aborts first if shop_users shape
--     is unexpected.
--   * Cashier daily paths audited in code and preserved:
--       bills/bill_items/customers/payments insert+update, khata
--       balance update, products.stock_qty deduct (trigger: stock_qty
--       only), shops.invoice_counter increment (trigger: counter
--       only), pharmacy prescription/register insert + batch qty
--       decrease (trigger), KOT/running orders, bookings/check-in,
--       room-status update (housekeeper), support ticket, audit log
--       insert, loyalty earn/redeem, stock movements insert.
--   * Roles are the real code roles: manager, pharmacist, cashier,
--     housekeeper, viewer (team.html) + legacy receptionist, kitchen,
--     housekeeping (auth-guard.js). Viewer = no writes anywhere here.
--
-- Classification (owner always; M=manager, P=pharmacist, C=cashier,
-- R=receptionist, K=kitchen, H=housekeeper/housekeeping):
--   M write all : pharmacy_licences/pharmacists/profiles/public_
--     snapshots, shop_users, subscriptions, sbp_authorized_users,
--     sbp_shop_websites, sbp_website_pages, websites,
--     sbp_module_profiles, sbp_loyalty_config, sbp_restaurant_tables,
--     sbp_room_types, sbp_folio_extras_catalog, sbp_services,
--     sbp_appointment_providers, sbp_provider_blocks
--   M+P ins/upd, M del : pharmacy_purchases/purchase_items/ai_stock_
--     imports/inspections/medicines, suppliers
--   M+C+P+R+K ins/upd, M del : bills, customers, sbp_customer_loyalty,
--     sbp_loyalty_transactions, sbp_restaurant_orders,
--     sbp_running_orders, sbp_table_reservations, sbp_guest_orders,
--     sbp_bookings, sbp_booking_extras, sbp_appointments,
--     support_tickets
--   M+C+P+R+K ins, M upd/del : payments, expenses, stock_movements,
--     sbp_folio_payments, sbp_audit_log, support_messages
--   Specials: pharmacy_batches (ins M+P, del M, upd trigger),
--     pharmacy_prescriptions + pharmacy_sales_register (ins ops,
--     upd M+P, del M), pharmacy_publish_log (ins M), products (ins
--     ops, del M, upd trigger stock_qty-only for staff), bill_items
--     (parent-bill check, ins/del ops, upd M), sbp_rooms (ins/del M,
--     upd ops+H), shops (ins/del own-row only, upd trigger
--     invoice_counter-only for staff).
--   Left alone (platform/no shop_id, see README): admin_*, sbp_blog_
--     posts, sbp_seo_*, sbp_business/macro_categories, sbp_reserved_
--     slugs, slug redirects, ai_prompt_templates, feature_flags,
--     webhook_events, client_error_log, sbp_company_details,
--     push_subscriptions, sbp_public_booking_attempts.
--
-- PRE-CHECK (Supabase SQL Editor, read-only, run first):
--   SELECT tablename, policyname, cmd, roles, permissive FROM pg_policies
--    WHERE schemaname='public' ORDER BY tablename, policyname;
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema='public' ORDER BY table_name;
--   SELECT role, count(*) FROM shop_users GROUP BY role;
--
-- POST-CHECK (expect many r118_* rows, permissive=false):
--   SELECT tablename, policyname, cmd, permissive FROM pg_policies
--    WHERE schemaname='public' AND policyname LIKE 'r118_%'
--    ORDER BY tablename, cmd;
--
-- ROLLBACK: db/migrations/118_role_rls_overall_rollback.sql

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.shop_users') IS NULL
     OR to_regclass('public.shops') IS NULL THEN
    RAISE EXCEPTION '118 abort: shops/shop_users not found';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='shop_users'
                    AND column_name IN ('shop_id','user_id','role','is_active')
                  GROUP BY table_name HAVING count(*) = 4) THEN
    RAISE EXCEPTION '118 abort: shop_users missing shop_id/user_id/role/is_active';
  END IF;
END $$;

-- ── Helpers ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sbp_shop_role(p_shop_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.shops s
                  WHERE s.id = p_shop_id AND s.owner_id = auth.uid())
      THEN 'owner'
    ELSE (SELECT CASE WHEN lower(su.role) IN ('admin','superadmin')
                      THEN 'owner' ELSE lower(su.role) END
            FROM public.shop_users su
           WHERE su.shop_id = p_shop_id AND su.user_id = auth.uid()
             AND su.is_active = true LIMIT 1)
  END;
$$;

CREATE OR REPLACE FUNCTION public.sbp_has_role(p_shop_id uuid, p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT public.sbp_shop_role(p_shop_id) = 'owner'
      OR public.sbp_shop_role(p_shop_id) = ANY (p_roles);
$$;

REVOKE ALL ON FUNCTION public.sbp_shop_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sbp_has_role(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sbp_shop_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_has_role(uuid, text[]) TO authenticated;

-- ── Restrictive policies by pattern (existence-guarded) ────────────────
DO $$
DECLARE
  t text;
  mgr_all text[] := ARRAY[
    'pharmacy_licences','pharmacy_pharmacists','pharmacy_profiles',
    'pharmacy_public_snapshots','shop_users','subscriptions',
    'sbp_authorized_users','sbp_shop_websites','sbp_website_pages',
    'websites','sbp_module_profiles','sbp_loyalty_config',
    'sbp_restaurant_tables','sbp_room_types','sbp_folio_extras_catalog',
    'sbp_services','sbp_appointment_providers','sbp_provider_blocks'];
  pharm_write text[] := ARRAY[
    'pharmacy_purchases','pharmacy_purchase_items',
    'pharmacy_ai_stock_imports','pharmacy_inspections',
    'pharmacy_medicines','suppliers'];
  ops_write text[] := ARRAY[
    'bills','customers','sbp_customer_loyalty','sbp_loyalty_transactions',
    'sbp_restaurant_orders','sbp_running_orders','sbp_table_reservations',
    'sbp_guest_orders','sbp_bookings','sbp_booking_extras',
    'sbp_appointments','support_tickets'];
  ops_insert text[] := ARRAY[
    'payments','expenses','stock_movements','sbp_folio_payments',
    'sbp_audit_log','support_messages'];
  mgr  text := 'public.sbp_has_role(shop_id, ARRAY[''manager''])';
  pharm text := 'public.sbp_has_role(shop_id, ARRAY[''manager'',''pharmacist''])';
  ops  text := 'public.sbp_has_role(shop_id, ARRAY[''manager'',''cashier'','
             || '''pharmacist'',''receptionist'',''kitchen''])';
  room_upd text := 'public.sbp_has_role(shop_id, ARRAY[''manager'','
             || '''cashier'',''pharmacist'',''receptionist'',''kitchen'','
             || '''housekeeper'',''housekeeping''])';

  -- local pattern applier via dynamic SQL per table below
  ins_expr text; upd_expr text; del_expr text;
  all_tables text[];
BEGIN
  all_tables := mgr_all || pharm_write || ops_write || ops_insert
    || ARRAY['pharmacy_batches','pharmacy_prescriptions',
             'pharmacy_sales_register','pharmacy_publish_log',
             'products','sbp_rooms'];
  FOREACH t IN ARRAY all_tables LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE '118 skip %: table not found', t; CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema='public' AND table_name=t
                      AND column_name='shop_id') THEN
      RAISE NOTICE '118 skip %: no shop_id column', t; CONTINUE;
    END IF;

    IF t = ANY (mgr_all) THEN
      ins_expr := mgr; upd_expr := mgr; del_expr := mgr;
    ELSIF t = ANY (pharm_write) THEN
      ins_expr := pharm; upd_expr := pharm; del_expr := mgr;
    ELSIF t = ANY (ops_write) THEN
      ins_expr := ops; upd_expr := ops; del_expr := mgr;
    ELSIF t = ANY (ops_insert) THEN
      ins_expr := ops; upd_expr := mgr; del_expr := mgr;
    ELSIF t = 'pharmacy_batches' THEN
      ins_expr := pharm; upd_expr := NULL; del_expr := mgr;
    ELSIF t IN ('pharmacy_prescriptions','pharmacy_sales_register') THEN
      ins_expr := ops; upd_expr := pharm; del_expr := mgr;
    ELSIF t = 'pharmacy_publish_log' THEN
      ins_expr := mgr; upd_expr := NULL; del_expr := NULL;
    ELSIF t = 'products' THEN
      ins_expr := ops; upd_expr := NULL; del_expr := mgr;
    ELSIF t = 'sbp_rooms' THEN
      ins_expr := mgr; upd_expr := room_upd; del_expr := mgr;
    END IF;

    IF ins_expr IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS r118_%s_insert ON %I', t, t);
      EXECUTE format('CREATE POLICY r118_%s_insert ON %I AS RESTRICTIVE '
        || 'FOR INSERT TO authenticated WITH CHECK (%s)', t, t, ins_expr);
    END IF;
    IF upd_expr IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS r118_%s_update ON %I', t, t);
      EXECUTE format('CREATE POLICY r118_%s_update ON %I AS RESTRICTIVE '
        || 'FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
        t, t, upd_expr, upd_expr);
    END IF;
    IF del_expr IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS r118_%s_delete ON %I', t, t);
      EXECUTE format('CREATE POLICY r118_%s_delete ON %I AS RESTRICTIVE '
        || 'FOR DELETE TO authenticated USING (%s)', t, t, del_expr);
    END IF;
  END LOOP;

  -- bill_items: no shop_id, resolve through parent bill.
  IF to_regclass('public.bill_items') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='bill_items'
                    AND column_name='bill_id')
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='bills'
                    AND column_name='shop_id') THEN
    EXECUTE 'DROP POLICY IF EXISTS r118_bill_items_insert ON bill_items';
    EXECUTE 'DROP POLICY IF EXISTS r118_bill_items_update ON bill_items';
    EXECUTE 'DROP POLICY IF EXISTS r118_bill_items_delete ON bill_items';
    EXECUTE format('CREATE POLICY r118_bill_items_insert ON bill_items '
      || 'AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK '
      || '(EXISTS (SELECT 1 FROM public.bills b WHERE b.id = bill_id '
      || 'AND public.sbp_has_role(b.shop_id, ARRAY[''manager'',''cashier'','
      || '''pharmacist'',''receptionist'',''kitchen''])))');
    EXECUTE format('CREATE POLICY r118_bill_items_delete ON bill_items '
      || 'AS RESTRICTIVE FOR DELETE TO authenticated USING '
      || '(EXISTS (SELECT 1 FROM public.bills b WHERE b.id = bill_id '
      || 'AND public.sbp_has_role(b.shop_id, ARRAY[''manager'',''cashier'','
      || '''pharmacist'',''receptionist'',''kitchen''])))');
    EXECUTE format('CREATE POLICY r118_bill_items_update ON bill_items '
      || 'AS RESTRICTIVE FOR UPDATE TO authenticated USING '
      || '(EXISTS (SELECT 1 FROM public.bills b WHERE b.id = bill_id '
      || 'AND public.sbp_has_role(b.shop_id, ARRAY[''manager'']))) '
      || 'WITH CHECK '
      || '(EXISTS (SELECT 1 FROM public.bills b WHERE b.id = bill_id '
      || 'AND public.sbp_has_role(b.shop_id, ARRAY[''manager''])))');
  ELSE
    RAISE NOTICE '118 skip bill_items: parent link not found';
  END IF;

  -- shops: create/delete only your own shop row; UPDATE via trigger.
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema='public' AND table_name='shops'
                AND column_name='owner_id') THEN
    EXECUTE 'DROP POLICY IF EXISTS r118_shops_insert ON shops';
    EXECUTE 'DROP POLICY IF EXISTS r118_shops_delete ON shops';
    EXECUTE 'CREATE POLICY r118_shops_insert ON shops AS RESTRICTIVE '
      || 'FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid())';
    EXECUTE 'CREATE POLICY r118_shops_delete ON shops AS RESTRICTIVE '
      || 'FOR DELETE TO authenticated USING (owner_id = auth.uid())';
  END IF;
END $$;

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
