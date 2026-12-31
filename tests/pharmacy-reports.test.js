'use strict';
/* Pharmacy Reports hub (2026-12-31): pure math in lib/pharmacy-reports.js,
   pharmacist-name fix in lib/pharmacy-data.js, UI wiring in reports.html,
   sidebar entry + role gates. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('../lib/pharmacy-reports.js');
const D = require('../lib/pharmacy-data.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }
function near(a, b, msg) { assert.ok(Math.abs(a - b) < 0.01, msg + ' (' + a + ' vs ' + b + ')'); n++; }

const TODAY = '2026-12-31';
const RANGE = { from: '2026-12-01', to: '2026-12-31' };

/* ---- date ranges ---- */
eq(R.rangeForPeriod('today', TODAY).from, TODAY, 'today range');
eq(R.rangeForPeriod('7d', TODAY).from, '2026-12-25', '7d range start');
eq(R.rangeForPeriod('week', TODAY).from, '2026-12-25', 'week = last 7 days');
eq(R.rangeForPeriod('30d', TODAY).from, '2026-12-02', '30d range start');
eq(R.rangeForPeriod('month', TODAY).from, '2026-12-01', 'month range start');
eq(R.rangeForPeriod('custom', TODAY, '2026-11-05', '2026-11-20').to, '2026-11-20', 'custom range');
eq(R.rangeForPeriod('all', TODAY).from, '', 'all = open range');
ok(R.inRange('2026-12-01', RANGE) && R.inRange('2026-12-31', RANGE), 'range inclusive');
ok(!R.inRange('2026-11-30', RANGE) && !R.inRange('', RANGE), 'range excludes outside/blank');

/* ---- role gate ---- */
ok(R.canViewPharmacyReports('owner'), 'owner allowed');
ok(R.canViewPharmacyReports('manager'), 'manager allowed');
ok(R.canViewPharmacyReports('pharmacist'), 'pharmacist allowed');
ok(R.canViewPharmacyReports('Admin'), 'admin allowed');
ok(R.canViewPharmacyReports(''), 'missing role = owner-class session');
ok(!R.canViewPharmacyReports('cashier'), 'cashier blocked from profit/purchase/GST');
ok(!R.canViewPharmacyReports('viewer'), 'viewer blocked');
ok(!R.canViewPharmacyReports('housekeeper'), 'unknown staff role blocked');
ok(R.isPharmacyShopType('pharmacy_retail') && R.isPharmacyShopType('medical_store'), 'pharmacy shop types');
ok(!R.isPharmacyShopType('grocery') && !R.isPharmacyShopType(''), 'non-pharmacy shop types');

