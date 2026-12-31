-- 121: template website generation record (AI-failure fallback)
-- When AI generation fails (key missing, rate limit, guardrail, timeout)
-- the builder records a premium template site built from entered data.
-- This must NOT burn AI generation quota and must NOT be blocked by it,
-- so it is a separate RPC from sbp_record_ai_website_generation.
-- Owner or active owner/manager staff of the shop may record.
-- Idempotent: safe to re-run.

DROP FUNCTION IF EXISTS sbp_record_template_website_generation(jsonb);
CREATE OR REPLACE FUNCTION sbp_record_template_website_generation(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_shop_id    uuid;
  v_website_id uuid;
  v_slug       text;
  v_html       text;
BEGIN
  v_html := p_payload->>'generated_html';
  IF v_html IS NULL OR length(v_html) < 100 OR length(v_html) > 2000000
     OR (v_html NOT LIKE '<!DOCTYPE%' AND v_html NOT LIKE '<html%') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_html');
  END IF;

  -- Shop the caller owns, else shop where caller is owner/manager staff.
  SELECT id INTO v_shop_id FROM shops WHERE owner_id = auth.uid() LIMIT 1;
  IF v_shop_id IS NULL THEN
    SELECT su.shop_id INTO v_shop_id
    FROM shop_users su
    WHERE su.user_id = auth.uid() AND su.is_active = true
      AND lower(coalesce(su.role, '')) IN ('owner', 'manager')
    LIMIT 1;
  END IF;
  IF v_shop_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shop_not_found');
  END IF;

  SELECT id, slug INTO v_website_id, v_slug
  FROM sbp_shop_websites WHERE shop_id = v_shop_id;

  IF v_website_id IS NULL THEN
    v_slug := sbp_generate_slug(
      (SELECT name FROM shops WHERE id = v_shop_id),
      (SELECT city FROM shops WHERE id = v_shop_id)
    );
    INSERT INTO sbp_shop_websites (shop_id, slug, content_json)
    VALUES (v_shop_id, v_slug, sbp_default_website_content(v_shop_id))
    RETURNING id INTO v_website_id;
  END IF;

  -- Same dual-write as AI generation, minus quota counters.
  UPDATE sbp_shop_websites
  SET ai_generated_html    = v_html,
      ai_design_style      = COALESCE(p_payload->>'design_style', ai_design_style),
      ai_color_primary     = COALESCE(p_payload->>'color_primary', ai_color_primary),
      ai_color_primary_hex = COALESCE(p_payload->>'color_primary_hex', ai_color_primary_hex),
      ai_color_accent      = COALESCE(p_payload->>'color_accent', ai_color_accent),
      ai_color_accent_hex  = COALESCE(p_payload->>'color_accent_hex', ai_color_accent_hex),
      ai_headline          = COALESCE(p_payload->>'headline', ai_headline),
      ai_description       = COALESCE(p_payload->>'description', ai_description),
      ai_business_type     = COALESCE(p_payload->>'business_type', ai_business_type),
      ai_provider          = 'template',
      ai_last_generated_at = now(),
      updated_at           = now()
  WHERE id = v_website_id;

  INSERT INTO sbp_website_pages (
    shop_id, page_slug, page_label,
    generated_html, generated_at, prompt_version, display_order, is_active
  ) VALUES (
    v_shop_id, 'home', 'Home', v_html, now(), NULL, 0, true
  )
  ON CONFLICT (shop_id, page_slug) DO UPDATE
  SET generated_html = EXCLUDED.generated_html,
      generated_at   = EXCLUDED.generated_at,
      is_active      = true,
      updated_at     = now();

  RETURN jsonb_build_object(
    'ok', true, 'website_id', v_website_id, 'slug', v_slug,
    'page_slug', 'home', 'provider', 'template'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION sbp_record_template_website_generation(jsonb) TO authenticated;
