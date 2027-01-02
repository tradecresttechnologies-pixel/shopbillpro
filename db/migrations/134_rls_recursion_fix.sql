-- 134: RLS infinite-recursion fix (2027-01-02, global data outage)
-- Screen evidence: dashboard "My Business / Shop", KPIs 0, skeleton,
-- pill "Could not update — showing saved data" on every page; cache
-- renders, every fresh Supabase query fails.
-- Root cause: migration 133 added r133_shops_staff_select with an
-- EXISTS subquery on public.shop_users, while the pre-existing
-- permissive shop_users policy checks ownership via public.shops.
-- shops -> shop_users -> shops = PostgreSQL 42P17 "infinite
-- recursion detected in policy for relation shops". Every SELECT
-- whose policy touches shops/shop_users (bills, customers, products,
-- pharmacy_*, ...) then fails too, so no fresh data loads anywhere.
-- Fix: SECURITY DEFINER helper functions (run as owner, bypass RLS,
-- no policy recursion) + replace the two r133 policies to call them.
-- No other policy is touched. Idempotent.
-- Rollback: 134_rls_recursion_fix_rollback.sql (restores 133 form;
-- only use if 134 itself misbehaves — it reintroduces the outage).

CREATE OR REPLACE FUNCTION public.sbp_is_shop_member(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.shop_users su
     WHERE su.shop_id = p_shop_id
       AND su.user_id = auth.uid()
       AND coalesce(su.is_active, true)
  );
$$;

CREATE OR REPLACE FUNCTION public.sbp_is_own_staff_link(p_user_id uuid, p_email text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND (p_user_id = auth.uid()
          OR lower(coalesce(p_email, '')) =
             lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

REVOKE ALL ON FUNCTION public.sbp_is_shop_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_is_shop_member(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.sbp_is_own_staff_link(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_is_own_staff_link(uuid, text) TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.shop_users') IS NOT NULL THEN
    DROP POLICY IF EXISTS r133_shop_users_own_select ON public.shop_users;
    CREATE POLICY r133_shop_users_own_select ON public.shop_users
      FOR SELECT TO authenticated
      USING (public.sbp_is_own_staff_link(user_id, email));
    RAISE NOTICE '134: shop_users own-row SELECT policy recursion-free';
  END IF;
  IF to_regclass('public.shops') IS NOT NULL THEN
    DROP POLICY IF EXISTS r133_shops_staff_select ON public.shops;
    CREATE POLICY r133_shops_staff_select ON public.shops
      FOR SELECT TO authenticated
      USING (owner_id = auth.uid()
             OR public.sbp_is_shop_member(id));
    RAISE NOTICE '134: shops staff SELECT policy recursion-free';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