/* ---- fixtures ---- */
const bills = [
  { date: '2026-12-30', invoiceNo: 'PH-1', customerName: 'A', customerGstin: '',
    paymentMode: 'Cash', status: 'Paid', grandTotal: 1120, paidAmount: 1120,
    balanceDue: 0, discount: 80, gstAmount: 120, taxableAmount: 1000,
    supplyType: 'intra',
    items: [{ name: 'Med A', qty: 10, rateExGst: 100, gstRate: 12,
              lineTotal: 1120, gstAmount: 120, hsn: '3004' }] },
  { date: '2026-12-30', invoiceNo: 'PH-2', customerName: 'Clinic',
    customerGstin: '09ABCDE1234F1Z5', paymentMode: 'UPI', status: 'Partial',
    grandTotal: 525, paidAmount: 325, balanceDue: 200, discount: 0,
    gstAmount: 25, taxableAmount: 500, supplyType: 'intra',
    items: [{ name: 'Med B', qty: 5, rateExGst: 100, gstRate: 5,
              lineTotal: 525, gstAmount: 25, hsn: '' }] },
  { date: '2026-12-31', invoiceNo: 'PH-3', customerName: 'B', customerGstin: '',
    paymentMode: 'Card', status: 'Paid', grandTotal: 236, paidAmount: 236,
    balanceDue: 0, discount: 0, gstAmount: 36, taxableAmount: 200,
    supplyType: 'inter',
    items: [{ name: 'Med C', qty: 2, rateExGst: 100, gstRate: 18,
              lineTotal: 236, gstAmount: 36, hsn: '3004' }] },
  { date: '2026-12-31', invoiceNo: 'PH-4', customerName: 'Void', customerGstin: '',
    paymentMode: 'Cash', status: 'Voided', grandTotal: 9999, paidAmount: 9999,
    balanceDue: 0, discount: 0, gstAmount: 999, taxableAmount: 9000,
    supplyType: 'intra', items: [] },
  { date: '2026-11-15', invoiceNo: 'PH-0', customerName: 'Old', customerGstin: '',
    paymentMode: 'Cash', status: 'Paid', grandTotal: 100, paidAmount: 100,
    balanceDue: 0, discount: 0, gstAmount: 0, taxableAmount: 100,
    supplyType: 'intra', items: [] }
];
const medicines = [
  { id: 'm1', brand: 'Med A', schedule: 'H1', subcategory: 'Antibiotic',
    mrp: 120, gstRate: 12, hsn: '3004', reorderLevel: 20, ptr: 80 },
  { id: 'm2', brand: 'Med B', schedule: 'OTC', subcategory: 'General',
    mrp: 110, gstRate: 5, hsn: '', reorderLevel: 0, ptr: 70 },
  { id: 'm3', brand: 'Med C', schedule: 'H', subcategory: 'General',
    mrp: 130, gstRate: 18, hsn: '', reorderLevel: 5, ptr: 0 }
];
const batches = [
  { id: 'b1', medicineId: 'm1', batchNo: 'A1', expiry: '2027-06-30', qty: 50, cost: 80, supplier: 'Supplier One' },
  { id: 'b2', medicineId: 'm1', batchNo: 'A0', expiry: '2026-11-30', qty: 10, cost: 80, supplier: 'Supplier One' },
  { id: 'b3', medicineId: 'm2', batchNo: 'B1', expiry: '2026-12-31', qty: 8, cost: 70, supplier: '' },
  { id: 'b4', medicineId: 'm3', batchNo: 'C1', expiry: '2027-03-31', qty: 3, cost: 90, supplier: '' },
  { id: 'b5', medicineId: 'm3', batchNo: 'C0', expiry: '2027-12-31', qty: 0, cost: 90, supplier: '' }
];
const purchases = [
  { date: '2026-12-05', supplier: 'Supplier One', supplierLicence: 'UP-20-111',
    supplierGstin: '09AAAAA1111A1Z1', invoiceNo: 'INV-1', status: 'received',
    medicineId: 'm1', medicineName: 'Med A', batchNo: 'A1', expiry: '2027-06-30',
    qty: 100, ptr: 80, gstRate: 12, amount: 8000 },
  { date: '2026-12-10', supplier: 'Supplier Two', supplierLicence: '',
    supplierGstin: '', invoiceNo: 'INV-2', status: 'received',
    medicineId: 'm2', medicineName: 'Med B', batchNo: 'B1', expiry: '2026-12-31',
    qty: 20, ptr: 70, gstRate: 5, amount: null },
  { date: '2026-11-01', supplier: 'Supplier One', supplierLicence: 'UP-20-111',
    supplierGstin: '', invoiceNo: 'INV-0', status: 'received',
    medicineId: 'm1', medicineName: 'Med A', batchNo: 'A0', expiry: '2026-11-30',
    qty: 10, ptr: 80, gstRate: 12, amount: 800 }
];
const register = [
  { date: '2026-12-30', billNo: 'PH-1', schedule: 'H1', medicineId: 'm1',
    medicineName: 'Med A', manufacturer: 'Maker', batchId: 'b1', batchNo: 'A1',
    expiry: '2027-06-30', qty: 10, unitPrice: 112, total: 1120,
    patientName: 'Patient One', patientAddress: 'Gorakhpur',
    prescriberName: 'Dr One', prescriberAddress: 'Clinic Road',
    pharmacistName: '', isVoid: false },
  { date: '2026-12-30', billNo: 'PH-2', schedule: 'OTC', medicineId: 'm2',
    medicineName: 'Med B', manufacturer: '', batchId: 'b3', batchNo: 'B1',
    expiry: '2027-01-31', qty: 5, unitPrice: 105, total: 525,
    patientName: '', patientAddress: '', prescriberName: '',
    prescriberAddress: '', pharmacistName: 'Anita Verma', isVoid: false },
  { date: '2026-12-31', billNo: 'PH-9', schedule: 'H1', medicineId: 'm1',
    medicineName: 'Med A', manufacturer: 'Maker', batchId: 'b1', batchNo: 'A1',
    expiry: '2027-06-30', qty: 99, unitPrice: 112, total: 11088,
    patientName: 'Void Patient', patientAddress: '', prescriberName: 'Dr Void',
    prescriberAddress: '', pharmacistName: '', isVoid: true }
];
const pharmacists = [
  { name: 'Second Pharmacist', registrationNumber: 'UPPC-2', isPrimary: false },
  { name: 'Anita Verma', registrationNumber: 'UPPC-1', isPrimary: true }
];

