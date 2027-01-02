-- Rollback for 130_suppliers_purchases.sql
-- Drops purchases/purchase_items and the r130 policies.
-- suppliers table and its columns are LEFT IN PLACE on purpose:
-- suppliers may have existed before 130 (migration 118 references it)
-- and dropping it would destroy the supplier book. Remove manually
-- only if you are certain it was created by 130 and is empty.

BEGIN;

DROP TABLE IF EXISTS public.purchase_items;
DROP TABLE IF EXISTS public.purchases;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['suppliers'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS r130_%s_member ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS r130_%s_write_ins ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS r130_%s_write_upd ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS r130_%s_write_del ON public.%I', t, t);
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
