-- 135: Manual per-staff permissions + cashier bill-save RLS fix
--      (2027-01-02). Idempotent, defensive, recursion-free.
-- Rollback: 135_manual_permissions_rollback.sql
--
-- WHY A CASHIER COULD REACH PHARMACY POS BUT NOT SAVE A BILL
-- Bill save (billing.html + lib/sbp-cache.js insertBill, then
-- lib/pharmacy-data.js recordSale) writes, in order: bills INSERT,
-- bill_items INSERT, customers INSERT/UPDATE (khata balance),
-- products UPDATE (stock_qty mirror), shops UPDATE
-- (invoice_counter), stock_movements INSERT, then
-- pharmacy_prescriptions INSERT, pharmacy_sales_register INSERT,
-- pharmacy_batches UPDATE (FEFO qty deduction). The friendly error
-- in sbp-cache.js fires on 42501 / "row-level security" /
-- "permission denied".
--
-- Audit of the layers that gate those writes:
--   * 107 base PERMISSIVE policies (sbp_phase0_*_shop_access on
--     bills/bill_items/customers/products/payments/...) call
--     sbp_can_access_shop(), which requires shop_users.is_active
--     = true EXACTLY.
--   * 108 pharmacy PERMISSIVE policies (p_*_shop_access,
--     p_pharmacy_sales_register_*) inline the same
--     "is_active = true" membership check.
--   * 118 RESTRICTIVE policies (r118_*) call sbp_shop_role(),
--     which also requires is_active = true EXACTLY. Cashier IS in
--     the 118 "ops" list for bills/customers/register/prescriptions,
--     so 118 by role alone does not block a cashier.
--   * 133/134, however, treat is_active NULL as ACTIVE (legacy
--     rows) for login resolution and shop SELECT, and 133 only
--     normalises NULL -> true when the resolve RPC actually runs
--     and matches the row. A staff row with is_active NULL (or a
--     login that reached POS via cache/metadata fallback without
--     the RPC normalising the row) therefore logs in and loads
--     POS, but EVERY write fails: no permissive policy grants it
--     and the restrictive policy ANDs it to false. First failure
--     is bills INSERT (42501). Restrictive policies can never
--     grant access by themselves, so the same failure occurs on
--     any table whose base permissive policy is missing live.
-- 135 fixes all three mechanisms: helpers treat NULL is_active as
-- active (consistent with 133/134; false still blocks), 135 adds
-- its own PERMISSIVE grant policies, and table GRANTs to
-- authenticated are re-asserted (RLS still gates every row).
--
-- DESIGN
--   * shop_users.permissions jsonb NULL = role preset. Non-NULL =
--     custom OVERRIDES merged over the preset: explicit true
--     grants, explicit false removes a preset permission, keys
--     absent keep the preset value. The Team UI should therefore
--     send the full checkbox map (with falses) or NULL to reset.
--   * sbp_role_preset(role) / sbp_effective_permissions(shop,user)
--     / sbp_has_permission(shop,perm) / sbp_my_permissions(shop).
--     Owner (shops.owner_id, or admin/superadmin membership as in
--     118, or platform admin_users as in 107) always passes.
--     Owner-only permissions (plans.manage, delete_shop, transfer
--     and aliases) are NEVER true for staff, even if custom jsonb
--     says true.
--   * Write policies come in PAIRS per table/command:
--       r135_<table>_perm_<cmd>  PERMISSIVE  (grant path: preset /
--                                custom holders can write even if
--                                the 107/108 base policy is absent
--                                or strict about is_active)
--       r135_<table>_cap_<cmd>   RESTRICTIVE (cap: manual removal
--                                actually blocks; without this a
--                                removed permission would still
--                                pass via the old base policy)
--     Both use the same sbp_has_permission expression, which also
--     proves shop membership, so cross-shop isolation is kept.
--     Existing 107/108/118/127/130/131/132 policies are NOT
--     dropped; restrictive layers AND together (strictest wins),
--     permissive layers OR (any grant wins).
--   * RECURSION-FREE (the 133 -> 42P17 lesson, fixed in 134):
--     no policy body contains a subquery on shops/shop_users/
--     bills or any other table. Policies only call SECURITY
--     DEFINER helpers (sbp_has_permission, sbp_bill_shop_id),
--     which read shops/shop_users as function owner, bypassing
--     RLS. There is no policy -> table -> policy circle.
--   * Viewer preset holds no write permission, so viewer stays
--     read-only on every capped table. SELECT policies are not
--     touched.
--   * Direct shop_users writes are deliberately NOT granted:
--     team.invite / team.permissions work through the SECURITY
--     DEFINER RPCs (sbp_link_staff, sbp_set_staff_permissions).
--     A permissive shop_users UPDATE policy would let a manager
--     rewrite their own role/permissions via REST.
--   * Hotel/restaurant/appointment writes in the app mostly go
--     through SECURITY DEFINER RPCs (sbp_bookings_*, sbp_orders_*,
--     sbp_ro_*, sbp_folio_*), which bypass RLS; the table policies
--     below govern direct REST access. RPC-internal role checks
--     are unchanged by this migration.
--   * 118/127/130 restrictive role policies are kept, so they remain
--     a ceiling: every PRESET above fits inside that ceiling, but a
--     custom grant beyond the role ceiling (e.g. cashier +
--     stock.purchase writing pharmacy_purchases, pharmacist
--     updating stock_movements, anyone but manager deleting bills)
--     can still be stopped by the r118/r130 policy. Removing a
--     permission always works (r135 cap); granting beyond the old
--     role ceiling may need a role change. Deliberate: dropping
--     r118 wholesale would uncap tables 135 does not govern
--     (expenses, support, inspections) for viewer/housekeeper.
--   * Behaviour tightening vs 118/131, per the preset spec:
--     cashier/receptionist no longer write recurring_* or insert
--     products by preset, kitchen cannot insert bills directly
--     (order/folio RPCs still bypass), pharmacist/cashier cannot
--     update bills (edit/void/khata) by preset. Owner can grant
--     any of these per-person via custom permissions (subject to
--     the 118 ceiling above).
--   * Every table is existence + shop_id-column guarded
--     (to_regclass + information_schema): missing table/column =
--     NOTICE '135: ...' + skip, never half-fail. RLS is NOT
--     enabled here (enabling it without SELECT policies could
--     blank reads); a NOTICE is raised if a target table has RLS
--     disabled, because then these policies are inert.
--
-- PRE-CHECK (read-only): SELECT role, is_active, count(*)
--   FROM shop_users GROUP BY 1,2;
-- POST-CHECK: SELECT tablename, policyname, cmd, permissive
--   FROM pg_policies WHERE schemaname='public'
--    AND policyname LIKE 'r135_%' ORDER BY 1,2;

