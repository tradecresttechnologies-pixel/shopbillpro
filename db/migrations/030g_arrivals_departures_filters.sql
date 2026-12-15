-- ============================================================================
-- Migration 030g: Add arrivals and departures filters to sbp_bookings_list
-- ============================================================================
-- Arrivals: check_in_date = v_today and status IN ('pending','confirmed') (not yet checked in)
-- Departures: check_out_date = v_today and status = 'checked_in' (in-house, not yet checked out)

CREATE OR REPLACE FUNCTION public.sbp_bookings_list(
  p_shop_id        uuid,
  p_filter         text DEFAULT 'all',
  p_status_filter  text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_check jsonb;
  v_rows  jsonb;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  v_check := sbp_check_hospitality_owner(p_shop_id);
  IF NOT (v_check->>'ok')::boolean THEN RETURN v_check; END IF;

  WITH filtered AS (
    SELECT b.*
      FROM sbp_bookings b
     WHERE b.shop_id = p_shop_id
       AND (
         p_filter = 'all' OR
         (p_filter = 'today'    AND (b.check_in_date = v_today OR b.check_out_date = v_today OR b.status = 'checked_in')) OR
         (p_filter = 'upcoming' AND b.check_in_date >= v_today AND b.status IN ('pending','confirmed')) OR
         (p_filter = 'past'     AND (b.check_out_date < v_today OR b.status IN ('checked_out','cancelled','no_show'))) OR
         (p_filter = 'in_house' AND b.status = 'checked_in') OR
         (p_filter = 'arrivals' AND b.check_in_date = v_today AND b.status IN ('pending','confirmed')) OR
         (p_filter = 'departures' AND b.check_out_date = v_today AND b.status = 'checked_in') OR
         (p_filter = 'checked_out' AND b.status = 'checked_out') OR
         (p_filter = 'cancelled' AND b.status = 'cancelled')
       )
       AND (p_status_filter IS NULL OR p_status_filter = 'all' OR b.status = p_status_filter)
  ),
  -- Per-booking live computations
  live AS (
    SELECT
      f.id AS booking_id,
      -- Live grand total: bill.grand_total if billed, else recomputed
      CASE
        WHEN f.bill_id IS NOT NULL THEN COALESCE(bl.grand_total, 0)
        ELSE
          -- Room subtotal + GST slab
          (COALESCE(f.rate_per_night, 0) * COALESCE(f.num_nights, 1))
          + (COALESCE(f.rate_per_night, 0) * COALESCE(f.num_nights, 1)) *
            (CASE
              WHEN COALESCE(f.rate_per_night, 0) <= 1000 THEN 0
              WHEN f.rate_per_night <= 7500 THEN 5
              ELSE 18
             END) / 100.0
          -- Plus sum of extras as gross
          + COALESCE((SELECT SUM(e.amount) FROM sbp_booking_extras e WHERE e.booking_id = f.id), 0)
      END AS live_grand_total,
      -- Live paid: bill.paid_amount if billed, else SUM(folio_payments) + legacy
      CASE
        WHEN f.bill_id IS NOT NULL THEN COALESCE(bl.paid_amount, 0)
        ELSE
          COALESCE((SELECT SUM(amount) FROM sbp_folio_payments p
                     WHERE p.booking_id = f.id AND p.is_voided = false), 0)
          + (CASE
              WHEN NOT EXISTS (SELECT 1 FROM sbp_folio_payments p
                                WHERE p.booking_id = f.id AND p.is_advance = true AND p.is_voided = false)
                AND COALESCE(f.advance_amount, 0) > 0
              THEN COALESCE(f.advance_amount, 0)
              ELSE 0
             END)
      END AS live_paid_amount,
      -- Live balance: bill.balance_due if billed
      CASE
        WHEN f.bill_id IS NOT NULL THEN COALESCE(bl.balance_due, 0)
        ELSE NULL  -- computed below
      END AS live_balance_due_billed
    FROM filtered f
    LEFT JOIN bills bl ON bl.id = f.bill_id AND bl.shop_id = p_shop_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',                 f.id,
    'customer_name',      f.customer_name,
    'customer_phone',     f.customer_phone,
    'customer_wa',        f.customer_wa,
    'customer_id',        f.customer_id,
    'num_adults',         f.num_adults,
    'num_children',       f.num_children,
    'room_id',            f.room_id,
    'room_number',        COALESCE(f.room_number_snapshot, (SELECT room_number FROM sbp_rooms WHERE id = f.room_id)),
    'room_type_id',       f.room_type_id,
    'room_type_name',     COALESCE(f.room_type_snapshot, (SELECT name FROM sbp_room_types WHERE id = f.room_type_id)),
    'check_in_date',      f.check_in_date,
    'check_out_date',     f.check_out_date,
    'num_nights',         f.num_nights,
    'rate_per_night',     f.rate_per_night,
    'room_total',         f.room_total,
    'extras_total',       f.extras_total,
    'grand_total',        f.grand_total,
    'advance_amount',     COALESCE(f.advance_amount, 0),
    'status',             f.status,
    'source',             f.source,
    'id_proof_type',      f.id_proof_type,
    'id_proof_number',    f.id_proof_number,
    'is_foreign',         COALESCE(f.is_foreign, false),
    'guest_country',      f.guest_country,
    'passport_number',    f.passport_number,
    'notes',              f.notes,
    'booked_at',          f.booked_at,
    'checked_in_at',      f.checked_in_at,
    'checked_out_at',     f.checked_out_at,
    'cancelled_at',       f.cancelled_at,
    'bill_id',            f.bill_id,
    -- BATCH 022C 030e — live totals consistent with folio + bill
    'live_grand_total',   ROUND(COALESCE(live.live_grand_total, 0)::numeric, 2),
    'live_paid_amount',   ROUND(COALESCE(live.live_paid_amount, 0)::numeric, 2),
    'live_balance_due',   ROUND(
                            COALESCE(
                              live.live_balance_due_billed,
                              GREATEST(0, COALESCE(live.live_grand_total, 0) - COALESCE(live.live_paid_amount, 0))
                            )::numeric, 2)
  ) ORDER BY f.check_in_date DESC, f.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM filtered f
  LEFT JOIN live ON live.booking_id = f.id;

  RETURN jsonb_build_object('ok', true, 'bookings', v_rows);
END;
$$;

GRANT EXECUTE ON FUNCTION public.sbp_bookings_list(uuid, text, text) TO authenticated;
