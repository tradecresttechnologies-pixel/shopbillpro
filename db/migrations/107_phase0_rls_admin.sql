-- ════════════════════════════════════════════════════════════════════════
-- 107_phase0_rls_admin.sql — ShopBillPro Phase 0: admin users + core RLS
--
-- ⚠️  REVIEW BEFORE RUNNING. DO NOT RUN BLINDLY ON PRODUCTION.
--     Run manually in the Supabase SQL Editor, ideally first on a staging /
--     branch project, then verify (queries at the bottom of this header)
--     and smoke-test login, billing, team invite and public shop pages.
--
-- WHAT THIS DOES
--   1. Creates public.admin_users (Supabase-Auth users who are platform
--      admins) + public.sbp_is_admin() + deny-by-default RLS on it.
--      This is the future replacement for the shared master token; nothing
--      in the app uses it yet, and creating the table changes no behaviour
--      until you insert an admin row.
--   2. Creates helper functions public.sbp_is_shop_owner(shop_id) and
--      public.sbp_can_access_shop(shop_id) (owner OR active shop_users
--      member), SECURITY DEFINER so policies do not recurse into RLS.
--   3. Enables RLS and adds owner/member policies (sbp_phase0_*) on the
--      core tables IF they exist: shops, shop_users, customers, bills,
--      bill_items, payments, products, suppliers, expenses, subscriptions.
--      Every table/column assumption is checked first; anything missing
--      is skipped with a RAISE NOTICE instead of an error.
--
-- ⚠️  WARNINGS — READ BEFORE RUNNING
--   * Enabling RLS on a table that did not have it, without a policy that
--     matches how the app really accesses it, WILL break that access
--     (rows simply disappear / writes are rejected). In particular:
--       - anon (logged-out) access gets NOTHING from these policies.
--         If any public page reads products/shops/etc. as anon, it will
--         break unless an existing public policy already covers it.
--       - shop_users writes are owner/admin-only here. If the team-invite
--         flow inserts a shop_users row as the invited staff user, that
--         insert will be rejected; move invite acceptance server-side
--         (RPC / service role) instead of loosening this policy, because
--         "insert my own membership" lets anyone join any shop whose id
--         they know.
--   * Policies are PERMISSIVE and OR together: these policies are ADDITIVE
--     to whatever already exists. If an old policy already allows everyone
--     (e.g. USING (true) for anon/authenticated), this migration does NOT
--     close that hole. You must list existing policies (query below) and
--     drop/tighten the permissive ones separately, one table at a time,
--     testing after each. That review is the real Phase 0 work.
--   * RLS does not grant table privileges. This file deliberately adds no
--     GRANTs (except on the new admin_users). If a role lacks SELECT etc.
--     it still gets permission errors; check grants before blaming RLS.
--   * service_role and the SQL Editor bypass RLS. Webhooks/edge functions
--     using service_role are unaffected. Admin RPCs that verify the master
--     token server-side are unaffected.
--   * sbp_is_admin() is OR-ed into the core policies so a future
--     Supabase-Auth admin can support shops. With admin_users empty it is
--     always false and grants nothing.
--
-- BEFORE RUNNING — snapshot what exists today:
--   SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
--     FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;
--   SELECT relname, relrowsecurity, relforcerowsecurity
--     FROM pg_class WHERE relnamespace = 'public'::regnamespace
--      AND relkind = 'r' ORDER BY relname;
--
-- AFTER RUNNING — verify:
--   SELECT tablename, policyname, roles, cmd, qual, with_check
--     FROM pg_policies
--    WHERE schemaname = 'public' AND policyname LIKE 'sbp_phase0_%'
--    ORDER BY tablename, policyname;
--   SELECT public.sbp_is_admin();            -- false unless you are an admin
--   -- As a normal shop owner (app session), confirm you still see only
--   -- your own shops/customers/bills, and a second account sees none of them.
--
-- MAKING YOURSELF THE FIRST ADMIN (later, when admin moves to Supabase Auth):
--   1. Supabase Dashboard → Authentication → Add user (your admin email,
--      strong unique password). Copy the user UUID.
--   2. In the SQL Editor (bypasses RLS):
--        INSERT INTO public.admin_users (user_id, email, role)
--        VALUES ('<auth-user-uuid>', 'you@example.com', 'admin');
--   3. Only retire the master token after the admin UI logs in through
--      Supabase Auth and admin RPCs check sbp_is_admin() instead.
--
-- ROLLBACK (removes only what this file added; does not restore any policy
-- you dropped separately, and does not disable RLS that was already on):
--   DO $$
--   DECLARE r record;
--   BEGIN
--     FOR r IN SELECT tablename, policyname FROM pg_policies
--               WHERE schemaname = 'public' AND policyname LIKE 'sbp_phase0_%'
--     LOOP
--       EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
--     END LOOP;
--   END $$;
--   -- Then, ONLY for tables where RLS was off before this migration:
--   --   ALTER TABLE public.<table> DISABLE ROW LEVEL SECURITY;
--   DROP FUNCTION IF EXISTS public.sbp_can_access_shop(uuid);
--   DROP FUNCTION IF EXISTS public.sbp_is_shop_owner(uuid);
--   DROP FUNCTION IF EXISTS public.sbp_is_admin();
--   DROP TABLE IF EXISTS public.admin_users;   -- loses the admin list
--
-- Idempotent: safe to re-run; policies are dropped and recreated by name.
-- ════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. admin_users + sbp_is_admin() ─────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS public.admin_users (
      user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      email      text,
      role       text NOT NULL DEFAULT 'admin',
      created_at timestamptz NOT NULL DEFAULT now()
    );
  ELSE
    RAISE NOTICE '107: auth.users not found (not Supabase?); creating admin_users without the FK.';
    CREATE TABLE IF NOT EXISTS public.admin_users (
      user_id    uuid PRIMARY KEY,
      email      text,
      role       text NOT NULL DEFAULT 'admin',
      created_at timestamptz NOT NULL DEFAULT now()
    );
  END IF;

  -- If the table pre-existed with a partial shape, fill in missing columns.
  ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS email      text;
  ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS role       text NOT NULL DEFAULT 'admin';
  ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
