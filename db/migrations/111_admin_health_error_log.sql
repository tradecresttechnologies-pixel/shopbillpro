-- 111_admin_health_error_log.sql — Real admin health numbers + client error log.
-- ADDITIVE ONLY. Run FIRST in Supabase SQL Editor, then deploy app code.
--
-- Why: admin-technical.html used to show invented numbers (uptime, sessions,
-- cache hit...). This migration makes every number on that page REAL:
--   * admin_health(p_token)      — one token-gated RPC returning live counts
--     from shops / shop_users / bills / subscriptions / support_tickets /
--     webhook_events / admin_audit_log / client_error_log, plus real
--     database facts (pg_database_size, pg_postmaster_start_time,
--     pg_stat_activity sessions, pg_stat_database cache-hit ratio).
--   * client_error_log           — browser JS errors reported by
--     lib/client-error-hook.js (window.onerror + unhandledrejection).
--   * log_client_error(...)      — the ONLY way in: SECURITY DEFINER,
--     truncates, de-dupes repeats for 1 hour, caps volume. The table has
--     RLS on with NO policies, so anon/authenticated cannot read or write
--     it directly.
--   * admin_client_errors(p_token, p_limit) — recent errors for the admin page.
-- Optional tables (webhook_events, admin_audit_log, support_tickets) are
-- read through to_regclass guards: if one is missing the field is NULL and
-- the page shows an honest dash, never a guessed number.
-- "Today" means Asia/Kolkata calendar day.
-- Rollback: DROP FUNCTION admin_health(text), admin_client_errors(text,int),
--             log_client_error(text,text,text,text,text,uuid,text);
--           DROP TABLE client_error_log;
BEGIN;

