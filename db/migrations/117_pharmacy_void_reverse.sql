-- ════════════════════════════════════════════════════════════════════════
-- 117_pharmacy_void_reverse.sql — ShopBillPro pharmacy bill VOID reversal
-- Run in: Supabase Dashboard → SQL Editor (NOT PowerShell).
-- Idempotent: safe to re-run. Run BEFORE deploying the bills.html change
-- that calls these RPCs (old bills.html never calls them, so running this
-- first is harmless; deploying bills.html first would only produce a
-- warning toast on void/delete/reopen until this migration is applied).
--
-- Problem: core void/delete/reopen RPCs (038/039) restore CORE product
-- stock + customer ledger, but pharmacy bill lines have product_id NULL
-- (medicine ids are not products rows). Their stock lives in
-- pharmacy_batches.quantity_on_hand (deducted by recordSale in
-- lib/pharmacy-data.js) and their audit trail in
-- pharmacy_sales_register (bill_number set, bill_id currently never set).
-- Voiding/deleting a pharmacy bill therefore left batch stock deducted
-- and the register showing a live sale. This migration adds the missing
-- reversal half; bills.html calls it right after the PIN-gated core RPC
-- succeeds.
--
-- Adds:
--   1. pharmacy_sales_register.voided_by (text, if missing)
--   2. sbp_pharmacy_void_reverse(...)   — void/delete: restore batch qty,
--      mark register rows void. Idempotent (2nd call restores 0).
--   3. sbp_pharmacy_reopen_reverse(...) — reopen of a voided bill:
--      re-deduct batch qty, un-void register rows. Idempotent; refuses
--      with no partial change if a batch no longer has enough stock.
--   4. _sbp_pharmacy_caller_ok(shop) — owner OR active shop_users staff
--      (same membership rule as 108 RLS / 061 owner helper).
--
-- Safety gates (these RPCs are NOT PIN-gated themselves; the PIN gate is
-- the core sbp_bill_void/delete/reopen call bills.html makes first):
--   * Caller must be shop owner or active staff (auth.uid()).
--   * void_reverse: if the bill still exists it MUST be Voided/Cancelled,
--     and its stored invoice_no is authoritative (a caller-supplied
--     p_bill_number cannot redirect the reversal at another bill).
--     p_bill_deleted=true is honoured only when the bill row is truly
--     gone (delete flow); then p_bill_number identifies the register rows.
--   * reopen_reverse: bill must exist and must NOT be Voided/Cancelled
--     (core reopen sets it Pending first).
--   * Register rows are matched inside the shop only, by bill_id OR
--     bill_number, and only rows in the expected void state are touched,
--     so repeat calls are no-ops.
-- Known limit: matching is by invoice number within the shop (register
-- bill_id is not populated by recordSale today). If an invoice number is
-- reused, already-void rows stay void and only live rows reverse — the
-- is_void filter keeps that correct.
-- ════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE pharmacy_sales_register
  ADD COLUMN IF NOT EXISTS voided_by text;

-- ── Caller check: owner or active staff ─────────────────────────────────
CREATE OR REPLACE FUNCTION public._sbp_pharmacy_caller_ok(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM shops
             WHERE id = p_shop_id AND owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM shop_users
                WHERE shop_id = p_shop_id
                  AND user_id = auth.uid()
                  AND is_active = true)
  );
$$;
REVOKE ALL ON FUNCTION public._sbp_pharmacy_caller_ok(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._sbp_pharmacy_caller_ok(uuid) TO authenticated;

-- ── 1. Void / delete reversal ───────────────────────────────────────────
DROP FUNCTION IF EXISTS public.sbp_pharmacy_void_reverse(uuid, uuid, text, text, text, boolean);
CREATE OR REPLACE FUNCTION public.sbp_pharmacy_void_reverse(
  p_shop_id      uuid,
  p_bill_id      uuid    DEFAULT NULL,
  p_bill_number  text    DEFAULT NULL,
  p_reason       text    DEFAULT NULL,
  p_voided_by    text    DEFAULT NULL,
  p_bill_deleted boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_bill        bills%ROWTYPE;
  v_bill_number text := NULLIF(trim(COALESCE(p_bill_number, '')), '');
  v_reason      text := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''),
                                 CASE WHEN COALESCE(p_bill_deleted, false)
                                      THEN 'Bill deleted' ELSE 'Bill voided' END);
  v_rows        integer := 0;
  v_no_batch    integer := 0;
  v_qty         numeric := 0;
  r             record;
