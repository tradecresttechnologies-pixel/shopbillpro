const assert = require('assert');
const fs = require('fs');
const W = require('../lib/pharmacy-wire.js');
const D = require('../lib/pharmacy-data.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const today = new Date('2026-12-30T10:00:00');

const meds = [
  { id: 'm1', brand: 'Paracetamol', strength: '650mg', generic: 'Paracetamol',
    manufacturer: 'Cipla', schedule: 'OTC', mrp: 32, ptc: 32, gstRate: 5,
    barcode: '8901234567890', reorderLevel: 10 },
  { id: 'm2', brand: 'Azithromycin', strength: '250mg', generic: 'Azithromycin',
    manufacturer: 'Sun', schedule: 'H1', mrp: 120, ptc: 120, gstRate: 12,
    barcode: '8909999999999', reorderLevel: 5 },
];
const batches = [
  { id: 'b1', medicineId: 'm1', batchNo: 'OLD', expiry: '2027-02-01', qty: 10 },
  { id: 'b2', medicineId: 'm1', batchNo: 'NEW', expiry: '2027-09-01', qty: 20 },
  { id: 'b3', medicineId: 'm1', batchNo: 'EXP', expiry: '2026-01-01', qty: 99 },
  { id: 'b4', medicineId: 'm2', batchNo: 'AZ1', expiry: '2027-05-01', qty: 8 },
];

// Category guard: retail untouched
ok(W.isPharmacyShop({ shop_type: 'pharmacy_retail' }), 'pharmacy detected');
ok(W.isPharmacyShop({ shop_type: 'medical_store' }), 'medical store detected');
ok(!W.isPharmacyShop({ shop_type: 'kirana' }), 'retail not pharmacy');
ok(!W.isPharmacyShop({}), 'empty not pharmacy');

// Medicines -> core POS items: stock = sellable only, price ex-GST back to MRP
const items = W.medicinesToPosItems(meds, batches, today);
ok(items[0].id === 'pharm:m1' && items[0]._pharmacy, 'pharm id');
ok(items[0].stock_qty === 30, 'expired batch excluded from stock');
ok(Math.abs(items[0].price * 1.05 - 32) < 0.02, 'POS price + GST lands on MRP, not above');
ok(items[0].searchText.includes('cipla') && items[0].searchText.includes('8901234567890'), 'search text generic/manufacturer/barcode');

// Scan lookup + merge keeps core products, replaces stale pharm rows
ok(W.findByBarcode(items, '8909999999999').name.includes('Azithromycin'), 'scan finds medicine');
ok(W.findByBarcode(items, '000') === null, 'unknown barcode null');
const merged = W.mergePosItems([{ id: 'p1', name: 'Rice' }, { id: 'pharm:m1', name: 'stale' }], items);
ok(merged.length === 3 && merged[0].name === 'Rice' && merged[1].stock_qty === 30, 'merge keeps retail, refreshes pharm');

// FEFO + expired block + oversell
const fefo = W.fefoAllocations(batches, 'm1', 15, today);
ok(fefo.allocations[0].batchNo === 'OLD' && fefo.allocations[0].qty === 10, 'FEFO earliest first');
ok(fefo.allocations[1].batchNo === 'NEW' && fefo.shortfall === 0, 'FEFO spills to next');
ok(W.fefoAllocations(batches, 'm1', 500, today).shortfall === 470, 'oversell shortfall, expired never allocated');

// Schedule gate: H1 without Rx blocked, with Rx passes; OTC no Rx needed
const cartH1 = { 'pharm:m2': 2 };
let built = W.buildSaleItems(cartH1, items, batches, {}, today);
ok(!built.ok && built.rxNeeded && /patient name/.test(built.errors.join(' ')), 'H1 blocked without Rx');
built = W.buildSaleItems(cartH1, items, batches, { patientName: 'Ram', prescriberName: 'Dr A' }, today);
ok(built.ok && built.saleItems[0].allocations[0].batchNo === 'AZ1', 'H1 passes with Rx, FEFO batch');
built = W.buildSaleItems({ 'pharm:m1': 3 }, items, batches, {}, today);
ok(built.ok && !built.rxNeeded, 'OTC no Rx needed');
built = W.buildSaleItems({ 'pharm:m1': 999 }, items, batches, {}, today);
ok(!built.ok && /sellable/.test(built.errors.join(' ')), 'oversell blocked in cart validation');

// MRP / DPCO guard
const pricey = W.medicinesToPosItems([{ ...meds[0], ptc: 40 }], batches, today);
ok(!W.buildSaleItems({ 'pharm:m1': 1 }, pricey, batches, {}, today).ok, 'price above MRP blocked');
const dpco = W.medicinesToPosItems([{ ...meds[0], dpcoPrice: 25 }], batches, today);
ok(/DPCO/.test(W.buildSaleItems({ 'pharm:m1': 1 }, dpco, batches, {}, today).errors.join(' ')), 'DPCO ceiling blocked');

// Real payment/discount/customer passthrough, no fake Cash/full
const sale = W.saleFromCoreBill(
  { invoiceNo: 'INV-0007', date: '2026-12-30', customerName: 'Ram', customerWa: '9999999999',
    paymentMode: 'UPI', paidAmount: 100, discount: 20 },
  [{ brand: 'Paracetamol', qty: 2, price: 32, mrp: 32, gstRate: 5, schedule: 'OTC', allocations: [] }]);
ok(sale.paymentMode === 'UPI' && sale.discount === 20 && sale.customerName === 'Ram', 'core facts pass through');
const rows = D.saleToBillRows(sale, 'shop1');
ok(rows.bill.payment_mode === 'UPI' && rows.bill.discount === 20, 'bill row real payment+discount');
ok(rows.bill.grand_total === 44 && rows.bill.paid_amount === 44, 'grand = 64-20, paid clamped');
ok(rows.bill.customer_name === 'Ram', 'customer on bill');
const credit = D.saleToBillRows({ ...sale, paymentMode: 'Credit', paidAmount: 0, discount: 0 }, 'shop1');
ok(credit.bill.status === 'Pending' && credit.bill.balance_due === 64, 'credit khata balance, not fake paid');

// Stock sync plan: mirror = sellable sum, match barcode then name, no double count
const plan = W.stockSyncPlan(meds, batches,
  [{ id: 'p9', name: 'Other', barcode: '8901234567890', stock_qty: 129 },
   { id: 'p10', name: 'Azithromycin 250mg', barcode: '', stock_qty: 8 }], today);
ok(plan.updates.length === 1 && plan.updates[0].to === 30 && plan.updates[0].from === 129, 'sync fixes mirror to sellable sum');
ok(plan.missing.length === 0, 'name match found');
ok(W.stockSyncPlan(meds, batches, [], today).missing.length === 2, 'missing products listed, not invented');

// Duplicate purchase invoice
ok(W.duplicateInvoice([{ supplier: 'ABC Pharma', invoiceNo: 'INV-9' }], 'abc pharma', 'inv-9'), 'duplicate invoice caught');
ok(!W.duplicateInvoice([{ supplier: 'ABC', invoiceNo: 'INV-9' }], 'ABC', 'INV-10'), 'new invoice allowed');
ok(!W.duplicateInvoice([], 'ABC', ''), 'blank invoice not duplicate');

// Profile single source: pharmacy identity kept, core fills blanks
const prof = W.profileFromCore(
  { name: 'Sharma Medical', gstin: '09ABCDE1234F1Z5', address: 'Gorakhpur', phone: '111' },
  { storeName: 'Old Name', gstin: 'OLD', premisesAddress: 'Old', phone: '222', licences: [{ form: '20' }] });
ok(prof.storeName === 'Old Name' && prof.gstin === 'OLD' && prof.licences.length === 1, 'pharmacy profile kept, no core revert, licence kept');
const rowsProf = D.rowsToProfile(
  { display_name: 'Old', address_line: 'Old', phone: '222', gstin: 'OLD', settings: {} }, [], [],
  { name: 'Core Name', address: 'Core Addr', phone: '111', gstin: 'CORE-GST' });
ok(rowsProf.storeName === 'Old' && rowsProf.gstin === 'OLD', 'rowsToProfile pharmacy identity kept, no revert');

// Expiry/low alerts for core dashboard
const alerts = W.expiryAlerts(meds, batches, today);
ok(alerts.expired === 1 && alerts.expiring90 === 1, 'expiry alerts counted');

// Source wiring checks (billing/sidebar/dashboard/stock/pharmacy pages)
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const billing = read('billing.html');
ok(billing.includes('pharmacy-wire.js') && billing.includes('isPharmacyShop'), 'billing loads wire, guarded');
ok(billing.includes('skipBridge'), 'core bill written once, bridge skipped');
ok(billing.includes('buildSaleItems'), 'FEFO/Rx validation before core save');
const sidebar = read('lib/sidebar-engine.js');
ok(sidebar.includes('billing.html?mode=pos'), 'sidebar billing -> core POS');
const dash = read('dashboard.html');
ok(dash.includes('billing.html?mode=pos'), 'dashboard quick action -> core POS');
const stock = read('stock.html');
ok(stock.includes('pharmacy-wire') || stock.includes('PharmacyWire'), 'stock wired to medicines');
const pharm = read('pharmacy.html');
ok(pharm.includes('billing.html?mode=pos'), 'pharmacy POS entry -> core billing');
const data = read('lib/pharmacy-data.js');
ok(data.includes('already entered'), 'duplicate invoice guard in data layer');
ok(data.includes('supplierLinked'), 'supplier ledger link in data layer');

console.log('pharmacy-wire: ' + n + ' assertions passed');
