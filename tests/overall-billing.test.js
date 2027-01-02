/* Batch 2 overall-final: billing/stock/settle/khata/cost/hold.
   Logic tests against lib/stock-movement.js + source contracts for
   the three owned pages. Run: node tests/overall-billing.test.js */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const S = require(path.join(root, 'lib/stock-movement.js'));
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (v, m) => { assert.ok(v, m); n++; };

/* ── Stock delta on edit: only the difference moves ── */
let d = S.computeDeltas(
  [{ nm: 'Atta', q: 2, productId: 'p1' }, { nm: 'Dal', q: 1, productId: 'p2' }],
  [{ nm: 'Atta', q: 3, productId: 'p1' }, { nm: 'Dal', q: 1, productId: 'p2' }]);
eq(d.length, 1, 'unchanged line produces no movement');
eq([d[0].oldQty, d[0].newQty, d[0].delta, d[0].stockChange], [2, 3, 1, -1]);
/* Removed line restores, added line deducts, duplicates aggregate */
d = S.computeDeltas(
  [{ item_name: 'Atta', qty: 2, product_id: 'p1' }],
  [{ nm: 'Atta', q: 1, productId: 'p1' }, { nm: 'Atta', q: 1, productId: 'p1' },
   { nm: 'Oil', q: 4, productId: 'p3' }]);
eq(d.length, 1); eq(d[0].name, 'Oil'); eq(d[0].delta, 4);
/* New bill = full deduct; void = full restore; services/pharm skip */
d = S.computeDeltas([], [{ nm: 'Atta', q: 2, productId: 'p1' },
  { nm: 'Haircut', q: 1, kind: 'service', serviceId: 's1' },
  { nm: 'Para', q: 5, productId: 'pharm:m1' }]);
eq(d.length, 1, 'service + pharmacy lines are not core stock');
d = S.computeDeltas([{ nm: 'Atta', q: 2, productId: 'p1' }], []);
eq(d[0].delta, -2); eq(d[0].stockChange, 2, 'void restores qty');

/* ── Exactly once ── */
const reg = [];
const k = S.movementKey({ shopId: 'sh1', billId: 'b1', reason: 'sale', itemKey: 'product:p1' });
eq(S.applyOnce(reg, k), true); eq(S.applyOnce(reg, k), false, 'second apply refused');
eq(S.voidDecision({ status: 'Paid' }).ok, true);
eq(S.voidDecision({ status: 'Voided' }).ok, false, 'void once only');
eq(S.voidDecision({ status: 'Paid', _stock_restored: true }).ok, false);
const warn = S.oversellWarnings(
  S.computeDeltas([], [{ nm: 'Atta', q: 5, productId: 'p1' }]), { 'product:p1': 2 });
eq(warn.length, 1); eq(warn[0].shortfall, 3, 'oversell is said, not clamped silently');

/* ── Settle honesty decision ── */
eq(S.settleDecision({ updateError: 'rls' }).revert, true);
eq(S.settleDecision({ paymentError: 'x' }).ok, false);
eq(S.settleDecision({ offline: true }).pending, true);
eq(S.settleDecision({}).ok, true);

/* ── Khata by customer_id ── */
const custs = [
  { id: 'c1', name: 'Ramesh', whatsapp: '9811111111' },
  { id: 'c2', name: 'Ramesh', whatsapp: '9822222222' },
  { id: 'c3', name: 'Sita', whatsapp: '9833333333' }];
const bills = [
  { customer_id: 'c1', customer_name: 'Ramesh', balance_due: 500, status: 'Credit' },
  { customer_id: 'c2', customer_name: 'Ramesh', balance_due: 300, status: 'Credit' },
  { customer_id: 'c1', customer_name: 'Old Name', balance_due: 100, status: 'Credit' }, // rename
  { customer_name: 'Ramesh', balance_due: 200, status: 'Credit' },      // legacy ambiguous
  { customer_name: 'Ramesh', customer_wa: '9822222222', balance_due: 50, status: 'Credit' },
  { customer_name: 'Sita', balance_due: 70, status: 'Credit' },          // legacy unique name
  { customer_name: 'Walk-in Customer', balance_due: 90, status: 'Credit' },
  { customer_id: 'c3', customer_name: 'Sita', balance_due: 999, status: 'Voided' }];
const kh = S.deriveKhata(bills, custs);
eq(kh.byCustomerId.c1, 600, 'id dues + rename follow the person');
eq(kh.byCustomerId.c2, 350, 'same-name customers do not merge; phone legacy lands right');
eq(kh.byCustomerId.c3, 70, 'unique-name legacy ok; voided excluded');
eq(kh.walkIn.balance, 90, 'walk-in dues labelled separately');
eq(kh.ambiguous.balance, 200, 'ambiguous same-name dues merged into nobody');
eq(S.derivedBalance(bills, custs[0], custs), 600);
eq(S.resolveCustomer(custs, 'Ramesh', ''), null, 'ambiguous name resolves to nobody');
eq(S.resolveCustomer(custs, 'Ramesh', '9822222222').id, 'c2');
eq(S.resolveCustomer(custs, 'Walk-in Customer', ''), null);

