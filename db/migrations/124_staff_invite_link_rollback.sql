-- Rollback for 124_staff_invite_link.sql (drops only the two RPCs;
-- shop_users rows already linked stay linked).
DROP FUNCTION IF EXISTS public.sbp_claim_staff_link();
DROP FUNCTION IF EXISTS public.sbp_link_staff(uuid, text, text, text);