END $$;

-- SECURITY DEFINER + fixed search_path: runs as the function owner, so the
-- admin_users RLS below cannot recurse, and callers cannot shadow tables.
CREATE OR REPLACE FUNCTION public.sbp_is_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid());
END;
$$;

-- Deny by default: RLS on, and the only policy lets existing admins manage
-- the list. Nobody can self-promote; the first admin is inserted via the
-- SQL Editor / service role (see header).
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sbp_phase0_admin_users_admin_only ON public.admin_users;
CREATE POLICY sbp_phase0_admin_users_admin_only ON public.admin_users
  FOR ALL TO authenticated
  USING (public.sbp_is_admin())
  WITH CHECK (public.sbp_is_admin());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.admin_users FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    -- Still gated by the admin-only policy above.
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_users TO authenticated;
  ELSE
    RAISE NOTICE '107: role authenticated not found; skipping admin_users grants.';
  END IF;
END $$;

-- ── 2. Shop-access helpers (built to match the schema that actually exists)
DO $$
DECLARE
  v_shops_owner  boolean;
  v_members      boolean;
  v_member_active boolean;
  v_owner_body   text;
  v_access_body  text;
BEGIN
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'shops'
                    AND column_name = 'owner_id')
    INTO v_shops_owner;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'shop_users'
                    AND column_name = 'shop_id')
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'shop_users'
                    AND column_name = 'user_id')
    INTO v_members;
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'shop_users'
                    AND column_name = 'is_active')
    INTO v_member_active;

  IF v_shops_owner THEN
    v_owner_body := 'RETURN EXISTS (SELECT 1 FROM public.shops
                                     WHERE id = p_shop_id AND owner_id = auth.uid());';
  ELSE
    RAISE NOTICE '107: public.shops.owner_id not found; sbp_is_shop_owner() will always return false.';
    v_owner_body := 'RETURN false;';
  END IF;

  v_access_body := 'IF p_shop_id IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF; '
                || 'IF public.sbp_is_shop_owner(p_shop_id) THEN RETURN true; END IF; ';
  IF v_members AND v_member_active THEN
    v_access_body := v_access_body
      || 'RETURN EXISTS (SELECT 1 FROM public.shop_users
                          WHERE shop_id = p_shop_id AND user_id = auth.uid()
                            AND is_active = true);';
  ELSIF v_members THEN
    RAISE NOTICE '107: shop_users.is_active not found; membership check ignores active flag.';
    v_access_body := v_access_body
      || 'RETURN EXISTS (SELECT 1 FROM public.shop_users
                          WHERE shop_id = p_shop_id AND user_id = auth.uid());';
  ELSE
    RAISE NOTICE '107: public.shop_users (shop_id/user_id) not found; only shop owners get access.';
    v_access_body := v_access_body || 'RETURN false;';
  END IF;

  EXECUTE format(
    'CREATE OR REPLACE FUNCTION public.sbp_is_shop_owner(p_shop_id uuid)
       RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
       SET search_path = public
     AS $fn$ BEGIN %s END $fn$', v_owner_body);

  EXECUTE format(
    'CREATE OR REPLACE FUNCTION public.sbp_can_access_shop(p_shop_id uuid)
       RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
       SET search_path = public
     AS $fn$ BEGIN %s END $fn$', v_access_body);
END $$;

-- ── 3. shops + shop_users policies ──────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.shops') IS NULL THEN
    RAISE NOTICE '107: public.shops not found; skipping shops policy.';
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'shops'
                       AND column_name = 'owner_id') THEN
    RAISE NOTICE '107: public.shops.owner_id not found; skipping shops policy (review schema manually).';
  ELSE
    ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS sbp_phase0_shops_owner_member ON public.shops;
    -- Owner, active member, or platform admin. WITH CHECK keeps owner_id
    -- honest on insert/update: a member cannot reassign the shop, and a
    -- new shop must belong to its creator (or be created by an admin).
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_shops_owner_member ON public.shops
        FOR ALL TO authenticated
        USING (owner_id = auth.uid()
               OR public.sbp_can_access_shop(id)
               OR public.sbp_is_admin())
        WITH CHECK (owner_id = auth.uid() OR public.sbp_is_admin())
    $pol$;
  END IF;

  IF to_regclass('public.shop_users') IS NULL THEN
    RAISE NOTICE '107: public.shop_users not found; skipping shop_users policies.';
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'shop_users'
                       AND column_name = 'shop_id')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'shop_users'
                       AND column_name = 'user_id') THEN
    RAISE NOTICE '107: public.shop_users shop_id/user_id not found; skipping shop_users policies.';
  ELSE
    ALTER TABLE public.shop_users ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS sbp_phase0_shop_users_select ON public.shop_users;
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_shop_users_select ON public.shop_users
        FOR SELECT TO authenticated
        USING (user_id = auth.uid()
               OR public.sbp_can_access_shop(shop_id)
               OR public.sbp_is_admin())
    $pol$;

    -- Membership changes are owner/admin-only (see invite-flow warning in
    -- the header). Members cannot add/remove people or promote themselves.
    DROP POLICY IF EXISTS sbp_phase0_shop_users_write ON public.shop_users;
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_shop_users_write ON public.shop_users
        FOR INSERT TO authenticated
        WITH CHECK (public.sbp_is_shop_owner(shop_id) OR public.sbp_is_admin())
    $pol$;
    DROP POLICY IF EXISTS sbp_phase0_shop_users_update ON public.shop_users;
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_shop_users_update ON public.shop_users
        FOR UPDATE TO authenticated
        USING (public.sbp_is_shop_owner(shop_id) OR public.sbp_is_admin())
        WITH CHECK (public.sbp_is_shop_owner(shop_id) OR public.sbp_is_admin())
    $pol$;
    DROP POLICY IF EXISTS sbp_phase0_shop_users_delete ON public.shop_users;
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_shop_users_delete ON public.shop_users
        FOR DELETE TO authenticated
        USING (public.sbp_is_shop_owner(shop_id) OR public.sbp_is_admin())
    $pol$;
  END IF;
