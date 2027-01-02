-- Rollback 135: remove manual-permission policies/RPCs and restore
-- the 107/118/133 helper + guard + resolve definitions verbatim.
-- WARNING: this reintroduces the cashier bill-save failure for
-- staff rows with is_active NULL (107/118 helpers require
-- is_active = true exactly) and removes manual permissions.
-- shop_users.permissions column is KEPT so custom settings are not
-- lost; drop it manually only if you are sure:
--   ALTER TABLE public.shop_users DROP COLUMN IF EXISTS permissions;

BEGIN;

-- Drop every r135_* policy (permissive grants + restrictive caps).
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename, policyname FROM pg_policies
            WHERE schemaname = 'public' AND policyname LIKE 'r135_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   r.policyname, r.tablename);
    RAISE NOTICE '135 rollback: dropped % on %', r.policyname, r.tablename;
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS public.sbp_set_staff_permissions(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public.sbp_my_permissions(uuid);
DROP FUNCTION IF EXISTS public.sbp_has_permission(uuid, text);
DROP FUNCTION IF EXISTS public.sbp_effective_permissions(uuid, uuid);
DROP FUNCTION IF EXISTS public.sbp_effective_permissions_raw(uuid, uuid);
DROP FUNCTION IF EXISTS public.sbp_bill_shop_id(uuid);
DROP FUNCTION IF EXISTS public.sbp_role_preset(text);
DROP FUNCTION IF EXISTS public.sbp_owner_only_permissions();
DROP FUNCTION IF EXISTS public.sbp_permission_keys();

-- Restore 118 sbp_shop_role (is_active = true exactly).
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

-- Restore 107 sbp_can_access_shop (is_active = true exactly).
CREATE OR REPLACE FUNCTION public.sbp_can_access_shop(p_shop_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF p_shop_id IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.shops
              WHERE id = p_shop_id AND owner_id = auth.uid()) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.shop_users
                  WHERE shop_id = p_shop_id AND user_id = auth.uid()
                    AND is_active = true);
END $$;

REVOKE ALL ON FUNCTION public.sbp_shop_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sbp_can_access_shop(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sbp_shop_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_can_access_shop(uuid) TO authenticated;

-- Restore 118 trigger guards (role-name based).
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

-- Restore 133 sbp_resolve_staff_login (no permissions keys).
CREATE OR REPLACE FUNCTION public.sbp_resolve_staff_login()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_user auth.users%ROWTYPE;
  v_row public.shop_users%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_role text;
  v_meta_shop uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_signed_in');
  END IF;
  SELECT * INTO v_user FROM auth.users WHERE id = auth.uid();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_auth_user');
  END IF;
  SELECT * INTO v_row FROM public.shop_users
   WHERE user_id = v_user.id AND coalesce(is_active, true)
   LIMIT 1;
  IF NOT FOUND AND v_user.email IS NOT NULL AND (
       v_user.email_confirmed_at IS NOT NULL
       OR coalesce(v_user.raw_user_meta_data->>'is_staff', '') = 'true') THEN
    SELECT * INTO v_row FROM public.shop_users
     WHERE lower(email) = lower(v_user.email)
       AND coalesce(is_active, true)
     LIMIT 1;
    IF FOUND THEN
      UPDATE public.shop_users
         SET user_id = v_user.id, is_active = true
       WHERE id = v_row.id;
      v_row.user_id := v_user.id;
    END IF;
  END IF;
  IF v_row.id IS NULL
     AND coalesce(v_user.raw_user_meta_data->>'is_staff', '') = 'true' THEN
    BEGIN v_meta_shop := (v_user.raw_user_meta_data->>'shop_id')::uuid;
    EXCEPTION WHEN others THEN v_meta_shop := NULL; END;
    IF v_meta_shop IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.shops WHERE id = v_meta_shop) THEN
      v_role := lower(coalesce(nullif(trim(v_user.raw_user_meta_data->>'role'), ''), 'cashier'));
      IF v_role NOT IN ('manager','cashier','pharmacist','receptionist','kitchen','housekeeper','viewer') THEN
        v_role := 'cashier';
      END IF;
      INSERT INTO public.shop_users (shop_id, user_id, name, email, role, is_active)
      VALUES (v_meta_shop, v_user.id, v_user.raw_user_meta_data->>'name',
              lower(v_user.email), v_role, true)
      RETURNING * INTO v_row;
    END IF;
  END IF;
  IF v_row.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_linked');
  END IF;
  IF v_row.is_active IS NULL THEN
    UPDATE public.shop_users SET is_active = true WHERE id = v_row.id;
  END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_row.shop_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'shop_not_found');
  END IF;
  RETURN jsonb_build_object('ok', true, 'role', v_row.role,
                            'shop', to_jsonb(v_shop));
END $$;

REVOKE ALL ON FUNCTION public.sbp_resolve_staff_login() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_resolve_staff_login() TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
