/* Sprint 1 regression tests. Run: node tests/sprint1.test.js */
'use strict';
const assert = require('assert');
const Calc = require('../lib/bill-calc.js');
const Cache = require('../lib/sbp-cache.js');
let n = 0;
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg + ` (got ${actual}, want ${expected})`); n++; }

// SBP-01 acceptance: 2 x ₹100 @5%, 10% discount
let r = Calc.calcBill({ items: [{ qty: 2, price: 100, gst_rate: 5 }], discountType: 'percent', discountValue: 10 });
eq(r.subtotal, 200, 'subtotal'); eq(r.discount, 20, 'discount on taxable, not incl GST');
eq(r.taxableAmount, 180, 'taxable'); eq(r.gstAmount, 9, 'GST');
eq(r.cgst, 4.5, 'CGST'); eq(r.sgst, 4.5, 'SGST'); eq(r.igst, 0, 'IGST intra');
eq(r.grandTotal, 189, 'grand total');
// No discount
r = Calc.calcBill({ items: [{ qty: 2, price: 100, gst_rate: 5 }] });
eq(r.taxableAmount, 200, 'no-disc taxable'); eq(r.gstAmount, 10, 'no-disc GST'); eq(r.grandTotal, 210, 'no-disc grand');
// IGST
r = Calc.calcBill({ items: [{ qty: 2, price: 100, gst_rate: 5 }], discountType: 'percent', discountValue: 10, supplyType: 'inter' });
eq(r.igst, 9, 'IGST'); eq(r.cgst, 0, 'CGST inter'); eq(r.grandTotal, 189, 'IGST grand');
// Mixed rates pro-rata: 100@5% + 100@18%, 10% disc -> taxable 90+90, GST 4.5+16.2=20.7, total 200.7
r = Calc.calcBill({ items: [{ qty: 1, price: 100, gst_rate: 5 }, { qty: 1, price: 100, gst_rate: 18 }], discountType: 'percent', discountValue: 10 });
eq(r.taxableAmount, 180, 'mixed taxable'); eq(r.gstAmount, 20.7, 'mixed GST'); eq(r.grandTotal, 200.7, 'mixed grand');
eq(r.lines[0].billDiscount, 10, 'mixed alloc line1'); eq(r.lines[1].billDiscount, 10, 'mixed alloc line2');
// Flat discount: 200 - 20 flat = 180 taxable, GST 9, total 189
r = Calc.calcBill({ items: [{ qty: 2, price: 100, gst_rate: 5 }], discountType: 'flat', discountValue: 20 });
eq(r.taxableAmount, 180, 'flat taxable'); eq(r.gstAmount, 9, 'flat GST'); eq(r.grandTotal, 189, 'flat grand');
// 100% discount
r = Calc.calcBill({ items: [{ qty: 2, price: 100, gst_rate: 5 }], discountType: 'percent', discountValue: 100 });
eq(r.taxableAmount, 0, '100% taxable'); eq(r.gstAmount, 0, '100% GST'); eq(r.grandTotal, 0, '100% grand');
// Item discount then bill discount: gross 200, item disc 20, bill 10% of 180=18, taxable 162, GST 8.1, total 170.1
r = Calc.calcBill({ items: [{ qty: 2, price: 100, gst_rate: 5, item_discount: 20 }], discountType: 'percent', discountValue: 10 });
eq(r.itemDiscount, 20, 'item disc'); eq(r.discount, 18, 'bill disc after item disc');
eq(r.taxableAmount, 162, 'item+bill taxable'); eq(r.gstAmount, 8.1, 'item+bill GST'); eq(r.grandTotal, 170.1, 'item+bill grand');
// Paise allocation remainder: 3 lines of 33.33 @5%, 10% disc; allocations sum to discount
r = Calc.calcBill({ items: [1, 2, 3].map(() => ({ qty: 1, price: 33.33, gst_rate: 5 })), discountType: 'percent', discountValue: 10 });
eq(Calc.round2(r.lines.reduce((s, l) => s + l.billDiscount, 0)), r.discount, 'alloc sums to discount');
eq(Calc.round2(r.taxableAmount + r.gstAmount), r.grandTotal, 'taxable+GST=grand');
// GSTR taxable derivation: stored, and legacy restaurant bill (subtotal 200, discount 21 post-tax, gst 10, grand 189) -> 179? No: grand-gst = 179 stored history; new bills store taxable_amount=180
eq(Calc.taxableFromBill({ taxable_amount: 180, grand_total: 189, gst_amount: 9 }), 180, 'GSTR stored taxable');
eq(Calc.taxableFromBill({ grand_total: 189, gst_amount: 9 }), 180, 'GSTR derived taxable new bill');

