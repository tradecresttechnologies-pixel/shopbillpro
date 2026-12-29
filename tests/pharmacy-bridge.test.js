'use strict';
/* Pharmacy POS -> core bills/bill_items bridge (audit bug 5).
   Mocked Supabase only; schema assumed from billing.html insert payload,
   migration 106 (taxable_amount/item_discount), folio bridge 030c, and
   bill_items kind check (020). Live schema is NOT verified by these tests. */
const assert = require('assert');
const D = require('../lib/pharmacy-data.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, b, m) { assert.strictEqual(a, b, m); n++; }

const SHOP = '11111111-1111-4111-8111-111111111111';
const MED = '22222222-2222-4222-8222-222222222222';
const BATCH = '33333333-3333-4333-8333-333333333333';

const sale = {
  billNo: 'PH-1001', date: '2026-12-29',
  items: [
    { medicineId: MED, brand: 'Para 650', schedule: 'OTC', qty: 2, price: 105, gstRate: 5,
      allocations: [{ batchId: BATCH, batchNo: 'B1', expiry: '2027-06-01', qty: 2 }],
      prescription: {} },
    { medicineId: MED, brand: 'Amox 250', schedule: 'H', qty: 1, price: 112, gstRate: 12,
      allocations: [{ batchId: BATCH, batchNo: 'B2', expiry: '2027-06-01', qty: 1 }],
      prescription: { patientName: 'Ramesh', prescriberName: 'Dr S', pharmacistName: 'Anita' } },
    { medicineId: MED, brand: 'ORS', schedule: 'OTC', qty: 3, price: 10, gstRate: 0,
      allocations: [{ batchId: BATCH, batchNo: 'B3', expiry: '2027-06-01', qty: 3 }],
      prescription: {} }
  ]
};

/* ---- pure mapping: price incl. GST -> taxable + GST, CGST/SGST split ---- */
const m = D.saleToBillRows(sale, SHOP);
eq(m.totals.grandTotal, 352, 'grand = sum incl-GST lines');
eq(m.totals.taxableAmount, 330, 'taxable backed out per gst_rate');
eq(m.totals.gstAmount, 22, 'gst total');
eq(m.totals.cgst, 11, 'cgst half');
eq(m.totals.sgst, 11, 'sgst half');
eq(m.bill.shop_id, SHOP, 'bill shop');
eq(m.bill.invoice_no, 'PH-1001', 'PH invoice number carried over');
eq(m.bill.invoice_date, '2026-12-29', 'invoice date');
eq(m.bill.customer_name, 'Ramesh', 'patient becomes customer');
eq(m.bill.payment_mode, 'Cash', 'default payment mode');
eq(m.bill.status, 'Paid', 'counter sale paid');
eq(m.bill.subtotal, 330, 'subtotal = taxable (no discounts)');
eq(m.bill.taxable_amount, 330, 'taxable_amount (106)');
eq(m.bill.item_discount, 0, 'item_discount (106)');
eq(m.bill.gst_amount, 22, 'bill gst_amount');
eq(m.bill.grand_total, 352, 'bill grand_total');
eq(m.bill.paid_amount, 352, 'paid in full');
eq(m.bill.balance_due, 0, 'no balance');
eq(m.bill.supply_type, 'intra', 'intra-state so reports split CGST/SGST');
eq(m.bill.is_gst_invoice, true, 'gst invoice flag');
ok(/CGST 11\.00 \+ SGST 11\.00/.test(m.bill.notes), 'split recorded in notes (no cgst columns)');
eq(m.items.length, 3, 'one bill_item per cart line');
eq(m.items[0].rate, 100, 'item rate is ex-GST like core billing');
eq(m.items[0].line_total, 210, 'line_total incl GST');
eq(m.items[0].gst_amount, 10, 'line gst');
eq(m.items[0].gst_rate, 5, 'line gst_rate from medicine');
eq(m.items[0].kind, 'product', 'kind satisfies bill_items_kind_check');
ok(!('product_id' in m.items[0]), 'no product_id (medicine id is not a products row)');
eq(m.items[2].gst_amount, 0, 'zero-rated line has no gst');

// odd paise: cgst+sgst must still equal gst exactly
const odd = D.saleToBillRows({ billNo: 'PH-2', date: '2026-12-29', items: [
  { brand: 'X', qty: 1, price: 101, gstRate: 18, prescription: {} }] }, SHOP);
eq(odd.totals.taxableAmount, 85.59, 'odd taxable');
eq(odd.totals.gstAmount, 15.41, 'odd gst');
eq(odd.totals.cgst + odd.totals.sgst, odd.totals.gstAmount, 'split sums to gst');
eq(odd.bill.customer_name, 'Walk-in Customer', 'walk-in default');

// partial payment override
const part = D.saleToBillRows(Object.assign({}, sale, { paidAmount: 100, paymentMode: 'UPI' }), SHOP);
eq(part.bill.status, 'Partial', 'partial status');
eq(part.bill.balance_due, 252, 'partial balance');
eq(part.bill.payment_mode, 'UPI', 'payment mode override');

/* ---- mocked Supabase ---- */
function mockSb(handlers) {
  const calls = [];
  function builder(table) {
    const b = { table, op: 'select', payload: null, filters: {} };
    b.select = () => b;
    b.eq = (k, v) => { b.filters[k] = v; return b; };
    b.limit = () => b;
    b.insert = (rows) => { b.op = 'insert'; b.payload = rows; return b; };
    b.update = (rows) => { b.op = 'update'; b.payload = rows; return b; };
    b.delete = () => { b.op = 'delete'; return b; };
    const run = (single) => {
      calls.push({ table, op: b.op, payload: b.payload, filters: b.filters });
      const h = handlers[table + ':' + b.op];
      const r = typeof h === 'function' ? h(b, calls) : (h || { data: single ? null : [], error: null });
      return Promise.resolve(r);
    };
    b.maybeSingle = () => run(true);
    b.single = () => run(true);
    b.then = (res, rej) => run(false).then(res, rej);
    return b;
  }
  return { from: builder, calls };
}
const inserts = (sb, t) => sb.calls.filter(c => c.table === t && c.op === 'insert');

(async () => {
  // happy path: check -> insert bill -> insert items
  let sb = mockSb({
    'bills:select': { data: null, error: null },
    'bills:insert': { data: { id: 'bill-1' }, error: null },
    'bill_items:insert': { data: null, error: null }
  });
  let r = await D.create(sb).bridgeSaleToBill(SHOP, sale);
  eq(r.ok, true, 'bridge ok');
  eq(r.billId, 'bill-1', 'bridge bill id');
  eq(inserts(sb, 'bills').length, 1, 'one bills insert');
  eq(inserts(sb, 'bills')[0].payload.invoice_no, 'PH-1001', 'inserted invoice_no');
  eq(inserts(sb, 'bill_items')[0].payload.length, 3, 'three items inserted');
  ok(inserts(sb, 'bill_items')[0].payload.every(i => i.bill_id === 'bill-1'), 'items linked to bill');

  // idempotent: existing bill with items -> no inserts at all
  sb = mockSb({
    'bills:select': { data: { id: 'bill-1' }, error: null },
    'bill_items:select': { data: [{ id: 'i1' }], error: null }
  });
  r = await D.create(sb).bridgeSaleToBill(SHOP, sale);
  eq(r.ok, true, 'duplicate is ok');
  eq(r.duplicate, true, 'duplicate flagged');
  eq(inserts(sb, 'bills').length + inserts(sb, 'bill_items').length, 0, 'duplicate inserts nothing');

  // partial earlier failure: bill exists, items missing -> complete items only
  sb = mockSb({
    'bills:select': { data: { id: 'bill-9' }, error: null },
    'bill_items:select': { data: [], error: null },
    'bill_items:insert': { data: null, error: null }
  });
  r = await D.create(sb).bridgeSaleToBill(SHOP, sale);
  eq(r.ok, true, 'completion ok');
  eq(r.completed, true, 'completion flagged');
  eq(inserts(sb, 'bills').length, 0, 'no second bill');
  eq(inserts(sb, 'bill_items')[0].payload[0].bill_id, 'bill-9', 'items completed on existing bill');

  // bills insert fails -> warning, no throw, no items
  sb = mockSb({
    'bills:select': { data: null, error: null },
    'bills:insert': { data: null, error: { message: 'RLS denied' } }
  });
  r = await D.create(sb).bridgeSaleToBill(SHOP, sale);
  eq(r.ok, false, 'insert failure not ok');
  ok(/register/.test(r.warning) && /RLS denied/.test(r.warning), 'warning explains register saved');
  eq(inserts(sb, 'bill_items').length, 0, 'no items after bill failure');

  // pre-106 DB: strip taxable columns and retry
  let billTries = 0;
  sb = mockSb({
    'bills:select': { data: null, error: null },
    'bills:insert': (b) => (++billTries === 1
      ? { data: null, error: { message: "column bills.taxable_amount does not exist" } }
      : { data: { id: 'bill-2' }, error: null }),
    'bill_items:insert': { data: null, error: null }
  });
  r = await D.create(sb).bridgeSaleToBill(SHOP, sale);
  eq(r.ok, true, 'strip-retry succeeds');
  ok(!('taxable_amount' in inserts(sb, 'bills')[1].payload), 'retry stripped 106 columns');

  // items fail after bill insert -> rollback delete + warning
  sb = mockSb({
    'bills:select': { data: null, error: null },
    'bills:insert': { data: { id: 'bill-3' }, error: null },
    'bill_items:insert': { data: null, error: { message: 'items boom' } },
    'bills:delete': { data: null, error: null }
  });
  r = await D.create(sb).bridgeSaleToBill(SHOP, sale);
  eq(r.ok, false, 'items failure not ok');
  ok(sb.calls.some(c => c.table === 'bills' && c.op === 'delete' && c.filters.id === 'bill-3'),
     'orphan bill rolled back');

  // recordSale: bridge failure must not lose the register sale
  sb = mockSb({
    'pharmacy_prescriptions:insert': { data: { id: 'rx-1' }, error: null },
    'pharmacy_sales_register:insert': { data: null, error: null },
    'pharmacy_batches:select': { data: { quantity_on_hand: 10, expiry_date: '2099-12-01', batch_number: 'B1' }, error: null },
    'pharmacy_batches:update': { data: null, error: null },
    'bills:select': { data: null, error: null },
    'bills:insert': { data: null, error: { message: 'bills down' } }
  });
  r = await D.create(sb).recordSale(SHOP, JSON.parse(JSON.stringify(sale)), {});
  eq(r.ok, true, 'recordSale succeeds despite bridge failure');
  ok(/bills down/.test(r.warning), 'recordSale surfaces bridge warning');
  eq(inserts(sb, 'pharmacy_sales_register').length, 1, 'register rows saved first');

  // recordSale happy path: warning null, bridge bill created
  sb = mockSb({
    'pharmacy_prescriptions:insert': { data: { id: 'rx-1' }, error: null },
    'pharmacy_sales_register:insert': { data: null, error: null },
    'pharmacy_batches:select': { data: { quantity_on_hand: 10, expiry_date: '2099-12-01', batch_number: 'B1' }, error: null },
    'pharmacy_batches:update': { data: null, error: null },
    'bills:select': { data: null, error: null },
    'bills:insert': { data: { id: 'bill-4' }, error: null },
    'bill_items:insert': { data: null, error: null }
  });
  r = await D.create(sb).recordSale(SHOP, JSON.parse(JSON.stringify(sale)), {});
  eq(r.ok, true, 'recordSale ok');
  eq(r.warning, null, 'no warning on success');
  eq(r.billBridge.billId, 'bill-4', 'bridge result attached');

  console.log('pharmacy-bridge.test.js: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
