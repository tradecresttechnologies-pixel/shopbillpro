/* Batch 3 (2027-01-02): supplier/purchase/reports/P&L/GSTR/labels.
 * Logic tests run the real lib/reports-core.js; contract tests read the
 * pages/migration; inline-parse tests compile every inline <script> in
 * the owned pages. Run: node tests/overall-reports.test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const R = require('../lib/reports-core.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

let pass = 0, fail = 0;
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; }
  else { fail++; console.log('FAIL', label, 'expected', e, 'got', a); }
}
function ok(cond, label) { eq(!!cond, true, label); }

/* ── Paise-exact GST split ── */
eq(R.splitGst(9, false), { cgst: 4.5, sgst: 4.5, igst: 0 }, 'split 9');
eq(R.splitGst(0.01, false), { cgst: 0.01, sgst: 0, igst: 0 }, 'split 1 paisa sums exact');
eq(R.splitGst(10.05, false), { cgst: 5.03, sgst: 5.02, igst: 0 }, 'split odd paise');
eq(R.splitGst(18, true), { cgst: 0, sgst: 0, igst: 18 }, 'split inter = IGST');

/* ── P&L: ₹189 worked example, discount NOT double-counted ──
 * 2×₹100 @5% GST, 10% discount → taxable 180, GST 9, total 189.
 * Cost snapshot ₹60/unit → COGS 120, gross profit 180-120=60. */
const bill189 = {
  grand_total: 189, gst_amount: 9, discount: 20, status: 'paid',
  bill_items: [{ item_name: 'Rice', qty: 2, rate: 100, gst_rate: 5,
                 line_total: 189, gst_amount: 9, cost_price_snapshot: 60 }]
};
let pl = R.computePL([bill189], [{ title: 'Rent', amount: 10 }], []);
eq(pl.netSales, 180, 'P&L net sales = 189-9 (discount not subtracted again)');
eq(pl.discountInfo, 20, 'P&L discount shown as info');
eq(pl.cogs, 120, 'P&L COGS from snapshot');
eq(pl.grossProfit, 60, 'P&L gross profit');
eq(pl.netProfit, 50, 'P&L net profit after expenses');
eq(pl.coveragePct, 100, 'P&L full snapshot coverage');
eq(pl.isEstimate, false, 'P&L not estimate at full coverage');

/* No snapshot → estimate label + coverage %, fallback to today's cost. */
const noSnap = { grand_total: 189, gst_amount: 9, discount: 20, status: 'paid',
  bill_items: [{ item_name: 'Rice', qty: 2, rate: 100, gst_rate: 5, line_total: 189, gst_amount: 9 }] };
pl = R.computePL([noSnap], [], [{ id: 1, name: 'Rice', cost_price: 60 }]);
eq(pl.cogs, 120, 'P&L fallback COGS from product cost');
eq(pl.coveragePct, 0, 'P&L zero snapshot coverage without snapshot');
eq(pl.isEstimate, true, 'P&L estimate without snapshot');
ok(/Cost not recorded/.test(pl.warning), 'P&L warning text');

/* No cost anywhere → missing units, profit overstated warning. */
pl = R.computePL([noSnap], [], []);
eq(pl.missingUnits, 2, 'P&L missing cost units');
eq(pl.cogs, 0, 'P&L COGS 0 when no cost');
ok(/overstated/.test(pl.warning), 'P&L overstated warning');

/* Mixed: half snapshot. Snapshot 0 counts as recorded. */
pl = R.computePL([{ grand_total: 210, gst_amount: 10, status: 'paid', bill_items: [
  { item_name: 'A', qty: 1, gst_rate: 5, line_total: 105, gst_amount: 5, cost_price_snapshot: 0 },
  { item_name: 'B', qty: 1, gst_rate: 5, line_total: 105, gst_amount: 5, cost_price: 40 }
] }], [], []);
eq(pl.coveragePct, 100, 'snapshot 0 and cost_price snapshot both count');
eq(pl.cogs, 40, 'mixed snapshot COGS');

/* Voided bills excluded. */
pl = R.computePL([{ ...bill189, status: 'voided' }], [], []);
eq(pl.grossSales, 0, 'voided excluded from P&L');

