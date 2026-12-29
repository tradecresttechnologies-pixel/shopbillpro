-- ════════════════════════════════════════════════════════════════════════
-- 109_pharmacy_taxonomy_builder.sql — pharmacy taxonomy seam fix
-- ════════════════════════════════════════════════════════════════════════
-- WHY (structure audit 2026-12-29, bug 1):
--   Signup reads the live category list from sbp_business_categories.
--   Migration 003 seeded code 'pharmacy' under macro 'retail', while the
--   website builder / sidebar treat pharmacy as 'healthcare', and 108
--   added hospital_pharmacy (healthcare) + wholesale_pharmacy (wholesale)
--   but left the 003 row untouched and never added a Jan Aushadhi row.
--   Result: a medical store signed up under Retail, then opened a
--   Healthcare builder. This migration makes the DB list agree.
--
-- WHAT IT DOES (data only, no schema change):
--   1. Moves sbp_business_categories code 'pharmacy' macro retail ->
--      healthcare. The CODE does not change and shops.shop_type is never
--      touched, so every existing pharmacy shop keeps working unchanged.
--   2. Ensures hospital_pharmacy (healthcare), wholesale_pharmacy
--      (wholesale) and jan_aushadhi (healthcare, new) rows exist, are
--      active, and carry module_profile 'pharmacy'. Existing DB codes
--      are kept stable (hospital_pharmacy / wholesale_pharmacy from 108;
--      jan_aushadhi matches the builder taxonomy slug) — no renames, no
--      deletes, no duplicate alias rows in the signup list.
--   3. Rewrites name_hi (and emoji) for every pharmacy-profile row using
--      U&'...' unicode escapes, so the values land correctly even if
--      this file is pasted through a non-UTF-8 path (the mojibake seen
--      in live Hindi names). Column names checked against 003:
--      sbp_business_categories(code PK, macro_code FK -> macro code,
--      name_en, name_hi, emoji, description, module_profile,
--      display_order, is_active, created_at) and the 108 §13 seed.
--
-- PREREQUISITES: 003 (category tables) must have run. 108 is NOT required
--   (its rows are upserted here too), but running 109 after 108 is the
--   expected order. If the tables/columns are missing this file raises a
--   clear exception instead of silently skipping — a silent skip is how
--   the taxonomy seam survived 108.
--
-- IDEMPOTENT: safe to re-run. Upserts converge to the same rows; the
--   Hindi-name UPDATEs set the same values every time.
--
-- NOTE: display_order for the healthcare pharmacy rows is 17/18/19
--   (after clinic..counselling 10..16 from 003) and wholesale_pharmacy
--   is 15 (after distributor..importer 10..14), replacing the 108
--   141..143 orders so the rows sort inside their macro list instead of
--   after every other macro's rows. Ordering only; no behaviour change.
--
-- ROLLBACK (only if no shop has shop_type 'jan_aushadhi' yet):
--   UPDATE sbp_business_categories SET macro_code = 'retail',
--          display_order = 14 WHERE code = 'pharmacy';
--   DELETE FROM sbp_business_categories WHERE code = 'jan_aushadhi';
--   -- hospital_pharmacy / wholesale_pharmacy predate 109 (108); leave them.
-- ════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 0. Preflight: fail loudly if the 003 schema is not there ───────────
DO $$
BEGIN
  IF to_regclass('public.sbp_macro_categories') IS NULL
     OR to_regclass('public.sbp_business_categories') IS NULL THEN
    RAISE EXCEPTION '109: sbp_macro_categories / sbp_business_categories not found — run migration 003 first.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'sbp_business_categories'
       AND column_name = 'name_hi'
  ) THEN
    RAISE EXCEPTION '109: sbp_business_categories.name_hi not found — schema differs from 003, review before running.';
  END IF;
END $$;

-- ── 1. FK targets: healthcare + wholesale macros must exist ────────────
-- DO NOTHING on conflict: existing macro rows (names, order) untouched.
INSERT INTO sbp_macro_categories (code, name_en, name_hi, emoji, description, display_order) VALUES
  ('healthcare', 'Healthcare',
     U&'\0938\094D\0935\093E\0938\094D\0925\094D\092F \0938\0947\0935\093E',
     U&'\+01F3E5', 'Clinics, dentists, opticians, vets, labs, pharmacies', 40),
  ('wholesale', 'Wholesale / B2B',
     U&'\0925\094B\0915 \0935\094D\092F\093E\092A\093E\0930',
     U&'\+01F4E6', 'Distributors, mandi, manufacturers, stockists', 70)
ON CONFLICT (code) DO NOTHING;