-- ──────────────────────────────────────────────
-- 1. Client error log table (no direct access)
-- ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS client_error_log (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level         text NOT NULL DEFAULT 'error' CHECK (level IN ('error','warning')),
  source        text NOT NULL DEFAULT 'window.onerror'
                CHECK (source IN ('window.onerror','unhandledrejection','manual')),
  message       text NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
  stack         text CHECK (stack IS NULL OR length(stack) <= 4000),
  page          text CHECK (page IS NULL OR length(page) <= 300),
  shop_id       uuid REFERENCES shops(id) ON DELETE SET NULL,
  user_agent    text CHECK (user_agent IS NULL OR length(user_agent) <= 300),
  occurrences   int NOT NULL DEFAULT 1 CHECK (occurrences >= 1),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_error_log_last_seen
  ON client_error_log(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_error_log_level_seen
  ON client_error_log(level, last_seen_at DESC);

ALTER TABLE client_error_log ENABLE ROW LEVEL SECURITY;
-- Deliberately NO policies: direct reads/writes are denied for
-- anon/authenticated. Inserts go through log_client_error(),
-- admin reads through admin_client_errors() / admin_health().
REVOKE ALL ON client_error_log FROM anon, authenticated;

-- ──────────────────────────────────────────────
-- 2. log_client_error — guarded public insert
-- ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION log_client_error(
  p_message text,
  p_stack text DEFAULT NULL,
  p_page text DEFAULT NULL,
  p_source text DEFAULT 'window.onerror',
  p_level text DEFAULT 'error',
  p_shop_id uuid DEFAULT NULL,
  p_user_agent text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_message text := left(trim(COALESCE(p_message,'')), 1000);
  v_page    text := left(NULLIF(trim(COALESCE(p_page,'')), ''), 300);
  v_shop    uuid;
  v_id      uuid;
BEGIN
  IF v_message = '' THEN RETURN false; END IF;
  -- Only accept a shop_id that really exists (bogus ids become NULL).
  IF p_shop_id IS NOT NULL THEN
    SELECT id INTO v_shop FROM shops WHERE id = p_shop_id;
  END IF;
  -- De-dupe: same message+page within 1 hour bumps the counter instead
  -- of flooding the table (one broken page can fire thousands of times).
  SELECT id INTO v_id FROM client_error_log
   WHERE message = v_message
     AND COALESCE(page,'') = COALESCE(v_page,'')
     AND last_seen_at > now() - interval '1 hour'
   ORDER BY last_seen_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN
    UPDATE client_error_log
       SET occurrences = occurrences + 1, last_seen_at = now()
     WHERE id = v_id;
    RETURN true;
  END IF;
  -- Volume cap for NEW distinct errors: protects the table from abuse.
  IF (SELECT COUNT(*) FROM client_error_log
       WHERE created_at > now() - interval '1 hour') >= 500 THEN
    RETURN false;
  END IF;
  INSERT INTO client_error_log(level, source, message, stack, page, shop_id, user_agent)
  VALUES (
    CASE WHEN p_level = 'warning' THEN 'warning' ELSE 'error' END,
    CASE WHEN p_source IN ('window.onerror','unhandledrejection','manual')
         THEN p_source ELSE 'manual' END,
    v_message,
    left(NULLIF(p_stack,''), 4000),
    v_page,
    v_shop,
    left(NULLIF(p_user_agent,''), 300)
  );
  RETURN true;
END $$;

-- ──────────────────────────────────────────────
-- 3. admin_health — every number real, NULL when unavailable
-- ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_health(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today_start timestamptz :=
    date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  v_month_start timestamptz :=
    date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  r jsonb;
  v_users bigint;
  v_users_source text;
  v_support jsonb := NULL;
  v_webhook jsonb := NULL;
  v_audit jsonb := NULL;
  v_cache_hit numeric;
  v_stats_reset timestamptz;
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;

  -- Registered users: auth.users when present, else distinct owners+staff.
  BEGIN
    EXECUTE 'SELECT COUNT(*) FROM auth.users' INTO v_users;
    v_users_source := 'auth.users';
  EXCEPTION WHEN OTHERS THEN
    SELECT COUNT(*) INTO v_users FROM (
      SELECT owner_id AS uid FROM shops WHERE owner_id IS NOT NULL
      UNION
      SELECT user_id FROM shop_users WHERE user_id IS NOT NULL
    ) u;
    v_users_source := 'shop owners + staff';
  END;

  IF to_regclass('public.support_tickets') IS NOT NULL THEN
    EXECUTE $q$
      SELECT jsonb_build_object(
        'unread',       COALESCE(SUM(admin_unread) FILTER (WHERE status <> 'closed'),0),
        'open_tickets', COUNT(*) FILTER (WHERE status = 'open'),
        'pending_tickets', COUNT(*) FILTER (WHERE status = 'pending'),
        'tickets_today', COUNT(*) FILTER (WHERE created_at >= $1)
      ) FROM support_tickets
    $q$ INTO v_support USING v_today_start;
  END IF;

  IF to_regclass('public.webhook_events') IS NOT NULL THEN
    EXECUTE $q$
      SELECT jsonb_build_object(
        'total_24h',   COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours'),
        'errors_24h',  COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours'
                                         AND (process_error IS NOT NULL OR signature_ok = false)),
        'unprocessed', COUNT(*) FILTER (WHERE processed = false),
        'last_event_at', MAX(created_at)
      ) FROM webhook_events
    $q$ INTO v_webhook;
  END IF;

  IF to_regclass('public.admin_audit_log') IS NOT NULL THEN
    EXECUTE $q$
      SELECT jsonb_build_object(
        'actions_24h', COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours'),
        'last_action_at', MAX(created_at)
      ) FROM admin_audit_log
    $q$ INTO v_audit;
  END IF;

  SELECT CASE WHEN (blks_hit + blks_read) > 0
              THEN ROUND(100.0 * blks_hit / (blks_hit + blks_read), 2) END,
         stats_reset
    INTO v_cache_hit, v_stats_reset
    FROM pg_stat_database WHERE datname = current_database();

  SELECT jsonb_build_object(
    'server_time', now(),
    'timezone', 'Asia/Kolkata',
    -- Database facts (real, from PostgreSQL itself)
    'db_size_bytes', pg_database_size(current_database()),
    'db_size_pretty', pg_size_pretty(pg_database_size(current_database())),
    'db_started_at', pg_postmaster_start_time(),
    'db_sessions_active', (SELECT COUNT(*) FROM pg_stat_activity
                            WHERE datname = current_database() AND state = 'active'),
    'db_sessions_total', (SELECT COUNT(*) FROM pg_stat_activity
                           WHERE datname = current_database()),
    'db_cache_hit_pct', v_cache_hit,
    'db_stats_reset_at', v_stats_reset,
    -- Shops / users
    'shops_total', (SELECT COUNT(*) FROM shops),
    'shops_today', (SELECT COUNT(*) FROM shops WHERE created_at >= v_today_start),
    'shops_week', (SELECT COUNT(*) FROM shops WHERE created_at > now() - interval '7 days'),
    'shops_pro', (SELECT COUNT(*) FROM shops WHERE plan = 'pro'),
    'shops_business', (SELECT COUNT(*) FROM shops WHERE plan IN ('business','enterprise')),
    'active_paid', (SELECT COUNT(*) FROM shops
                     WHERE plan IN ('pro','business','enterprise')
                       AND (plan_expires_at IS NULL OR plan_expires_at > now())),
    'users_total', v_users,
    'users_source', v_users_source,
    'staff_active', (SELECT COUNT(*) FROM shop_users WHERE is_active = true),
    -- Bills
    'bills_total', (SELECT COUNT(*) FROM bills WHERE status <> 'Voided'),
    'bills_today', (SELECT COUNT(*) FROM bills
                     WHERE status <> 'Voided' AND created_at >= v_today_start),
    'bills_today_amount', (SELECT COALESCE(SUM(grand_total),0) FROM bills
                            WHERE status <> 'Voided' AND created_at >= v_today_start),
    'bills_7d', (SELECT COUNT(*) FROM bills
                  WHERE status <> 'Voided' AND created_at > now() - interval '7 days'),
    -- Subscriptions / revenue
    'subs_active', (SELECT COUNT(*) FROM subscriptions
                     WHERE status = 'active'
                       AND (expires_at IS NULL OR expires_at > now())),
    'subs_pending', (SELECT COUNT(*) FROM subscriptions
                      WHERE status = 'pending_verification'),
    'revenue_today', (SELECT COALESCE(SUM(amount),0) FROM subscriptions
                       WHERE status = 'active' AND created_at >= v_today_start),
    'revenue_week', (SELECT COALESCE(SUM(amount),0) FROM subscriptions
                      WHERE status = 'active' AND created_at > now() - interval '7 days'),
    'revenue_month', (SELECT COALESCE(SUM(amount),0) FROM subscriptions
                       WHERE status = 'active' AND created_at >= v_month_start),
    'mrr', (SELECT COALESCE(SUM(CASE WHEN billing_cycle = 'yearly'
                                     THEN amount / 12.0 ELSE amount END),0)
              FROM subscriptions
             WHERE status = 'active'
               AND (expires_at IS NULL OR expires_at > now())),
    -- Support / webhooks / audit (NULL object when table missing)
    'support', v_support,
    'webhook', v_webhook,
    'audit', v_audit,
    -- Client errors reported by lib/client-error-hook.js
    'client_errors_24h', (SELECT COALESCE(SUM(occurrences),0) FROM client_error_log
                           WHERE level = 'error'
                             AND last_seen_at > now() - interval '24 hours'),
    'client_warnings_24h', (SELECT COALESCE(SUM(occurrences),0) FROM client_error_log
                             WHERE level = 'warning'
                               AND last_seen_at > now() - interval '24 hours'),
    'client_errors_7d', (SELECT COALESCE(SUM(occurrences),0) FROM client_error_log
                          WHERE level = 'error'
                            AND last_seen_at > now() - interval '7 days'),
    'last_client_error_at', (SELECT MAX(last_seen_at) FROM client_error_log
                              WHERE level = 'error')
  ) INTO r;
  RETURN r;
END $$;

-- ──────────────────────────────────────────────
-- 4. admin_client_errors — recent list for the admin page
-- ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_client_errors(p_token text, p_limit int DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(e) ORDER BY e.last_seen_at DESC) FROM (
      SELECT id, level, source, message, page, shop_id, occurrences,
             first_seen_at, last_seen_at
        FROM client_error_log
       ORDER BY last_seen_at DESC
       LIMIT GREATEST(1, LEAST(COALESCE(p_limit,20), 100))
    ) e), '[]'::jsonb);
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    GRANT EXECUTE ON FUNCTION
      log_client_error(text,text,text,text,text,uuid,text),
      admin_health(text),
      admin_client_errors(text,int)
    TO anon, authenticated;
  END IF;
END $$;
COMMIT;
