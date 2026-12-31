-- 122: AI website quota counts SUCCESSFUL AI generations only.
--
-- Root cause (2026-12-31, Sharma Medical Store dummy): AI failed with
-- a provider 401, the premium template fallback recorded through the
-- AI record RPC on a pre-121 DB, and every template save burned one
-- monthly AI generation (Business = 5/month). Quota hit zero without
-- a single successful AI generation; then even the template fallback
-- was quota-blocked — a dead end.
--
-- Fixes here (client fixes ship in the same patch):
--   1. sbp_record_ai_website_generation: provider='template' is
--      delegated to the template recorder — no quota check, no
--      counter increment, ever (server guard for old clients).
--      Real AI records increment only here, i.e. only after the edge
--      function already got a successful provider response.
--      Empty/invalid HTML never counts.
--   2. sbp_record_template_website_generation included (same as 121)
--      so running 122 alone is enough.
--   3. Bonus generations column: admin grant ADDS bonus instead of
--      decrementing used (decrement did nothing at used=0 and could
--      not help free-plan lifetime lock). Bonus applies to monthly
--      and free-lifetime limits.
--   4. Builder state returns remaining + reset_date (1st of next
--      month, Asia/Kolkata) so the UI can say when quota resets.
-- Idempotent: safe to re-run. No secrets.

ALTER TABLE sbp_shop_websites
  ADD COLUMN IF NOT EXISTS ai_bonus_gens INT NOT NULL DEFAULT 0;

-- ── Template recorder (no quota, ever) — same as migration 121 ─────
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

  -- No quota counters touched.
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

-- ── Builder state: bonus + remaining + reset_date ──────────────────
DROP FUNCTION IF EXISTS sbp_get_website_builder_state();
CREATE OR REPLACE FUNCTION sbp_get_website_builder_state()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_shop      record;
  v_website   record;
  v_plan      text;
  v_limits    jsonb;
  v_monthly   int;
  v_lifetime  int;
  v_bonus     int;
  v_used_mo   int;
  v_used_life int;
  v_can_gen   boolean;
  v_reason    text;
  v_reset     date;
BEGIN
  SELECT s.id, s.name, s.shop_type, s.plan, s.plan_expires_at
    INTO v_shop
  FROM shops s
  WHERE s.owner_id = auth.uid()
  LIMIT 1;

  IF v_shop.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shop_not_found');
  END IF;

  v_plan := lower(coalesce(v_shop.plan, 'free'));
  IF v_plan = 'enterprise' THEN v_plan := 'business'; END IF;
  IF v_shop.plan_expires_at IS NOT NULL
     AND v_plan <> 'free'
     AND v_shop.plan_expires_at < now()
  THEN
    v_plan := 'free';
  END IF;

  SELECT * INTO v_website
  FROM sbp_shop_websites
  WHERE shop_id = v_shop.id;

  v_limits   := _sbp_website_tier_limits(v_plan);
  v_monthly  := (v_limits->>'monthly_limit')::int;
  v_lifetime := (v_limits->>'lifetime_free_limit')::int;
  v_bonus    := COALESCE(v_website.ai_bonus_gens, 0);

  v_used_mo := COALESCE(v_website.ai_regenerations_used, 0);
  IF v_website.ai_regen_period_start IS NULL
     OR date_trunc('month', v_website.ai_regen_period_start)
        < date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)
  THEN
    v_used_mo := 0;
  END IF;

  v_used_life := COALESCE(v_website.ai_total_lifetime_gens, 0);
  v_reset := (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)
              + interval '1 month')::date;

  IF v_plan = 'free' THEN
    v_can_gen := v_used_life < v_lifetime + v_bonus;
    v_reason  := CASE WHEN v_can_gen THEN '' ELSE 'free_lifetime_exhausted' END;
  ELSE
    v_can_gen := v_used_mo < v_monthly + v_bonus;
    v_reason  := CASE WHEN v_can_gen THEN '' ELSE 'monthly_quota_exhausted' END;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'shop', jsonb_build_object(
      'id',         v_shop.id,
      'name',       v_shop.name,
      'shop_type',  COALESCE(v_shop.shop_type, ''),
      'plan',       v_plan
    ),
    'tier', jsonb_build_object(
      'plan',                 v_plan,
      'monthly_limit',        v_monthly,
      'lifetime_free_limit',  v_lifetime,
      'bonus_gens',           v_bonus,
      'used_this_month',      v_used_mo,
      'used_lifetime',        v_used_life,
      'remaining',            CASE WHEN v_plan = 'free'
                                   THEN GREATEST(0, v_lifetime + v_bonus - v_used_life)
                                   ELSE GREATEST(0, v_monthly + v_bonus - v_used_mo) END,
      'reset_date',           to_char(v_reset, 'DD Mon YYYY'),
      'can_generate',         v_can_gen,
      'block_reason',         v_reason
    ),
    -- Flattened mirrors the builder page reads directly.
    'slug',         v_website.slug,
    'has_ai_draft', v_website.ai_generated_html IS NOT NULL,
    'ai_published', COALESCE(v_website.ai_published, false),
    'website', CASE WHEN v_website.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id',                v_website.id,
      'slug',              v_website.slug,
      'has_ai_draft',      v_website.ai_generated_html IS NOT NULL,
      'ai_published',      COALESCE(v_website.ai_published, false),
      'design_style',      COALESCE(v_website.ai_design_style, 'modern'),
      'color_primary',     COALESCE(v_website.ai_color_primary, 'orange'),
      'color_primary_hex', COALESCE(v_website.ai_color_primary_hex, '#FF6B35'),
      'color_accent',      COALESCE(v_website.ai_color_accent, 'navy'),
      'color_accent_hex',  COALESCE(v_website.ai_color_accent_hex, '#001F3F'),
      'headline',          COALESCE(v_website.ai_headline, ''),
      'description',       COALESCE(v_website.ai_description, ''),
      'business_type',     COALESCE(v_website.ai_business_type, v_shop.shop_type, ''),
      'last_generated_at', v_website.ai_last_generated_at
    ) END
  );