/* ---- 1. day book ---- */
const day = R.dayBook(bills, RANGE);
eq(day.rows.length, 2, 'day book: 2 dates (void + out-of-range excluded)');
eq(day.rows[0].billCount, 2, 'day book bill count');
near(day.rows[0].grossSales, 1725, 'gross = grand + discount');
near(day.rows[0].discount, 80, 'discount total');
near(day.rows[0].cash, 1120, 'cash collected');
near(day.rows[0].upi, 325, 'upi collected (paid part only)');
near(day.rows[0].outstandingAdded, 200, 'khata outstanding added');
near(day.rows[1].card, 236, 'card collected');
near(day.totals.netSales, 1881, 'day book net sales total');
near(day.totals.gstCollected, 181, 'GST collected total');
eq(R.dayBook([], RANGE).rows.length, 0, 'day book empty is honest');

/* ---- 2. GST summary ---- */
const gst = R.gstSummary(bills, RANGE);
eq(gst.rateRows.length, 3, 'GST rate rows 5/12/18');
const g12 = gst.rateRows.filter(r => r.rate === 12)[0];
near(g12.taxable, 1000, '12% taxable'); near(g12.cgst, 60, 'CGST half');
near(g12.sgst, 60, 'SGST half'); near(g12.igst, 0, 'intra has no IGST');
const g18 = gst.rateRows.filter(r => r.rate === 18)[0];
near(g18.igst, 36, 'inter-state IGST'); near(g18.cgst, 0, 'inter has no CGST');
near(gst.totals.totalGst, 181, 'GST total');
eq(gst.b2b.billCount, 1, 'B2B by customer GSTIN');
eq(gst.b2c.billCount, 2, 'B2C count');
ok(gst.hasHsn, 'HSN present when entered');
eq(gst.hsnRows.length, 1, 'HSN rows grouped (3004 only)');
near(gst.hsnRows[0].taxable, 1200, 'HSN taxable');
ok(/not a filed return/.test(gst.note), 'GSTR-ready honesty label');
const gstNoHsn = R.gstSummary([bills[1]], RANGE);
ok(!gstNoHsn.hasHsn, 'no HSN invented when not entered');

/* ---- 3. purchase register ---- */
const pur = R.purchaseRegister(purchases, RANGE);
eq(pur.rows.length, 2, 'purchase rows in range');
near(pur.rows[1].amount, 1400, 'amount falls back to qty x PTR');
near(pur.rows[0].inputGstEst, 8000 - 8000 / 1.12, 'estimated input GST (PTR incl.)');
eq(pur.rows[1].supplierLicence, '', 'missing supplier licence stays blank');
near(pur.totals.amount, 9400, 'purchase total');

/* ---- 4. stock report ---- */
const stock = R.stockReport(medicines, batches, TODAY);
eq(stock.rows.length, 4, 'stock rows exclude zero-qty batch');
eq(stock.rows[0].batchNo, 'A0', 'earliest expiry first');
eq(stock.rows[0].flag, 'expired', 'expired flag (month-end passed)');
eq(stock.rows[1].flag, 'near30', 'Jan 2027 expiry within 30 days of 31 Dec');
eq(stock.rows[2].flag, 'near90', 'Mar 2027 expiry within 90 days');
near(stock.totals.mrpValue, 50 * 120 + 10 * 120 + 8 * 110 + 3 * 130, 'MRP value total');
near(stock.totals.purchaseValue, 50 * 80 + 10 * 80 + 8 * 70 + 3 * 90, 'purchase value total');
near(stock.totals.expiredValue, 800, 'expired purchase value');

