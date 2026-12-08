-- Guard sbp_bookings update inside sbp_folio_finalize_to_bill so any failure
-- returns structured error JSON instead of an unhandled transaction error.
DO $$
DECLARE
  v_def text;
  v_old text := $sql$
  -- Mark booking checked-out + linked to bill
  UPDATE public.sbp_bookings
     SET bill_id        = v_bill_id,
         status         = CASE WHEN status IN ('checked_out','cancelled')
                              THEN status ELSE 'checked_out' END,
         checked_out_at = COALESCE(checked_out_at, now())
   WHERE id = p_booking_id AND shop_id = p_shop_id;
$sql$;
  v_new text := $sql$
  -- Mark booking checked-out + linked to bill
  BEGIN
    UPDATE public.sbp_bookings
       SET bill_id        = v_bill_id,
           status         = CASE WHEN status IN ('checked_out','cancelled')
                                THEN status ELSE 'checked_out' END,
           checked_out_at = COALESCE(checked_out_at, now())
     WHERE id = p_booking_id AND shop_id = p_shop_id;
  EXCEPTION WHEN OTHERS THEN
    DELETE FROM public.bill_items WHERE bill_id = v_bill_id;
    DELETE FROM public.bills WHERE id = v_bill_id;
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'booking_update_failed',
      'detail', SQLERRM,
      'state', SQLSTATE
    );
  END;
$sql$;
BEGIN
  SELECT pg_get_functiondef('public.sbp_folio_finalize_to_bill(uuid, uuid)'::regprocedure)
    INTO v_def;
  IF v_def IS NULL THEN
    RAISE EXCEPTION 'sbp_folio_finalize_to_bill(uuid, uuid) not found';
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Expected UPDATE sbp_bookings block not found in sbp_folio_finalize_to_bill';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END $$;

GRANT EXECUTE ON FUNCTION public.sbp_folio_finalize_to_bill(uuid, uuid) TO authenticated;
