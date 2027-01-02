-- 124: Staff invite shop-link RPCs (2027-01-02)
-- Bug: email-confirmation ON + already-registered email => signUp returns
-- an obfuscated user id that is not in auth.users => shop_users FK fail,
-- staff orphaned (created but not linked, cannot enter the shop).
-- sbp_link_staff: shop OWNER (or platform admin) links the REAL auth user
-- (looked up by email server-side) into shop_users. Idempotent.
-- Auto-confirm ONLY accounts created by this shop's invite flow
-- (metadata is_staff + shop_id match) so owner-set staff passwords work
-- without a confirmation email. Unrelated accounts are never confirmed.
-- sbp_claim_staff_link: first-login self-heal for invite-created staff
-- whose link row is missing.
-- Rollback: 124_staff_invite_link_rollback.sql

CREATE OR REPLACE FUNCTION public.sbp_link_staff(
  p_shop_id uuid, p_email text, p_name text, p_role text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user auth.users%ROWTYPE;
  v_role text := lower(coalesce(nullif(trim(p_role), ''), 'cashier'));
  v_confirmed boolean := false;
  v_existing boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_signed_in');
  END IF;
  IF v_role NOT IN ('manager','cashier','pharmacist','receptionist','kitchen','housekeeper','viewer') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_role');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id AND owner_id = v_uid)
     AND NOT (to_regprocedure('public.sbp_is_admin()') IS NOT NULL AND public.sbp_is_admin()) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_shop_owner',
      'message', 'Only the shop owner can add staff.');
  END IF;

  SELECT * INTO v_user FROM auth.users
   WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'auth_user_not_found');
  END IF;

  -- Confirm only invite-created accounts for THIS shop.
  IF v_user.email_confirmed_at IS NULL
     AND coalesce((v_user.raw_user_meta_data->>'is_staff')::boolean, false)
     AND v_user.raw_user_meta_data->>'shop_id' = p_shop_id::text THEN
    UPDATE auth.users SET email_confirmed_at = now() WHERE id = v_user.id;
    v_confirmed := true;
  ELSIF v_user.email_confirmed_at IS NOT NULL THEN
    v_confirmed := true;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.shop_users
                  WHERE shop_id = p_shop_id AND user_id = v_user.id) INTO v_existing;
  IF v_existing THEN
    UPDATE public.shop_users
       SET name = coalesce(nullif(trim(p_name), ''), name),
           email = lower(trim(p_email)), role = v_role, is_active = true
     WHERE shop_id = p_shop_id AND user_id = v_user.id;
  ELSE
    INSERT INTO public.shop_users (shop_id, user_id, name, email, role, is_active)
    VALUES (p_shop_id, v_user.id, p_name, lower(trim(p_email)), v_role, true);
  END IF;

  RETURN jsonb_build_object('ok', true, 'user_id', v_user.id,
    'confirmed', v_confirmed, 'already_linked', v_existing);
END $$;

CREATE OR REPLACE FUNCTION public.sbp_claim_staff_link()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_user auth.users%ROWTYPE;
  v_shop uuid;
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_signed_in'); END IF;
  SELECT * INTO v_user FROM auth.users WHERE id = auth.uid();
  IF NOT coalesce((v_user.raw_user_meta_data->>'is_staff')::boolean, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_staff_invite');
  END IF;
  BEGIN v_shop := (v_user.raw_user_meta_data->>'shop_id')::uuid;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'code', 'bad_shop'); END;
  IF v_shop IS NULL OR NOT EXISTS (SELECT 1 FROM public.shops WHERE id = v_shop) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'shop_not_found');
  END IF;
  v_role := lower(coalesce(nullif(trim(v_user.raw_user_meta_data->>'role'), ''), 'cashier'));
  IF v_role NOT IN ('manager','cashier','pharmacist','receptionist','kitchen','housekeeper','viewer') THEN
    v_role := 'cashier';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shop_users WHERE shop_id = v_shop AND user_id = v_user.id) THEN
    INSERT INTO public.shop_users (shop_id, user_id, name, email, role, is_active)
    VALUES (v_shop, v_user.id, v_user.raw_user_meta_data->>'name',
            lower(v_user.email), v_role, true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'shop_id', v_shop, 'role', v_role);
END $$;

REVOKE ALL ON FUNCTION public.sbp_link_staff(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_link_staff(uuid, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.sbp_claim_staff_link() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_claim_staff_link() TO authenticated;
