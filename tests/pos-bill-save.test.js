'use strict';
/* POS bill server-save failure (live 2026-12-31): cart ₹841.94, Bill Now,
   toast "bill saved locally — pharmacy register and batch stock were not
   updated", stock unchanged, cart cleared.
   Root causes locked here:
   1. billData sends cash_tendered/change_returned — no migration ever
      created them; PostgREST rejects the WHOLE insert on DBs without
      them. insertBill must strip the named unknown column and retry.
   2. confirmPOSCheckout swallowed the insert error into a local_ bill
      and still showed PAID. Online failure must stop, cart safe.
   3. bill_items insert error was ignored entirely.
   4. Local/pending bills had no visible retry path. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../lib/sbp-cache.js');
const W = require('../lib/pharmacy-wire.js');
const D = require('../lib/pharmacy-data.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const BILL = { shop_id: 's1', invoice_no: 'INV-0001', invoice_date: '2026-12-31',
  customer_name: 'Walk-in Customer', customer_wa: '', payment_mode: 'Cash',
  status: 'Paid', cash_tendered: 900, change_returned: 58.06,
  subtotal: 801.85, gst_amount: 40.09, discount: 0, taxable_amount: 801.85,
  item_discount: 0, supply_type: 'intra', grand_total: 841.94,
  paid_amount: 841.94, balance_due: 0, bill_mode: 'pos',
  table_number: null, table_session_id: null };

/* Mock supabase: bills table missing the given columns. */
function mockSb(missingCols, failWith) {
  const calls = [];
  return { calls, from(table) {
    const q = { table, op: null, row: null,
      insert(row) { q.op = 'insert'; q.row = row; return q; },
      update(row) { q.op = 'update'; q.row = row; return q; },
      select() { return q; }, eq() { return q; },
      async single() {
        calls.push({ table, op: q.op, row: { ...q.row } });
        if (failWith) return { data: null, error: failWith };
        for (const col of missingCols) {
          if (col in q.row) return { data: null, error: {
            code: 'PGRST204',
            message: "Could not find the '" + col + "' column of 'bills' in the schema cache" } };
        }
        return { data: { id: 'bill-uuid-1', ...q.row }, error: null };
      },
      then(res) { // update path (no .single)
        calls.push({ table, op: q.op, row: { ...q.row } });
        if (failWith) return res({ data: null, error: failWith });
        for (const col of missingCols) {
          if (col in q.row) return res({ data: null, error: {
            message: 'column bills.' + col + ' does not exist' } });
        }
        return res({ data: [], error: null });
      } };
    return q;
  } };
}