END $$;

-- ── 4. Shop-scoped core tables ──────────────────────────────────────────
-- customers, bills, payments, products, suppliers, expenses, subscriptions:
-- scoped by their shop_id column. bill_items is handled separately below
-- because it may only link through bills.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','bills','payments','products',
                           'suppliers','expenses','subscriptions']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE '107: public.% not found; skipping.', t;
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = t
                      AND column_name = 'shop_id') THEN
      RAISE NOTICE '107: public.%.shop_id not found; skipping (review schema manually).', t;
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   'sbp_phase0_' || t || '_shop_access', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         FOR ALL TO authenticated
         USING (public.sbp_can_access_shop(shop_id) OR public.sbp_is_admin())
         WITH CHECK (public.sbp_can_access_shop(shop_id) OR public.sbp_is_admin())',
      'sbp_phase0_' || t || '_shop_access', t);
    RAISE NOTICE '107: RLS policy sbp_phase0_%_shop_access applied.', t;
  END LOOP;
END $$;

-- bill_items: prefer its own shop_id; otherwise scope through bills.shop_id.
DO $$
BEGIN
  IF to_regclass('public.bill_items') IS NULL THEN
    RAISE NOTICE '107: public.bill_items not found; skipping.';
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'bill_items'
                   AND column_name = 'shop_id') THEN
    ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS sbp_phase0_bill_items_shop_access ON public.bill_items;
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_bill_items_shop_access ON public.bill_items
        FOR ALL TO authenticated
        USING (public.sbp_can_access_shop(shop_id) OR public.sbp_is_admin())
        WITH CHECK (public.sbp_can_access_shop(shop_id) OR public.sbp_is_admin())
    $pol$;
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'bill_items'
                   AND column_name = 'bill_id')
    AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'bills'
                   AND column_name = 'shop_id') THEN
    ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS sbp_phase0_bill_items_shop_access ON public.bill_items;
    EXECUTE $pol$
      CREATE POLICY sbp_phase0_bill_items_shop_access ON public.bill_items
        FOR ALL TO authenticated
        USING (public.sbp_is_admin()
               OR EXISTS (SELECT 1 FROM public.bills b
                           WHERE b.id = bill_items.bill_id
                             AND public.sbp_can_access_shop(b.shop_id)))
        WITH CHECK (public.sbp_is_admin()
               OR EXISTS (SELECT 1 FROM public.bills b
                           WHERE b.id = bill_items.bill_id
                             AND public.sbp_can_access_shop(b.shop_id)))
    $pol$;
  ELSE
    RAISE NOTICE '107: bill_items has neither shop_id nor bill_id->bills.shop_id; skipping (review schema manually).';
  END IF;
END $$;

COMMIT;

-- End of 107. Verify with the pg_policies query in the header, then test
-- with two different shop-owner accounts before trusting it.