BEGIN;

-- ── 1. Custom permissions column ────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.shop_users') IS NULL THEN
    RAISE EXCEPTION '135 abort: public.shop_users not found';
  END IF;
  ALTER TABLE public.shop_users
    ADD COLUMN IF NOT EXISTS permissions jsonb;
  RAISE NOTICE '135: shop_users.permissions jsonb present (NULL = role preset)';
END $$;

-- ── 2. Permission catalogue + role presets ──────────────────────────
CREATE OR REPLACE FUNCTION public.sbp_permission_keys()
RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT ARRAY[
    'billing.create','billing.edit','billing.void','billing.discount',
    'billing.khata_settle',
    'stock.view','stock.edit','stock.purchase','stock.ai',
    'customers.view','customers.edit',
    'reports.sales','reports.gst','reports.profit',
    'pharmacy.registers','pharmacy.prescription','pharmacy.publish_stock',
    'website.manage','marketing.manage',
    'team.invite','team.permissions','settings.manage','plans.manage',
    'hotel.frontdesk','hotel.housekeeping',
    'restaurant.tables','restaurant.menu',
    'appointments.manage','recurring.manage','enquiries.manage',
    'reminders.send'];
$$;

CREATE OR REPLACE FUNCTION public.sbp_owner_only_permissions()
RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT ARRAY['plans.manage','delete_shop','transfer',
               'shop.delete','shop.transfer'];
$$;

