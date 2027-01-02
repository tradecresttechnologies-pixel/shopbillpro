-- ════════════════════════════════════════════════════════════════════
-- 131_sector_taxonomy_recurring.sql — overall-final batch 4
-- (taxonomy / sidebar / recurring / guards / invite roles, 2027-01-02)
--
-- WHY:
--  1. Three code sets described the same business: builder taxonomy
--     (lib/sector-taxonomy.js, 9 sectors / 105 subtypes), signup DB
--     (sbp_business_categories) and the sidebar map. 11 builder
--     subtypes had no DB row / sidebar entry and silently fell back
--     to Retail (bakery_cafe, school, college, hospital, jan_aushadhi,
--     wholesale_kirana/garments/electronics/hardware, exporter,
--     d2c_brand); pharmacy_chain / ayurvedic / homeopathic /
--     veterinary were seeded under Retail by 108; wizard-fallback
--     pharmacy codes were seeded by no migration.
--  2. Recurring fees (education / subscription / gym) were
--     localStorage-only (recurring.html sbp_recurring): cleared
--     browser = fees gone. They move server-side here.
--
-- WHAT:
--  A. Defensive taxonomy align: insert-if-missing + correct macro /
--     module_profile where wrong, for the canonical seed list in
--     lib/sector-taxonomy.js DB_CATEGORY_SEED. If the category tables
--     are absent: NOTICE + skip (never half-fail). shops.shop_type
--     is never touched; existing shops keep working.
--  B. recurring_plans + recurring_payments with RLS. Read: owner +
--     active shop staff. Write: owner/manager/cashier/receptionist
--     (fee collection at the counter); delete: owner/manager.
--     Uses public.sbp_shop_role() from 118 when present; falls back
--     to owner-or-member checks if 118 has not run.
--  C. client_key unique per shop makes the one-time localStorage
--     migration in recurring.html idempotent (dedupe on re-run).
--
-- Fitting roles stylist/doctor/teacher are deliberately NOT added:
-- sbp_link_staff (127) allowlist + 118 RLS write lists exclude them,
-- so such a login could not do daily work. Parked with reason.
--
-- IDEMPOTENT: safe to re-run. ROLLBACK: 131_sector_taxonomy_recurring_rollback.sql
-- (drops recurring tables — export first if real fees were entered;
-- taxonomy rows are left, deleting them could break shop_type FKs).
-- ════════════════════════════════════════════════════════════════════

BEGIN;

