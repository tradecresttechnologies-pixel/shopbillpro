-- ════════════════════════════════════════════════════════════════════════
-- 108_pharmacy_vertical.sql — ShopBillPro Pharmacy vertical (schema only)
-- ════════════════════════════════════════════════════════════════════════
-- ADDITIVE ONLY. Creates new pharmacy_* tables, indexes, an updated_at
-- trigger function, RLS policies on the NEW tables, and (if present)
-- pharmacy sub-type rows in sbp_business_categories. It does not alter,
-- rename or drop any existing table/column/policy, and it inserts no
-- shop, medicine or patient data.
--
-- ⚠️  SEPARATE DEPLOY STEP — DO NOT RUN BLINDLY ON PRODUCTION.
--     1. Review live pg_policies FIRST (query below) and confirm how the
--        app really accesses Supabase (authenticated user session vs
--        service_role RPCs/edge functions). The policies here follow the
--        existing convention found in 062_restaurant_tables.sql:
--        owner (shops.owner_id = auth.uid()) OR active staff
--        (shop_users.user_id = auth.uid() AND is_active = true).
--        They deliberately do NOT depend on public.sbp_can_access_shop()
--        from 107_phase0_rls_admin.sql, because 107 is written but not
--        yet run; if/when 107 lands, its helpers can replace the inline
--        subqueries in a later migration. Permissive policies OR
--        together, so also confirm no pre-existing policy on these new
--        table names already grants wider access.
--     2. Run manually in the Supabase SQL Editor (ideally staging first),
--        as its own deploy step, separate from the app-code deploy.
--     3. Smoke-test as a shop owner, as active staff, as a second shop's
--        owner (must see nothing), and logged out (anon must see only
--        published pharmacy_public_snapshots rows — see §12 note).
--
-- BEFORE RUNNING — snapshot what exists today:
--   SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
--     FROM pg_policies WHERE schemaname = 'public'
--      AND tablename LIKE 'pharmacy\_%' ORDER BY tablename, policyname;
--   SELECT relname, relrowsecurity, relforcerowsecurity
--     FROM pg_class WHERE relnamespace = 'public'::regnamespace
--      AND relkind = 'r' AND relname LIKE 'pharmacy\_%' ORDER BY relname;
--
-- CONVENTIONS FOLLOWED (checked in 003_business_categories.sql,
-- 105_seo_phase1.sql, 062_restaurant_tables.sql, 008_public_shop_page.sql):
--   * Shop table is `shops`; shop scope is
--       shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE
--   * id uuid PRIMARY KEY DEFAULT gen_random_uuid()
--   * created_at / updated_at timestamptz NOT NULL DEFAULT now()
--   * sbp_business_categories(code PK, macro_code FK, name_en, name_hi,
--     emoji, module_profile, display_order); 'pharmacy' already exists
--     there (retail macro, module_profile 'pharmacy') — §13 only adds
--     sub-types, ON CONFLICT DO NOTHING, and only if the table exists.
--
-- DESIGN NOTES
--   * Every table carries shop_id, including child tables, and child FKs
--     are composite (shop_id, parent_id) -> parent(shop_id, id) so a row
--     can never point at another shop's medicine/batch/prescription.
--   * Composite FKs use ON DELETE NO ACTION (never SET NULL, which would
--     also null the NOT NULL shop_id): a medicine/batch/prescription/
--     pharmacist referenced by purchase or register history cannot be
--     hard-deleted — deactivate it instead.
--   * bill_id on the sales register is a plain uuid with NO foreign key:
--     the bills table shape was not verified for this migration. Add the
--     FK in a later migration once bills(id) is confirmed live.
--   * pharmacy_sales_register and pharmacy_publish_log are append-only
--     for authenticated users (SELECT/INSERT/UPDATE for the register so a
--     wrong entry can be voided, never DELETE; SELECT/INSERT only for
--     the publish log). Corrections are voids/new rows, not erasures —
--     that is the point of an H1/X register.
--   * Money is numeric(12,2), quantities numeric(12,3) (strip/tablet
--     fractions), prices and totals are CHECKed >= 0.
--
-- ROLLBACK (drops ONLY what this file added; destroys pharmacy data):
--   DROP TABLE IF EXISTS pharmacy_publish_log, pharmacy_public_snapshots,
--     pharmacy_sales_register, pharmacy_prescriptions,
--     pharmacy_purchase_items, pharmacy_purchases, pharmacy_batches,
--     pharmacy_medicines, pharmacy_pharmacists, pharmacy_licences,
--     pharmacy_profiles CASCADE;
--   DROP FUNCTION IF EXISTS sbp_pharmacy_set_updated_at();
--   -- Category sub-types, if seeded and unused by any shop:
--   -- DELETE FROM sbp_business_categories WHERE code IN
--   --   ('pharmacy_chain','hospital_pharmacy','wholesale_pharmacy',
--   --    'ayurvedic_medical_store','homeopathic_medical_store',
--   --    'veterinary_pharmacy','online_pharmacy');
--
-- Idempotent: safe to re-run (IF NOT EXISTS / DROP POLICY IF EXISTS /
-- ON CONFLICT DO NOTHING throughout).
-- ════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 0. updated_at trigger helper ────────────────────────────────────────
CREATE OR REPLACE FUNCTION sbp_pharmacy_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ── 1. Pharmacy profile (one per shop) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS pharmacy_profiles (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                     uuid NOT NULL UNIQUE REFERENCES shops(id) ON DELETE CASCADE,
  legal_name                  text,
  display_name                text,
  pharmacy_type               text NOT NULL DEFAULT 'retail'
    CHECK (pharmacy_type IN ('retail','chain','hospital','wholesale',
                             'online','ayurvedic','homeopathic',
                             'veterinary','surgical_supplies','other')),
  gstin                       text,
  address_line                text,
  city                        text,
  state                       text,
  pincode                     text CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'),
  phone                       text,
  whatsapp                    text,
  email                       text,
  opening_hours               jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_24x7                     boolean NOT NULL DEFAULT false,
  home_delivery               boolean NOT NULL DEFAULT false,
  accepts_prescription_upload boolean NOT NULL DEFAULT false,
  public_page_enabled         boolean NOT NULL DEFAULT false,
  settings                    jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active                   boolean NOT NULL DEFAULT true,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id)
);

