const assert = require('assert');
const fs = require('fs');
const path = require('path');
const W = require('../lib/pharmacy-wire.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const sidebar = read('lib/sidebar-engine.js');
const fix = read('fix.css');
const billing = read('billing.html');
const phCss = read('lib/pharmacy.css');

// 1. Overlap contract: premium sidebar width == content margin (220px)
ok(/#dsb\.dsb-root\{[^}]*width:220px/.test(sidebar), 'core sidebar 220px');
ok(sidebar.includes('#dsb.dsb-root.pharmacy-premium{width:220px}'), 'premium sidebar 220px, not 236');
ok(!sidebar.includes('pharmacy-premium{width:236px}'), '236px overlap width gone');
ok(fix.includes('margin-left: 220px !important'), 'content margin 220px');
ok(fix.includes('max-width: calc(100vw - 220px)'), 'content width = viewport - sidebar');
ok(fix.includes('.sb > * { max-width: 100%'), 'content cannot widen past column');
for (const f of ['dashboard.html','billing.html','stock.html','pharmacy.html','support.html'])
  ok(read(f).includes('fix.css'), f + ' loads fix.css layout contract');

// 2. POS auto-loads Drug Database medicines (merge/search/scan/stock)
const today = new Date('2026-12-31T10:00:00');
const meds = [
  { id:'m1', brand:'Paracetamol', strength:'650mg', generic:'Paracetamol', manufacturer:'Cipla',
    schedule:'OTC', mrp:32, ptc:32, gstRate:5, barcode:'8901234567890' },
  { id:'m2', brand:'Azithromycin', strength:'250mg', generic:'Azithromycin', manufacturer:'Sun',
    schedule:'H1', mrp:120, ptc:120, gstRate:12, barcode:'8909999999999' },
  { id:'m3', brand:'ORS', strength:'', generic:'ORS', manufacturer:'', schedule:'OTC',
    mrp:20, ptc:20, gstRate:0, barcode:'' },
];
const batches = [
  { id:'b1', medicineId:'m1', batchNo:'A1', expiry:'2027-06-01', qty:15 },
  { id:'b2', medicineId:'m2', batchNo:'A2', expiry:'2027-06-01', qty:8 },
  // m3: no batch -> stock 0, still listed, out-of-stock card, cannot add
];
const items = W.medicinesToPosItems(meds, batches, today);
ok(items.length === 3, 'every Drug Database medicine becomes a POS item automatically');
ok(items[0].stock_qty === 15 && items[2].stock_qty === 0, 'stock = sellable batch sum; no batch = 0');
const merged = W.mergePosItems([{ id:'p1', name:'Rice' }], items);
ok(merged.length === 4 && merged[0].name === 'Rice', 'medicines merge beside core products');
ok(W.findByBarcode(merged, '8901234567890').name.includes('Paracetamol'), 'scan/type barcode finds medicine');
ok(items[1].searchText.includes('azithromycin') && items[1].searchText.includes('sun'),
   'search matches brand/generic/manufacturer/barcode/schedule');

// 3. Race/loading/empty states in billing POS
ok(billing.includes('window._pharmLoading=true'), 'loading flag set while medicines fetch');
ok(billing.includes('window._pharmLoaded=true'), 'loaded flag set after fetch (success and failure)');
ok(billing.includes('Loading medicines'), 'pharmacy POS shows loading, not false empty');
ok(billing.includes('No medicines yet'), 'pharmacy empty state says medicines');
ok(billing.includes('Add Medicine') && billing.includes('AI Stock Update — Photo'),
   'pharmacy empty state buttons to Drug Database / AI Stock');
ok(billing.includes("if(window._pharmLoaded&&window._pharmMedicines) _pharmMergeLoaded(); else _pharmLoadIntoPOS();"),
   'entering POS merges loaded medicines or starts load — never wipes them');
ok(billing.includes('No matching items'), 'search with no match is distinct from empty shop');
ok(billing.includes('out-of-stock') && billing.includes('Out of stock'),
   'zero-stock medicine shown disabled/out-of-stock like retail');
ok(billing.includes('Schedule '), 'schedule shown on POS card for H/H1/X');
// Retail empty state unchanged, only behind non-pharmacy branch
const pharmEmptyAt = billing.indexOf('No medicines yet');
const retailEmptyAt = billing.indexOf('No products yet');
ok(pharmEmptyAt > 0 && retailEmptyAt > pharmEmptyAt, 'retail empty state kept after pharmacy branch');
ok(billing.includes('Settings → POS Admin'), 'retail empty guidance unchanged');

// 4. Professional polish present, core tokens only
ok(phCss.includes('::file-selector-button'), 'file inputs styled, not raw Choose File');
ok(phCss.includes('.ph-card{border-radius:16px;box-shadow:'), 'card radius/shadow polish');
ok(phCss.includes('table.ph th{background:var(--surf2)'), 'table header polish');

console.log('layout-pos-fix: ' + n + ' assertions passed');