-- Full true/false map for a role. Unknown role = all false (safe).
CREATE OR REPLACE FUNCTION public.sbp_role_preset(p_role text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_role text := lower(coalesce(trim(p_role), ''));
  v_true text[];
  v_out  jsonb := '{}'::jsonb;
  k      text;
BEGIN
  IF v_role = 'housekeeping' THEN v_role := 'housekeeper'; END IF;
  v_true := CASE v_role
    WHEN 'owner' THEN public.sbp_permission_keys()
    WHEN 'admin' THEN public.sbp_permission_keys()
    WHEN 'superadmin' THEN public.sbp_permission_keys()
    -- Manager: everything except owner-only plans.manage.
    WHEN 'manager' THEN (
      SELECT array_agg(x) FROM unnest(public.sbp_permission_keys()) x
       WHERE x <> 'plans.manage')
    WHEN 'cashier' THEN ARRAY[
      'billing.create','billing.discount',
      'customers.view','customers.edit','stock.view',
      'pharmacy.prescription','reminders.send']
    WHEN 'pharmacist' THEN ARRAY[
      'billing.create',
      'stock.view','stock.edit','stock.purchase','stock.ai',
      'pharmacy.registers','pharmacy.prescription',
      'pharmacy.publish_stock',
      'customers.view','customers.edit','reports.sales',
      'reminders.send']
    WHEN 'viewer' THEN ARRAY[
      'stock.view','customers.view','reports.sales']
    WHEN 'receptionist' THEN ARRAY[
      'billing.create','customers.view','customers.edit',
      'hotel.frontdesk','appointments.manage','enquiries.manage',
      'reminders.send']
    WHEN 'kitchen' THEN ARRAY['restaurant.tables']
    WHEN 'housekeeper' THEN ARRAY['hotel.housekeeping']
    ELSE ARRAY[]::text[]
  END;
  FOREACH k IN ARRAY public.sbp_permission_keys() LOOP
    v_out := v_out || jsonb_build_object(k, k = ANY (v_true));
  END LOOP;
  RETURN v_out;
END $$;

-- ── 3. Effective permissions + has-permission ───────────────────────
-- Internal workhorse (no caller check): used by the guarded public
-- wrappers below and by RPCs that already authorised the caller.
CREATE OR REPLACE FUNCTION public.sbp_effective_permissions_raw(
  p_shop_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role   text;
  v_custom jsonb;
  v_out    jsonb;
  k        text;
  v        jsonb;
BEGIN
  IF p_shop_id IS NULL OR p_user_id IS NULL THEN
    RETURN public.sbp_role_preset(NULL);
  END IF;
  -- Shop owner: everything, custom jsonb never reduces the owner.
  IF EXISTS (SELECT 1 FROM public.shops s
              WHERE s.id = p_shop_id AND s.owner_id = p_user_id) THEN
    RETURN public.sbp_role_preset('owner');
  END IF;
  SELECT lower(su.role), su.permissions INTO v_role, v_custom
    FROM public.shop_users su
   WHERE su.shop_id = p_shop_id AND su.user_id = p_user_id
     AND coalesce(su.is_active, true)
   LIMIT 1;
  IF v_role IS NULL THEN
    RETURN public.sbp_role_preset(NULL);  -- not a member: all false
  END IF;
  IF v_role IN ('admin','superadmin','owner') THEN
    RETURN public.sbp_role_preset('owner');
  END IF;
  v_out := public.sbp_role_preset(v_role);
  -- Custom overrides merged over preset; only known keys with
  -- boolean values count, anything else is ignored (never grants).
  IF v_custom IS NOT NULL AND jsonb_typeof(v_custom) = 'object' THEN
    FOR k, v IN SELECT * FROM jsonb_each(v_custom) LOOP
      IF k = ANY (public.sbp_permission_keys())
         AND jsonb_typeof(v) = 'boolean' THEN
        v_out := v_out || jsonb_build_object(k, (v)::text::boolean);
      END IF;
    END LOOP;
  END IF;
  -- Owner-only permissions are never true for staff.
  FOREACH k IN ARRAY public.sbp_owner_only_permissions() LOOP
    IF v_out ? k THEN
      v_out := v_out || jsonb_build_object(k, false);
    END IF;
  END LOOP;
  RETURN v_out;
END $$;

-- Public, caller-guarded: self, shop owner, or a member holding
-- team.permissions may read a member's effective permissions.
CREATE OR REPLACE FUNCTION public.sbp_effective_permissions(
  p_shop_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF v_caller IS NULL OR v_caller = p_user_id
     OR EXISTS (SELECT 1 FROM public.shops s
                 WHERE s.id = p_shop_id AND s.owner_id = v_caller)
     OR coalesce((public.sbp_effective_permissions_raw(p_shop_id, v_caller)
                    ->> 'team.permissions')::boolean, false) THEN
    RETURN public.sbp_effective_permissions_raw(p_shop_id, p_user_id);
  END IF;
  RETURN public.sbp_role_preset(NULL);
END $$;

-- The one helper every 135 policy calls. SECURITY DEFINER so the
-- shops/shop_users reads bypass RLS: no policy recursion, ever.
CREATE OR REPLACE FUNCTION public.sbp_has_permission(
  p_shop_id uuid, p_perm text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_perm text := lower(coalesce(trim(p_perm), ''));
  v_admin boolean := false;
BEGIN
  IF v_uid IS NULL OR p_shop_id IS NULL OR v_perm = '' THEN
    RETURN false;
  END IF;
  -- Platform admin (107 admin_users), guarded: table may not exist.
  IF to_regclass('public.admin_users') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.admin_users '
         || 'WHERE user_id = $1)' INTO v_admin USING v_uid;
    IF v_admin THEN RETURN true; END IF;
  END IF;
  -- Owner (incl. admin/superadmin membership) always passes,
  -- including owner-only permissions.
  IF EXISTS (SELECT 1 FROM public.shops s
              WHERE s.id = p_shop_id AND s.owner_id = v_uid)
     OR EXISTS (SELECT 1 FROM public.shop_users su
                 WHERE su.shop_id = p_shop_id AND su.user_id = v_uid
                   AND coalesce(su.is_active, true)
                   AND lower(su.role) IN ('owner','admin','superadmin')) THEN
    RETURN true;
  END IF;
  IF v_perm = ANY (public.sbp_owner_only_permissions()) THEN
    RETURN false;  -- staff: never, even if custom jsonb says true
  END IF;
  RETURN coalesce(
    (public.sbp_effective_permissions_raw(p_shop_id, v_uid)
       ->> v_perm)::boolean, false);
END $$;

-- Parent-bill shop lookup for bill_items (no shop_id of its own).
-- SECURITY DEFINER: the bill_items policy never subqueries bills,
-- so bills policies can never circle back into bill_items.
CREATE OR REPLACE FUNCTION public.sbp_bill_shop_id(p_bill_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.shop_id FROM public.bills b WHERE b.id = p_bill_id;
$$;

-- Login-time convenience: effective map + role for the caller.
CREATE OR REPLACE FUNCTION public.sbp_my_permissions(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_role  text;
  v_owner boolean := false;
  v_custom boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_signed_in');
  END IF;
  v_owner := EXISTS (SELECT 1 FROM public.shops s
                      WHERE s.id = p_shop_id AND s.owner_id = v_uid);
  SELECT lower(su.role), su.permissions IS NOT NULL
    INTO v_role, v_custom
    FROM public.shop_users su
   WHERE su.shop_id = p_shop_id AND su.user_id = v_uid
     AND coalesce(su.is_active, true)
   LIMIT 1;
  IF NOT v_owner AND v_role IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_member',
      'shop_id', p_shop_id,
      'permissions', public.sbp_role_preset(NULL));
  END IF;
  RETURN jsonb_build_object(
    'ok', true, 'shop_id', p_shop_id,
    'role', CASE WHEN v_owner THEN 'owner' ELSE v_role END,
    'is_owner', v_owner OR v_role IN ('owner','admin','superadmin'),
    'custom', coalesce(v_custom, false),
    'permissions',
      public.sbp_effective_permissions_raw(p_shop_id, v_uid));
END $$;

REVOKE ALL ON FUNCTION public.sbp_permission_keys() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_owner_only_permissions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_role_preset(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_effective_permissions_raw(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sbp_effective_permissions(uuid, uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_has_permission(uuid, text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_bill_shop_id(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_my_permissions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_permission_keys() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_owner_only_permissions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_role_preset(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_effective_permissions(uuid, uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_has_permission(uuid, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_bill_shop_id(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_my_permissions(uuid) TO authenticated;

-- ── 4. NULL-is_active consistency for the 107/118 helpers ───────────
-- Same bodies as 107/118 except coalesce(is_active, true), matching
-- 133/134. is_active = false still blocks everywhere.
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
             AND coalesce(su.is_active, true) LIMIT 1)
  END;
$$;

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
                    AND coalesce(is_active, true));
END $$;

REVOKE ALL ON FUNCTION public.sbp_shop_role(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sbp_can_access_shop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_shop_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sbp_can_access_shop(uuid) TO authenticated;
DO $$ BEGIN
  RAISE NOTICE '135: sbp_shop_role/sbp_can_access_shop treat NULL is_active as active (133/134-consistent)';
END $$;

-- ── 5. Set-staff-permissions RPC ────────────────────────────────────
-- Caller: shop owner, or manager holding team.permissions.
-- Manager limits: may grant (true) only permissions the manager
-- effectively holds; never owner-only; cannot edit own row upward
-- (any true the caller does not already effectively hold);
-- cannot edit the owner row or an admin/superadmin row.
-- p_permissions NULL resets the member to the role preset.
CREATE OR REPLACE FUNCTION public.sbp_set_staff_permissions(
  p_shop_id uuid, p_staff_user_id uuid, p_permissions jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_is_owner  boolean := false;
  v_caller_role text;
  v_target_role text;
  v_before    jsonb;
  v_caller_eff jsonb;
  v_target_eff jsonb;
  k text; v jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_signed_in');
  END IF;
  IF p_shop_id IS NULL OR p_staff_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_args');
  END IF;
  IF p_permissions IS NOT NULL
     AND jsonb_typeof(p_permissions) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_permissions',
      'message', 'Permissions must be an object or null (reset to preset).');
  END IF;

  v_is_owner := EXISTS (SELECT 1 FROM public.shops s
                         WHERE s.id = p_shop_id AND s.owner_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.shop_users su
                WHERE su.shop_id = p_shop_id AND su.user_id = v_uid
                  AND coalesce(su.is_active, true)
                  AND lower(su.role) IN ('owner','admin','superadmin'));
  SELECT lower(su.role) INTO v_caller_role FROM public.shop_users su
   WHERE su.shop_id = p_shop_id AND su.user_id = v_uid
     AND coalesce(su.is_active, true) LIMIT 1;
  v_caller_eff := public.sbp_effective_permissions_raw(p_shop_id, v_uid);

  IF NOT v_is_owner THEN
    IF v_caller_role IS DISTINCT FROM 'manager'
       OR NOT coalesce((v_caller_eff ->> 'team.permissions')::boolean,
                       false) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'not_allowed',
        'message', 'Only the shop owner, or a manager with team.permissions, can change staff permissions.');
    END IF;
  END IF;

  -- Target must be a staff row of this shop; owner row is untouchable.
  IF EXISTS (SELECT 1 FROM public.shops s
              WHERE s.id = p_shop_id AND s.owner_id = p_staff_user_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'owner_row',
      'message', 'The shop owner always has every permission; the owner row cannot be edited.');
  END IF;
  SELECT lower(su.role), su.permissions
    INTO v_target_role, v_before
    FROM public.shop_users su
   WHERE su.shop_id = p_shop_id AND su.user_id = p_staff_user_id
   LIMIT 1;
  IF v_target_role IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'staff_not_found');
  END IF;
  IF v_target_role IN ('owner','admin','superadmin') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'owner_row',
      'message', 'Only the shop owner can change an admin account.');
  END IF;
  v_target_eff :=
    public.sbp_effective_permissions_raw(p_shop_id, p_staff_user_id);

  -- Validate keys/values and escalation limits.
  IF p_permissions IS NOT NULL THEN
    FOR k, v IN SELECT * FROM jsonb_each(p_permissions) LOOP
      IF k = ANY (public.sbp_owner_only_permissions()) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'owner_only',
          'message', k || ' is owner-only and can never be given to staff.');
      END IF;
      IF NOT (k = ANY (public.sbp_permission_keys())) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'unknown_permission',
          'message', 'Unknown permission: ' || k);
      END IF;
      IF jsonb_typeof(v) <> 'boolean' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'bad_permissions',
          'message', 'Permission ' || k || ' must be true or false.');
      END IF;
      IF (v)::text::boolean AND NOT v_is_owner THEN
        -- Manager may grant only what the manager effectively holds.
        IF NOT coalesce((v_caller_eff ->> k)::boolean, false) THEN
          RETURN jsonb_build_object('ok', false,
            'code', 'manager_escalation',
            'message', 'A manager can grant only permissions the manager holds: ' || k);
        END IF;
        -- Nobody edits their own row upward.
        IF p_staff_user_id = v_uid
           AND NOT coalesce((v_target_eff ->> k)::boolean, false) THEN
          RETURN jsonb_build_object('ok', false,
            'code', 'self_escalation',
            'message', 'You cannot raise your own permissions.');
        END IF;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.shop_users
     SET permissions = p_permissions
   WHERE shop_id = p_shop_id AND user_id = p_staff_user_id;

  -- Audit, guarded: missing/odd audit table never blocks the change.
  IF to_regclass('public.sbp_audit_log') IS NOT NULL THEN
    BEGIN
      INSERT INTO public.sbp_audit_log
        (shop_id, actor_user_id, action_code, target_table, target_id,
         before_json, after_json)
      VALUES (p_shop_id, v_uid, 'team.permissions.set', 'shop_users',
              p_staff_user_id,
              jsonb_build_object('role', v_target_role,
                                 'permissions', v_before),
              jsonb_build_object('role', v_target_role,
                                 'permissions', p_permissions));
    EXCEPTION WHEN others THEN
      RAISE NOTICE '135: audit log insert skipped (%)', SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object('ok', true, 'shop_id', p_shop_id,
    'staff_user_id', p_staff_user_id, 'role', v_target_role,
    'custom', p_permissions IS NOT NULL,
    'permissions',
      public.sbp_effective_permissions_raw(p_shop_id, p_staff_user_id));
END $$;

REVOKE ALL ON FUNCTION
  public.sbp_set_staff_permissions(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.sbp_set_staff_permissions(uuid, uuid, jsonb) TO authenticated;

-- ── 6. Staff-login resolve: also return effective permissions ───────
-- 133 signature returns jsonb, so adding keys is backward
-- compatible (ok/role/shop unchanged); no _v2 needed. Body is the
-- 133 body verbatim plus the permissions keys in the success reply.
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
                            'shop', to_jsonb(v_shop),
                            'custom_permissions',
                              v_row.permissions IS NOT NULL,
                            'permissions',
                              public.sbp_effective_permissions_raw(
                                v_row.shop_id, v_user.id));
END $$;

REVOKE ALL ON FUNCTION public.sbp_resolve_staff_login() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sbp_resolve_staff_login() TO authenticated;

-- ── 7. Permission-aware 118 trigger guards ──────────────────────────
-- Same column restrictions as 118, but a manual-permission holder
-- (or NULL-is_active staff) is no longer stopped by role name:
-- batch qty-decrease needs billing.create; full batch/product
-- edits need stock.edit/stock.purchase; product stock_qty-only
-- needs billing.create or stock.edit; shop invoice_counter-only
-- needs billing.create, other shop fields need settings.manage.
CREATE OR REPLACE FUNCTION public.sbp_pharmacy_batch_update_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE v_role text; v_expected_status text;
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  v_role := public.sbp_shop_role(OLD.shop_id);
  IF v_role IN ('owner','manager','pharmacist') THEN RETURN NEW; END IF;
  IF public.sbp_has_permission(OLD.shop_id, 'stock.edit')
     OR public.sbp_has_permission(OLD.shop_id, 'stock.purchase') THEN
    RETURN NEW;
  END IF;
  IF NEW.quantity_on_hand = 0 THEN
    v_expected_status := 'depleted';
  ELSE
    v_expected_status := 'available';
  END IF;
  IF public.sbp_has_permission(OLD.shop_id, 'billing.create')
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
  IF public.sbp_has_permission(OLD.shop_id, 'stock.edit') THEN
    RETURN NEW;
  END IF;
  IF public.sbp_has_permission(OLD.shop_id, 'billing.create')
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
  IF public.sbp_has_permission(OLD.id, 'settings.manage') THEN
    RETURN NEW;
  END IF;
  IF public.sbp_has_permission(OLD.id, 'billing.create')
     AND greatest(coalesce(NEW.invoice_counter,0), coalesce(OLD.invoice_counter,0)) = coalesce(NEW.invoice_counter,0)
     AND (to_jsonb(NEW) - 'invoice_counter' - 'updated_at')
       = (to_jsonb(OLD) - 'invoice_counter' - 'updated_at')
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'shop update not allowed for role %',
    coalesce(v_role,'none') USING ERRCODE = '42501';
END; $$;

-- ── 8. Write policies: permissive grant + restrictive cap pairs ─────
DO $$
DECLARE
  spec record;
  v_perm_name text;
  v_cap_name  text;
  v_has_auth  boolean := EXISTS (SELECT 1 FROM pg_roles
                                  WHERE rolname = 'authenticated');
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      -- Core billing path (cashier preset: billing.create etc.)
      ('bills','insert',
       'public.sbp_has_permission(shop_id,''billing.create'')'),
      ('bills','update',
       'public.sbp_has_permission(shop_id,''billing.edit'') OR public.sbp_has_permission(shop_id,''billing.void'') OR public.sbp_has_permission(shop_id,''billing.khata_settle'')'),
      ('bills','delete',
       'public.sbp_has_permission(shop_id,''billing.void'')'),
      ('bill_items','insert',
       'public.sbp_has_permission(public.sbp_bill_shop_id(bill_id),''billing.create'')'),
      ('bill_items','update',
       'public.sbp_has_permission(public.sbp_bill_shop_id(bill_id),''billing.edit'')'),
      ('bill_items','delete',
       'public.sbp_has_permission(public.sbp_bill_shop_id(bill_id),''billing.edit'') OR public.sbp_has_permission(public.sbp_bill_shop_id(bill_id),''billing.void'')'),
      ('customers','insert',
       'public.sbp_has_permission(shop_id,''customers.edit'')'),
      ('customers','update',
       'public.sbp_has_permission(shop_id,''customers.edit'') OR public.sbp_has_permission(shop_id,''billing.khata_settle'')'),
      ('payments','insert',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''billing.khata_settle'') OR public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('payments','update',
       'public.sbp_has_permission(shop_id,''billing.khata_settle'') OR public.sbp_has_permission(shop_id,''billing.void'')'),
      ('products','insert',
       'public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('products','update',
       'public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('stock_movements','insert',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('stock_movements','update',
       'public.sbp_has_permission(shop_id,''stock.edit'')'),
      ('shops','update',
       'public.sbp_has_permission(id,''settings.manage'') OR public.sbp_has_permission(id,''billing.create'')'),
      -- Pharmacy
      ('pharmacy_sales_register','insert',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''pharmacy.registers'')'),
      ('pharmacy_sales_register','update',
       'public.sbp_has_permission(shop_id,''pharmacy.registers'') OR public.sbp_has_permission(shop_id,''billing.void'')'),
      ('pharmacy_prescriptions','insert',
       'public.sbp_has_permission(shop_id,''pharmacy.prescription'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('pharmacy_prescriptions','update',
       'public.sbp_has_permission(shop_id,''pharmacy.prescription'') OR public.sbp_has_permission(shop_id,''pharmacy.registers'')'),
      ('pharmacy_batches','insert',
       'public.sbp_has_permission(shop_id,''stock.purchase'') OR public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''stock.ai'')'),
      ('pharmacy_batches','update',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''stock.purchase'') OR public.sbp_has_permission(shop_id,''stock.ai'')'),
      ('pharmacy_medicines','insert',
       'public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''stock.purchase'') OR public.sbp_has_permission(shop_id,''stock.ai'')'),
      ('pharmacy_medicines','update',
       'public.sbp_has_permission(shop_id,''stock.edit'') OR public.sbp_has_permission(shop_id,''stock.purchase'') OR public.sbp_has_permission(shop_id,''stock.ai'')'),
      ('pharmacy_purchases','insert',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('pharmacy_purchases','update',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('pharmacy_purchase_items','insert',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('pharmacy_purchase_items','update',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('pharmacy_ai_stock_imports','insert',
       'public.sbp_has_permission(shop_id,''stock.ai'') OR public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('pharmacy_ai_stock_imports','update',
       'public.sbp_has_permission(shop_id,''stock.ai'') OR public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('pharmacy_public_snapshots','insert',
       'public.sbp_has_permission(shop_id,''pharmacy.publish_stock'')'),
      ('pharmacy_public_snapshots','update',
       'public.sbp_has_permission(shop_id,''pharmacy.publish_stock'')'),
      ('pharmacy_publish_log','insert',
       'public.sbp_has_permission(shop_id,''pharmacy.publish_stock'')'),
      ('pharmacy_profiles','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('pharmacy_profiles','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('pharmacy_licences','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('pharmacy_licences','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('pharmacy_pharmacists','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('pharmacy_pharmacists','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      -- Purchases / suppliers (130)
      ('purchases','insert',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('purchases','update',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('purchase_items','insert',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('purchase_items','update',
       'public.sbp_has_permission(shop_id,''stock.purchase'')'),
      ('suppliers','insert',
       'public.sbp_has_permission(shop_id,''stock.purchase'') OR public.sbp_has_permission(shop_id,''stock.edit'')'),
      ('suppliers','update',
       'public.sbp_has_permission(shop_id,''stock.purchase'') OR public.sbp_has_permission(shop_id,''stock.edit'')'),
      -- Hotel / front desk / housekeeping
      ('sbp_bookings','insert',
       'public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('sbp_bookings','update',
       'public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('sbp_booking_extras','insert',
       'public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('sbp_booking_extras','update',
       'public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('sbp_folio_payments','insert',
       'public.sbp_has_permission(shop_id,''hotel.frontdesk'') OR public.sbp_has_permission(shop_id,''billing.khata_settle'')'),
      ('sbp_rooms','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_rooms','update',
       'public.sbp_has_permission(shop_id,''hotel.housekeeping'') OR public.sbp_has_permission(shop_id,''hotel.frontdesk'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_rooms','delete',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_room_types','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_room_types','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_folio_extras_catalog','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_folio_extras_catalog','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      -- Restaurant / kitchen KOT
      ('sbp_restaurant_orders','insert',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_restaurant_orders','update',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_running_orders','insert',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_running_orders','update',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_guest_orders','insert',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_guest_orders','update',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_table_reservations','insert',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('sbp_table_reservations','update',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''hotel.frontdesk'')'),
      ('sbp_restaurant_tables','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'') OR public.sbp_has_permission(shop_id,''restaurant.menu'')'),
      ('sbp_restaurant_tables','update',
       'public.sbp_has_permission(shop_id,''restaurant.tables'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_restaurant_tables','delete',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      -- Appointments / services
      ('sbp_appointments','insert',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_appointments','update',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''billing.create'')'),
      ('sbp_appointment_providers','insert',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_appointment_providers','update',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_provider_blocks','insert',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_provider_blocks','update',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_services','insert',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'') OR public.sbp_has_permission(shop_id,''restaurant.menu'')'),
      ('sbp_services','update',
       'public.sbp_has_permission(shop_id,''appointments.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'') OR public.sbp_has_permission(shop_id,''restaurant.menu'')'),
      -- Recurring (131) / enquiries (132)
      ('recurring_plans','insert',
       'public.sbp_has_permission(shop_id,''recurring.manage'')'),
      ('recurring_plans','update',
       'public.sbp_has_permission(shop_id,''recurring.manage'')'),
      ('recurring_plans','delete',
       'public.sbp_has_permission(shop_id,''recurring.manage'')'),
      ('recurring_payments','insert',
       'public.sbp_has_permission(shop_id,''recurring.manage'') OR public.sbp_has_permission(shop_id,''billing.khata_settle'')'),
      ('recurring_payments','update',
       'public.sbp_has_permission(shop_id,''recurring.manage'')'),
      ('recurring_payments','delete',
       'public.sbp_has_permission(shop_id,''recurring.manage'')'),
      ('website_enquiries','insert',
       'public.sbp_has_permission(shop_id,''enquiries.manage'')'),
      ('website_enquiries','update',
       'public.sbp_has_permission(shop_id,''enquiries.manage'')'),
      ('website_enquiries','delete',
       'public.sbp_has_permission(shop_id,''enquiries.manage'')'),
      -- Website / marketing / loyalty / settings / plans
      ('sbp_shop_websites','insert',
       'public.sbp_has_permission(shop_id,''website.manage'')'),
      ('sbp_shop_websites','update',
       'public.sbp_has_permission(shop_id,''website.manage'')'),
      ('sbp_website_pages','insert',
       'public.sbp_has_permission(shop_id,''website.manage'')'),
      ('sbp_website_pages','update',
       'public.sbp_has_permission(shop_id,''website.manage'')'),
      ('websites','insert',
       'public.sbp_has_permission(shop_id,''website.manage'')'),
      ('websites','update',
       'public.sbp_has_permission(shop_id,''website.manage'')'),
      ('sbp_loyalty_config','insert',
       'public.sbp_has_permission(shop_id,''marketing.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_loyalty_config','update',
       'public.sbp_has_permission(shop_id,''marketing.manage'') OR public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_customer_loyalty','insert',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''marketing.manage'')'),
      ('sbp_customer_loyalty','update',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''marketing.manage'')'),
      ('sbp_loyalty_transactions','insert',
       'public.sbp_has_permission(shop_id,''billing.create'') OR public.sbp_has_permission(shop_id,''marketing.manage'')'),
      ('sbp_module_profiles','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_module_profiles','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_authorized_users','insert',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('sbp_authorized_users','update',
       'public.sbp_has_permission(shop_id,''settings.manage'')'),
      ('subscriptions','insert',
       'public.sbp_has_permission(shop_id,''plans.manage'')'),
      ('subscriptions','update',
       'public.sbp_has_permission(shop_id,''plans.manage'')'),
      ('subscriptions','delete',
       'public.sbp_has_permission(shop_id,''plans.manage'')')
    ) AS v(tbl, cmd, expr)
  LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN
      RAISE NOTICE '135: skip %.% - table not found', spec.tbl, spec.cmd;
      CONTINUE;
    END IF;
    -- shop_id column required, except shops (id) and bill_items
    -- (parent bill via sbp_bill_shop_id, needs bill_id).
    IF spec.tbl = 'shops' THEN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public'
                        AND table_name = 'shops'
                        AND column_name = 'id') THEN
        RAISE NOTICE '135: skip shops.% - no id column', spec.cmd;
        CONTINUE;
      END IF;
    ELSIF spec.tbl = 'bill_items' THEN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public'
                        AND table_name = 'bill_items'
                        AND column_name = 'bill_id') THEN
        RAISE NOTICE '135: skip bill_items.% - no bill_id column', spec.cmd;
        CONTINUE;
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public'
                         AND table_name = spec.tbl
                         AND column_name = 'shop_id') THEN
      RAISE NOTICE '135: skip %.% - no shop_id column', spec.tbl, spec.cmd;
      CONTINUE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                   WHERE n.nspname = 'public' AND c.relname = spec.tbl
                     AND c.relrowsecurity) THEN
      RAISE NOTICE '135: WARNING % has RLS disabled - r135 policies on it are inert until RLS is enabled with SELECT policies', spec.tbl;
    END IF;

    -- Table privileges: RLS gates rows, but a missing GRANT is also
    -- a 42501 "permission denied". Re-assert for authenticated.
    IF v_has_auth THEN
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated',
        spec.tbl);
    END IF;

    v_perm_name := 'r135_' || spec.tbl || '_perm_' || spec.cmd;
    v_cap_name  := 'r135_' || spec.tbl || '_cap_'  || spec.cmd;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   v_perm_name, spec.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   v_cap_name, spec.tbl);
    IF spec.cmd = 'insert' THEN
      EXECUTE format('CREATE POLICY %I ON public.%I '
        || 'FOR INSERT TO authenticated WITH CHECK (%s)',
        v_perm_name, spec.tbl, spec.expr);
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE '
        || 'FOR INSERT TO authenticated WITH CHECK (%s)',
        v_cap_name, spec.tbl, spec.expr);
    ELSIF spec.cmd = 'update' THEN
      EXECUTE format('CREATE POLICY %I ON public.%I '
        || 'FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
        v_perm_name, spec.tbl, spec.expr, spec.expr);
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE '
        || 'FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
        v_cap_name, spec.tbl, spec.expr, spec.expr);
    ELSIF spec.cmd = 'delete' THEN
      EXECUTE format('CREATE POLICY %I ON public.%I '
        || 'FOR DELETE TO authenticated USING (%s)',
        v_perm_name, spec.tbl, spec.expr);
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE '
        || 'FOR DELETE TO authenticated USING (%s)',
        v_cap_name, spec.tbl, spec.expr);
    END IF;
    RAISE NOTICE '135: % % permissive+restrictive permission policies applied',
      spec.tbl, spec.cmd;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
