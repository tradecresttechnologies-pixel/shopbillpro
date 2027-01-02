-- 125: Owner-set staff password actually sets (2027-01-02)
-- Live bug: owner re-invited an existing cashier account typing a
-- password in Team & Users, but for existing accounts signUp does not
-- set that password, so staff login failed ("Wrong email or
-- password"). Owner expectation: the password he sets should work.
-- Fix: sbp_link_staff gains optional p_password. It is applied ONLY
-- when ALL of these hold:
--   * caller is the shop owner (or platform admin), as in 124;
--   * the auth account was invite-created for THIS shop
--     (raw_user_meta_data is_staff=true and shop_id matches);
--   * password length >= 8.
-- A pre-existing personal account's password is NEVER touched; the
-- result returns password_set=false / password_unchanged=true so the
-- UI can say so honestly and point to Forgot password.
-- The password is bcrypt-hashed server-side (pgcrypto) and is never
-- logged or returned.
-- Old 4-arg signature is dropped; the new 5th parameter has a
-- default, so already-deployed 4-arg callers keep working.
-- Rollback: 125_staff_password_set_rollback.sql (restores 124).

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DROP FUNCTION IF EXISTS public.sbp_link_staff(uuid, text, text, text);

CREATE OR REPLACE FUNCTION public.sbp_link_staff(
  p_shop_id uuid, p_email text, p_name text, p_role text,
  p_password text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user auth.users%ROWTYPE;
  v_role text := lower(coalesce(nullif(trim(p_role), ''), 'cashier'));
  v_confirmed boolean := false;
  v_existing boolean := false;
  v_invite_created boolean := false;
  v_password_set boolean := false;
  v_owns_shop boolean := false;
  v_account_kind text;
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

  -- Invite-created for THIS shop? Only then may the owner set the
  -- password or auto-confirm. Personal accounts are never touched.
  v_invite_created :=
    coalesce(v_user.raw_user_meta_data->>'is_staff', '') = 'true'
    AND v_user.raw_user_meta_data->>'shop_id' = p_shop_id::text;

  -- Account kind for an honest UI warning: an existing shop OWNER
  -- invited as staff keeps their password and their login lands in
  -- their own shop first, so it is not a clean cashier login.
  SELECT EXISTS (SELECT 1 FROM public.shops WHERE owner_id = v_user.id)
    INTO v_owns_shop;
  v_account_kind := CASE
    WHEN v_invite_created THEN 'invite_created_staff'
    WHEN v_owns_shop THEN 'existing_owner'
    ELSE 'existing_personal' END;

  IF p_password IS NOT NULL AND v_invite_created THEN
    IF length(p_password) < 8 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'weak_password',
        'message', 'Password must be at least 8 characters.');
    END IF;
    UPDATE auth.users
       SET encrypted_password = crypt(p_password, gen_salt('bf', 10)),
           updated_at = now()
     WHERE id = v_user.id;
    v_password_set := true;
  END IF;

  -- Confirm only invite-created accounts for THIS shop.
  IF v_user.email_confirmed_at IS NULL AND v_invite_created THEN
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
    'confirmed', v_confirmed, 'already_linked', v_existing,
    'invite_created', v_invite_created,
    'account_kind', v_account_kind,
    'owns_shop', v_owns_shop,
    'password_set', v_password_set,
    'password_unchanged', (p_password IS NOT NULL AND NOT v_password_set));
END $$;

REVOKE ALL ON FUNCTION public.sbp_link_staff(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_link_staff(uuid, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
