-- 113_push_notifications.sql — Real Web Push (user + admin). ADDITIVE.
-- Run FIRST in Supabase SQL Editor, then set edge secrets + deploy
-- supabase/functions/push-send (see README-DEPLOY-PUSH.md).
-- VAPID PRIVATE key never enters DB/client/chat — edge secrets only.
BEGIN;
CREATE TABLE IF NOT EXISTS public.push_subscriptions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL CHECK(audience IN ('user','admin')),
  shop_id uuid REFERENCES public.shops(id) ON DELETE CASCADE,
  user_id uuid, admin_label text,
  endpoint text NOT NULL UNIQUE, p256dh text NOT NULL, auth text NOT NULL,
  user_agent text, failure_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_push_sub_shop ON public.push_subscriptions(shop_id);
CREATE INDEX IF NOT EXISTS idx_push_sub_audience ON public.push_subscriptions(audience,last_seen_at DESC);
CREATE TABLE IF NOT EXISTS public.push_send_log(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL, segment text, title text, body text, url text,
  targeted int NOT NULL DEFAULT 0, sent int NOT NULL DEFAULT 0,
  failed int NOT NULL DEFAULT 0, pruned int NOT NULL DEFAULT 0,
  error text, created_by text, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_send_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions,public.push_send_log FROM anon,authenticated;
-- carry over admin subscriptions captured by migration 112
INSERT INTO public.push_subscriptions(audience,admin_label,endpoint,p256dh,auth,user_agent,last_seen_at)
SELECT 'admin',admin_label,endpoint,keys->>'p256dh',keys->>'auth',user_agent,last_seen_at
FROM public.admin_push_subscriptions
WHERE keys->>'p256dh' IS NOT NULL AND keys->>'auth' IS NOT NULL
ON CONFLICT(endpoint) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_vapid_public_key() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS
$$ SELECT vapid_public_key FROM public.admin_push_config WHERE id=1 $$;

CREATE OR REPLACE FUNCTION public.save_push_subscription(
 p_shop uuid,p_endpoint text,p_p256dh text,p_auth text,p_user_agent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM shops WHERE id=p_shop AND owner_id=auth.uid())
    AND NOT EXISTS(SELECT 1 FROM shop_users WHERE shop_id=p_shop AND user_id=auth.uid() AND is_active=true)
 THEN RAISE EXCEPTION 'shop_access_denied'; END IF;
 IF COALESCE(trim(p_endpoint),'')='' OR COALESCE(trim(p_p256dh),'')='' OR COALESCE(trim(p_auth),'')=''
 THEN RAISE EXCEPTION 'subscription_incomplete'; END IF;
 INSERT INTO push_subscriptions(audience,shop_id,user_id,endpoint,p256dh,auth,user_agent,last_seen_at,failure_count)
 VALUES('user',p_shop,auth.uid(),left(p_endpoint,1000),p_p256dh,p_auth,left(p_user_agent,300),now(),0)
 ON CONFLICT(endpoint) DO UPDATE SET audience='user',shop_id=EXCLUDED.shop_id,
   user_id=EXCLUDED.user_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,
   user_agent=EXCLUDED.user_agent,last_seen_at=now(),failure_count=0;
 RETURN jsonb_build_object('ok',true);
END $$;

CREATE OR REPLACE FUNCTION public.delete_push_subscription(p_endpoint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 DELETE FROM push_subscriptions WHERE endpoint=p_endpoint AND user_id=auth.uid();
 RETURN jsonb_build_object('ok',true);
END $$;

-- admin capture now writes the unified table too (same signature as 112)
CREATE OR REPLACE FUNCTION public.admin_save_push_subscription(
  p_token text,p_endpoint text,p_keys jsonb,p_user_agent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor text:=public.admin_cd_gate(p_token);
BEGIN
 IF COALESCE(trim(p_endpoint),'')='' OR p_keys->>'p256dh' IS NULL OR p_keys->>'auth' IS NULL
 THEN RAISE EXCEPTION 'endpoint_and_keys_required'; END IF;
 INSERT INTO admin_push_subscriptions(endpoint,keys,admin_label,user_agent,last_seen_at)
 VALUES(left(p_endpoint,1000),p_keys,v_actor,left(p_user_agent,300),now())
 ON CONFLICT(endpoint) DO UPDATE SET keys=EXCLUDED.keys,admin_label=v_actor,last_seen_at=now();
 INSERT INTO push_subscriptions(audience,admin_label,endpoint,p256dh,auth,user_agent,last_seen_at,failure_count)
 VALUES('admin',v_actor,left(p_endpoint,1000),p_keys->>'p256dh',p_keys->>'auth',left(p_user_agent,300),now(),0)
 ON CONFLICT(endpoint) DO UPDATE SET audience='admin',admin_label=v_actor,
   p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,last_seen_at=now(),failure_count=0;
 RETURN jsonb_build_object('ok',true);
END $$;

CREATE OR REPLACE FUNCTION public.admin_push_status(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM public.admin_cd_gate(p_token);
 RETURN jsonb_build_object(
  'vapid_public_key',(SELECT vapid_public_key FROM admin_push_config WHERE id=1),
  'subscriptions',(SELECT COUNT(*) FROM push_subscriptions WHERE audience='admin'),
  'admin_subscriptions',(SELECT COUNT(*) FROM push_subscriptions WHERE audience='admin'),
  'user_subscriptions',(SELECT COUNT(*) FROM push_subscriptions WHERE audience='user'),
  'user_shops',(SELECT COUNT(DISTINCT shop_id) FROM push_subscriptions WHERE audience='user'),
  'last_send',(SELECT row_to_json(l) FROM (SELECT kind,segment,title,targeted,sent,failed,pruned,error,created_at
     FROM push_send_log ORDER BY created_at DESC LIMIT 1) l),
  'sender_connected',NULL,
  'note','Probe the push-send edge function (health action) for live sender state.');
END $$;

CREATE OR REPLACE FUNCTION public.admin_push_log(p_token text,p_limit int DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM public.admin_cd_gate(p_token);
 RETURN COALESCE((SELECT jsonb_agg(row_to_json(l)) FROM
  (SELECT * FROM push_send_log ORDER BY created_at DESC LIMIT LEAST(GREATEST(p_limit,1),100)) l),'[]'::jsonb);
END $$;

DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
  GRANT EXECUTE ON FUNCTION public.get_vapid_public_key(),
   public.save_push_subscription(uuid,text,text,text,text),
   public.delete_push_subscription(text),
   public.admin_push_status(text),public.admin_push_log(text,int),
   public.admin_save_push_subscription(text,text,jsonb,text)
  TO anon,authenticated;
 END IF;
END $$;
COMMIT;
