-- Rollback 132: drops enquiry inbox + dish cost. WARNING: deletes all
-- website_enquiries rows and entered dish costs. Export first if needed.
-- sbp_services_upsert/list_admin revert to migration 067/010 definitions
-- (re-run those files after this rollback if menu saving breaks).
BEGIN;
DROP FUNCTION IF EXISTS public.sbp_website_enquiry_submit(uuid,text,text,text,text);
DROP TABLE IF EXISTS public.website_enquiries;
ALTER TABLE public.sbp_services DROP COLUMN IF EXISTS cost_price;
COMMIT;