BEGIN
  IF p_shop_id IS NULL OR NOT public._sbp_pharmacy_caller_ok(p_shop_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_authorized');
  END IF;
  IF p_bill_id IS NULL AND v_bill_number IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bill_not_identified');
  END IF;

  SELECT * INTO v_bill FROM bills
   WHERE shop_id = p_shop_id
     AND ((p_bill_id IS NOT NULL AND id = p_bill_id)
          OR (p_bill_id IS NULL AND invoice_no = v_bill_number))
   LIMIT 1;

  IF FOUND THEN
    -- Bill still exists: only a voided/cancelled bill may reverse, and
    -- the stored invoice number wins over whatever the caller passed.
    IF lower(COALESCE(v_bill.status, '')) NOT IN ('voided', 'cancelled', 'canceled') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bill_not_voided',
                                'status', v_bill.status);
    END IF;
    v_bill_number := NULLIF(trim(COALESCE(v_bill.invoice_no, '')), '');
    p_bill_id     := v_bill.id;
  ELSIF NOT COALESCE(p_bill_deleted, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bill_not_found');
  ELSIF v_bill_number IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bill_number_required');
  END IF;

  -- Lock the live register rows for this bill, restore each batch, then
  -- mark void. Row locks + the is_void filter make a concurrent or
  -- repeat call restore nothing twice.
  FOR r IN
    SELECT id, batch_id, quantity
      FROM pharmacy_sales_register
     WHERE shop_id = p_shop_id
       AND is_void = false
       AND ((p_bill_id IS NOT NULL AND bill_id = p_bill_id)
            OR (v_bill_number IS NOT NULL AND bill_number = v_bill_number))
     ORDER BY batch_id NULLS LAST, id
     FOR UPDATE
  LOOP
    IF r.batch_id IS NOT NULL THEN
      UPDATE pharmacy_batches
         SET quantity_on_hand = quantity_on_hand + r.quantity,
             status = CASE WHEN status = 'depleted'
                            AND quantity_on_hand + r.quantity > 0
                           THEN 'available' ELSE status END,
             updated_at = now()
       WHERE id = r.batch_id AND shop_id = p_shop_id;
      IF FOUND THEN
        v_qty := v_qty + r.quantity;
      ELSE
        v_no_batch := v_no_batch + 1;
      END IF;
    ELSE
      v_no_batch := v_no_batch + 1;
    END IF;

    UPDATE pharmacy_sales_register
       SET is_void = true,
           void_reason = v_reason,
           voided_at = now(),
           voided_by = COALESCE(NULLIF(trim(COALESCE(p_voided_by, '')), ''),
                                auth.uid()::text),
           updated_at = now()
     WHERE id = r.id;
    v_rows := v_rows + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'rows_voided', v_rows,
    'qty_restored', v_qty,
    'rows_without_batch', v_no_batch,
    'bill_number', v_bill_number
  );
