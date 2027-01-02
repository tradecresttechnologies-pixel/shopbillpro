-- 130: Supplier book + general purchases, server-backed per shop
-- (2027-01-02 overall audit §4.6: supplier book was localStorage-only,
-- global across shops, sync errors ignored; no general purchase/ITC
-- system — pharmacy_purchases existed, generalise the pattern).
--
-- Defensive by design:
-- * suppliers may already exist live (migration 118 references it, and
--   pharmacy-data.js reads suppliers.id/balance/name/shop_id), so this
--   file CREATEs only if missing and ADDs any missing columns.
-- * purchases / purchase_items are new (pharmacy keeps its own
--   pharmacy_purchases / pharmacy_purchase_items — untouched).
-- * Unique indexes are wrapped: pre-existing duplicate rows produce a
--   NOTICE and skip that index instead of failing the whole migration.
--   The app also blocks duplicate invoices before insert.
-- * RLS: permissive shop-member policies (owner OR active shop_users
--   member, mirroring the existing shop pattern) PLUS restrictive
--   write policies when sbp_has_role() from migration 118 exists
--   (owner always; manager/pharmacist write; cashier/viewer cannot
--   write supplier/purchase rows — same class as 118 suppliers).
-- Rollback: 130_suppliers_purchases_rollback.sql

BEGIN;

-- ── suppliers ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE col text; ddl text;
BEGIN
  FOR col, ddl IN SELECT * FROM (VALUES
    ('shop_id',          'uuid'),
    ('name',             'text'),
    ('phone',            'text'),
    ('whatsapp',         'text'),
    ('email',            'text'),
    ('city',             'text'),
    ('address',          'text'),
    ('gstin',            'text'),
    ('type',             'text'),
    ('products_supplied','text'),
    ('credit_limit',     'numeric NOT NULL DEFAULT 0'),
    ('balance',          'numeric NOT NULL DEFAULT 0'),
    ('payments',         'jsonb NOT NULL DEFAULT ''[]''::jsonb'),
    ('is_active',        'boolean NOT NULL DEFAULT true'),
    ('created_at',       'timestamptz NOT NULL DEFAULT now()'),
    ('updated_at',       'timestamptz NOT NULL DEFAULT now()')
  ) AS t(c, d) LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'suppliers'
                      AND column_name = col) THEN
      EXECUTE format('ALTER TABLE public.suppliers ADD COLUMN %I %s', col, ddl);
      RAISE NOTICE '130: suppliers.% added', col;
    END IF;
  END LOOP;
END $$;

-- ── purchases (general; pharmacy_purchases stays separate) ───────
CREATE TABLE IF NOT EXISTS public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name text NOT NULL DEFAULT '',
  supplier_gstin text,
  invoice_no text,
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  supply_type text NOT NULL DEFAULT 'intra',
  taxable_amount numeric NOT NULL DEFAULT 0,
  cgst_amount numeric NOT NULL DEFAULT 0,
  sgst_amount numeric NOT NULL DEFAULT 0,
  igst_amount numeric NOT NULL DEFAULT 0,
  total_amount numeric NOT NULL DEFAULT 0,
  paid_amount numeric NOT NULL DEFAULT 0,
  payment_mode text,
  status text NOT NULL DEFAULT 'received',
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  purchase_id uuid NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  product_id uuid,
  item_name text NOT NULL DEFAULT '',
  barcode text,
  hsn text,
  qty numeric NOT NULL DEFAULT 0,
  unit text,
  cost_price numeric NOT NULL DEFAULT 0,
  mrp numeric,
  selling_price numeric,
  gst_rate numeric NOT NULL DEFAULT 0,
  taxable_amount numeric NOT NULL DEFAULT 0,
  cgst_amount numeric NOT NULL DEFAULT 0,
  sgst_amount numeric NOT NULL DEFAULT 0,
  igst_amount numeric NOT NULL DEFAULT 0,
  line_total numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_shop ON public.suppliers (shop_id);
CREATE INDEX IF NOT EXISTS idx_purchases_shop_date
  ON public.purchases (shop_id, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase
  ON public.purchase_items (purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_shop
  ON public.purchase_items (shop_id);

-- Duplicate-invoice guard: same invoice number from the same supplier
-- in the same shop can be entered only once (stock/ITC double-count).
DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_purchases_shop_supplier_invoice
      ON public.purchases (shop_id, supplier_id, lower(invoice_no))
      WHERE supplier_id IS NOT NULL AND invoice_no IS NOT NULL AND invoice_no <> '';
  EXCEPTION WHEN others THEN
    RAISE NOTICE '130: uq_purchases_shop_supplier_invoice skipped (%)', SQLERRM;
  END;
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_purchases_shop_suppliername_invoice
      ON public.purchases (shop_id, lower(supplier_name), lower(invoice_no))
      WHERE invoice_no IS NOT NULL AND invoice_no <> '';
  EXCEPTION WHEN others THEN
    RAISE NOTICE '130: uq_purchases_shop_suppliername_invoice skipped (%)', SQLERRM;
  END;
END $$;

-- ── RLS ──────────────────────────────────────────────────────────
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['suppliers','purchases','purchase_items'] LOOP
    -- Permissive shop-member access (mirrors existing shop pattern).
    EXECUTE format('DROP POLICY IF EXISTS r130_%s_member ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY r130_%s_member ON public.%I FOR ALL TO authenticated '
      'USING (EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = auth.uid()) '
      '       OR EXISTS (SELECT 1 FROM public.shop_users su WHERE su.shop_id = %I.shop_id '
      '                  AND su.user_id = auth.uid() AND su.is_active = true)) '
      'WITH CHECK (EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id AND s.owner_id = auth.uid()) '
      '       OR EXISTS (SELECT 1 FROM public.shop_users su WHERE su.shop_id = %I.shop_id '
      '                  AND su.user_id = auth.uid() AND su.is_active = true))',
      t, t, t, t);
    -- Restrictive write gate (ANDs with permissive): owner always,
    -- manager/pharmacist may write; cashier/viewer/others read-only.
    -- Only when migration 118 helpers exist.
    IF to_regprocedure('public.sbp_has_role(uuid,text[])') IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS r130_%s_write_ins ON public.%I', t, t);
      EXECUTE format('DROP POLICY IF EXISTS r130_%s_write_upd ON public.%I', t, t);
      EXECUTE format('DROP POLICY IF EXISTS r130_%s_write_del ON public.%I', t, t);
      EXECUTE format(
        'CREATE POLICY r130_%s_write_ins ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated '
        'WITH CHECK (public.sbp_has_role(shop_id, ARRAY[''manager'',''pharmacist'']))', t, t);
      EXECUTE format(
        'CREATE POLICY r130_%s_write_upd ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated '
        'USING (public.sbp_has_role(shop_id, ARRAY[''manager'',''pharmacist''])) '
        'WITH CHECK (public.sbp_has_role(shop_id, ARRAY[''manager'',''pharmacist'']))', t, t);
      EXECUTE format(
        'CREATE POLICY r130_%s_write_del ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated '
        'USING (public.sbp_has_role(shop_id, ARRAY[''manager'']))', t, t);
    ELSE
      RAISE NOTICE '130: sbp_has_role not found (migration 118 not run?) — restrictive write policies skipped for %', t;
    END IF;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