-- ── A. Taxonomy align (defensive) ───────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.sbp_macro_categories') IS NULL
     OR to_regclass('public.sbp_business_categories') IS NULL THEN
    RAISE NOTICE '131: sbp_macro_categories / sbp_business_categories not found - taxonomy align skipped (run 003 first). Recurring tables still created.';
    RETURN;
  END IF;

  -- FK targets must exist; DO NOTHING keeps customised macro rows.
  INSERT INTO sbp_macro_categories (code, name_en, display_order) VALUES
    ('food', 'Food Service', 20), ('beauty', 'Beauty & Wellness', 30),
    ('healthcare', 'Healthcare', 40), ('education', 'Education & Coaching', 50),
    ('wholesale', 'Wholesale / B2B', 70), ('online', 'Online / D2C', 80)
  ON CONFLICT (code) DO NOTHING;

  -- Canonical seed (lib/sector-taxonomy.js DB_CATEGORY_SEED).
  -- Insert-if-missing; on conflict only macro/profile/order converge
  -- (name_en of an existing customised row is left alone).
  INSERT INTO sbp_business_categories
    (code, macro_code, name_en, module_profile, display_order, is_active)
  SELECT v.code, v.macro_code, v.name_en, v.module_profile,
         v.display_order, true
    FROM (VALUES
      ('bakery_cafe',               'food',       'Bakery & Cafe',                 'restaurant', 20),
      ('school',                    'education',  'School',                        'education',  20),
      ('college',                   'education',  'College',                       'education',  21),
      ('hospital',                  'healthcare', 'Hospital / Nursing Home',       'healthcare', 20),
      ('jan_aushadhi',              'healthcare', 'Jan Aushadhi Store',            'pharmacy',   19),
      ('wholesale_kirana',          'wholesale',  'Wholesale Kirana / FMCG',       'wholesale',  20),
      ('wholesale_garments',        'wholesale',  'Wholesale Garments',            'wholesale',  21),
      ('wholesale_electronics',     'wholesale',  'Wholesale Electronics',         'wholesale',  22),
      ('wholesale_hardware',        'wholesale',  'Wholesale Hardware',            'wholesale',  23),
      ('exporter',                  'wholesale',  'Exporter',                      'wholesale',  24),
      ('d2c_brand',                 'online',     'D2C Brand (own products)',      'online',     10),
      ('pharmacy_chain',            'healthcare', 'Pharmacy Chain',                'pharmacy',   21),
      ('ayurvedic_medical_store',   'healthcare', 'Ayurvedic Medical Store',       'pharmacy',   22),
      ('homeopathic_medical_store', 'healthcare', 'Homeopathic Medical Store',     'pharmacy',   23),
      ('veterinary_pharmacy',       'healthcare', 'Veterinary Pharmacy',           'pharmacy',   24),
      ('online_pharmacy',           'healthcare', 'Online Pharmacy',               'pharmacy',   25),
      ('pharmacy_retail',           'healthcare', 'Medical Store / Pharmacy',      'pharmacy',   26),
      ('pharmacy_hospital',         'healthcare', 'Hospital Pharmacy',             'pharmacy',   27),
      ('pharmacy_wholesale',        'healthcare', 'Pharmacy Wholesale',            'pharmacy',   28),
      ('pharmacy_retail_wholesale', 'healthcare', 'Pharmacy Retail and Wholesale', 'pharmacy',   29),
      ('pharmacy_jan_aushadhi',     'healthcare', 'Jan Aushadhi Store',            'pharmacy',   30)
    ) AS v(code, macro_code, name_en, module_profile, display_order)
   WHERE EXISTS (SELECT 1 FROM sbp_macro_categories m WHERE m.code = v.macro_code)
  ON CONFLICT (code) DO UPDATE SET
    macro_code     = EXCLUDED.macro_code,
    module_profile = EXCLUDED.module_profile,
    display_order  = EXCLUDED.display_order,
    is_active      = true;

  RAISE NOTICE '131: taxonomy align done (missing codes inserted, wrong macros corrected).';
END $$;

