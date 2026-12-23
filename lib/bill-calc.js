/* ShopBillPro shared bill calculation (SBP-01).
 * ONE calculation for manual billing, POS, restaurant running-order and print.
 *
 * Rules (documented rounding):
 * - Item price is ex-GST. Line gross = qty * price.
 * - Item-level discount (item.discount / item.item_discount, total for the
 *   line, rupees) reduces that line first.
 * - Bill-level discount: percent is taken on the taxable subtotal AFTER
 *   item discounts (never on subtotal+GST); flat is rupees, capped at the
 *   taxable subtotal. Bill discount is allocated pro-rata across lines by
 *   post-item-discount line value; the last line absorbs paise remainder so
 *   allocations sum exactly to the bill discount.
 * - GST is charged per line on the discounted taxable value.
 *   Intra-state: CGST = round2(GST/2), SGST = GST - CGST.
 *   Inter-state: IGST = GST.
 * - All money is rounded to paise (2dp) at each step above.
 * - Optional rupee round-off: grandTotal = round(total), roundOff = diff.
 *   Default OFF (grand total keeps paise) unless caller passes roundOff:true.
 */
(function (global) {
  'use strict';
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function num(n) { var v = parseFloat(n); return isFinite(v) ? v : 0; }

  function calcBill(opts) {
    opts = opts || {};
    var items = Array.isArray(opts.items) ? opts.items : [];
    var inter = opts.supplyType === 'inter' || opts.supply_type === 'inter' ||
                opts.interState === true;

    var lines = items.map(function (it) {
      var qty = num(it.qty != null ? it.qty : (it.quantity != null ? it.quantity : 1));
      var price = num(it.price != null ? it.price : it.rate);
      var rate = num(it.gst_rate != null ? it.gst_rate :
                     (it.gstRate != null ? it.gstRate : it.gst));
      var gross = round2(qty * price);
      var itemDisc = round2(Math.min(gross, Math.max(0,
        num(it.item_discount != null ? it.item_discount : it.discount))));
      return {
        item: it, qty: qty, price: price, gstRate: rate,
        gross: gross, itemDiscount: itemDisc,
        net: round2(gross - itemDisc),
        billDiscount: 0, taxable: 0, gst: 0, cgst: 0, sgst: 0, igst: 0,
        lineTotal: 0
      };
    });

    var subtotal = round2(lines.reduce(function (s, l) { return s + l.gross; }, 0));
    var itemDiscount = round2(lines.reduce(function (s, l) { return s + l.itemDiscount; }, 0));
    var taxableBeforeBillDisc = round2(subtotal - itemDiscount);

    var discType = opts.discountType || opts.discount_type || 'percent';
    var discValue = num(opts.discountValue != null ? opts.discountValue : opts.discount);
    var billDiscount = 0;
    if (taxableBeforeBillDisc > 0 && discValue > 0) {
      billDiscount = (discType === 'flat' || discType === 'amount')
        ? Math.min(taxableBeforeBillDisc, round2(discValue))
        : round2(taxableBeforeBillDisc * Math.min(discValue, 100) / 100);
    }

    // Pro-rata allocation; last non-zero line absorbs paise remainder.
    var allocated = 0;
    var lastIdx = -1;
    lines.forEach(function (l, i) { if (l.net > 0) lastIdx = i; });
    lines.forEach(function (l, i) {
      if (billDiscount <= 0 || taxableBeforeBillDisc <= 0 || l.net <= 0) {
        l.billDiscount = 0;
      } else if (i === lastIdx) {
        l.billDiscount = round2(billDiscount - allocated);
      } else {
        l.billDiscount = round2(billDiscount * l.net / taxableBeforeBillDisc);
        allocated = round2(allocated + l.billDiscount);
      }
      l.taxable = round2(l.net - l.billDiscount);
      l.gst = round2(l.taxable * l.gstRate / 100);
      if (inter) { l.igst = l.gst; l.cgst = 0; l.sgst = 0; }
      else { l.cgst = round2(l.gst / 2); l.sgst = round2(l.gst - l.cgst); l.igst = 0; }
      l.lineTotal = round2(l.taxable + l.gst);
    });

    var taxableAmount = round2(lines.reduce(function (s, l) { return s + l.taxable; }, 0));
    var gstAmount = round2(lines.reduce(function (s, l) { return s + l.gst; }, 0));
    var cgst = round2(lines.reduce(function (s, l) { return s + l.cgst; }, 0));
    var sgst = round2(lines.reduce(function (s, l) { return s + l.sgst; }, 0));
    var igst = round2(lines.reduce(function (s, l) { return s + l.igst; }, 0));
    var total = round2(taxableAmount + gstAmount);
    var roundOff = 0, grandTotal = total;
    if (opts.roundOff) {
      grandTotal = Math.round(total);
      roundOff = round2(grandTotal - total);
    }
    return {
      lines: lines,
      subtotal: subtotal,
      itemDiscount: itemDiscount,
      discount: billDiscount,
      taxableAmount: taxableAmount,
      gstAmount: gstAmount,
      cgst: cgst, sgst: sgst, igst: igst,
      supplyType: inter ? 'inter' : 'intra',
      total: total, roundOff: roundOff, grandTotal: grandTotal
    };
  }

  /* Taxable value for GSTR/reporting from a stored bill.
   * Prefer stored taxable_amount; else derive correctly:
   * taxable = grand_total - gst_amount - round_off (discount already
   * reflected in grand total), NOT subtotal - discount (which assumed
   * pre-tax discount and produced ₹179 on the ₹189 restaurant bill). */
  function taxableFromBill(bill) {
    if (!bill) return 0;
    if (bill.taxable_amount != null && bill.taxable_amount !== '')
      return round2(num(bill.taxable_amount));
    var grand = num(bill.grand_total != null ? bill.grand_total : bill.total);
    return round2(grand - num(bill.gst_amount) - num(bill.round_off));
  }

  var api = { calcBill: calcBill, taxableFromBill: taxableFromBill, round2: round2 };
  global.SbpBillCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
