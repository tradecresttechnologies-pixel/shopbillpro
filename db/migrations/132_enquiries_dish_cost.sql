-- 132_enquiries_dish_cost.sql — Batch 5 (2027-01-02)
-- 1) Website enquiry inbox: website_enquiries + public submit RPC.
--    Public visitors never touch the table directly; the SECURITY
--    DEFINER RPC validates and inserts (same pattern as public
--    appointment booking). Owner + active staff (manager/pharmacist/
--    cashier/receptionist) can read and mark done; viewer read-only
--    by omission of UPDATE. No DELETE policy (audit trail).
-- 2) Dish costing foundation: sbp_services.cost_price (menu dishes
--    live in sbp_services via menu.html) + upsert/list RPCs carry it.
--    NULL cost = not entered yet; profit must show "cost not set",
--    never treat NULL as Rs 0 profit. Additive + idempotent.
BEGIN;

CREATE TABLE IF NOT EXISTS public.website_enquiries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id    uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  phone      text NOT NULL CHECK (length(regexp_replace(phone,'\D','','g')) BETWEEN 7 AND 15),
  message    text NOT NULL DEFAULT '' CHECK (length(message) <= 2000),
  source     text NOT NULL DEFAULT 'website' CHECK (length(source) <= 60),
  status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new','done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at    timestamptz
);
CREATE INDEX IF NOT EXISTS idx_website_enquiries_shop_status
  ON public.website_enquiries(shop_id, status, created_at DESC);
ALTER TABLE public.website_enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS enq_select ON public.website_enquiries;
CREATE POLICY enq_select ON public.website_enquiries FOR SELECT TO authenticated
  USING (shop_id IN (SELECT id FROM public.shops WHERE owner_id = auth.uid())
      OR shop_id IN (SELECT shop_id FROM public.shop_users
                      WHERE user_id = auth.uid() AND is_active = true));
DROP POLICY IF EXISTS enq_update ON public.website_enquiries;
CREATE POLICY enq_update ON public.website_enquiries FOR UPDATE TO authenticated
  USING (shop_id IN (SELECT id FROM public.shops WHERE owner_id = auth.uid())
      OR shop_id IN (SELECT shop_id FROM public.shop_users
                      WHERE user_id = auth.uid() AND is_active = true
                        AND lower(role) IN ('manager','pharmacist','cashier','receptionist')))
  WITH CHECK (shop_id IN (SELECT id FROM public.shops WHERE owner_id = auth.uid())
      OR shop_id IN (SELECT shop_id FROM public.shop_users
                      WHERE user_id = auth.uid() AND is_active = true
                        AND lower(role) IN ('manager','pharmacist','cashier','receptionist')));
-- No INSERT/DELETE policy: inserts only via RPC below; rows are kept.

CREATE OR REPLACE FUNCTION public.sbp_website_enquiry_submit(
  p_shop_id uuid, p_name text, p_phone text, p_message text DEFAULT '',
  p_source text DEFAULT 'website')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_digits text;
BEGIN
  IF p_shop_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shop_not_found');
  END IF;
  IF length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 120 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'name_required');
  END IF;
  v_digits := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  IF length(v_digits) NOT BETWEEN 7 AND 15 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'phone_invalid');
  END IF;
  IF length(coalesce(p_message,'')) > 2000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'message_too_long');
  END IF;
  -- Simple flood guard: max 20 enquiries/shop/hour via this RPC.
  IF (SELECT count(*) FROM public.website_enquiries
       WHERE shop_id = p_shop_id AND created_at > now() - interval '1 hour') >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;
  INSERT INTO public.website_enquiries(shop_id, name, phone, message, source)
  VALUES (p_shop_id, trim(p_name), trim(p_phone), coalesce(p_message,''),
          left(coalesce(nullif(trim(p_source),''),'website'), 60))
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END; $$;
GRANT EXECUTE ON FUNCTION public.sbp_website_enquiry_submit(uuid,text,text,text,text)
  TO anon, authenticated;

-- ── Dish cost ────────────────────────────────────────────────────────
ALTER TABLE public.sbp_services
  ADD COLUMN IF NOT EXISTS cost_price numeric
    CHECK (cost_price IS NULL OR cost_price >= 0);
