-- Pharmacy modules were seeded 'soon' in 003 and clinic modules leaked in.
-- Activate pharmacy modules, remove clinic modules from pharmacy profile.
BEGIN;
INSERT INTO sbp_module_profiles (profile, module_code, status, badge, display_order) VALUES
  ('pharmacy','pharmacy_dashboard','active',NULL,65),
  ('pharmacy','pharmacy_pos','active',NULL,66),
  ('pharmacy','drug_db','active',NULL,70),
  ('pharmacy','prescriptions','active',NULL,75),
  ('pharmacy','pharmacy_purchase','active',NULL,80),
  ('pharmacy','expiry_alerts','active',NULL,85),
  ('pharmacy','pharmacy_profile','active',NULL,90),
  ('pharmacy','pharmacy_public','active',NULL,95)
ON CONFLICT (profile, module_code) DO UPDATE SET status='active', badge=NULL, display_order=EXCLUDED.display_order;
DELETE FROM sbp_module_profiles WHERE profile='pharmacy'
  AND module_code IN ('appointments','services','patients','customer_history','recurring');
COMMIT;