-- ── 2. Pharmacy rows: move 'pharmacy' to healthcare, ensure the rest ──
-- ON CONFLICT DO UPDATE (not DO NOTHING): re-running, or a row seeded by
-- 003/108 with the old macro/order/mojibake name, converges to the values
-- below. Codes are stable; shops.shop_type needs no migration.
INSERT INTO sbp_business_categories
  (code, macro_code, name_en, name_hi, emoji, description, module_profile, display_order, is_active)
VALUES
  ('pharmacy', 'healthcare', 'Pharmacy / Medical Store',
     U&'\092B\093E\0930\094D\092E\0947\0938\0940 / \0926\0935\093E',
     U&'\+01F48A',
     'Retail medical store / chemist', 'pharmacy', 17, true),
  ('hospital_pharmacy', 'healthcare', 'Hospital Pharmacy',
     U&'\0905\0938\094D\092A\0924\093E\0932 \092B\093E\0930\094D\092E\0947\0938\0940',
     U&'\+01F3E5',
     'Pharmacy inside a hospital', 'pharmacy', 18, true),
  ('jan_aushadhi', 'healthcare', 'Jan Aushadhi Store',
     U&'\091C\0928 \0914\0937\0927\093F \0938\094D\091F\094B\0930',
     U&'\+01F48A',
     'Jan Aushadhi generic medicine store', 'pharmacy', 19, true),
  ('wholesale_pharmacy', 'wholesale', 'Wholesale Pharmacy / Distributor',
     U&'\0925\094B\0915 \0926\0935\093E \0935\093F\0924\0930\0915',
     U&'\+01F4E6',
     'Wholesale medicine distributor / stockist', 'pharmacy', 15, true)
ON CONFLICT (code) DO UPDATE SET
  macro_code     = EXCLUDED.macro_code,
  name_en        = EXCLUDED.name_en,
  name_hi        = EXCLUDED.name_hi,
  emoji          = EXCLUDED.emoji,
  description    = EXCLUDED.description,
  module_profile = EXCLUDED.module_profile,
  display_order  = EXCLUDED.display_order,
  is_active      = EXCLUDED.is_active;

-- ── 3. Mojibake fix for the remaining 108 pharmacy-profile rows ───────
-- name_hi + emoji only: their macro, order and English name are left as
-- seeded/customised. Rows that do not exist are simply not updated.
UPDATE sbp_business_categories AS bc
   SET name_hi = v.name_hi,
       emoji   = v.emoji
  FROM (VALUES
    ('pharmacy_chain',
       U&'\092B\093E\0930\094D\092E\0947\0938\0940 \091A\0947\0928', U&'\+01F48A'),
    ('ayurvedic_medical_store',
       U&'\0906\092F\0941\0930\094D\0935\0947\0926\093F\0915 \0926\0935\093E \0926\0941\0915\093E\0928', U&'\+01F33F'),
    ('homeopathic_medical_store',
       U&'\0939\094B\092E\094D\092F\094B\092A\0948\0925\093F\0915 \0926\0935\093E \0926\0941\0915\093E\0928', U&'\+01F9EA'),
    ('veterinary_pharmacy',
       U&'\092A\0936\0941 \0926\0935\093E \0926\0941\0915\093E\0928', U&'\+01F43E'),
    ('online_pharmacy',
       U&'\0911\0928\0932\093E\0907\0928 \092B\093E\0930\094D\092E\0947\0938\0940', U&'\+01F310')
  ) AS v(code, name_hi, emoji)
 WHERE bc.code = v.code;

COMMIT;

-- ════════════════════════════════════════════════════════════════════════
-- AFTER RUNNING — verify:
--   SELECT code, macro_code, name_en, name_hi, module_profile,
--          display_order, is_active
--     FROM sbp_business_categories
--    WHERE module_profile = 'pharmacy' ORDER BY macro_code, display_order;
--   -- expect: pharmacy/healthcare/17, hospital_pharmacy/healthcare/18,
--   --         jan_aushadhi/healthcare/19, wholesale_pharmacy/wholesale/15,
--   --         plus any 108 rows, Hindi names readable (not mojibake).
--   SELECT shop_type, count(*) FROM shops
--    WHERE shop_type LIKE '%pharmacy%' OR shop_type = 'jan_aushadhi'
--    GROUP BY shop_type;
--   -- existing shops unchanged: same codes, same counts as before 109.
--   -- Signup check: Healthcare list now shows Pharmacy / Medical Store,
--   -- Hospital Pharmacy, Jan Aushadhi Store; Retail no longer shows it;
--   -- Wholesale shows Wholesale Pharmacy / Distributor.
-- ════════════════════════════════════════════════════════════════════════