/* ---- 5. expiry & returns ---- */
const exp = R.expiryReport(medicines, batches, purchases, TODAY);
eq(exp.expired.length, 1, 'expired list');
near(exp.expiredLoss, 800, 'expired loss at purchase value');
eq(exp.near30.length, 1, 'near-30 list');
eq(exp.near30[0].supplier, 'Supplier Two', 'near-expiry supplier from purchases');
eq(exp.near90.length, 1, 'near-90 list');
eq(exp.returns.length, 0, 'no returns recorded');
eq(exp.returnsNote, 'No supplier returns recorded.', 'honest empty returns note');
const expRet = R.expiryReport(medicines, batches,
  purchases.concat([{ date: '2026-12-20', supplier: 'Supplier One',
    invoiceNo: 'RET-1', status: 'returned', medicineId: 'm1',
    medicineName: 'Med A', batchNo: 'A0', expiry: '2026-11-30',
    qty: 10, ptr: 80, gstRate: 12, amount: 800 }]), TODAY);
eq(expRet.returns.length, 1, 'returned purchase listed as supplier return');

/* ---- 6. low stock ---- */
const low = R.lowStockReport(medicines, batches, purchases, TODAY, 10);
const lowNames = low.rows.map(r => r.medicine);
ok(lowNames.indexOf('Med B') >= 0, 'Med B sellable 8 <= default threshold 10');
ok(lowNames.indexOf('Med C') >= 0, 'Med C sellable 3 <= reorder level 5');
ok(lowNames.indexOf('Med A') < 0, 'Med A sellable 50 (expired excluded) not low');
const lowB = low.rows.filter(r => r.medicine === 'Med B')[0];
eq(lowB.threshold, 10, 'default threshold shown when reorder level unset');
eq(lowB.suggestedReorder, 12, 'suggested reorder = 2x threshold - sellable');
eq(lowB.lastSupplier, 'Supplier Two', 'last supplier from purchases');

/* ---- 7. profit by medicine ---- */
const profit = R.profitReport(register, medicines, batches, RANGE);
eq(profit.rows.length, 2, 'profit rows (void register row excluded)');
const pA = profit.rows.filter(r => r.medicine === 'Med A')[0];
near(pA.salesExGst, 1000, 'sales ex-GST (1120 at 12%)');
near(pA.purchaseCost, 800, 'cost from sold batch PTR');
near(pA.grossProfit, 200, 'gross profit');
near(pA.marginPct, 20, 'margin %');
near(profit.totals.grossProfit, 200 + (500 - 350), 'profit total');
ok(/before schemes/.test(profit.note), 'profit honesty note');
eq(R.profitReport([], medicines, batches, RANGE).rows.length, 0, 'profit empty honest');

/* ---- 8. registers + pharmacist fallback ---- */
const h1 = R.registerReport(register, 'h1', RANGE, pharmacists);
eq(h1.rows.length, 1, 'H1 register rows (void excluded)');
eq(h1.rows[0].pharmacist, 'Anita Verma', 'blank pharmacist falls back to primary for display');
eq(h1.rows[0].serial, 1, 'register serial');
eq(R.registerReport(register, 'x', RANGE, pharmacists).rows.length, 0, 'X register empty honest');
eq(R.pharmacistDisplay({ pharmacistName: 'Named Person' }, pharmacists),
  'Named Person', 'recorded pharmacist name wins over fallback');
eq(R.pharmacistDisplay({ pharmacistName: '' }, []), '', 'no pharmacist on profile = blank, not invented');
eq(R.primaryPharmacist(pharmacists).name, 'Anita Verma', 'primary pharmacist pick');

