-- ============================================================================
-- 053_multi_outlet_property.sql
-- Multi-Outlet / Property Group Support (Hotel + Restaurant + Spa under 1 owner)
-- ============================================================================

ALTER TABLE public.shops
ADD COLUMN IF NOT EXISTS parent_business_id uuid REFERENCES public.shops(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS outlet_label text;

CREATE INDEX IF NOT EXISTS idx_shops_owner_id ON public.shops(owner_id);
CREATE INDEX IF NOT EXISTS idx_shops_parent_business_id ON public.shops(parent_business_id);

-- List all outlets owned by the authenticated user (or linked to their property group)
CREATE OR REPLACE FUNCTION public.sbp_list_my_outlets()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
v_uid uuid := auth.uid();
v_rows jsonb;
BEGIN
IF v_uid IS NULL THEN
  RETURN jsonb_build_object('ok', false, 'error', 'not_authenticated');
END IF;

SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.created_at ASC), '[]'::jsonb)
INTO v_rows
FROM public.shops s
WHERE s.owner_id = v_uid
   OR s.parent_business_id IN (SELECT id FROM public.shops WHERE owner_id = v_uid);

RETURN jsonb_build_object('ok', true, 'outlets', v_rows);
END;
$$;

GRANT EXECUTE ON FUNCTION public.sbp_list_my_outlets() TO authenticated;

-- Create a linked outlet (e.g., Restaurant or Spa inside a Hotel) under the same owner_id
CREATE OR REPLACE FUNCTION public.sbp_create_linked_outlet(
p_parent_shop_id uuid,
p_outlet_name    text,
p_shop_type      text,
p_outlet_label   text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
v_uid    uuid := auth.uid();
v_parent public.shops%ROWTYPE;
v_new    public.shops%ROWTYPE;
v_root   uuid;
BEGIN
IF v_uid IS NULL THEN
  RETURN jsonb_build_object('ok', false, 'error', 'not_authenticated');
END IF;

IF length(trim(COALESCE(p_outlet_name, ''))) = 0 THEN
  RETURN jsonb_build_object('ok', false, 'error', 'outlet_name_required');
END IF;

SELECT * INTO v_parent
FROM public.shops
WHERE id = p_parent_shop_id AND owner_id = v_uid;

IF NOT FOUND THEN
  RETURN jsonb_build_object('ok', false, 'error', 'parent_shop_not_found');
END IF;

v_root := COALESCE(v_parent.parent_business_id, v_parent.id);

INSERT INTO public.shops (
  owner_id,
  parent_business_id,
  name,
  outlet_label,
  owner_name,
  phone,
  email,
  gstin,
  address,
  state,
  upi_id,
  shop_type,
  plan,
  invoice_prefix,
  invoice_counter
)
VALUES (
  v_uid,
  v_root,
  trim(p_outlet_name),
  COALESCE(NULLIF(trim(p_outlet_label), ''), initcap(replace(p_shop_type, '_', ' '))),
  v_parent.owner_name,
  v_parent.phone,
  v_parent.email,
  v_parent.gstin,
  v_parent.address,
  v_parent.state,
  v_parent.upi_id,
  COALESCE(NULLIF(trim(p_shop_type), ''), 'general_retail'),
  v_parent.plan,
  'INV',
  1
)
RETURNING * INTO v_new;

RETURN jsonb_build_object('ok', true, 'shop', to_jsonb(v_new));
END;
$$;

GRANT EXECUTE ON FUNCTION public.sbp_create_linked_outlet(uuid, text, text, text) TO authenticated;
