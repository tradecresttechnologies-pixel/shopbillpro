-- 126: sbp_ensure_shop must never create a shop for invite-created
-- staff accounts (2027-01-02 P0).
-- Live bug: a fresh cashier login auto-created a dummy "General
-- Retail" shop of its own because the login ensure-shop path ran
-- before staff resolution. Client fix ships in the same patch; this
-- is the server-side guard so no client path can repeat it.
--
-- IMPORTANT: the current sbp_ensure_shop definition is NOT in this
-- repo (it exists only in the live DB; settings.html calls it
-- "migration 070" but that file is a different migration). So this
-- migration does NOT reimplement it. It defensively wraps it:
--   1. If public.sbp_ensure_shop(text,text,text,text) exists and the
--      wrapper has not been applied yet, rename the live function to
--      sbp_ensure_shop_impl_126 (behaviour preserved byte-for-byte).
--   2. Create a same-signature wrapper: invite-created staff
--      (auth metadata is_staff=true) get
--      {ok:false, code:'staff_account'}; everyone else delegates to
--      the renamed original with the same arguments.
-- Idempotent: re-running detects the impl and only refreshes the
-- wrapper. If the expected signature is not found, it raises a
-- NOTICE and changes nothing (client guard still protects login;
-- report the NOTICE so the real signature can be wrapped).
-- Rollback: 126_ensure_shop_staff_guard_rollback.sql

DO $$
BEGIN
  IF to_regprocedure('public.sbp_ensure_shop_impl_126(text,text,text,text)') IS NOT NULL THEN
    RAISE NOTICE '126: wrapper already applied, refreshing wrapper only';
  ELSIF to_regprocedure('public.sbp_ensure_shop(text,text,text,text)') IS NOT NULL THEN
    ALTER FUNCTION public.sbp_ensure_shop(text, text, text, text)
      RENAME TO sbp_ensure_shop_impl_126;
    RAISE NOTICE '126: live sbp_ensure_shop renamed to sbp_ensure_shop_impl_126';
  ELSE
    RAISE NOTICE '126: public.sbp_ensure_shop(text,text,text,text) NOT FOUND - nothing wrapped, check the real signature';
    RETURN;
  END IF;
END $$;

-- Wrapper is created only when the impl exists to delegate to.
DO $$
BEGIN
  IF to_regprocedure('public.sbp_ensure_shop_impl_126(text,text,text,text)') IS NULL THEN
    RAISE NOTICE '126: impl missing, wrapper not created';
    RETURN;
  END IF;
  EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.sbp_ensure_shop(
      p_shop_name text, p_owner_name text, p_phone text, p_shop_type text)
    RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
    AS $body$
    DECLARE
      v_is_staff boolean := false;
    BEGIN
      IF auth.uid() IS NOT NULL THEN
        SELECT coalesce(raw_user_meta_data->>'is_staff', '') = 'true'
          INTO v_is_staff
          FROM auth.users WHERE id = auth.uid();
      END IF;
      IF coalesce(v_is_staff, false) THEN
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'staff_account',
          'error', 'Staff accounts cannot create a shop. Please contact the shop owner.');
      END IF;
      RETURN public.sbp_ensure_shop_impl_126(
        p_shop_name, p_owner_name, p_phone, p_shop_type);
    END;
    $body$
  $fn$;
  EXECUTE 'REVOKE ALL ON FUNCTION public.sbp_ensure_shop(text,text,text,text) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.sbp_ensure_shop(text,text,text,text) TO authenticated';
  -- The renamed original must not stay directly callable by clients,
  -- or the guard could be bypassed by calling the impl name.
  EXECUTE 'REVOKE ALL ON FUNCTION public.sbp_ensure_shop_impl_126(text,text,text,text) FROM PUBLIC, anon, authenticated';
END $$;

NOTIFY pgrst, 'reload schema';