/* ---- 9. outstanding ---- */
const out = R.outstandingReport(
  [{ name: 'Supplier One', balance: 5000, lastDate: '2026-12-05' },
   { name: 'Supplier Paid', balance: 0, lastDate: '' }],
  [{ name: 'Customer Khata', balance: 200, lastDate: '2026-12-30' },
   { name: 'Customer Clear', balance: -50, lastDate: '' }]);
eq(out.suppliers.length, 1, 'only positive supplier balances');
near(out.supplierTotal, 5000, 'supplier outstanding total');
eq(out.customers.length, 1, 'only positive khata balances');
near(out.customerTotal, 200, 'khata total');

/* ---- CSV escaping ---- */
eq(R.csvEscape('a,b'), '"a,b"', 'CSV comma quoted');
eq(R.csvEscape('say "hi"'), '"say ""hi"""', 'CSV quotes doubled');
eq(R.csvEscape('line\nbreak'), '"line\nbreak"', 'CSV newline quoted');
eq(R.csvEscape('=SUM(A1)'), "'=SUM(A1)", 'CSV formula injection neutralised');
eq(R.csvEscape(null), '', 'CSV null blank');
eq(R.toCsv(['A', 'B'], [[1, 'x,y']]), 'A,B\r\n1,"x,y"', 'CSV document shape');

/* ---- pharmacist write fix (pharmacy-data) ---- */
const SHOP = '11111111-1111-4111-8111-111111111111';
const PHARM = '44444444-4444-4444-8444-444444444444';
const sale = { billNo: 'PH-0022', items: [{ brand: 'Med A', schedule: 'H1',
  qty: 2, price: 112, manufacturer: 'Maker',
  allocations: [{ batchId: null, batchNo: 'A1', expiry: '2027-06-30', qty: 2 }],
  prescription: { patientName: 'P', prescriberName: 'Dr' } }] };
const rows = D.saleToRegisterRows(sale,
  { shopId: SHOP, pharmacistId: PHARM, pharmacistName: 'Anita Verma' });
eq(rows[0].pharmacist_name, 'Anita Verma', 'register row auto-fills pharmacist name from ctx');
eq(rows[0].pharmacist_id, PHARM, 'register row keeps pharmacist id');
const saleNamed = JSON.parse(JSON.stringify(sale));
saleNamed.items[0].prescription.pharmacistName = 'Rx Named';
eq(D.saleToRegisterRows(saleNamed,
  { shopId: SHOP, pharmacistId: PHARM, pharmacistName: 'Anita Verma' })[0].pharmacist_name,
  'Rx Named', 'explicit Rx pharmacist name wins');

/* ---- wiring checks ---- */
const root = path.join(__dirname, '..');
const reportsHtml = fs.readFileSync(path.join(root, 'reports.html'), 'utf8');
ok(reportsHtml.includes('id="tab-pharmacy"'), 'reports.html has Pharmacy tab');
ok(reportsHtml.includes('lib/pharmacy-reports.js'), 'reports.html loads pharmacy-reports lib');
ok(reportsHtml.includes('lib/sbp-swr.js'), 'reports.html loads SWR lib');
ok(reportsHtml.includes('canViewPharmacyReports'), 'reports.html role-gates pharmacy hub');
ok(reportsHtml.includes('GSTR-ready summary') || reportsHtml.includes('r.note'),
  'GST honesty note rendered');
ok(reportsHtml.includes('pharmacy.html#registers'), 'registers hub links existing registers');
const sidebar = fs.readFileSync(path.join(root, 'lib/sidebar-engine.js'), 'utf8');
ok(sidebar.includes("'pharmacy_reports'"), 'sidebar has Pharmacy Reports entry');
ok(sidebar.includes('reports.html?tab=pharmacy'), 'sidebar opens pharmacy tab');
const dataJs = fs.readFileSync(path.join(root, 'lib/pharmacy-data.js'), 'utf8');
ok(dataJs.includes("select('id,full_name,registration_number,is_primary"),
  'loadPosData selects full_name (was broken name column)');
ok(!dataJs.includes("select('id,name,is_primary"), 'broken name select removed');

console.log('pharmacy-reports.test.js: ' + n + ' assertions passed');
