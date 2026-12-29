-- 112_admin_phase_cd.sql — Admin Phase C (power) + D (scale), ADDITIVE ONLY.
-- Run FIRST in Supabase SQL Editor, then deploy app code.
-- Does NOT retire the master token and does NOT touch core-table RLS
-- (that remains migration 107, reviewed separately, one table at a time).
-- Per-person admin is DUAL-RUN: every new RPC accepts EITHER the master
-- token OR a Supabase-Auth user present in admin_users (sbp_is_admin()).
-- Rollback: drop the functions/tables named at the bottom of README-DEPLOY-ADMIN-CD.md.
BEGIN;

-- ── Per-person admin (107 section 1 only, no core RLS) ──────────────
DO $$ BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS public.admin_users (
      user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      email text, role text NOT NULL DEFAULT 'admin',
      created_at timestamptz NOT NULL DEFAULT now());
  ELSE
    CREATE TABLE IF NOT EXISTS public.admin_users (
      user_id uuid PRIMARY KEY, email text,
      role text NOT NULL DEFAULT 'admin',
      created_at timestamptz NOT NULL DEFAULT now());
  END IF;
END $$;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'admin';
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS totp_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='admin_users_role_chk') THEN
    ALTER TABLE public.admin_users ADD CONSTRAINT admin_users_role_chk
      CHECK (role IN ('admin','support','viewer'));
  END IF;
END $$;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_users FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.sbp_is_admin() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.admin_users
                  WHERE user_id=auth.uid() AND is_active=true);
END $$;