END;
$$;
GRANT EXECUTE ON FUNCTION sbp_get_website_builder_state() TO authenticated;

-- ── Record AI generation: success-only counting + template guard ───
DROP FUNCTION IF EXISTS sbp_record_ai_website_generation(jsonb);
CREATE OR REPLACE FUNCTION sbp_record_ai_website_generation(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_shop_id     uuid;
  v_website_id  uuid;
  v_slug        text;
  v_used_mo     int;
  v_used_life   int;
  v_state       jsonb;
  v_html        text;
  v_prompt_ver  int;
BEGIN
  -- Template saves NEVER count and are NEVER quota-blocked, even if
  -- an old client sends them to this RPC.
  IF lower(coalesce(p_payload->>'provider', '')) = 'template' THEN
    RETURN sbp_record_template_website_generation(p_payload);
  END IF;

  v_html := p_payload->>'generated_html';
  IF v_html IS NULL OR length(v_html) < 100 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_html');
  END IF;

  SELECT id INTO v_shop_id FROM shops WHERE owner_id = auth.uid() LIMIT 1;
  IF v_shop_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'shop_not_found');
  END IF;

  v_state := sbp_get_website_builder_state();
  IF NOT COALESCE((v_state->'tier'->>'can_generate')::boolean, false) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'quota_exhausted',
      'reason', v_state->'tier'->>'block_reason',
      'used', (v_state->'tier'->>'used_this_month')::int,
      'limit', (v_state->'tier'->>'monthly_limit')::int,
      'remaining', 0,
      'reset_date', v_state->'tier'->>'reset_date'
    );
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

  SELECT
    CASE
      WHEN ai_regen_period_start IS NULL
        OR date_trunc('month', ai_regen_period_start)
           < date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)
      THEN 0
      ELSE COALESCE(ai_regenerations_used, 0)
    END,
    COALESCE(ai_total_lifetime_gens, 0)
  INTO v_used_mo, v_used_life
  FROM sbp_shop_websites WHERE id = v_website_id;

  SELECT version INTO v_prompt_ver
  FROM ai_prompt_templates
  WHERE name = 'website_v1'
    AND COALESCE(page_slug, 'home') = 'home'
    AND is_active = true
  ORDER BY version DESC
  LIMIT 1;

  -- The ONLY place quota increments: a successful AI generation
  -- being recorded. Provider/key/quota failures never reach here.
  UPDATE sbp_shop_websites
  SET ai_generated_html      = v_html,
      ai_design_style        = COALESCE(p_payload->>'design_style', ai_design_style),
      ai_color_primary       = COALESCE(p_payload->>'color_primary', ai_color_primary),
      ai_color_primary_hex   = COALESCE(p_payload->>'color_primary_hex', ai_color_primary_hex),
      ai_color_accent        = COALESCE(p_payload->>'color_accent', ai_color_accent),
      ai_color_accent_hex    = COALESCE(p_payload->>'color_accent_hex', ai_color_accent_hex),
      ai_headline            = COALESCE(p_payload->>'headline', ai_headline),
      ai_description         = COALESCE(p_payload->>'description', ai_description),
      ai_business_type       = COALESCE(p_payload->>'business_type', ai_business_type),
      ai_provider            = COALESCE(p_payload->>'provider', 'claude'),
      ai_regenerations_used  = v_used_mo + 1,
      ai_regen_period_start  = (now() AT TIME ZONE 'Asia/Kolkata')::date,
      ai_total_lifetime_gens = v_used_life + 1,
      ai_last_generated_at   = now(),
      updated_at             = now()
  WHERE id = v_website_id;

  INSERT INTO sbp_website_pages (
    shop_id, page_slug, page_label,
    generated_html, generated_at, prompt_version, display_order, is_active
  ) VALUES (
    v_shop_id, 'home', 'Home', v_html, now(), v_prompt_ver, 0, true
  )
  ON CONFLICT (shop_id, page_slug) DO UPDATE
  SET generated_html  = EXCLUDED.generated_html,
      generated_at    = EXCLUDED.generated_at,
      prompt_version  = EXCLUDED.prompt_version,
      is_active       = true,
      updated_at      = now();

  RETURN jsonb_build_object(
    'ok', true,
    'website_id', v_website_id,
    'slug',       v_slug,
    'page_slug',  'home'
  );
