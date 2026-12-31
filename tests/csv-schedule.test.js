'use strict';
/* CSV import schedule (live cross-check 2026-12-31).
   Imported Azithromycin/Cetirizine/Omeprazole all defaulted OTC
   because the CSV had no Schedule column and the import said nothing.
   H1 medicine billable without Rx = compliance risk. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../lib/pharmacy-core.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

// normalizeSchedule: case / spaces / prefix / hyphen
eq(P.normalizeSchedule('H1'), 'H1', 'H1');
eq(P.normalizeSchedule(' h '), 'H', 'trim+case');
eq(P.normalizeSchedule('Schedule H1'), 'H1', 'prefix stripped');
eq(P.normalizeSchedule('h-1'), 'H1', 'hyphen');
eq(P.normalizeSchedule('OTC'), 'OTC', 'OTC');
eq(P.normalizeSchedule('x'), 'X', 'X');
eq(P.normalizeSchedule(''), null, 'blank -> null (warn, not silent OTC)');
eq(P.normalizeSchedule('Antibiotic'), null, 'invalid -> null');

// Schedule column mapped (all aliases)
for (const col of ['Schedule', 'Schedule Type', 'Drug Schedule']) {
  const r = P.importStockCSV(
    `Item Name,Batch,Expiry,Quantity,MRP,${col}\nAzithromycin 500mg,AZI1,2027-06,20,120,H1\nPara,PCM1,2027-12,50,32,OTC`);
  eq(r.items[0].schedule, 'H1', col + ' alias maps H1');
  eq(r.items[1].schedule, 'OTC', col + ' alias maps OTC');
  eq(r.scheduleColumnPresent, true, col + ' column detected');
  eq(r.otcDefaulted, 0, col + ': nothing defaulted');
  eq(r.warnings.length, 0, col + ': no warnings');
}

// Messy values normalize
const messy = P.importStockCSV(
  'Item Name,MRP,Schedule\nA,10,Schedule H\nB,10, h1 \nC,10,H-1');
eq(messy.items.map(i => i.schedule).join(','), 'H,H1,H1', 'messy schedule values normalized');

// No Schedule column: OTC default is VISIBLE, counted, warned
const noCol = P.importStockCSV(
  'Item Name,Company,Batch,Expiry,Quantity,MRP,PTR\nAzithromycin 500mg,Sun Pharma,AZI2601,2027-06,20,120,85\nCetirizine 10mg,Dr Reddys,CET2601,2027-02,30,45,28');
eq(noCol.scheduleColumnPresent, false, 'missing column detected');
eq(noCol.otcDefaulted, 2, 'both rows counted as OTC-defaulted');
ok(noCol.items.every(i => i.schedule === 'OTC' && i.scheduleWarning),
   'defaulted rows carry per-row warning');
ok(/2 medicine\(s\) imported as OTC — check Schedule H\/H1 medicines/.test(noCol.warnings[0]),
   'summary warning with count');
ok(/no Schedule column/.test(noCol.warnings[0]), 'warning explains missing column');

// Invalid / blank schedule in present column: warning row, not silent
const bad = P.importStockCSV(
  'Item Name,MRP,Schedule\nAzithro,120,Antibiotic\nPara,32,\nCetirizine,45,H');
eq(bad.items[0].schedule, 'OTC', 'invalid falls back OTC');
ok(/not recognised/.test(bad.items[0].scheduleWarning), 'invalid row warned');
ok(bad.warnings.some(w => /Row 2 \(Azithro\)/.test(w)), 'invalid warning names row+medicine');
eq(bad.otcDefaulted, 2, 'invalid+blank both counted');
eq(bad.items[2].schedule, 'H', 'valid H kept');
ok(!bad.items[2].scheduleWarning, 'valid row has no warning');

// Category column is NOT a schedule (must not silently map/warn as one)
const cat = P.importStockCSV('Item Name,MRP,Category\nAzithro,120,Antibiotic');
eq(cat.scheduleColumnPresent, false, 'Category is not treated as Schedule column');

// UI: preview shows schedule per row + warning; schedule editable after import
const html = fs.readFileSync(path.join(__dirname, '..', 'pharmacy.html'), 'utf8');
ok(/Schedule check:/.test(html) && /res\.warnings/.test(html), 'preview shows schedule warnings');
ok(/<th>Medicine<\/th>(<th>Website Photo \(optional\)<\/th>)?<th>Schedule<\/th>/.test(html), 'preview/drug table has Schedule column');
ok(/scheduleTag\(i\.schedule\)/.test(html), 'preview shows schedule per row');
ok(/data-med-schedule/.test(html), 'drug database row has schedule edit select');
ok(/updateMedicineSchedule/.test(html), 'schedule edit saves via data layer');
ok(/can be billed without a prescription/.test(html), 'Rx->OTC downgrade confirms first');
ok(/roleCan\('pharmacy_purchase'\)/.test(html), 'schedule edit gated to owner/manager/pharmacist');
// AI Stock review schedule already editable — keep it that way
ok(/data-ai-field="schedule"/.test(html), 'AI stock review schedule select present');
ok(/r\.schedule=get\('schedule'\)/.test(html), 'AI stock review schedule collected on apply');

// Data layer: updateMedicineSchedule validates + verifies
const data = fs.readFileSync(path.join(__dirname, '..', 'lib', 'pharmacy-data.js'), 'utf8');
ok(/async function updateMedicineSchedule/.test(data), 'data layer updateMedicineSchedule');
ok(/Schedule must be OTC, H, H1, X or C/.test(data), 'schedule value validated');
ok(/\.eq\('id', medicineId\)\.eq\('shop_id', shopId\)/.test(data), 'update scoped to shop+medicine');

console.log('csv-schedule: ' + n + ' assertions passed');