-- ── 2. Drug / trade licences ────────────────────────────────────────────
-- Indian forms: 20/21 retail, 20B/21B wholesale, 20F/21F Schedule X,
-- 20C/21C restricted licence. Status is owner-maintained; expiry alerts
-- read expires_on, they do not flip status automatically.
CREATE TABLE IF NOT EXISTS pharmacy_licences (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id           uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  licence_type      text NOT NULL
    CHECK (licence_type IN ('form_20','form_20b','form_20c','form_20f',
                            'form_21','form_21b','form_21c','form_21f',
                            'fssai','trade','other')),
  licence_number    text NOT NULL CHECK (length(trim(licence_number)) > 0),
  issuing_authority text,
  premises_address  text,
  issued_on         date,
  expires_on        date,
  status            text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','pending','expired','suspended','surrendered')),
  is_primary        boolean NOT NULL DEFAULT false,
  document_url      text,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, licence_type, licence_number),
  UNIQUE (shop_id, id),
  CHECK (issued_on IS NULL OR expires_on IS NULL OR expires_on > issued_on)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_licences_primary
  ON pharmacy_licences(shop_id) WHERE is_primary = true;
CREATE INDEX IF NOT EXISTS idx_pharmacy_licences_shop_expiry
  ON pharmacy_licences(shop_id, expires_on) WHERE status = 'active';

