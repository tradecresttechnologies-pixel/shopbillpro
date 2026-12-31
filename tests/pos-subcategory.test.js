'use strict';
/* POS subcategories (live cross-check 2026-12-31).
   POS grid worked but chips were only "All / Medicines" — every
   medicine was hardcoded category 'Medicines' in pharmacy-wire.
   Subcategory is stored in the existing pharmacy_medicines.category
   column (migration 108), so no migration. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../lib/pharmacy-core.js');
const W = require('../lib/pharmacy-wire.js');
const D = require('../lib/pharmacy-data.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

// Suggestions present, owner free text allowed
ok(P.SUBCATEGORIES.includes('Fever & Pain'), 'Fever & Pain suggestion');
ok(P.SUBCATEGORIES.includes('Antibiotic'), 'Antibiotic suggestion');
ok(P.SUBCATEGORIES.includes('ORS & Electrolytes'), 'ORS suggestion');
ok(P.SUBCATEGORIES.includes('Other'), 'Other suggestion');
eq(P.normalizeSubcategory(' fever & pain '), 'Fever & Pain', 'canonical case');
eq(P.normalizeSubcategory('ANTIBIOTIC'), 'Antibiotic', 'upper canonical');
eq(P.normalizeSubcategory('  My  Own Group '), 'My Own Group', 'free text kept, spaces collapsed');
eq(P.normalizeSubcategory(''), '', 'blank stays blank');
eq(P.normalizeSubcategory(null), '', 'null blank');
eq(P.posSubcategory({ category: 'Allergy' }), 'Allergy', 'category column is subcategory');
eq(P.posSubcategory({ subcategory: 'Skin' }), 'Skin', 'subcategory field');
eq(P.posSubcategory({}), 'Other', 'uncategorised -> Other');
eq(P.posSubcategory({ category: '  ' }), 'Other', 'blank -> Other');

// Wire: POS item category = subcategory, never flat Medicines
const batches = [
  { id: 'b1', medicineId: 'm1', batchNo: 'PCM1', expiry: '2027-12-01', qty: 50 },
  { id: 'b2', medicineId: 'm2', batchNo: 'AZI1', expiry: '2027-06-01', qty: 20 },
  { id: 'b3', medicineId: 'm3', batchNo: 'ORS1', expiry: '2026-01-01', qty: 10 }
];
const items = W.medicinesToPosItems([
  { id: 'm1', brand: 'Paracetamol', strength: '650 mg', schedule: 'OTC', category: 'Fever & Pain', mrp: 32, gstRate: 5 },
  { id: 'm2', brand: 'Azithromycin', strength: '500 mg', schedule: 'H1', subcategory: 'Antibiotic', mrp: 120, gstRate: 5 },
  { id: 'm3', brand: 'ORS Powder', schedule: 'OTC', mrp: 25, gstRate: 5 }
], batches, new Date('2026-12-31'));
eq(items[0].category, 'Fever & Pain', 'chip = subcategory');
eq(items[1].category, 'Antibiotic', 'subcategory field chip');
eq(items[2].category, 'Other', 'uncategorised under Other');
ok(items.every(i => i.category !== 'Medicines'), 'no flat Medicines chip');
eq(items[1].schedule, 'H1', 'schedule carried for schedule chips');
eq(items[0].schedule, 'OTC', 'OTC schedule carried');
ok(items[0].searchText.includes('fever & pain'), 'search finds subcategory');

// Data mapping round-trip through category column
const row = D.medicineToRow({ brand: 'Cetirizine', schedule: 'H', subcategory: 'Allergy', mrp: 45 }, 'shop1');
eq(row.category, 'Allergy', 'subcategory saved to category column');
const med = D.rowToMedicine({ id: 'x', brand: 'Cetirizine', schedule: 'H', category: 'Allergy', mrp: 45 }, []);
eq(med.subcategory, 'Allergy', 'subcategory read back');
eq(med.category, 'Allergy', 'category read back');
eq(D.medicineToRow({ brand: 'X', schedule: 'OTC', mrp: 10 }, 's').category, null,
   'blank subcategory stored null (Other chip)');

// CSV: Subcategory/Category maps to subcategory, NOT schedule
for (const col of ['Subcategory', 'Sub Category', 'Category']) {
  const r = P.importStockCSV(
    `Item Name,Batch,Expiry,Quantity,MRP,Schedule,${col}\nAzithromycin,AZI1,2027-06,20,120,H1,Antibiotic\nPara,PCM1,2027-12,50,32,OTC,fever & pain`);
  eq(r.items[0].subcategory, 'Antibiotic', col + ' maps subcategory');
  eq(r.items[0].schedule, 'H1', col + ' does not touch schedule');
  eq(r.items[1].subcategory, 'Fever & Pain', col + ' canonical');
}
const noSub = P.importStockCSV('Item Name,MRP,Schedule\nPara,32,OTC');
eq(noSub.items[0].subcategory, '', 'no subcategory column -> blank (Other)');
eq(noSub.items[0].schedule, 'OTC', 'schedule unaffected');
// Category value that looks like schedule must not become schedule
const tricky = P.importStockCSV('Item Name,MRP,Category\nAzithro,120,Antibiotic');
eq(tricky.items[0].schedule, 'OTC', 'category never becomes schedule');
eq(tricky.items[0].subcategory, 'Antibiotic', 'category is subcategory');
ok(tricky.otcDefaulted === 1, 'missing schedule still warned');

// AI stock: sanitize + match inherit + plan carries subcategory
const ai = P.sanitizeAiStockItem({ brand: 'Para', batch: 'B1', expiry: '2027-12', qty: 5, mrp: 32, category: 'Fever & Pain' });
eq(ai.subcategory, 'Fever & Pain', 'AI category sanitized to subcategory');
const matched = P.matchAiStockItems(
  [{ brand: 'Cetirizine', strength: '10 mg', batch: 'CET2', expiry: '2027-08', qty: 10, mrp: 45, schedule: 'H' }],
  [{ id: 'm9', brand: 'Cetirizine', strength: '10 mg', schedule: 'H', category: 'Allergy', mrp: 45 }],
  []);
eq(matched[0].subcategory, 'Allergy', 'matched medicine subcategory inherited');
const plan = P.planAiStockApply(matched, 'add');
eq(plan.ops[0].subcategory, 'Allergy', 'apply plan carries subcategory');

// UI wiring (source checks, same style as csv-schedule test)
const pharm = fs.readFileSync(path.join(__dirname, '..', 'pharmacy.html'), 'utf8');
ok(pharm.includes("field('Subcategory (POS filter)','subcategory'"), 'add form subcategory field');
ok(pharm.includes('listOptions:P.SUBCATEGORIES'), 'suggestions datalist');
ok(pharm.includes('data-med-subcat'), 'drug database subcategory edit');
ok(pharm.includes('updateMedicineSubcategory'), 'subcategory edit saves');
ok(pharm.includes('<th>Subcategory</th>'), 'CSV preview / table subcategory column');
ok(pharm.includes('data-ai-field="subcategory"'), 'AI review subcategory editable');
const billing = fs.readFileSync(path.join(__dirname, '..', 'billing.html'), 'utf8');
ok(billing.includes("mk('all','All ('+_posItems.length+')')"), 'All chip with count');
ok(billing.includes("cat+' ('+counts[cat]+')'"), 'subcategory chips with counts');
ok(billing.includes("a==='Other'"), 'Other chip sorts last');
ok(billing.includes('buildSchedChips'), 'schedule chips builder');
ok(billing.includes("s==='OTC'?'OTC':'Schedule '+s"), 'schedule chip labels');
ok(billing.includes('_posSched'), 'schedule filter state');
ok(!billing.includes("category: 'Medicines'"), 'no hardcoded Medicines in billing');
const wire = fs.readFileSync(path.join(__dirname, '..', 'lib', 'pharmacy-wire.js'), 'utf8');
ok(!wire.includes("category: 'Medicines'"), 'wire no longer hardcodes Medicines');
const data = fs.readFileSync(path.join(__dirname, '..', 'lib', 'pharmacy-data.js'), 'utf8');
ok(data.includes('updateMedicineSubcategory'), 'data layer subcategory update');
ok(data.includes('category: it.subcategory'), 'CSV import saves subcategory');
ok(data.includes('category: op.subcategory'), 'AI apply saves subcategory');

console.log('pos-subcategory: ' + n + ' assertions passed');