(async () => {
  /* 1. Missing cash columns: strip-and-retry saves the bill */
  let sb = mockSb(['cash_tendered', 'change_returned']);
  let r = await C.insertBill(sb, BILL);
  ok(!r.error && r.data.id === 'bill-uuid-1', 'bill saves after stripping unknown cash columns');
  ok(r.strippedColumns.join(',') === 'cash_tendered,change_returned', 'stripped columns reported');
  ok(sb.calls.length === 3, 'one retry per unknown column');
  ok(sb.calls[2].row.grand_total === 841.94 && sb.calls[2].row.invoice_no === 'INV-0001',
     'core bill data intact after strip');

  /* 2. Pre-106 DB (taxable/item_discount) still self-heals */
  sb = mockSb(['taxable_amount', 'item_discount', 'table_session_id']);
  r = await C.insertBill(sb, BILL);
  ok(!r.error && r.strippedColumns.length === 3, 'older missing columns stripped too');

  /* 3. Core column missing: never strip, error surfaces */
  sb = mockSb(['grand_total']);
  r = await C.insertBill(sb, BILL);
  ok(r.error && sb.calls.length === 1, 'core column failure is not retried away');

  /* 4. RLS / duplicate / session errors: no retry, friendly English */
  sb = mockSb([], { code: '42501', message: 'new row violates row-level security policy for table "bills"' });
  r = await C.insertBill(sb, BILL);
  ok(r.error && sb.calls.length === 1, 'RLS error surfaces immediately');
  ok(/permission to save bills/.test(C.friendlyBillError(r.error)), 'RLS friendly message');
  ok(/already exists/.test(C.friendlyBillError({ code: '23505', message: 'duplicate key' })), 'duplicate friendly');
  ok(/session has expired/.test(C.friendlyBillError({ message: 'JWT expired' })), 'session friendly');
  ok(/NOT saved on the server/.test(C.friendlyBillError({ message: 'Failed to fetch' })), 'network friendly');
  ok(/Cart is safe/.test(C.friendlyBillError(r.error)), 'every failure says cart is safe');

  /* 5. updateBill strip-retry */
  sb = mockSb(['cash_tendered']);
  r = await C.updateBill(sb, 'bill-uuid-1', { cash_tendered: 900, grand_total: 841.94 });
  ok(!r.error && r.strippedColumns[0] === 'cash_tendered', 'update strips unknown column');

  /* 6. missingColumn parsing */
  ok(C.missingColumn({ message: "Could not find the 'cash_tendered' column of 'bills' in the schema cache" }) === 'cash_tendered', 'PostgREST parse');
  ok(C.missingColumn({ message: 'column "change_returned" does not exist' }) === 'change_returned', 'PG parse');
  ok(C.missingColumn({ message: 'permission denied' }) === null, 'non-column error null');

  /* 7. Pending detection: local + flagged, server bills excluded */
  const pend = C.pendingBills([
    { id: 'local_123', invoice_no: 'INV-0001' },
    { id: 'uuid-1', invoice_no: 'INV-0002', pending_pharmacy_sync: true },
    { id: 'uuid-2', invoice_no: 'INV-0003' },
    { id: 'uuid-3', invoice_no: 'INV-0004', pending_sync: false, pending_pharmacy_sync: false }]);
  ok(pend.length === 2 && pend[0].invoice_no === 'INV-0001', 'pending bills detected');

  /* 8. recordSale: register rows + FEFO batch deduction, H1 Rx fields */
  const shopId = '11111111-1111-1111-1111-111111111111';
  const medId = '22222222-2222-2222-2222-222222222222';
  const batchId = '33333333-3333-3333-3333-333333333333';
  const pharmId = '44444444-4444-4444-4444-444444444444';
  const store = { register: [], prescriptions: [], batchQty: 20 };
  const sb2 = { from(table) {
    const q = { op: null, row: null,
      insert(row) { q.op = 'insert'; q.row = row; return q; },
      update(row) { q.op = 'update'; q.row = row; return q; },
      select() { return q; }, eq() { return q; },
      async single() {
        if (table === 'pharmacy_batches' && q.op !== 'update')
          return { data: { quantity_on_hand: store.batchQty, expiry_date: '2027-06-30', batch_number: 'AZI2601' }, error: null };
        if (table === 'pharmacy_prescriptions') { store.prescriptions.push(q.row); return { data: { id: '55555555-5555-5555-5555-555555555555' }, error: null }; }
        return { data: { id: 'x' }, error: null };
      },
      then(res) {
        if (table === 'pharmacy_sales_register') store.register = store.register.concat(q.row);
        if (table === 'pharmacy_batches' && q.op === 'update') store.batchQty = q.row.quantity_on_hand;
        return res({ data: [], error: null });
      } };
    return q;
  } };
  const sale = W.saleFromCoreBill(
    { invoiceNo: 'INV-0001', date: '2026-12-31', customerName: 'Ram', customerWa: '',
      paymentMode: 'Cash', paidAmount: 240, discount: 0 },
    [{ medicineId: medId, brand: 'Azithromycin', generic: 'Azithromycin', strength: '500mg',
       schedule: 'H1', qty: 2, price: 120, mrp: 120, gstRate: 5,
       allocations: [{ batchId, batchNo: 'AZI2601', expiry: '2027-06-30', qty: 2 }],
       prescription: { patientName: 'Ram', patientAddress: 'Gorakhpur',
                       prescriberName: 'Dr A', prescriptionDate: '2026-12-31' } }]);
  const res = await D.create(sb2).recordSale(shopId, sale, { pharmacistId: pharmId, skipBridge: true });
  ok(res.ok && !res.warning, 'recordSale ok with skipBridge');
  ok(store.register.length === 1 && store.register[0].bill_number === 'INV-0001' &&
     store.register[0].schedule === 'H1' && store.register[0].quantity === 2, 'H1 register row written');
  ok(store.register[0].patient_name === 'Ram' && store.register[0].prescriber_name === 'Dr A',
     'Rx patient/prescriber in register');
  ok(store.batchQty === 18, 'FEFO batch deducted 20 -> 18');
  ok(store.prescriptions.length === 1, 'prescription row saved');

  /* H1 without pharmacist profile still blocked before any write */
  let threw = false;
  try { await D.create(sb2).recordSale(shopId, sale, { pharmacistId: null, skipBridge: true }); }
  catch (e) { threw = /pharmacist/.test(e.message); }
  ok(threw && store.batchQty === 18, 'H1 without pharmacist blocked, no double deduction');

  /* 9. billing.html wiring (static): no silent local fallback online */
  const html = read('billing.html');
  ok(!html.includes("bill saved locally — pharmacy register"), 'old silent-local toast gone');
  ok(html.includes('SbpCache.friendlyBillError(error)'), 'insert error shown in plain English');
  ok(html.includes('Cart is safe, tap Confirm to try again'), 'bill_items failure keeps cart');
  ok(html.includes("await _sb.from('bills').delete().eq('id',data.id)"), 'items failure rolls back bill');
  ok(html.includes('pending_sync:!isEditMode'), 'offline bill marked pending sync');
  ok(html.includes('pending_pharmacy_sync:true'), 'register failure marked pending');
  ok(html.includes('id="pos-pending-sync"') && html.includes('retryPendingSync(this)'),
     'pending banner + Retry Sync button in POS');
  ok(html.includes('discardPendingLocalBills()'), 'discard local copy option');
  ok(html.includes("eq('bill_number',bill.invoice_no)"), 'retry checks register before deducting again');
  ok(html.includes("eq('invoice_no',bill.invoice_no)"), 'retry reuses existing server bill, no duplicate');
  ok(html.includes('pending sync — pharmacy register and batch stock will update on Retry Sync'),
     'offline toast says pending, not saved');

  /* 10. Migration 120 creates the cash columns */
  const mig = read('db/migrations/120_bills_cash_tendered.sql');
  ok(/ADD COLUMN IF NOT EXISTS cash_tendered/.test(mig) &&
     /ADD COLUMN IF NOT EXISTS change_returned/.test(mig), 'migration 120 cash columns');

  console.log('pos-bill-save: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