END;
$$;
REVOKE ALL ON FUNCTION public.sbp_pharmacy_void_reverse(uuid, uuid, text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sbp_pharmacy_void_reverse(uuid, uuid, text, text, text, boolean) TO authenticated;

-- ── 2. Reopen reversal (undo a void) ────────────────────────────────────
-- Core reopen restores core stock and sets the bill Pending; edit-save in
-- billing.html does NOT call recordSale again, so reopening a voided
-- pharmacy bill must re-deduct the batches and un-void the register here,
-- or the live bill would sit on restored stock with a void register.
-- Reopening a never-voided bill finds no void rows and is a no-op.
DROP FUNCTION IF EXISTS public.sbp_pharmacy_reopen_reverse(uuid, uuid, text);
CREATE OR REPLACE FUNCTION public.sbp_pharmacy_reopen_reverse(
  p_shop_id     uuid,
  p_bill_id     uuid DEFAULT NULL,
  p_bill_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_bill        bills%ROWTYPE;
  v_bill_number text := NULLIF(trim(COALESCE(p_bill_number, '')), '');
  v_rows        integer := 0;
  v_no_batch    integer := 0;
  v_qty         numeric := 0;
  r             record;
  b             record;
BEGIN
  IF p_shop_id IS NULL OR NOT public._sbp_pharmacy_caller_ok(p_shop_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_authorized');
  END IF;
  IF p_bill_id IS NULL AND v_bill_number IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bill_not_identified');
  END IF;

  SELECT * INTO v_bill FROM bills
   WHERE shop_id = p_shop_id
     AND ((p_bill_id IS NOT NULL AND id = p_bill_id)
          OR (p_bill_id IS NULL AND invoice_no = v_bill_number))
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bill_not_found');
  END IF;
  IF lower(COALESCE(v_bill.status, '')) IN ('voided', 'cancelled', 'canceled') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bill_still_voided',
                              'status', v_bill.status);
  END IF;
  v_bill_number := NULLIF(trim(COALESCE(v_bill.invoice_no, '')), '');
  p_bill_id     := v_bill.id;

  -- Lock void register rows first (serialises against void_reverse),
  -- then check every batch can cover its total BEFORE deducting any:
  -- insufficient stock (restored units sold meanwhile) = no change.
  PERFORM id FROM pharmacy_sales_register
   WHERE shop_id = p_shop_id
     AND is_void = true
     AND ((bill_id = p_bill_id)
          OR (v_bill_number IS NOT NULL AND bill_number = v_bill_number))
   FOR UPDATE;

  FOR b IN
    SELECT reg.batch_id,
           sum(reg.quantity) AS need,
           max(pb.quantity_on_hand) AS have,
           max(pb.batch_number) AS batch_number
      FROM pharmacy_sales_register reg
      LEFT JOIN pharmacy_batches pb
        ON pb.id = reg.batch_id AND pb.shop_id = p_shop_id
     WHERE reg.shop_id = p_shop_id
       AND reg.is_void = true
       AND reg.batch_id IS NOT NULL
       AND ((reg.bill_id = p_bill_id)
            OR (v_bill_number IS NOT NULL AND reg.bill_number = v_bill_number))
     GROUP BY reg.batch_id
  LOOP
    IF b.have IS NULL OR b.have < b.need THEN
      RETURN jsonb_build_object(
        'ok', false, 'error', 'insufficient_batch_stock',
        'batch_number', b.batch_number,
        'have', COALESCE(b.have, 0), 'need', b.need);
    END IF;
  END LOOP;

  FOR r IN
    SELECT id, batch_id, quantity
      FROM pharmacy_sales_register
     WHERE shop_id = p_shop_id
       AND is_void = true
       AND ((bill_id = p_bill_id)
            OR (v_bill_number IS NOT NULL AND bill_number = v_bill_number))
     ORDER BY batch_id NULLS LAST, id
  LOOP
    IF r.batch_id IS NOT NULL THEN
      UPDATE pharmacy_batches
         SET quantity_on_hand = quantity_on_hand - r.quantity,
             status = CASE WHEN status = 'available'
                            AND quantity_on_hand - r.quantity <= 0
                           THEN 'depleted' ELSE status END,
             updated_at = now()
       WHERE id = r.batch_id AND shop_id = p_shop_id
         AND quantity_on_hand >= r.quantity;
      IF FOUND THEN
        v_qty := v_qty + r.quantity;
      ELSE
        -- Unreachable after the pre-check unless a concurrent sale took
        -- the stock between check and deduct; abort the whole RPC so
        -- nothing is half-deducted (function runs in one transaction).
        RAISE EXCEPTION 'insufficient_batch_stock';
      END IF;
    ELSE
      v_no_batch := v_no_batch + 1;
    END IF;

    UPDATE pharmacy_sales_register
       SET is_void = false,
           void_reason = NULL,
           voided_at = NULL,
           voided_by = NULL,
           updated_at = now()
     WHERE id = r.id;
    v_rows := v_rows + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'rows_unvoided', v_rows,
    'qty_deducted', v_qty,
    'rows_without_batch', v_no_batch,
    'bill_number', v_bill_number
  );
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM = 'insufficient_batch_stock' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_batch_stock');
  END IF;
  RAISE;
END;
$$;
REVOKE ALL ON FUNCTION public.sbp_pharmacy_reopen_reverse(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sbp_pharmacy_reopen_reverse(uuid, uuid, text) TO authenticated;

COMMIT;

-- Verify (optional, read-only):
-- SELECT proname FROM pg_proc WHERE proname LIKE 'sbp_pharmacy_%reverse';
-- SELECT column_name FROM information_schema.columns
--  WHERE table_name = 'pharmacy_sales_register' AND column_name = 'voided_by';
-- ════════════════════════════════════════════════════════════════════════
-- End of migration 117
-- ════════════════════════════════════════════════════════════════════════
