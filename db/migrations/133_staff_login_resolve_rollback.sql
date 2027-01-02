-- Rollback 133: drop resolve RPC + own-row SELECT policies.
-- WARNING: cashier/staff login may return to the "not linked" bug.
DROP FUNCTION IF EXISTS public.sbp_resolve_staff_login();
DROP POLICY IF EXISTS r133_shop_users_own_select ON public.shop_users;
DROP POLICY IF EXISTS r133_shops_staff_select ON public.shops;
NOTIFY pgrst, 'reload schema';