/* CSV carries the coverage warning + no double discount row. */
const csv = R.plCsvRows(R.computePL([noSnap], [], []), [], 'last30', 'server')
  .map(r => r.join(',')).join('\n');
ok(/WARNING/.test(csv) && /estimate/.test(csv), 'P&L CSV coverage warning');
ok(/not subtracted again/.test(csv), 'P&L CSV discount note');
ok(/Cost snapshot coverage %/.test(csv), 'P&L CSV coverage row');

/* ── GSTR per-line grouping (mixed-rate bill) ──
 * Line1: taxable 100 @5% GST 5. Line2: taxable 100 @18% GST 18.
 * Intra: CGST=SGST=11.50. B2B via GSTIN. */
const mixed = { grand_total: 223, gst_amount: 23, status: 'paid',
  customer_gstin: '09ABCDE1234F1Z5', supply_type: 'intra',
  bill_items: [
    { item_name: 'Rice', qty: 1, gst_rate: 5, line_total: 105, gst_amount: 5, hsn_code: '1006' },
    { item_name: 'Soap', qty: 1, gst_rate: 18, line_total: 118, gst_amount: 18, hsn: '3401' }
  ] };
let g = R.gstSummary([mixed]);
eq(g.byRate.map(r => r.rate), [5, 18], 'GSTR rates grouped per line, not blended');
eq(g.totals.taxable, 200, 'GSTR taxable');
eq(g.totals.cgst, 11.5, 'GSTR CGST paise split');
eq(g.totals.sgst, 11.5, 'GSTR SGST paise split');
eq(g.b2b.count, 1, 'GSTR B2B count');
eq(g.b2c.count, 0, 'GSTR B2C count');
eq(g.byHsn.map(h => h.hsn).sort(), ['1006', '3401'], 'GSTR HSN summary');

/* Inter-state → IGST only; exempt line separated. */
g = R.gstSummary([{ grand_total: 218, gst_amount: 18, status: 'paid', supply_type: 'inter',
  bill_items: [
    { item_name: 'X', qty: 1, gst_rate: 18, line_total: 118, gst_amount: 18 },
    { item_name: 'Milk', qty: 1, gst_rate: 0, line_total: 100, gst_amount: 0 }
  ] }]);
eq(g.totals.igst, 18, 'GSTR IGST inter-state');
eq(g.totals.cgst, 0, 'GSTR no CGST inter-state');
eq(g.totals.exemptTaxable, 100, 'GSTR exempt taxable');
eq(g.b2c.count, 1, 'GSTR B2C without GSTIN');
ok(g.byHsn.some(h => h.hsn === 'Not recorded'), 'GSTR HSN missing labelled');

/* Bill without lines → blended fallback flagged. */
g = R.gstSummary([{ grand_total: 189, gst_amount: 9, status: 'paid' }]);
eq(g.blendedBills, 1, 'GSTR blended bill flagged');
eq(g.totals.taxable, 180, 'GSTR blended taxable');
eq(g.totals.cgst + g.totals.sgst, 9, 'GSTR blended split sums to GST');

/* ── Purchase totals + ITC ── */
const pur = R.purchaseLineTotals([
  { item_name: 'Rice', qty: 10, cost_price: 60, gst_rate: 5 },
  { item_name: 'Soap', qty: 5, cost_price: 20, gst_rate: 18 }
], false);
eq(pur.totals.taxable, 700, 'purchase taxable');
eq(pur.totals.cgst, 24, 'purchase CGST (15+9)');
eq(pur.totals.sgst, 24, 'purchase SGST');
eq(pur.totals.total, 748, 'purchase total');
const purInter = R.purchaseLineTotals([{ item_name: 'X', qty: 1, cost_price: 100, gst_rate: 18 }], true);
eq(purInter.totals.igst, 18, 'purchase IGST inter-state');

