-- 133: Staff login resolution RPC + own-row SELECT policies (2027-01-02)
-- Screen bug after 06c5a02: Team page shows the cashier linked in the
-- shop, but cashier login says "Staff account is not linked to a shop".
-- Team reads shop_users by shop_id as OWNER; login read by user_id as
-- STAFF, then the shops row as staff. RLS SELECT coverage for a staff
-- member's own link/shop row was never guaranteed (118 only added
-- restrictive WRITE policies), is_active can be NULL on legacy rows,
-- and a link row can carry a stale user_id.
-- Fix, defence in depth:
--  1. sbp_resolve_staff_login(): SECURITY DEFINER, resolves the
--     AUTHENTICATED user only (auth.uid() + auth.users email, never a
--     client-supplied email), self-heals the link row, returns
--     {ok, shop, role}. Email matching is safe because the email is
--     the signed-in account's own Supabase-Auth email and the row was
--     created by the shop owner/manager for that exact email; a row
--     is only CREATED when invite metadata proves this shop invited
--     this account. Deactivated rows (is_active=false) never resolve.
--  2. Additive permissive SELECT policies: staff can read their own
--     shop_users row and the shop row they actively belong to.
-- Rollback: 133_staff_login_resolve_rollback.sql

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

  -- 1. Direct link by user_id (NULL is_active = legacy active).
  SELECT * INTO v_row FROM public.shop_users
   WHERE user_id = v_user.id AND coalesce(is_active, true)
   LIMIT 1;

  -- 2. Owner-created row for this account's own email (stale/null
  --    user_id). Require confirmed email OR invite metadata, so an
  --    unconfirmed squatter account can never claim a link.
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

  -- 3. Invite-created account, link row missing: claim from metadata
  --    (same proof as sbp_claim_staff_link, migration 124).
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

  -- Normalise legacy NULL is_active so every other path agrees.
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

-- Additive SELECT policies (permissive ORs with existing policies;
-- restrictive 118 write policies are untouched).
DO $$
BEGIN
  IF to_regclass('public.shop_users') IS NOT NULL THEN
    DROP POLICY IF EXISTS r133_shop_users_own_select ON public.shop_users;
    CREATE POLICY r133_shop_users_own_select ON public.shop_users
      FOR SELECT TO authenticated
      USING (user_id = auth.uid()
             OR lower(email) = lower(coalesce(auth.jwt()->>'email', '')));
    RAISE NOTICE '133: shop_users own-row SELECT policy applied';
  END IF;
  IF to_regclass('public.shops') IS NOT NULL THEN
    DROP POLICY IF EXISTS r133_shops_staff_select ON public.shops;
    CREATE POLICY r133_shops_staff_select ON public.shops
      FOR SELECT TO authenticated
      USING (owner_id = auth.uid()
             OR EXISTS (SELECT 1 FROM public.shop_users su
                         WHERE su.shop_id = shops.id
                           AND su.user_id = auth.uid()
                           AND coalesce(su.is_active, true)));
    RAISE NOTICE '133: shops staff SELECT policy applied';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
