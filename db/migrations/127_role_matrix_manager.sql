-- 127: Role-matrix server gaps (2027-01-02 audit of all staff roles).
-- Gaps found against intended permissions:
--   1. Manager is "almost full access" (team/settings/website/licence)
--      but sbp_link_staff (124/125) is owner-only, so a manager
--      opening Team & Users could not invite anyone.
--   2. Migration 118 lets manager WRITE subscriptions (plan/billing).
--      Plan changes stay owner-only.
-- Fix:
--   * sbp_link_staff: shop manager may invite/link/reset-password for
--     NON-manager staff roles only. Manager can never create or
--     modify a manager/admin link (no privilege escalation), and the
--     invite-created-only password rule from 125 is unchanged.
--   * subscriptions: extra RESTRICTIVE owner-only write policies
--     (AND with 118, so manager write is removed, owner unchanged).
--     Existence-guarded: missing table/columns = NOTICE + skip.
-- Rollback: 127_role_matrix_manager_rollback.sql (restores 125
-- function, drops the r127 policies).

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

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
  v_existing_role text;
  v_invite_created boolean := false;
  v_password_set boolean := false;
  v_owns_shop boolean := false;
  v_account_kind text;
  v_is_owner boolean := false;
  v_is_manager boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_signed_in');
  END IF;
  IF v_role NOT IN ('manager','cashier','pharmacist','receptionist','kitchen','housekeeper','viewer') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_role');
  END IF;

  v_is_owner := EXISTS (SELECT 1 FROM public.shops
                         WHERE id = p_shop_id AND owner_id = v_uid)
    OR (to_regprocedure('public.sbp_is_admin()') IS NOT NULL AND public.sbp_is_admin());
  v_is_manager := EXISTS (SELECT 1 FROM public.shop_users
                           WHERE shop_id = p_shop_id AND user_id = v_uid
                             AND lower(role) = 'manager' AND is_active = true);
  IF NOT v_is_owner AND NOT v_is_manager THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_shop_owner',
      'message', 'Only the shop owner or manager can add staff.');
  END IF;
  -- Manager may not create another manager (privilege escalation).
  IF NOT v_is_owner AND v_role = 'manager' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'manager_cannot_create_manager',
      'message', 'Only the shop owner can add a manager.');
  END IF;

  SELECT * INTO v_user FROM auth.users
   WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'auth_user_not_found');
  END IF;

  -- Manager may not modify/reset an existing manager/admin link.
  SELECT lower(role) INTO v_existing_role FROM public.shop_users
   WHERE shop_id = p_shop_id AND user_id = v_user.id LIMIT 1;
  IF NOT v_is_owner AND v_existing_role IN ('manager','admin','superadmin') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'manager_cannot_modify_manager',
      'message', 'Only the shop owner can change a manager account.');
  END IF;

  v_invite_created :=
    coalesce(v_user.raw_user_meta_data->>'is_staff', '') = 'true'
    AND v_user.raw_user_meta_data->>'shop_id' = p_shop_id::text;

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

-- Subscriptions (plan/billing) owner-only writes. Restrictive policies
-- AND with migration 118, removing manager write without touching
-- owner access or SELECT. Guarded: skip cleanly if shape differs.
DO $$
BEGIN
  IF to_regclass('public.subscriptions') IS NULL THEN
    RAISE NOTICE '127: subscriptions table not found - owner-only policies skipped';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'subscriptions'
                    AND column_name = 'shop_id') THEN
    RAISE NOTICE '127: subscriptions.shop_id not found - owner-only policies skipped';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS r127_subscriptions_owner_ins ON public.subscriptions;
  DROP POLICY IF EXISTS r127_subscriptions_owner_upd ON public.subscriptions;
  DROP POLICY IF EXISTS r127_subscriptions_owner_del ON public.subscriptions;
  CREATE POLICY r127_subscriptions_owner_ins ON public.subscriptions
    AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (public.sbp_shop_role(shop_id) = 'owner');
  CREATE POLICY r127_subscriptions_owner_upd ON public.subscriptions
    AS RESTRICTIVE FOR UPDATE TO authenticated
    USING (public.sbp_shop_role(shop_id) = 'owner')
    WITH CHECK (public.sbp_shop_role(shop_id) = 'owner');
  CREATE POLICY r127_subscriptions_owner_del ON public.subscriptions
    AS RESTRICTIVE FOR DELETE TO authenticated
    USING (public.sbp_shop_role(shop_id) = 'owner');
  RAISE NOTICE '127: subscriptions owner-only write policies applied';
END $$;

NOTIFY pgrst, 'reload schema';