END;
$$;
GRANT EXECUTE ON FUNCTION sbp_record_ai_website_generation(jsonb) TO authenticated;

-- ── Admin grant: ADD bonus (works at used=0 and free-plan lock) ────
DROP FUNCTION IF EXISTS admin_grant_website_quota(text, uuid, int, text);
CREATE OR REPLACE FUNCTION admin_grant_website_quota(
  p_admin_token text,
  p_shop_id     uuid,
  p_bonus_count int,
  p_reason      text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_used  int;
  v_bonus int;
BEGIN
  IF NOT admin_verify_token(p_admin_token) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_token');
  END IF;

  IF p_bonus_count < 1 OR p_bonus_count > 20 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_bonus',
      'message', 'Bonus count must be between 1 and 20.');
  END IF;

  SELECT COALESCE(ai_regenerations_used, 0), COALESCE(ai_bonus_gens, 0)
  INTO v_used, v_bonus FROM sbp_shop_websites WHERE shop_id = p_shop_id;

  IF v_used IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  UPDATE sbp_shop_websites
  SET ai_bonus_gens = v_bonus + p_bonus_count, updated_at = now()
  WHERE shop_id = p_shop_id;

  PERFORM admin_log_action(
    p_admin_token,
    'grant_website_quota',
    'shop',
    p_shop_id::text,
    jsonb_build_object('ai_bonus_gens', v_bonus),
    jsonb_build_object('ai_bonus_gens', v_bonus + p_bonus_count, 'bonus', p_bonus_count),
    COALESCE(p_reason, 'Bonus quota granted by admin')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'previous_used', v_used,
    'new_used',      v_used,
    'bonus_total',   v_bonus + p_bonus_count,
    'bonus_granted', p_bonus_count
  );
END;
$$;
GRANT EXECUTE ON FUNCTION admin_grant_website_quota(text, uuid, int, text) TO authenticated, anon;

NOTIFY pgrst, 'reload schema';