const itc = R.itcSummary([
  { taxable_amount: 700, cgst_amount: 24, sgst_amount: 24, igst_amount: 0, total_amount: 748, status: 'received' },
  { taxable_amount: 100, cgst_amount: 0, sgst_amount: 0, igst_amount: 18, total_amount: 118, status: 'received' },
  { taxable_amount: 999, cgst_amount: 99, sgst_amount: 99, igst_amount: 0, total_amount: 1197, status: 'cancelled' }
]);
eq(itc.count, 2, 'ITC excludes cancelled');
eq(itc.totalTax, 66, 'ITC total tax');
eq(itc.cgst, 24, 'ITC CGST');

/* ── Supplier dedupe / local-only migration ── */
eq(R.supplierKey(' Rajesh  Traders ', '+91 98765 43210'),
   R.supplierKey('rajesh traders', '9876543210'), 'supplier key name+phone');
const dd = R.dedupeSuppliers([
  { name: 'Rajesh Traders', wa: '9876543210' },
  { name: 'rajesh traders', ph: '+919876543210' },
  { name: 'Other Co', wa: '9000000000' }
]);
eq(dd.list.length, 2, 'supplier dedupe keeps 2');
eq(dd.dropped, 1, 'supplier dedupe dropped count');
const localOnly = R.localOnlySuppliers(
  [{ name: 'Rajesh Traders', wa: '9876543210' }, { name: 'New Co', wa: '9111111111' }],
  [{ name: 'Rajesh Traders', phone: '9876543210' }]);
eq(localOnly.map(s => s.name), ['New Co'], 'local-only suppliers to upload');

/* ── Sector aggregation ── */
const rest = R.restaurantReport([
  { grand_total: 500, table_no: 'T1', invoice_date: '2027-01-01', status: 'paid' },
  { grand_total: 300, table_no: 'T1', invoice_date: '2027-01-02', status: 'paid' },
  { grand_total: 200, invoice_date: '2027-01-02', status: 'paid' }
]);
eq(rest.total, 1000, 'restaurant total');
eq(rest.byTable[0], { table: 'T1', bills: 2, total: 800 }, 'restaurant by table');
eq(rest.byDay.length, 2, 'restaurant by day');

const hotel = R.hotelReport([
  { total_amount: 4000, check_in: '2027-01-01', check_out: '2027-01-03', status: 'checked_out' },
  { total_amount: 9999, nights: 5, status: 'cancelled' }
], 10, 30);
eq(hotel.roomNights, 2, 'hotel room nights from dates');
eq(hotel.roomRevenue, 4000, 'hotel revenue excludes cancelled');
eq(hotel.occupancyPct, 1, 'hotel occupancy %');
eq(hotel.adr, 2000, 'hotel ADR');

const svc = R.serviceReport([
  { service_name: 'Haircut', amount: 300, status: 'completed' },
  { service_name: 'Haircut', amount: 300, status: 'completed' },
  { service_name: 'Facial', amount: 800, status: 'cancelled' }
], []);
eq(svc.byService[0], { service: 'Haircut', count: 2, total: 600 }, 'service-wise report');

const retail = R.retailReport(
  [{ id: 1, name: 'Rice', category: 'Grocery', price: 100, stock_qty: 5 },
   { id: 2, name: 'Old Soap', category: 'Care', price: 50, stock_qty: 10 }],
  [{ status: 'paid', bill_items: [{ item_name: 'Rice', qty: 1, product_id: 1 }] }]);
eq(retail.deadStock.map(d => d.name), ['Old Soap'], 'dead stock detection');
eq(retail.deadStockValue, 500, 'dead stock value');

/* ── Barcode labels ── */
eq(R.code39Text('abc-123'), 'ABC-123', 'code39 uppercase');
eq(R.code39Text('a@b'), 'A-B', 'code39 invalid char replaced');
const bars = R.encodeCode39('A');
/* * A * = 3 chars × 9 elements + 2 gaps = 29 elements, starts/ends bar */
eq(bars.length, 29, 'code39 element count');
ok(bars[0].bar && bars[bars.length - 1].bar, 'code39 start/stop bars');
const labels = R.labelData(
  [{ name: 'Rice 5kg', price: 450, mrp: 499, barcode: '8901234567890' },
   { name: 'Soap', price: 40, code: 'SOAP-1' }], '50x25');
