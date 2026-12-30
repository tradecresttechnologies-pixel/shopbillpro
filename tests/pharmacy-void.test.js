/* Pharmacy bill VOID reversal (migration 117 + bills.html wiring).
   Pure plan helpers + static contract checks on the SQL/client code.
   Live RPC behaviour needs a dummy shop on Supabase — see deploy note. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const W = require('../lib/pharmacy-wire.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// ── voidRestorePlan: FEFO-split rows aggregate per batch ──
const rows = [
  { batch_id: 'b1', quantity: 4, is_void: false },
  { batch_id: 'b2', quantity: 6, is_void: false },
  { batch_id: 'b1', quantity: 2, is_void: false },   // same batch, 2nd line
  { batch_id: 'b3', quantity: 9, is_void: true },    // already void: skip
  { batch_id: null, quantity: 3, is_void: false },   // register-only line
  { batch_id: 'b4', quantity: 0, is_void: false },   // junk qty: skip
];
const plan = W.voidRestorePlan(rows);
ok(plan.rowsVoided === 4, 'live rows counted, void/junk skipped');
ok(plan.qtyRestored === 12, 'qty restored excludes no-batch row');
ok(plan.rowsWithoutBatch === 1, 'no-batch row counted separately');
ok(JSON.stringify(plan.byBatch) ===
   JSON.stringify([{ batchId: 'b1', qty: 6 }, { batchId: 'b2', qty: 6 }]),
   'per-batch aggregation');
// Idempotency: after voiding, a second plan restores nothing.
const voided = rows.map(r => Object.assign({}, r, { is_void: true }));
const again = W.voidRestorePlan(voided);
ok(again.rowsVoided === 0 && again.qtyRestored === 0 && again.byBatch.length === 0,
   'second void restores 0 (idempotent)');
ok(W.voidRestorePlan([]).rowsVoided === 0 && W.voidRestorePlan(null).qtyRestored === 0,
   'empty/null safe');
// camelCase row shape also accepted
ok(W.voidRestorePlan([{ batchId: 'x', qty: 2.5 }]).qtyRestored === 2.5,
   'camelCase rows accepted');

// ── reopenDeductPlan: mirror image, only void rows ──
const re = W.reopenDeductPlan(rows);
ok(re.rowsUnvoided === 1 && re.qtyDeducted === 9, 'reopen only touches void rows');
ok(W.reopenDeductPlan(voided).qtyDeducted === 21, 'reopen of fully void bill re-deducts all');
ok(W.reopenDeductPlan(rows.filter(r => !r.is_void)).rowsUnvoided === 0,
   'reopen of never-voided bill is a no-op');

// ── isPharmacyBillItem: line-void guard detection ──
const pharmShop = { shop_type: 'pharmacy' };
ok(W.isPharmacyBillItem({ product_id: null, kind: 'product' }, pharmShop),
   'pharmacy line detected (product_id null)');
ok(!W.isPharmacyBillItem({ product_id: 'p1', kind: 'product' }, pharmShop),
   'core product line not blocked');
ok(!W.isPharmacyBillItem({ product_id: null, kind: 'service' }, pharmShop),
   'service line not blocked');
ok(!W.isPharmacyBillItem({ product_id: null, kind: 'product' }, { shop_type: 'kirana' }),
   'retail manual line not blocked');
ok(!W.isPharmacyBillItem(null, pharmShop), 'null item safe');

// ── Migration 117 contract ──
const sql = read('db/migrations/117_pharmacy_void_reverse.sql');
ok(sql.includes('ADD COLUMN IF NOT EXISTS voided_by'), 'voided_by added idempotently');
ok(sql.includes('CREATE OR REPLACE FUNCTION public.sbp_pharmacy_void_reverse'),
   'void reverse RPC defined');
ok(sql.includes('CREATE OR REPLACE FUNCTION public.sbp_pharmacy_reopen_reverse'),
   'reopen reverse RPC defined');
ok((sql.match(/SECURITY DEFINER/g) || []).length >= 3, 'RPCs security definer');
ok(sql.includes('is_active = true') && sql.includes('owner_id = auth.uid()'),
   'caller must be owner or active staff');
ok(sql.includes("'bill_not_voided'"), 'void reverse refuses live bill');
ok(sql.includes('p_bill_deleted') && sql.includes("'bill_not_found'"),
   'delete flow handled, missing bill refused otherwise');
ok(sql.includes('quantity_on_hand = quantity_on_hand + r.quantity'),
   'batch qty restored on void');
ok(sql.includes('quantity_on_hand = quantity_on_hand - r.quantity'),
   'batch qty re-deducted on reopen');
ok(sql.includes("'insufficient_batch_stock'"), 'reopen guards insufficient stock');
ok(sql.includes('is_void = false') && sql.includes('is_void = true'),
   'state filter makes both directions idempotent');
ok(sql.includes('GRANT EXECUTE ON FUNCTION public.sbp_pharmacy_void_reverse') &&
   sql.includes('GRANT EXECUTE ON FUNCTION public.sbp_pharmacy_reopen_reverse'),
   'execute granted to authenticated');
ok(!/GRANT[^;]*\bTO anon\b/.test(sql), 'nothing granted to anon');

// ── bills.html wiring ──
const bills = read('bills.html');
ok(bills.includes("lib/pharmacy-wire.js"), 'pharmacy-wire loaded in bills.html');
ok(bills.includes("_pharmReverse('sbp_pharmacy_void_reverse'"), 'void/delete call reverse RPC');
ok(bills.includes("_pharmReverse('sbp_pharmacy_reopen_reverse'"), 'reopen calls reverse RPC');
ok(bills.includes('p_bill_deleted:true') && bills.includes('p_bill_deleted:false'),
   'delete vs void distinguished');
ok(bills.includes('_pharmWarn(') && bills.includes('reversal FAILED'),
   'reversal failure warns, never silent');
ok((bills.match(/_pharmItemBlocked\(item\)/g) || []).length >= 2,
   'void-item and delete-item both guarded');
ok(bills.includes('cannot be voided line-by-line'), 'line-void block explains workaround');

console.log('pharmacy-void: ' + n + ' assertions passed');