// SBP-02 status from amounts: ₹189 bill, ₹100 paid -> Partial due 89; collect 89 -> Paid
eq(Cache.statusFromAmounts(189, 100), 'Partial', 'partial status');
eq(Cache.statusFromAmounts(189, 189), 'Paid', 'paid status');
eq(Cache.statusFromAmounts(189, 0, { credit: true }), 'Credit', 'credit status');
eq(Cache.statusFromAmounts(189, 0), 'Pending', 'unpaid status');
eq(Cache.effectiveStatus({ status: 'Paid', grand_total: 189, paid_amount: 100, balance_due: 89 }), 'Partial', 'display never PAID with due');
eq(Cache.effectiveStatus({ status: 'Voided', grand_total: 189, paid_amount: 0, balance_due: 189 }), 'Voided', 'voided preserved');
eq(Cache.outstanding([
  { status: 'Partial', balance_due: 89 }, { status: 'Paid', balance_due: 0 },
  { status: 'Credit', balance_due: 500 }, { status: 'Voided', balance_due: 999 },
  { status: 'Partial', balance_due: -50 }
]), 589, 'outstanding definition');

// SBP-04 cache isolation with fake storage
function fakeStorage() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, _m: m }; }
const st = fakeStorage();
const restBill = { id: 'b1', shop_id: 'REST', balance_due: 89, status: 'Partial' };
const hotelBill = { id: 'b2', shop_id: 'HOTEL', balance_due: 1600, status: 'Partial' };
Cache.writeCache(st, 'sbp_bills', 'REST', [restBill, hotelBill]); // foreign row must be dropped
eq(Cache.readCache(st, 'sbp_bills', 'REST').length, 1, 'restaurant cache only own rows');
eq(Cache.readCache(st, 'sbp_bills', 'HOTEL').length, 0, 'hotel sees no restaurant rows via legacy');
Cache.writeCache(st, 'sbp_bills', 'HOTEL', [hotelBill]);
eq(Cache.readCache(st, 'sbp_bills', 'HOTEL')[0].id, 'b2', 'hotel own cache');
eq(Cache.readCache(st, 'sbp_bills', 'REST')[0].id, 'b1', 'restaurant cache survives switch');
const merged = Cache.mergeBills([hotelBill], [restBill, { id: 'local_1', shop_id: 'HOTEL', balance_due: 10 }], 'HOTEL');
eq(merged.length, 2, 'merge keeps cloud + own local, drops foreign');
eq(Cache.outstanding(merged), 1610, 'merged outstanding hotel only');
// Legacy migration: global key with mixed rows, no per-shop key
const st2 = fakeStorage();
st2.setItem('sbp_bills', JSON.stringify([restBill, hotelBill]));
eq(Cache.readCache(st2, 'sbp_bills', 'REST').length, 1, 'legacy filtered by shop_id');

// Restaurant bill upsert stays in its outlet cache; foreign upsert rejected
Cache.upsertBill(st, 'REST', { id: 'b3', shop_id: 'REST', balance_due: 89, status: 'Partial' });
eq(Cache.readCache(st, 'sbp_bills', 'REST').length, 2, 'upsert own outlet');
eq(Cache.upsertBill(st, 'REST', hotelBill), null, 'upsert foreign rejected');
// Public bill template: local short items (r=price, rate=GST%) and cloud
// items (rate=price, gst_rate=GST%) must both render the ₹189 acceptance bill
const renderShopBill = require('../lib/bill-template.js');
const bill189 = { invoice_no: 'INV-1', subtotal: 200, discount: 20, gst_amount: 9, grand_total: 189, paid_amount: 100, balance_due: 89, status: 'Partial', supply_type: 'intra' };
const htmlLocal = renderShopBill({ shop: { name: 'Test' }, bill: bill189, items: [{ nm: 'Thali', q: 2, r: 100, rate: 5, disc: 0 }] });
eq(htmlLocal.includes('189.00'), true, 'template local items grand 189');
const htmlCloud = renderShopBill({ shop: { name: 'Test' }, bill: bill189, items: [{ item_name: 'Thali', qty: 2, rate: 100, gst_rate: 5, discount: 0 }] });
eq(htmlCloud.includes('189.00'), true, 'template cloud items grand 189');
eq(htmlCloud.includes('CGST'), true, 'template CGST row');

console.log(`PASS ${n} assertions`);