-- ── B. Recurring plans + payments (server-backed fees) ──────────────
CREATE TABLE IF NOT EXISTS public.recurring_plans (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id       uuid NOT NULL,
  client_key    text,                       -- dedupe key for local migration
  name          text NOT NULL,
  emoji         text,
  customer_id   text,                       -- core customers id when known
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  amount        numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  cycle         text NOT NULL DEFAULT 'monthly'
                CHECK (cycle IN ('daily','weekly','monthly','quarterly','custom')),
  custom_days   integer CHECK (custom_days IS NULL OR custom_days > 0),
  next_due      date NOT NULL DEFAULT CURRENT_DATE,
  end_date      date,
  status        text NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','paused')),
  paymode       text NOT NULL DEFAULT 'Cash',
  auto_wa       boolean NOT NULL DEFAULT false,
  items         jsonb NOT NULL DEFAULT '[]'::jsonb,
  generated_count integer NOT NULL DEFAULT 0,
  last_generated date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS recurring_plans_shop_client_key
  ON public.recurring_plans (shop_id, client_key)
  WHERE client_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS recurring_plans_shop_due
  ON public.recurring_plans (shop_id, status, next_due);

CREATE TABLE IF NOT EXISTS public.recurring_payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id       uuid NOT NULL,
  plan_id       uuid NOT NULL REFERENCES public.recurring_plans(id) ON DELETE CASCADE,
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  amount        numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  due_date      date NOT NULL DEFAULT CURRENT_DATE,
  status        text NOT NULL DEFAULT 'due'
                CHECK (status IN ('due','paid','waived')),
  paymode       text,
  paid_at       timestamptz,
  client_key    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS recurring_payments_shop_client_key
  ON public.recurring_payments (shop_id, client_key)
  WHERE client_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS recurring_payments_shop_due
  ON public.recurring_payments (shop_id, status, due_date);

-- updated_at touch
CREATE OR REPLACE FUNCTION public.sbp_recurring_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS trg_recurring_plans_touch ON public.recurring_plans;
CREATE TRIGGER trg_recurring_plans_touch BEFORE UPDATE ON public.recurring_plans
  FOR EACH ROW EXECUTE FUNCTION public.sbp_recurring_touch();
DROP TRIGGER IF EXISTS trg_recurring_payments_touch ON public.recurring_payments;
CREATE TRIGGER trg_recurring_payments_touch BEFORE UPDATE ON public.recurring_payments
  FOR EACH ROW EXECUTE FUNCTION public.sbp_recurring_touch();

-- ── RLS ─────────────────────────────────────────────────────────────
-- Role helper from 118 if present; otherwise owner-or-active-member.
DO $$
DECLARE
  v_role_expr text;
  v_write_expr text;
  v_del_expr text;
  t text;
BEGIN
  IF to_regprocedure('public.sbp_shop_role(uuid)') IS NOT NULL THEN
    v_role_expr  := 'public.sbp_shop_role(shop_id) IS NOT NULL';
    v_write_expr := 'public.sbp_shop_role(shop_id) IN (''owner'',''manager'',''cashier'',''receptionist'')';
    v_del_expr   := 'public.sbp_shop_role(shop_id) IN (''owner'',''manager'')';
  ELSE
    RAISE NOTICE '131: sbp_shop_role() not found (118 not run?) - recurring RLS falls back to owner-or-active-member.';
    v_role_expr  := '(EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = auth.uid())'
                 || ' OR EXISTS (SELECT 1 FROM public.shop_users su WHERE su.shop_id = shop_id AND su.user_id = auth.uid() AND su.is_active = true))';
    v_write_expr := v_role_expr;
    v_del_expr   := v_role_expr;
  END IF;

  FOREACH t IN ARRAY ARRAY['recurring_plans','recurring_payments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS r131_%s_select ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS r131_%s_insert ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS r131_%s_update ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS r131_%s_delete ON public.%I', t, t);
    EXECUTE format('CREATE POLICY r131_%s_select ON public.%I FOR SELECT TO authenticated USING (%s)', t, t, v_role_expr);
    EXECUTE format('CREATE POLICY r131_%s_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', t, t, v_write_expr);
    EXECUTE format('CREATE POLICY r131_%s_update ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', t, t, v_write_expr, v_write_expr);
    EXECUTE format('CREATE POLICY r131_%s_delete ON public.%I FOR DELETE TO authenticated USING (%s)', t, t, v_del_expr);
  END LOOP;
  RAISE NOTICE '131: recurring_plans + recurring_payments RLS applied.';
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ════════════════════════════════════════════════════════════════════
-- AFTER RUNNING — verify:
--   SELECT code, macro_code, module_profile FROM sbp_business_categories
--    WHERE code IN ('bakery_cafe','school','college','hospital',
--      'jan_aushadhi','wholesale_kirana','exporter','d2c_brand',
--      'pharmacy_chain','ayurvedic_medical_store',
--      'homeopathic_medical_store','veterinary_pharmacy')
--    ORDER BY code;
--   -- expect: food/education/healthcare/wholesale/online as above,
--   -- pharmacy_* under healthcare (not retail).
--   SELECT tablename, policyname, cmd FROM pg_policies
--    WHERE schemaname='public' AND tablename LIKE 'recurring_%'
--    ORDER BY tablename, cmd;
--   -- Owner: insert/select own recurring_plans row OK; another
--   -- shop's rows invisible; cashier can collect (insert payment),
--   -- viewer cannot write.
-- ════════════════════════════════════════════════════════════════════