eq(labels[0].size, { w: 50, h: 25, label: '50 × 25 mm' }, 'label size 50x25');
eq(labels[0].mrp, 499, 'label MRP');
eq(labels[1].barcodeText, 'SOAP-1', 'label falls back to product code');
eq(R.labelData([{ name: 'X', price: 1 }], 'bogus')[0].size.w, 38, 'label default 38x25');

/* ── Contract: migration 130 ── */
const mig = read('db/migrations/130_suppliers_purchases.sql');
for (const needle of ['CREATE TABLE IF NOT EXISTS public.suppliers',
  'CREATE TABLE IF NOT EXISTS public.purchases',
  'CREATE TABLE IF NOT EXISTS public.purchase_items',
  'supplier_gstin', 'cgst_amount', 'sgst_amount', 'igst_amount', 'hsn',
  'uq_purchases_shop_supplier_invoice', 'ENABLE ROW LEVEL SECURITY',
  'sbp_has_role', 'shop_id']) {
  ok(mig.includes(needle), 'migration 130 has ' + needle);
}
ok(fs.existsSync(path.join(root, 'db/migrations/130_suppliers_purchases_rollback.sql')),
   'migration 130 rollback exists');

/* ── Contract: pages ── */
const supplier = read('supplier.html');
ok(supplier.includes("from('suppliers').select('*').eq('shop_id',_shopId)"),
   'supplier loads server per-shop');
ok(supplier.includes('sbp_suppliers_'), 'supplier per-shop cache key');
ok(supplier.includes('localOnlySuppliers'), 'supplier local migration dedupe');
ok(supplier.includes('Supplier sync failed'), 'supplier sync error honest');
ok(!supplier.includes("window._sb.from('suppliers')"), 'supplier dead window._sb sync removed');
ok(supplier.includes("purchase.html"), 'supplier links purchase entry');

const purchase = read('purchase.html');
ok(purchase.includes('already entered'), 'purchase duplicate invoice blocked');
ok(purchase.includes("from('purchases').insert"), 'purchase inserts server row');
ok(purchase.includes("from('purchase_items').insert"), 'purchase inserts items');
ok(purchase.includes('stock_qty:(parseFloat(existing.stock_qty)||0)+line.qty'),
   'purchase increases stock');
ok(purchase.includes('itcSummary'), 'purchase ITC summary');

const reports = read('reports.html');
ok(reports.includes('lib/reports-core.js'), 'reports loads core');
ok(reports.includes('CA summary, not portal filing'), 'reports CA-summary label');
ok(reports.includes('not available'), 'reports e-invoice not-available label');
ok(reports.includes("setPeriod('last30'"), 'reports last-30-days default chip');
ok(reports.includes("_curPeriod='last30'"), 'reports default period last30');
ok(reports.includes('renderSector'), 'reports sector tab');
ok(reports.includes("from('expenses')"), 'reports expenses from server');
ok(reports.includes("from('purchases')"), 'reports purchases/ITC load');
ok(!reports.includes('gst/2'), 'reports no gst/2 paise drift');
ok(!reports.includes('(−) Discounts given</span><span>'), 'reports discount not in subtraction chain');

const pagesReports = read('pages/reports.html');
ok(pagesReports.includes("../reports.html"), 'pages/reports redirects to real reports');

const stock = read('stock.html');
ok(stock.includes('openLabelPrint'), 'stock label print entry');
ok(stock.includes('38x25') && stock.includes('50x25'), 'stock label sizes');
ok(stock.includes('labelData'), 'stock label data from core');

/* ── Inline script parse for owned pages ── */
for (const file of ['supplier.html', 'reports.html', 'stock.html', 'purchase.html', 'pages/reports.html']) {
  const html = read(file);
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(m => m[1]).filter(b => b.trim());
  let parsed = 0;
  for (const b of blocks) {
    try { new vm.Script(b); parsed++; }
    catch (e) { fail++; console.log('FAIL inline parse', file, e.message); }
  }
  eq(parsed, blocks.length, file + ' inline scripts parse (' + blocks.length + ')');
}

console.log('\noverall-reports: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
