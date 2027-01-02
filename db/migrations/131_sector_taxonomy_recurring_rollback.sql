-- 131 rollback — drops recurring tables + touch function.
-- WARNING: this deletes server-side recurring plans/payments.
-- Export first if real fees were entered:
--   SELECT * FROM public.recurring_plans;
--   SELECT * FROM public.recurring_payments;
-- Taxonomy rows seeded/aligned by 131 are deliberately LEFT in place:
-- shops.shop_type may FK-reference them, and the corrected macros are
-- the canonical ones. To revert a single code manually, e.g.:
--   UPDATE sbp_business_categories SET macro_code='retail'
--    WHERE code IN ('pharmacy_chain','ayurvedic_medical_store',
--                   'homeopathic_medical_store','veterinary_pharmacy');
BEGIN;
DROP TABLE IF EXISTS public.recurring_payments;
DROP TABLE IF EXISTS public.recurring_plans;
DROP FUNCTION IF EXISTS public.sbp_recurring_touch();
COMMIT;
NOTIFY pgrst, 'reload schema';
