-- Rollback 134: restore migration 133 policy form.
-- WARNING: this reintroduces the RLS recursion outage if the
-- pre-existing shop_users policy subqueries shops. Prefer fixing
-- forward. Helper functions are left in place (harmless).
DO $$
BEGIN
  IF to_regclass('public.shop_users') IS NOT NULL THEN
    DROP POLICY IF EXISTS r133_shop_users_own_select ON public.shop_users;
    CREATE POLICY r133_shop_users_own_select ON public.shop_users
      FOR SELECT TO authenticated
      USING (user_id = auth.uid()
             OR lower(email) = lower(coalesce(auth.jwt()->>'email', '')));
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
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