-- ── 3. Pharmacists ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pharmacy_pharmacists (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                   uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id                   uuid,  -- optional link to an app login; no FK (auth schema not assumed)
  full_name                 text NOT NULL CHECK (length(trim(full_name)) > 0),
  qualification             text
    CHECK (qualification IS NULL OR qualification IN
           ('d_pharm','b_pharm','m_pharm','pharm_d','other')),
  registration_number       text,
  state_council             text,
  registration_valid_from   date,
  registration_valid_until  date,
  role                      text NOT NULL DEFAULT 'pharmacist'
    CHECK (role IN ('pharmacist_in_charge','pharmacist','assistant','trainee')),
  is_pharmacist_in_charge   boolean NOT NULL DEFAULT false,
  phone                     text,
  email                     text,
  is_active                 boolean NOT NULL DEFAULT true,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  CHECK (registration_valid_from IS NULL OR registration_valid_until IS NULL
         OR registration_valid_until >= registration_valid_from)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_pharmacists_reg
  ON pharmacy_pharmacists(shop_id, registration_number)
  WHERE registration_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_pharmacists_in_charge
  ON pharmacy_pharmacists(shop_id)
  WHERE is_pharmacist_in_charge = true AND is_active = true;
CREATE INDEX IF NOT EXISTS idx_pharmacy_pharmacists_shop
  ON pharmacy_pharmacists(shop_id) WHERE is_active = true;

-- ── 4. Medicines (catalogue master, per shop) ───────────────────────────
-- schedule: OTC / H / H1 / X / C. prescription_required is GENERATED so
-- it can never disagree with the schedule: anything non-OTC needs a
-- prescription. Batch-level MRP/price live on pharmacy_batches; the
-- prices here are catalogue defaults only.
CREATE TABLE IF NOT EXISTS pharmacy_medicines (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id               uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name                  text NOT NULL CHECK (length(trim(name)) > 0),
  generic_name          text,   -- salt / composition, e.g. 'Paracetamol'
  brand                 text,
  manufacturer          text,
  marketer              text,
  dosage_form           text
    CHECK (dosage_form IS NULL OR dosage_form IN
           ('tablet','capsule','syrup','suspension','injection','drops',
            'cream','ointment','gel','powder','inhaler','solution',
            'device','other')),
  strength              text,   -- e.g. '500 mg', '10 ml'
  pack_size             text,   -- e.g. '10 tablets', '100 ml bottle'
  pack_qty              numeric(12,3) CHECK (pack_qty IS NULL OR pack_qty > 0),
  unit                  text NOT NULL DEFAULT 'strip',
  schedule              text NOT NULL DEFAULT 'OTC'
    CHECK (schedule IN ('OTC','H','H1','X','C')),
  prescription_required boolean GENERATED ALWAYS AS (schedule <> 'OTC') STORED,
  category              text,
  hsn_code              text,
  gst_rate              numeric(5,2) NOT NULL DEFAULT 0
    CHECK (gst_rate >= 0 AND gst_rate <= 100),
  mrp                   numeric(12,2) CHECK (mrp IS NULL OR mrp >= 0),
  selling_price         numeric(12,2) CHECK (selling_price IS NULL OR selling_price >= 0),
  barcode               text,
  sku                   text,
  storage_requirement   text NOT NULL DEFAULT 'room_temperature'
    CHECK (storage_requirement IN ('room_temperature','refrigerated',
                                   'frozen','protect_from_light','other')),
  cold_chain            boolean NOT NULL DEFAULT false,
  reorder_level         numeric(12,3) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  is_active             boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  CHECK (mrp IS NULL OR selling_price IS NULL OR mrp = 0 OR selling_price <= mrp)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_medicines_sku
  ON pharmacy_medicines(shop_id, sku) WHERE sku IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_medicines_barcode
  ON pharmacy_medicines(shop_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pharmacy_medicines_shop_schedule
  ON pharmacy_medicines(shop_id, schedule) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_pharmacy_medicines_shop_name
  ON pharmacy_medicines(shop_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_pharmacy_medicines_shop_generic
  ON pharmacy_medicines(shop_id, lower(generic_name)) WHERE generic_name IS NOT NULL;

-- ── 5. Batches (stock + expiry, per medicine) ───────────────────────────
-- expiry_date has no "> today" check on purpose: expired stock must still
-- be recordable (quarantine/return/write-off). Sellability is an app/RPC
-- rule (status = 'available' AND expiry_date > current_date), backed by
-- the partial index below.
CREATE TABLE IF NOT EXISTS pharmacy_batches (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id           uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  medicine_id       uuid NOT NULL,
  batch_number      text NOT NULL CHECK (length(trim(batch_number)) > 0),
  mfg_date          date,
  expiry_date       date NOT NULL,
  quantity_on_hand  numeric(12,3) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  quantity_reserved numeric(12,3) NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
  purchase_price    numeric(12,2) CHECK (purchase_price IS NULL OR purchase_price >= 0),
  mrp               numeric(12,2) CHECK (mrp IS NULL OR mrp >= 0),
  selling_price     numeric(12,2) CHECK (selling_price IS NULL OR selling_price >= 0),
  supplier_name     text,
  storage_location  text,   -- rack / bin / fridge shelf
  status            text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','quarantined','expired','recalled',
                      'returned','damaged','depleted')),
  received_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (medicine_id, batch_number),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, medicine_id)
    REFERENCES pharmacy_medicines(shop_id, id) ON DELETE CASCADE,
  CHECK (mfg_date IS NULL OR expiry_date > mfg_date),
  CHECK (quantity_reserved <= quantity_on_hand),
  CHECK (mrp IS NULL OR selling_price IS NULL OR mrp = 0 OR selling_price <= mrp)
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_batches_shop_expiry
  ON pharmacy_batches(shop_id, expiry_date)
  WHERE status = 'available' AND quantity_on_hand > 0;
CREATE INDEX IF NOT EXISTS idx_pharmacy_batches_medicine
  ON pharmacy_batches(shop_id, medicine_id, expiry_date);

-- ── 6. Purchases (supplier invoices) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS pharmacy_purchases (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                 uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  supplier_name           text NOT NULL CHECK (length(trim(supplier_name)) > 0),
  supplier_gstin          text,
  supplier_licence_number text,
  invoice_number          text,
  invoice_date            date,
  purchase_date           date NOT NULL DEFAULT current_date,
  subtotal                numeric(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount              numeric(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  discount_amount         numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount            numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  amount_paid             numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  payment_status          text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid','partial','paid')),
  status                  text NOT NULL DEFAULT 'received'
    CHECK (status IN ('draft','received','cancelled','returned')),
  notes                   text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  CHECK (amount_paid <= total_amount)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_purchases_invoice
  ON pharmacy_purchases(shop_id, lower(supplier_name), invoice_number)
  WHERE invoice_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pharmacy_purchases_shop_date
  ON pharmacy_purchases(shop_id, purchase_date DESC);

-- ── 7. Purchase items ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pharmacy_purchase_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id       uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  purchase_id   uuid NOT NULL,
  medicine_id   uuid NOT NULL,
  batch_id      uuid,   -- set once the received batch row is created
  batch_number  text,   -- as printed on the supplier invoice
  expiry_date   date,
  quantity      numeric(12,3) NOT NULL CHECK (quantity > 0),
  free_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (free_quantity >= 0),
  unit_cost     numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  mrp           numeric(12,2) CHECK (mrp IS NULL OR mrp >= 0),
  gst_rate      numeric(5,2) NOT NULL DEFAULT 0
    CHECK (gst_rate >= 0 AND gst_rate <= 100),
  discount_pct  numeric(5,2) NOT NULL DEFAULT 0
    CHECK (discount_pct >= 0 AND discount_pct <= 100),
  line_total    numeric(12,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  UNIQUE (purchase_id, medicine_id, batch_number),
  FOREIGN KEY (shop_id, purchase_id)
    REFERENCES pharmacy_purchases(shop_id, id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id, medicine_id)
    REFERENCES pharmacy_medicines(shop_id, id) ON DELETE NO ACTION,
  FOREIGN KEY (shop_id, batch_id)
    REFERENCES pharmacy_batches(shop_id, id) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_purchase_items_purchase
  ON pharmacy_purchase_items(shop_id, purchase_id);
CREATE INDEX IF NOT EXISTS idx_pharmacy_purchase_items_medicine
  ON pharmacy_purchase_items(shop_id, medicine_id);

-- ── 8. Prescriptions ────────────────────────────────────────────────────
-- Patient/prescriber details only — no government ID numbers by design.
CREATE TABLE IF NOT EXISTS pharmacy_prescriptions (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                    uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  patient_name               text NOT NULL CHECK (length(trim(patient_name)) > 0),
  patient_phone              text,
  patient_age                integer CHECK (patient_age IS NULL
                                           OR (patient_age >= 0 AND patient_age <= 150)),
  patient_gender             text
    CHECK (patient_gender IS NULL OR patient_gender IN ('male','female','other')),
  patient_address            text,
  doctor_name                text,
  doctor_registration_number text,
  doctor_speciality          text,
  prescription_date          date,
  valid_until                date,
  source                     text NOT NULL DEFAULT 'walk_in'
    CHECK (source IN ('walk_in','upload','whatsapp','online','phone')),
  file_url                   text,
  status                     text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','under_review','approved',
                      'partially_dispensed','dispensed','rejected',
                      'expired','cancelled')),
  verified_by_pharmacist_id  uuid,
  verified_at                timestamptz,
  notes                      text,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, verified_by_pharmacist_id)
    REFERENCES pharmacy_pharmacists(shop_id, id) ON DELETE NO ACTION,
  CHECK (prescription_date IS NULL OR valid_until IS NULL
         OR valid_until >= prescription_date)
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_prescriptions_shop_status
  ON pharmacy_prescriptions(shop_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pharmacy_prescriptions_shop_phone
  ON pharmacy_prescriptions(shop_id, patient_phone) WHERE patient_phone IS NOT NULL;

-- ── 9. Sales register (prescription / Schedule H1 / Schedule X) ─────────
-- One row per dispensed line that must be register-recorded. Schedule and
-- batch/expiry/manufacturer are snapshots: the register must still read
-- correctly if the medicine master is edited later.
-- H1/X rows must carry patient, prescriber and dispensing pharmacist —
-- enforced by CHECK, not left to the app.
CREATE TABLE IF NOT EXISTS pharmacy_sales_register (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                   uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  register_type             text NOT NULL
    CHECK (register_type IN ('prescription','H1','X','general')),
  schedule                  text NOT NULL
    CHECK (schedule IN ('OTC','H','H1','X','C')),
  dispensed_at              timestamptz NOT NULL DEFAULT now(),
  bill_id                   uuid,   -- no FK: bills shape not verified (see header)
  bill_number               text,
  prescription_id           uuid,
  medicine_id               uuid,
  medicine_name             text NOT NULL CHECK (length(trim(medicine_name)) > 0),
  manufacturer              text,
  batch_id                  uuid,
  batch_number              text,
  expiry_date               date,
  quantity                  numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_price                numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_amount              numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  patient_name              text,
  patient_address           text,
  patient_phone             text,
  prescriber_name           text,
  prescriber_address        text,
  prescriber_registration   text,
  pharmacist_id             uuid,
  pharmacist_name           text,   -- snapshot of who dispensed
  is_void                   boolean NOT NULL DEFAULT false,
  void_reason               text,
  voided_at                 timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, prescription_id)
    REFERENCES pharmacy_prescriptions(shop_id, id) ON DELETE NO ACTION,
  FOREIGN KEY (shop_id, medicine_id)
    REFERENCES pharmacy_medicines(shop_id, id) ON DELETE NO ACTION,
  FOREIGN KEY (shop_id, batch_id)
    REFERENCES pharmacy_batches(shop_id, id) ON DELETE NO ACTION,
  FOREIGN KEY (shop_id, pharmacist_id)
    REFERENCES pharmacy_pharmacists(shop_id, id) ON DELETE NO ACTION,
  CHECK (
    (schedule = 'H1' AND register_type = 'H1')
    OR (schedule = 'X' AND register_type = 'X')
    OR (schedule IN ('OTC','H','C')
        AND register_type IN ('prescription','general'))
  ),
  CHECK (register_type NOT IN ('H1','X') OR (
    patient_name IS NOT NULL AND length(trim(patient_name)) > 0
    AND prescriber_name IS NOT NULL AND length(trim(prescriber_name)) > 0
    AND pharmacist_id IS NOT NULL
  )),
  CHECK (is_void = false OR void_reason IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_register_shop_type_date
  ON pharmacy_sales_register(shop_id, register_type, dispensed_at DESC);
CREATE INDEX IF NOT EXISTS idx_pharmacy_register_shop_prescription
  ON pharmacy_sales_register(shop_id, prescription_id)
  WHERE prescription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pharmacy_register_shop_bill
  ON pharmacy_sales_register(shop_id, bill_number) WHERE bill_number IS NOT NULL;

-- ── 10. Public snapshots (what the public shop page may show) ───────────
-- payload must contain ONLY public-safe data (name, hours, services,
-- licence display info the owner chose to publish). Never patient,
-- prescription, purchase-price or register data — anon can read
-- published rows (see §12).
CREATE TABLE IF NOT EXISTS pharmacy_public_snapshots (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id          uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  snapshot_version integer NOT NULL DEFAULT 1 CHECK (snapshot_version > 0),
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_hash      text,
  is_published     boolean NOT NULL DEFAULT false,
  generated_at     timestamptz NOT NULL DEFAULT now(),
  published_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, snapshot_version),
  UNIQUE (shop_id, id),
  CHECK (is_published = false OR published_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pharmacy_snapshots_published
  ON pharmacy_public_snapshots(shop_id) WHERE is_published = true;
CREATE INDEX IF NOT EXISTS idx_pharmacy_snapshots_shop
  ON pharmacy_public_snapshots(shop_id, snapshot_version DESC);

-- ── 11. Publish log ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pharmacy_publish_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id      uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  snapshot_id  uuid,
  action       text NOT NULL
    CHECK (action IN ('publish','unpublish','regenerate','failed')),
  status       text NOT NULL DEFAULT 'success'
    CHECK (status IN ('pending','success','failed')),
  channel      text NOT NULL DEFAULT 'website',
  message      text,
  error_detail text,
  published_by uuid,   -- app user id if known; no FK (auth schema not assumed)
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id),
  FOREIGN KEY (shop_id, snapshot_id)
    REFERENCES pharmacy_public_snapshots(shop_id, id) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_publish_log_shop
  ON pharmacy_publish_log(shop_id, created_at DESC);

-- ── 12. updated_at triggers + RLS ───────────────────────────────────────
-- Policy convention (062_restaurant_tables.sql): authenticated owner or
-- active shop_users member, scoped by shop_id. anon gets nothing except
-- SELECT on published public snapshots. service_role / SQL Editor bypass
-- RLS as usual. If the app turns out to access these tables only via
-- service_role RPCs, these policies are still the safe default — they
-- simply never match a direct client request.
DO $$
DECLARE
  t text;
  all_tables text[] := ARRAY[
    'pharmacy_profiles','pharmacy_licences','pharmacy_pharmacists',
    'pharmacy_medicines','pharmacy_batches','pharmacy_purchases',
    'pharmacy_purchase_items','pharmacy_prescriptions',
    'pharmacy_sales_register','pharmacy_public_snapshots',
    'pharmacy_publish_log'
  ];
  -- Full CRUD for the shop's own people.
  crud_tables text[] := ARRAY[
    'pharmacy_profiles','pharmacy_licences','pharmacy_pharmacists',
    'pharmacy_medicines','pharmacy_batches','pharmacy_purchases',
    'pharmacy_purchase_items','pharmacy_prescriptions',
    'pharmacy_public_snapshots'
  ];
  shop_access text :=
    'shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid()) '
    || 'OR shop_id IN (SELECT shop_id FROM shop_users '
    || 'WHERE user_id = auth.uid() AND is_active = true)';
BEGIN
  FOREACH t IN ARRAY all_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON %I '
      || 'FOR EACH ROW EXECUTE FUNCTION sbp_pharmacy_set_updated_at()', t, t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;

  FOREACH t IN ARRAY crud_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_%s_shop_access ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY p_%s_shop_access ON %I FOR ALL TO authenticated '
      || 'USING (%s) WITH CHECK (%s)', t, t, shop_access, shop_access);
  END LOOP;

  -- Sales register: read/insert/void-update, never delete.
  DROP POLICY IF EXISTS p_pharmacy_sales_register_select ON pharmacy_sales_register;
  DROP POLICY IF EXISTS p_pharmacy_sales_register_insert ON pharmacy_sales_register;
  DROP POLICY IF EXISTS p_pharmacy_sales_register_update ON pharmacy_sales_register;
  EXECUTE format(
    'CREATE POLICY p_pharmacy_sales_register_select ON pharmacy_sales_register '
    || 'FOR SELECT TO authenticated USING (%s)', shop_access);
  EXECUTE format(
    'CREATE POLICY p_pharmacy_sales_register_insert ON pharmacy_sales_register '
    || 'FOR INSERT TO authenticated WITH CHECK (%s)', shop_access);
  EXECUTE format(
    'CREATE POLICY p_pharmacy_sales_register_update ON pharmacy_sales_register '
    || 'FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
    shop_access, shop_access);

  -- Publish log: read/insert only.
  DROP POLICY IF EXISTS p_pharmacy_publish_log_select ON pharmacy_publish_log;
  DROP POLICY IF EXISTS p_pharmacy_publish_log_insert ON pharmacy_publish_log;
  EXECUTE format(
    'CREATE POLICY p_pharmacy_publish_log_select ON pharmacy_publish_log '
    || 'FOR SELECT TO authenticated USING (%s)', shop_access);
  EXECUTE format(
    'CREATE POLICY p_pharmacy_publish_log_insert ON pharmacy_publish_log '
    || 'FOR INSERT TO authenticated WITH CHECK (%s)', shop_access);

  -- Public snapshots: anon may read the published snapshot only.
  DROP POLICY IF EXISTS p_pharmacy_public_snapshots_anon_read
    ON pharmacy_public_snapshots;
  CREATE POLICY p_pharmacy_public_snapshots_anon_read
    ON pharmacy_public_snapshots
    FOR SELECT TO anon
    USING (is_published = true);

  -- Table privileges (RLS still gates every row). Guarded so this file
  -- also parses/runs on a plain Postgres without Supabase roles.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH t IN ARRAY crud_tables LOOP
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO authenticated', t);
    END LOOP;
    GRANT SELECT, INSERT, UPDATE ON pharmacy_sales_register TO authenticated;
    GRANT SELECT, INSERT ON pharmacy_publish_log TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    FOREACH t IN ARRAY all_tables LOOP
      EXECUTE format('REVOKE ALL ON %I FROM anon', t);
    END LOOP;
    GRANT SELECT ON pharmacy_public_snapshots TO anon;
  END IF;
END $$;

-- ── 13. Pharmacy business sub-types (only if the category table exists) ─
-- 'pharmacy' itself already exists from 003 (retail, module_profile
-- 'pharmacy'); these are additive sub-types reusing that profile.
-- display_order 141+ keeps them grouped after the existing retail list
-- without renumbering anything. ON CONFLICT DO NOTHING: re-running, or a
-- sub-type the owner already customised, is left untouched.
DO $$
BEGIN
  IF to_regclass('public.sbp_business_categories') IS NULL THEN
    RAISE NOTICE '108: sbp_business_categories not found; skipping pharmacy sub-type seed.';
    RETURN;
  END IF;

  INSERT INTO sbp_business_categories
    (code, macro_code, name_en, name_hi, emoji, module_profile, display_order)
  SELECT v.code, v.macro_code, v.name_en, v.name_hi, v.emoji,
         'pharmacy', v.display_order
    FROM (VALUES
      ('pharmacy_chain',            'retail',    'Pharmacy Chain',              'फार्मेसी चेन',        '💊', 141),
      ('hospital_pharmacy',         'healthcare','Hospital Pharmacy',           'अस्पताल फार्मेसी',    '🏥', 142),
      ('wholesale_pharmacy',        'wholesale', 'Wholesale Pharmacy / Distributor', 'थोक दवा वितरक', '📦', 143),
      ('ayurvedic_medical_store',   'retail',    'Ayurvedic Medical Store',     'आयुर्वेदिक दवा दुकान', '🌿', 144),
      ('homeopathic_medical_store', 'retail',    'Homeopathic Medical Store',   'होम्योपैथिक दवा दुकान','🧪', 145),
      ('veterinary_pharmacy',       'retail',    'Veterinary Pharmacy',         'पशु दवा दुकान',       '🐾', 146),
      ('online_pharmacy',           'online',    'Online Pharmacy',             'ऑनलाइन फार्मेसी',     '🌐', 147)
    ) AS v(code, macro_code, name_en, name_hi, emoji, display_order)
   WHERE EXISTS (SELECT 1 FROM sbp_macro_categories m WHERE m.code = v.macro_code)
  ON CONFLICT (code) DO NOTHING;
END $$;

COMMIT;

-- ════════════════════════════════════════════════════════════════════════
-- AFTER RUNNING — verify:
--   SELECT tablename, policyname, roles, cmd
--     FROM pg_policies WHERE schemaname = 'public'
--      AND tablename LIKE 'pharmacy\_%' ORDER BY tablename, policyname;
--   SELECT code, macro_code, module_profile FROM sbp_business_categories
--    WHERE module_profile = 'pharmacy' ORDER BY display_order;
--   -- As shop A owner: insert/select own pharmacy_medicines row OK.
--   -- As shop B owner: shop A's rows invisible, insert with A's shop_id
--   -- rejected. Logged out: only is_published snapshots readable.
-- ════════════════════════════════════════════════════════════════════════