COMMENT ON COLUMN public.sbp_services.cost_price IS
  'Owner-entered dish/service cost. NULL = not set (profit unknown, not zero).';

-- Upsert: same contract as migration 067, plus cost_price passthrough.
CREATE OR REPLACE FUNCTION public.sbp_services_upsert(p_shop_id uuid, p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions, pg_temp AS $$
DECLARE v_id uuid; v_row public.sbp_services%ROWTYPE; v_name text;
BEGIN
  IF NOT public._sbp_check_shop_owner(p_shop_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_authorized');
  END IF;
  v_name := trim(coalesce(p_data->>'name', ''));
  IF length(v_name) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'name_required');
  END IF;
  v_id := NULLIF(p_data->>'id', '')::uuid;
  IF v_id IS NULL THEN
    INSERT INTO public.sbp_services (
      shop_id, name, description, category, price, cost_price, gst_rate,
      hsn_sac_code, image_url, duration_minutes, is_available,
      active, display_order)
    VALUES (
      p_shop_id, v_name,
      NULLIF(p_data->>'description', ''), NULLIF(p_data->>'category', ''),
      COALESCE((p_data->>'price')::numeric, 0),
      NULLIF(p_data->>'cost_price', '')::numeric,
      COALESCE((p_data->>'gst_rate')::numeric, 0),
      NULLIF(p_data->>'hsn_sac_code', ''), NULLIF(p_data->>'image_url', ''),
      COALESCE((p_data->>'duration_minutes')::int, 0),
      COALESCE((p_data->>'is_available')::boolean, true),
      COALESCE((p_data->>'active')::boolean, true),
      COALESCE((p_data->>'display_order')::int, 0))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.sbp_services SET
      name = v_name,
      description = COALESCE(NULLIF(p_data->>'description',''), description),
      category = COALESCE(NULLIF(p_data->>'category',''), category),
      price = COALESCE((p_data->>'price')::numeric, price),
      cost_price = CASE WHEN p_data ? 'cost_price'
                        THEN NULLIF(p_data->>'cost_price','')::numeric
                        ELSE cost_price END,
      gst_rate = COALESCE((p_data->>'gst_rate')::numeric, gst_rate),
      hsn_sac_code = COALESCE(NULLIF(p_data->>'hsn_sac_code',''), hsn_sac_code),
      image_url = COALESCE(NULLIF(p_data->>'image_url',''), image_url),
      duration_minutes = COALESCE((p_data->>'duration_minutes')::int, duration_minutes),
      is_available = COALESCE((p_data->>'is_available')::boolean, is_available),
      active = COALESCE((p_data->>'active')::boolean, active),
      display_order = COALESCE((p_data->>'display_order')::int, display_order),
      updated_at = now()
    WHERE id = v_id AND shop_id = p_shop_id
    RETURNING * INTO v_row;
    IF v_row.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'service_not_found');
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'service', to_jsonb(v_row));
END; $$;
GRANT EXECUTE ON FUNCTION public.sbp_services_upsert(uuid, jsonb) TO authenticated;

-- List: same owner gate as migration 010, now returns cost + availability.
CREATE OR REPLACE FUNCTION public.sbp_services_list_admin(p_shop_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_rows jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id AND owner_id = auth.uid())
     AND NOT EXISTS (SELECT 1 FROM public.shop_users
                      WHERE shop_id = p_shop_id AND user_id = auth.uid()
                        AND is_active = true) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_owner');
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.display_order, s.created_at), '[]'::jsonb)
  INTO v_rows FROM (
    SELECT id, name, description, category, price, cost_price, duration_minutes,
           gst_rate, hsn_sac_code, image_url, display_order, active,
           is_available, created_at, updated_at
    FROM public.sbp_services WHERE shop_id = p_shop_id
    ORDER BY display_order, created_at) s;
  RETURN jsonb_build_object('ok', true, 'services', v_rows);
END; $$;
GRANT EXECUTE ON FUNCTION public.sbp_services_list_admin(uuid) TO authenticated;

COMMIT;
-- POST-CHECK: SELECT count(*) FROM website_enquiries;
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name='sbp_services' AND column_name='cost_price';