-- Dual-run gate + actor label for audit. Master token still works.
CREATE OR REPLACE FUNCTION public.admin_actor_ok(p_token text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  RETURN public.sbp_is_admin()
      OR (p_token IS NOT NULL AND p_token<>'' AND admin_verify_token(p_token));
END $$;
CREATE OR REPLACE FUNCTION public.admin_actor_label(p_token text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT COALESCE(email, user_id::text)||' ('||role||')' INTO v
      FROM public.admin_users WHERE user_id=auth.uid() AND is_active=true;
    IF v IS NOT NULL THEN RETURN v; END IF;
  END IF;
  IF p_token IS NOT NULL AND p_token<>'' AND admin_verify_token(p_token) THEN
    RETURN 'master-token';
  END IF;
  RETURN NULL;
END $$;

-- Light rate limit for the new RPCs (Phase D): 300 calls/min/actor.
CREATE TABLE IF NOT EXISTS public.admin_rpc_hits (
  actor_key text NOT NULL, minute_bucket timestamptz NOT NULL,
  hits int NOT NULL DEFAULT 0, PRIMARY KEY (actor_key, minute_bucket));
ALTER TABLE public.admin_rpc_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_rpc_hits FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.admin_rate_ok(p_token text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_key text := COALESCE(auth.uid()::text, md5(COALESCE(p_token,'')));
        v_hits int;
BEGIN
  INSERT INTO public.admin_rpc_hits(actor_key, minute_bucket, hits)
  VALUES (v_key, date_trunc('minute', now()), 1)
  ON CONFLICT (actor_key, minute_bucket)
  DO UPDATE SET hits = public.admin_rpc_hits.hits + 1
  RETURNING hits INTO v_hits;
  DELETE FROM public.admin_rpc_hits WHERE minute_bucket < now() - interval '1 day';
  RETURN v_hits <= 300;
END $$;
CREATE OR REPLACE FUNCTION public.admin_cd_gate(p_token text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_actor_label(p_token);
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF NOT public.admin_rate_ok(p_token) THEN RAISE EXCEPTION 'rate_limited'; END IF;
  RETURN v_actor;
END $$;

-- ── Support-action audit (append-only via RPC) ──────────────────────
CREATE TABLE IF NOT EXISTS public.admin_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL, action text NOT NULL,
  shop_id uuid, target text, reason text,
  status text NOT NULL DEFAULT 'done'
    CHECK (status IN ('done','requested','failed')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_admin_action_log_created ON public.admin_action_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_action_log_shop ON public.admin_action_log(shop_id, created_at DESC);
ALTER TABLE public.admin_action_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_action_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_log_action(
  p_token text, p_action text, p_shop uuid DEFAULT NULL,
  p_target text DEFAULT NULL, p_reason text DEFAULT NULL,
  p_status text DEFAULT 'done', p_detail jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token); v_id uuid;
BEGIN
  INSERT INTO public.admin_action_log(actor,action,shop_id,target,reason,status,detail)
  VALUES (v_actor, left(p_action,120), p_shop, left(p_target,300),
          left(p_reason,1000),
          CASE WHEN p_status IN ('done','requested','failed') THEN p_status ELSE 'done' END,
          COALESCE(p_detail,'{}'::jsonb))
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok',true,'id',v_id,'actor',v_actor);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_actions(
  p_token text, p_limit int DEFAULT 25, p_offset int DEFAULT 0, p_shop uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN jsonb_build_object(
    'total',(SELECT COUNT(*) FROM public.admin_action_log
              WHERE p_shop IS NULL OR shop_id=p_shop),
    'rows',COALESCE((SELECT jsonb_agg(row_to_json(a) ORDER BY a.created_at DESC) FROM (
      SELECT * FROM public.admin_action_log
       WHERE p_shop IS NULL OR shop_id=p_shop
       ORDER BY created_at DESC
       LIMIT GREATEST(1,LEAST(COALESCE(p_limit,25),100))
       OFFSET GREATEST(0,COALESCE(p_offset,0))) a),'[]'::jsonb));
END $$;

-- ── Feature flags with rollout % (server truth) ─────────────────────
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_.-]{2,80}$'),
  description text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT false,
  rollout_pct int NOT NULL DEFAULT 0 CHECK (rollout_pct BETWEEN 0 AND 100),
  target_plan text NOT NULL DEFAULT 'all'
    CHECK (target_plan IN ('all','free','pro','business')),
  updated_by text, updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_flags FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_flags(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN COALESCE((SELECT jsonb_agg(row_to_json(f) ORDER BY f.key)
                     FROM public.feature_flags f),'[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.admin_set_flag(
  p_token text, p_key text, p_description text, p_enabled boolean,
  p_rollout int, p_target_plan text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token);
BEGIN
  INSERT INTO public.feature_flags(key,description,enabled,rollout_pct,target_plan,updated_by,updated_at)
  VALUES (lower(trim(p_key)), left(COALESCE(p_description,''),500), COALESCE(p_enabled,false),
          GREATEST(0,LEAST(COALESCE(p_rollout,0),100)),
          CASE WHEN p_target_plan IN ('all','free','pro','business') THEN p_target_plan ELSE 'all' END,
          v_actor, now())
  ON CONFLICT (key) DO UPDATE SET
    description=EXCLUDED.description, enabled=EXCLUDED.enabled,
    rollout_pct=EXCLUDED.rollout_pct, target_plan=EXCLUDED.target_plan,
    updated_by=v_actor, updated_at=now();
  INSERT INTO public.admin_action_log(actor,action,target,detail)
  VALUES (v_actor,'feature_flag.set',lower(trim(p_key)),
          jsonb_build_object('enabled',p_enabled,'rollout_pct',p_rollout,'target_plan',p_target_plan));
  RETURN jsonb_build_object('ok',true);
END $$;
-- Deterministic per-shop bucket: same shop always in/out for a given %.
CREATE OR REPLACE FUNCTION public.get_feature_flag(p_key text, p_shop uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE f public.feature_flags%ROWTYPE; v_plan text; v_bucket int;
BEGIN
  SELECT * INTO f FROM public.feature_flags WHERE key=lower(trim(p_key));
  IF NOT FOUND OR NOT f.enabled THEN RETURN false; END IF;
  IF f.target_plan <> 'all' THEN
    IF p_shop IS NULL THEN RETURN false; END IF;
    SELECT CASE WHEN plan='enterprise' THEN 'business' ELSE COALESCE(plan,'free') END
      INTO v_plan FROM shops WHERE id=p_shop;
    IF v_plan IS DISTINCT FROM f.target_plan THEN RETURN false; END IF;
  END IF;
  IF f.rollout_pct >= 100 THEN RETURN true; END IF;
  IF f.rollout_pct <= 0 OR p_shop IS NULL THEN RETURN false; END IF;
  v_bucket := (('x'||substr(md5(f.key||':'||p_shop::text),1,8))::bit(32)::int & 2147483647) % 100;
  RETURN v_bucket < f.rollout_pct;
END $$;

-- ── Refunds / dunning (record + workflow; gateway NOT executed here) ─
CREATE TABLE IF NOT EXISTS public.admin_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid, subscription_id uuid,
  amount numeric NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','approved','processed','rejected')),
  gateway_ref text, created_by text, decided_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_admin_refunds_status ON public.admin_refunds(status, created_at DESC);
ALTER TABLE public.admin_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_refunds FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_billing_overview(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN jsonb_build_object(
    'pending_verification',(SELECT COUNT(*) FROM subscriptions WHERE status='pending_verification'),
    'pending_amount',(SELECT COALESCE(SUM(amount),0) FROM subscriptions WHERE status='pending_verification'),
    'pending_oldest_at',(SELECT MIN(created_at) FROM subscriptions WHERE status='pending_verification'),
    'expiring_7d',(SELECT COUNT(*) FROM subscriptions WHERE status='active'
                     AND expires_at BETWEEN now() AND now()+interval '7 days'),
    'expired_active',(SELECT COUNT(*) FROM subscriptions WHERE status='active' AND expires_at < now()),
    'refunded_count',(SELECT COUNT(*) FROM subscriptions WHERE status='refunded'),
    'refunds',COALESCE((SELECT jsonb_agg(row_to_json(r) ORDER BY r.created_at DESC) FROM (
        SELECT * FROM public.admin_refunds ORDER BY created_at DESC LIMIT 50) r),'[]'::jsonb),
    'dunning',COALESCE((SELECT jsonb_agg(row_to_json(d) ORDER BY d.created_at) FROM (
        SELECT s.id, s.shop_id, s.plan, s.amount, s.status, s.created_at, s.expires_at,
               sh.name AS shop_name
          FROM subscriptions s LEFT JOIN shops sh ON sh.id=s.shop_id
         WHERE s.status='pending_verification'
            OR (s.status='active' AND s.expires_at < now()+interval '7 days')
         ORDER BY s.created_at LIMIT 50) d),'[]'::jsonb));
END $$;
CREATE OR REPLACE FUNCTION public.admin_create_refund(
  p_token text, p_shop uuid, p_subscription uuid, p_amount numeric, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token); v_id uuid;
BEGIN
  IF COALESCE(p_amount,0) <= 0 OR COALESCE(trim(p_reason),'')='' THEN
    RAISE EXCEPTION 'amount_and_reason_required'; END IF;
  INSERT INTO public.admin_refunds(shop_id,subscription_id,amount,reason,created_by)
  VALUES (p_shop,p_subscription,p_amount,left(p_reason,1000),v_actor) RETURNING id INTO v_id;
  INSERT INTO public.admin_action_log(actor,action,shop_id,target,reason,detail)
  VALUES (v_actor,'refund.requested',p_shop,v_id::text,left(p_reason,1000),
          jsonb_build_object('amount',p_amount,'subscription_id',p_subscription));
  RETURN jsonb_build_object('ok',true,'id',v_id,
    'note','Recorded only. Money moves in the payment gateway, then mark processed with gateway ref.');
END $$;
CREATE OR REPLACE FUNCTION public.admin_set_refund_status(
  p_token text, p_id uuid, p_status text, p_gateway_ref text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token); v_shop uuid;
BEGIN
  IF p_status NOT IN ('approved','processed','rejected') THEN
    RAISE EXCEPTION 'bad_status'; END IF;
  IF p_status='processed' AND COALESCE(trim(p_gateway_ref),'')='' THEN
    RAISE EXCEPTION 'gateway_ref_required_to_mark_processed'; END IF;
  UPDATE public.admin_refunds SET status=p_status, decided_by=v_actor,
         gateway_ref=COALESCE(NULLIF(trim(p_gateway_ref),''),gateway_ref), updated_at=now()
   WHERE id=p_id RETURNING shop_id INTO v_shop;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund_not_found'; END IF;
  INSERT INTO public.admin_action_log(actor,action,shop_id,target,detail)
  VALUES (v_actor,'refund.'||p_status,v_shop,p_id::text,
          jsonb_build_object('gateway_ref',p_gateway_ref));
  RETURN jsonb_build_object('ok',true);
END $$;

-- ── Shop 360 ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_shop_360(p_token text, p_shop uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_shop jsonb; v_support jsonb := NULL;
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  SELECT to_jsonb(s) INTO v_shop FROM shops s WHERE s.id=p_shop;
  IF v_shop IS NULL THEN RAISE EXCEPTION 'shop_not_found'; END IF;
  IF to_regclass('public.support_tickets') IS NOT NULL THEN
    EXECUTE $q$SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.created_at DESC),'[]'::jsonb)
      FROM (SELECT id,subject,status,priority,admin_unread,created_at,last_message_at
              FROM support_tickets WHERE shop_id=$1
              ORDER BY created_at DESC LIMIT 10) t$q$
      INTO v_support USING p_shop;
  END IF;
  RETURN jsonb_build_object(
    'shop', v_shop,
    'staff_active',(SELECT COUNT(*) FROM shop_users WHERE shop_id=p_shop AND is_active=true),
    'bills_total',(SELECT COUNT(*) FROM bills WHERE shop_id=p_shop AND status<>'Voided'),
    'bills_30d',(SELECT COUNT(*) FROM bills WHERE shop_id=p_shop AND status<>'Voided'
                   AND created_at > now()-interval '30 days'),
    'revenue_total',(SELECT COALESCE(SUM(grand_total),0) FROM bills
                      WHERE shop_id=p_shop AND status<>'Voided'),
    'last_bill_at',(SELECT MAX(created_at) FROM bills WHERE shop_id=p_shop),
    'subscriptions',COALESCE((SELECT jsonb_agg(row_to_json(x) ORDER BY x.created_at DESC) FROM (
        SELECT id,plan,amount,billing_cycle,status,created_at,expires_at,payment_ref
          FROM subscriptions WHERE shop_id=p_shop ORDER BY created_at DESC LIMIT 10) x),'[]'::jsonb),
    'support',v_support,
    'actions',COALESCE((SELECT jsonb_agg(row_to_json(a) ORDER BY a.created_at DESC) FROM (
        SELECT actor,action,reason,status,created_at FROM public.admin_action_log
         WHERE shop_id=p_shop ORDER BY created_at DESC LIMIT 20) a),'[]'::jsonb),
    'refunds',COALESCE((SELECT jsonb_agg(row_to_json(r) ORDER BY r.created_at DESC) FROM (
        SELECT id,amount,reason,status,gateway_ref,created_at FROM public.admin_refunds
         WHERE shop_id=p_shop ORDER BY created_at DESC LIMIT 10) r),'[]'::jsonb));
END $$;

-- ── Server pagination (Phase D) ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_list_shops_page(
  p_token text, p_search text DEFAULT '', p_plan text DEFAULT 'all',
  p_limit int DEFAULT 25, p_offset int DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN jsonb_build_object(
    'total',(SELECT COUNT(*) FROM shops s
              WHERE (p_plan='all' OR s.plan=p_plan
                     OR (p_plan='business' AND s.plan='enterprise'))
                AND (COALESCE(trim(p_search),'')='' OR s.name ILIKE '%'||trim(p_search)||'%')),
    'rows',COALESCE((SELECT jsonb_agg(row_to_json(r) ORDER BY r.created_at DESC) FROM (
      SELECT s.id,s.name,s.plan,s.plan_expires_at,s.created_at,
             (SELECT COUNT(*) FROM bills b WHERE b.shop_id=s.id AND b.status<>'Voided') AS bill_count,
             (SELECT MAX(b.created_at) FROM bills b WHERE b.shop_id=s.id) AS last_activity
        FROM shops s
       WHERE (p_plan='all' OR s.plan=p_plan OR (p_plan='business' AND s.plan='enterprise'))
         AND (COALESCE(trim(p_search),'')='' OR s.name ILIKE '%'||trim(p_search)||'%')
       ORDER BY s.created_at DESC
       LIMIT GREATEST(1,LEAST(COALESCE(p_limit,25),100))
       OFFSET GREATEST(0,COALESCE(p_offset,0))) r),'[]'::jsonb));
END $$;

-- ── Metrics history + cache (real sparkline source) ──────────────────
CREATE TABLE IF NOT EXISTS public.admin_metrics_daily (
  day date PRIMARY KEY, shops_total int NOT NULL DEFAULT 0,
  shops_new int NOT NULL DEFAULT 0, bills_count int NOT NULL DEFAULT 0,
  bills_amount numeric NOT NULL DEFAULT 0, revenue numeric NOT NULL DEFAULT 0,
  active_paid int, support_open int, source text NOT NULL DEFAULT 'backfill',
  captured_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.admin_metrics_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_metrics_daily FROM anon, authenticated;
-- Backfill 60 days from real created_at history (Asia/Kolkata days).
INSERT INTO public.admin_metrics_daily(day,shops_total,shops_new,bills_count,bills_amount,revenue,source)
SELECT d::date,
  (SELECT COUNT(*) FROM shops WHERE created_at < (d+interval '1 day')),
  (SELECT COUNT(*) FROM shops WHERE created_at >= d AND created_at < d+interval '1 day'),
  (SELECT COUNT(*) FROM bills WHERE status<>'Voided' AND created_at >= d AND created_at < d+interval '1 day'),
  (SELECT COALESCE(SUM(grand_total),0) FROM bills WHERE status<>'Voided' AND created_at >= d AND created_at < d+interval '1 day'),
  (SELECT COALESCE(SUM(amount),0) FROM subscriptions WHERE status='active' AND created_at >= d AND created_at < d+interval '1 day'),
  'backfill'
FROM generate_series(
  date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - interval '59 days',
  date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata',
  interval '1 day') d
ON CONFLICT (day) DO NOTHING;

CREATE OR REPLACE FUNCTION public.admin_snapshot_metrics(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
        v_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')
                               AT TIME ZONE 'Asia/Kolkata';
        v_support int := NULL;
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  IF to_regclass('public.support_tickets') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM support_tickets WHERE status<>''closed''' INTO v_support;
  END IF;
  INSERT INTO public.admin_metrics_daily AS m
    (day,shops_total,shops_new,bills_count,bills_amount,revenue,active_paid,support_open,source,captured_at)
  VALUES (v_day,
    (SELECT COUNT(*) FROM shops),
    (SELECT COUNT(*) FROM shops WHERE created_at>=v_start),
    (SELECT COUNT(*) FROM bills WHERE status<>'Voided' AND created_at>=v_start),
    (SELECT COALESCE(SUM(grand_total),0) FROM bills WHERE status<>'Voided' AND created_at>=v_start),
    (SELECT COALESCE(SUM(amount),0) FROM subscriptions WHERE status='active' AND created_at>=v_start),
    (SELECT COUNT(*) FROM shops WHERE plan IN ('pro','business','enterprise')
       AND (plan_expires_at IS NULL OR plan_expires_at>now())),
    v_support,'snapshot',now())
  ON CONFLICT (day) DO UPDATE SET
    shops_total=EXCLUDED.shops_total, shops_new=EXCLUDED.shops_new,
    bills_count=EXCLUDED.bills_count, bills_amount=EXCLUDED.bills_amount,
    revenue=EXCLUDED.revenue, active_paid=EXCLUDED.active_paid,
    support_open=EXCLUDED.support_open, source='snapshot', captured_at=now();
  RETURN jsonb_build_object('ok',true,'day',v_day);
END $$;
CREATE OR REPLACE FUNCTION public.admin_metrics_history(p_token text, p_days int DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN COALESCE((SELECT jsonb_agg(row_to_json(m) ORDER BY m.day) FROM (
    SELECT * FROM public.admin_metrics_daily
     WHERE day > (now() AT TIME ZONE 'Asia/Kolkata')::date
                 - GREATEST(1,LEAST(COALESCE(p_days,30),90))
     ORDER BY day) m),'[]'::jsonb);
END $$;

CREATE TABLE IF NOT EXISTS public.admin_metrics_cache (
  id int PRIMARY KEY CHECK (id=1), payload jsonb NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.admin_metrics_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_metrics_cache FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.admin_metrics_cached(p_token text, p_ttl_seconds int DEFAULT 60)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_row public.admin_metrics_cache%ROWTYPE; v_fresh jsonb;
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  SELECT * INTO v_row FROM public.admin_metrics_cache WHERE id=1;
  IF FOUND AND v_row.captured_at > now() - make_interval(secs=>GREATEST(5,LEAST(COALESCE(p_ttl_seconds,60),600))) THEN
    RETURN jsonb_build_object('cached',true,'captured_at',v_row.captured_at,'metrics',v_row.payload);
  END IF;
  BEGIN
    v_fresh := admin_metrics(p_token);
  EXCEPTION WHEN OTHERS THEN
    IF FOUND THEN
      RETURN jsonb_build_object('cached',true,'stale',true,
        'captured_at',v_row.captured_at,'metrics',v_row.payload);
    END IF;
    RAISE;
  END;
  INSERT INTO public.admin_metrics_cache(id,payload,captured_at) VALUES (1,v_fresh,now())
  ON CONFLICT (id) DO UPDATE SET payload=EXCLUDED.payload, captured_at=now();
  RETURN jsonb_build_object('cached',false,'captured_at',now(),'metrics',v_fresh);
END $$;

-- ── Health alerts (derived, thresholds explicit) ─────────────────────
CREATE OR REPLACE FUNCTION public.admin_health_alerts(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_alerts jsonb := '[]'::jsonb; v_n bigint; v_amt numeric;
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  IF to_regclass('public.webhook_events') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM webhook_events WHERE created_at>now()-interval ''24 hours''
               AND (process_error IS NOT NULL OR signature_ok=false)' INTO v_n;
    IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
      'severity',CASE WHEN v_n>=10 THEN 'critical' ELSE 'warning' END,
      'code','webhook_errors_24h','count',v_n,
      'message','Webhook errors in last 24h','href','admin-technical.html'); END IF;
    EXECUTE 'SELECT COUNT(*) FROM webhook_events WHERE processed=false' INTO v_n;
    IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
      'severity','warning','code','webhook_unprocessed','count',v_n,
      'message','Unprocessed webhook events','href','admin-technical.html'); END IF;
  END IF;
  IF to_regclass('public.client_error_log') IS NOT NULL THEN
    EXECUTE 'SELECT COALESCE(SUM(occurrences),0) FROM client_error_log
              WHERE level=''error'' AND last_seen_at>now()-interval ''24 hours''' INTO v_n;
    IF v_n>=20 THEN v_alerts := v_alerts || jsonb_build_object(
      'severity','warning','code','client_errors_24h','count',v_n,
      'message','Browser errors in last 24h (alert at 20+)','href','admin-technical.html'); END IF;
  END IF;
  IF to_regclass('public.support_tickets') IS NOT NULL THEN
    EXECUTE 'SELECT COALESCE(SUM(admin_unread),0) FROM support_tickets WHERE status<>''closed''' INTO v_n;
    IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
      'severity','warning','code','support_unread','count',v_n,
      'message','Unread support messages','href','admin-support.html'); END IF;
    EXECUTE 'SELECT COUNT(*) FROM support_tickets WHERE status=''open''
               AND created_at<now()-interval ''48 hours''' INTO v_n;
    IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
      'severity','critical','code','support_stale_open','count',v_n,
      'message','Support tickets open over 48 hours','href','admin-support.html'); END IF;
  END IF;
  SELECT COUNT(*), COALESCE(SUM(amount),0) INTO v_n, v_amt
    FROM subscriptions WHERE status='pending_verification'
     AND created_at < now()-interval '24 hours';
  IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
    'severity','warning','code','subs_pending_old','count',v_n,'amount',v_amt,
    'message','Payments pending verification over 24 hours','href','admin-subscriptions.html'); END IF;
  SELECT COUNT(*) INTO v_n FROM subscriptions
   WHERE status='active' AND expires_at BETWEEN now() AND now()+interval '3 days';
  IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
    'severity','info','code','subs_expiring_3d','count',v_n,
    'message','Subscriptions expiring within 3 days','href','admin-operations.html#billing'); END IF;
  SELECT COUNT(*) INTO v_n FROM public.admin_refunds WHERE status='requested';
  IF v_n>0 THEN v_alerts := v_alerts || jsonb_build_object(
    'severity','warning','code','refunds_requested','count',v_n,
    'message','Refund requests waiting decision','href','admin-operations.html#billing'); END IF;
  RETURN jsonb_build_object('alerts',v_alerts,'checked_at',now(),
    'not_connected',jsonb_build_array('Supabase quota','edge function failures','website uptime'));
END $$;

-- ── Per-person admin management (master token or admin role) ─────────
CREATE OR REPLACE FUNCTION public.admin_list_admin_users(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN jsonb_build_object('actor',public.admin_actor_label(p_token),
    'master_token_still_active',true,
    'users',COALESCE((SELECT jsonb_agg(row_to_json(u) ORDER BY u.created_at) FROM (
      SELECT user_id,email,role,is_active,totp_enabled,last_login_at,created_at
        FROM public.admin_users ORDER BY created_at) u),'[]'::jsonb));
END $$;
CREATE OR REPLACE FUNCTION public.admin_upsert_admin_user(
  p_token text, p_user uuid, p_email text, p_role text, p_active boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token);
BEGIN
  -- Only master token or an 'admin' role person may manage admins.
  IF v_actor <> 'master-token' AND NOT EXISTS (
       SELECT 1 FROM public.admin_users WHERE user_id=auth.uid()
         AND role='admin' AND is_active=true) THEN
    RAISE EXCEPTION 'admin_role_required'; END IF;
  IF p_role NOT IN ('admin','support','viewer') THEN RAISE EXCEPTION 'bad_role'; END IF;
  INSERT INTO public.admin_users(user_id,email,role,is_active)
  VALUES (p_user,left(p_email,200),p_role,COALESCE(p_active,true))
  ON CONFLICT (user_id) DO UPDATE SET email=EXCLUDED.email, role=EXCLUDED.role,
    is_active=EXCLUDED.is_active;
  INSERT INTO public.admin_action_log(actor,action,target,detail)
  VALUES (v_actor,'admin_user.upsert',p_user::text,
          jsonb_build_object('email',p_email,'role',p_role,'active',p_active));
  RETURN jsonb_build_object('ok',true);
END $$;

-- ── Push subscriptions (VAPID public key only; private stays in
--    edge-function secrets, never in DB or client) ───────────────────
CREATE TABLE IF NOT EXISTS public.admin_push_config (
  id int PRIMARY KEY CHECK (id=1), vapid_public_key text,
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.admin_push_subscriptions (
  endpoint text PRIMARY KEY, keys jsonb NOT NULL, admin_label text,
  user_agent text, created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.admin_push_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_push_config, public.admin_push_subscriptions FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.admin_push_status(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public.admin_cd_gate(p_token);
  RETURN jsonb_build_object(
    'vapid_public_key',(SELECT vapid_public_key FROM public.admin_push_config WHERE id=1),
    'subscriptions',(SELECT COUNT(*) FROM public.admin_push_subscriptions),
    'sender_connected',false,
    'note','Subscriptions are stored. Sending needs the admin-push-send edge function with VAPID private key in its secrets.');
END $$;
CREATE OR REPLACE FUNCTION public.admin_set_vapid_public(p_token text, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token);
BEGIN
  IF v_actor <> 'master-token' THEN RAISE EXCEPTION 'master_token_required'; END IF;
  INSERT INTO public.admin_push_config(id,vapid_public_key,updated_at)
  VALUES (1,left(trim(p_key),200),now())
  ON CONFLICT (id) DO UPDATE SET vapid_public_key=EXCLUDED.vapid_public_key, updated_at=now();
  RETURN jsonb_build_object('ok',true);
END $$;
CREATE OR REPLACE FUNCTION public.admin_save_push_subscription(
  p_token text, p_endpoint text, p_keys jsonb, p_user_agent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text := public.admin_cd_gate(p_token);
BEGIN
  IF COALESCE(trim(p_endpoint),'')='' OR p_keys IS NULL THEN
    RAISE EXCEPTION 'endpoint_and_keys_required'; END IF;
  INSERT INTO public.admin_push_subscriptions(endpoint,keys,admin_label,user_agent,last_seen_at)
  VALUES (left(p_endpoint,1000),p_keys,v_actor,left(p_user_agent,300),now())
  ON CONFLICT (endpoint) DO UPDATE SET keys=EXCLUDED.keys,
    admin_label=v_actor, last_seen_at=now();
  RETURN jsonb_build_object('ok',true);
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    GRANT EXECUTE ON FUNCTION
      public.sbp_is_admin(), public.get_feature_flag(text,uuid),
      public.admin_log_action(text,text,uuid,text,text,text,jsonb),
      public.admin_list_actions(text,int,int,uuid),
      public.admin_list_flags(text),
      public.admin_set_flag(text,text,text,boolean,int,text),
      public.admin_billing_overview(text),
      public.admin_create_refund(text,uuid,uuid,numeric,text),
      public.admin_set_refund_status(text,uuid,text,text),
      public.admin_shop_360(text,uuid),
      public.admin_list_shops_page(text,text,text,int,int),
      public.admin_snapshot_metrics(text),
      public.admin_metrics_history(text,int),
      public.admin_metrics_cached(text,int),
      public.admin_health_alerts(text),
      public.admin_list_admin_users(text),
      public.admin_upsert_admin_user(text,uuid,text,text,boolean),
      public.admin_push_status(text),
      public.admin_set_vapid_public(text,text),
      public.admin_save_push_subscription(text,text,jsonb,text)
    TO anon, authenticated;
  END IF;
END $$;
COMMIT;