/* ── Cost snapshot mapping: never invent cost ── */
let snap = S.costSnapshot({ nm: 'Atta', productId: 'p1' }, { product: { cost_price: 320 } });
eq([snap.cost_price, snap.cost_source, snap.cost_estimated], [320, 'product_cost_price', false]);
snap = S.costSnapshot({ nm: 'Atta', productId: 'p1' }, { product: { cost_price: 0 } });
eq([snap.cost_price, snap.cost_estimated], [null, true], 'stored 0 = unknown, not free');
snap = S.costSnapshot({ nm: 'Thali', kind: 'dish' }, { dish: { dish_cost: 85 } });
eq([snap.cost_price, snap.cost_source], [85, 'dish_cost']);
snap = S.costSnapshot({ nm: 'Thali', kind: 'dish' }, {});
eq([snap.cost_price, snap.cost_estimated], [null, true], 'dish without cost field = null + estimate flag');
snap = S.costSnapshot({ nm: 'Para', productId: 'pharm:m9' },
  { batch: { cost: 22 }, medicine: { ptr: 25 } });
eq([snap.cost_price, snap.medicine_id, snap.item_id], [22, 'm9', 'pharm:m9'],
  'pharmacy batch cost/PTR + medicine identity');
snap = S.costSnapshot({ nm: 'Haircut', kind: 'service', serviceId: 's1' },
  { service: { cost_price: 50 } });
eq(snap.cost_price, 50);
eq(snap.item_name_snapshot, 'Haircut');

/* ── Free limit ── */
eq(S.freeLimitDecision(79).warn, false);
eq(S.freeLimitDecision(80).warn, true);
eq(S.freeLimitDecision(100).block, true);

/* ── Hold / park / resume ── */
let held = S.parkBill([], { label: 'Ramesh', cart: { p1: 2 }, total: 200 });
held = S.parkBill(held, { label: 'Sita', cart: { p2: 1 }, total: 90 });
eq(held.length, 2); eq(held[0].label, 'Sita', 'newest first');
const r = S.resumeBill(held, held[1].id);
eq(r.entry.label, 'Ramesh'); eq(r.entry.cart.p1, 2); eq(r.list.length, 1);
eq(S.deleteParked(r.list, r.list[0].id).length, 0);
ok(S.holdKey('shop1', 'user1') !== S.holdKey('shop1', 'user2'),
  'held bills are per shop + user');

/* ── Source contracts: owned pages wire the shared logic ── */
const billing = fs.readFileSync(path.join(root, 'billing.html'), 'utf8');
const billsHtml = fs.readFileSync(path.join(root, 'bills.html'), 'utf8');
const customers = fs.readFileSync(path.join(root, 'customers.html'), 'utf8');
for (const [name, src] of [['billing', billing], ['bills', billsHtml], ['customers', customers]])
  ok(src.includes('lib/stock-movement.js'), name + ' loads stock-movement');
ok(billing.includes('_checkFreeBillLimit') && billing.includes('SBPPlanTruth'),
  'free-limit gate uses plan truth when present');
ok(billing.includes('parkCurrentBill') && billing.includes('resumeHeldBill'),
  'hold/park wired');
ok(billing.includes('_stockForBill(_oldItems') && billing.includes('_editBillStockRestored'),
  'manual edit delta with reopen baseline');
ok(billing.includes("reason:'offline-retry'") || billing.includes("'offline-retry'"),
  'offline retry deducts core stock');
ok(billing.includes('WAS deducted on this device'), 'discard message honest');
ok(billing.includes('customer_id:_billCust') && billing.includes('customer_id:_posCust'),
  'customer_id stamped on manual + POS bills');
ok(!billing.includes("product_id:_pharmBillProductId(it.productId),unit:it.unit||'piece'}))"),
  'old snapshot-less POS insert gone');
ok(billsHtml.includes('SbpStock.settleDecision') &&
   billsHtml.indexOf("from('bills')") < billsHtml.indexOf('Server confirmed'),
  'settle verifies server before local state');
ok(billsHtml.includes('SBPLoyalty') && billsHtml.includes('reverseBill'),
  'loyalty void hook wired');
ok(billsHtml.includes('_stock_restored: true'), 'reopen marks stock restored');
ok(customers.includes('SbpStock.deriveKhata') && customers.includes('Walk-in dues'),
  'khata buckets + walk-in label');
ok(!customers.includes('custLiveBal(c.name)'), 'no name-keyed khata calls left');

/* Migration contracts */
const mig = fs.readFileSync(path.join(root,
  'db/migrations/129_bill_cost_snapshot_stock_movements.sql'), 'utf8');
for (const col of ['cost_price', 'item_name_snapshot', 'item_id', 'medicine_id',
                   'idempotency_key', 'qty_delta', 'ENABLE ROW LEVEL SECURITY'])
  ok(mig.includes(col), 'migration 129 has ' + col);
ok(fs.existsSync(path.join(root,
  'db/migrations/129_bill_cost_snapshot_stock_movements_rollback.sql')),
  'rollback exists');

/* Inline script parse for touched HTML */
for (const f of ['billing.html', 'bills.html', 'customers.html']) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  const blocks = [...src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(m => m[1]).filter(b => b.trim());
  blocks.forEach((b, i) => {
    try { new Function(b); } catch (e) {
      throw new Error(f + ' inline block ' + i + ' parse fail: ' + e.message);
    }
    n++;
  });
  console.log(f + ': ' + blocks.length + ' inline blocks parse OK');
}
console.log('overall-billing: ' + n + ' assertions PASS');
