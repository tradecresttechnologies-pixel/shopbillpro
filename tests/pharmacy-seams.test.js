/* Pharmacy seam tests: taxonomy migration 109 + builder subtype config
 * and identity prefill (audit 2026-12-29, bugs 1 and 4).
 * Run: node tests/pharmacy-seams.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let n = 0;
function eq(actual, expected, msg) {
  assert.strictEqual(actual, expected, msg + ` (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`);
  n++;
}
function ok(value, msg) { assert.ok(value, msg); n++; }

const root = path.join(__dirname, '..');

/* ── Migration 109: taxonomy data fix ──────────────────────────────── */
const sql = fs.readFileSync(
  path.join(root, 'db/migrations/109_pharmacy_taxonomy_builder.sql'), 'utf8');
// Executable SQL only (strip -- comment lines, incl. the rollback note).
const execSql = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');

ok(/BEGIN;/.test(execSql) && /COMMIT;/.test(execSql), '109 is transactional');
ok(/ON CONFLICT \(code\) DO UPDATE/.test(execSql), '109 upserts (idempotent re-run)');
ok(/to_regclass\('public\.sbp_business_categories'\)/.test(execSql),
   '109 preflights the 003 category table instead of silently skipping');
ok(!/UPDATE\s+shops\b/i.test(execSql) && !/DELETE\s+FROM\s+shops\b/i.test(execSql),
   '109 never touches shops — existing shop_type codes keep working');
ok(!/DELETE\s+FROM\s+sbp_business_categories/i.test(execSql),
   '109 deletes no category rows (codes stable)');

/* The four ensured rows with their macros. */
for (const [code, macro] of [
  ['pharmacy', 'healthcare'],            // moved retail -> healthcare
  ['hospital_pharmacy', 'healthcare'],
  ['jan_aushadhi', 'healthcare'],        // new row
  ['wholesale_pharmacy', 'wholesale']
]) {
  const re = new RegExp("\\('" + code + "',\\s*'" + macro + "'");
  ok(re.test(execSql), `109 ensures ${code} under macro ${macro}`);
}
ok(!/\('pharmacy',\s*'retail'/.test(execSql), '109 does not re-seed pharmacy under retail');
ok(/'pharmacy', 17, true\)/.test(execSql), 'pharmacy row active, healthcare display order');

/* Hindi names via U& unicode escapes only — no literal Devanagari or
 * emoji in the file, so a non-UTF-8 paste cannot mojibake the values. */
ok(!/[ऀ-ॿ]/.test(sql), '109 contains no literal Devanagari (escapes only)');
function decodeUnicodeEscapes(s) {
  return s.replace(/\\\+([0-9A-Fa-f]{6})|\\([0-9A-Fa-f]{4})/g,
    (m, six, four) => String.fromCodePoint(parseInt(six || four, 16)));
}
const decoded = [...execSql.matchAll(/U&'([^']*)'/g)].map(m => decodeUnicodeEscapes(m[1]));
for (const hindi of [
  'फार्मेसी / दवा', 'अस्पताल फार्मेसी', 'जन औषधि स्टोर', 'थोक दवा वितरक',
  'फार्मेसी चेन', 'आयुर्वेदिक दवा दुकान', 'होम्योपैथिक दवा दुकान',
  'पशु दवा दुकान', 'ऑनलाइन फार्मेसी'
]) {
  ok(decoded.includes(hindi), `109 name_hi decodes to "${hindi}"`);
}
ok(decoded.includes('💊') && decoded.includes('🏥'), '109 emoji escapes decode');

/* ── Builder fields: pharmacy subtype config ───────────────────────── */
function fakeSection() {
  const labels = {};
  for (const sel of ['.sec-hd h2 .lang-en', '.sec-hd h2 .lang-hi',
                     '.sec-hd .sub .lang-en', '.sec-hd .sub .lang-hi']) {
    labels[sel] = { textContent: '' };
  }
  return {
    style: {}, attrs: {}, labels,
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector(sel) { return labels[sel] || null; },
    querySelectorAll() { return []; }
  };
}
const els = {};
for (const id of ['sec-services', 'sec-amenities', 'sec-rooms', 'sec-stylists',
                  'sec-doctors', 'sec-pharmacy', 'amenity-grid']) {
  els[id] = fakeSection();
}
global.document = { getElementById: id => els[id] || null };
const F = require('../lib/website-builder-fields.js').SBPBuilderFields;
const disp = id => els[id].style.display;
const heading = id => els[id].labels['.sec-hd h2 .lang-en'].textContent;

for (const sub of ['pharmacy', 'pharmacy_retail', 'hospital_pharmacy',
                   'wholesale_pharmacy', 'pharmacy_wholesale', 'jan_aushadhi',
                   'pharmacy_jan_aushadhi', 'pharmacy_retail_wholesale']) {
  ok(F.isPharmacySubtype(sub), `${sub} is a pharmacy subtype`);
}
for (const sub of ['clinic', 'kirana', 'dentist', '', null, undefined]) {
  ok(!F.isPharmacySubtype(sub), `${sub} is not a pharmacy subtype`);
}
eq(F.macroFor('jan_aushadhi'), 'healthcare', 'jan_aushadhi macro is healthcare');
eq(F.macroFor('wholesale_pharmacy'), 'healthcare', 'wholesale_pharmacy builder macro is healthcare');
const phCfg = F.getConfigForSubtype('pharmacy');
for (const id of ['sec-doctors', 'sec-amenities', 'sec-services']) {
  ok(phCfg.hideSections.includes(id), `pharmacy config hides ${id}`);
}
eq(F.getConfigForSubtype('clinic'), null, 'clinic has no subtype override');

/* Healthcare macro alone shows Doctors + clinic labels... */
F.applyConfigToForm('healthcare');
eq(disp('sec-doctors'), '', 'healthcare macro shows Doctors');
eq(heading('sec-amenities'), '5. Clinic Features', 'healthcare relabels amenities');
eq(heading('sec-services'), '3. Treatments & Procedures', 'healthcare relabels services');

/* ...then the pharmacy subtype override hides all three. */
const applied = F.applyConfigForSubtype('pharmacy', 'healthcare');
ok(applied.applied && applied.pharmacy, 'pharmacy subtype config applied');
for (const id of ['sec-doctors', 'sec-amenities', 'sec-services', 'sec-rooms', 'sec-stylists']) {
  eq(disp(id), 'none', `pharmacy hides ${id}`);
}
eq(disp('sec-pharmacy'), '', 'pharmacy shows the pharmacy section');

/* Switching away restores exactly what the macro expects. */
F.applyConfigForSubtype('clinic', 'healthcare');
eq(disp('sec-doctors'), '', 'clinic restores Doctors');
eq(disp('sec-amenities'), '', 'clinic restores Clinic Features');
eq(disp('sec-services'), '', 'clinic restores Treatments');
eq(disp('sec-pharmacy'), 'none', 'clinic hides pharmacy section');

F.applyConfigToForm('retail');
F.applyConfigForSubtype('kirana', 'retail');
eq(disp('sec-doctors'), 'none', 'retail keeps Doctors hidden');
eq(disp('sec-rooms'), 'none', 'retail keeps Rooms hidden');
eq(heading('sec-services'), '3. Your Products', 'retail relabels services');

F.applyConfigToForm('hospitality');
eq(disp('sec-rooms'), '', 'hospitality restores Rooms');
eq(heading('sec-services'), '3. Your Services / Offerings',
   'no-config macro restores default services heading');
eq(heading('sec-amenities'), '5. Amenities',
   'no-config macro restores default amenities heading');

/* ── Builder identity prefill ──────────────────────────────────────── */
const profile = {
  subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store',
  premisesAddress: 'Shop 12, Station Road, Gorakhpur',
  phone: '9876543210', whatsapp: '9876543210', email: 'shop@example.com',
  openingHours: '8:00 AM - 10:00 PM, all days'
};
const fill = F.pharmacyIdentityPrefill(profile, {});
eq(fill['shop-name'], 'Sharma Medical Store', 'prefill shop-name from storeName');
eq(fill['c-address'], 'Shop 12, Station Road, Gorakhpur', 'prefill address from premisesAddress');
eq(fill['c-phone'], '9876543210', 'prefill phone');
eq(fill['c-hours'], '8:00 AM - 10:00 PM, all days', 'prefill hours');
eq(fill['headline'], 'Your neighbourhood medical store', 'prefill starter headline');

const partial = F.pharmacyIdentityPrefill(profile, {
  'shop-name': 'Owner Typed Name', 'headline': 'Owner headline', 'c-phone': '  '
});
ok(!('shop-name' in partial), 'prefill never overwrites a filled shop-name');
ok(!('headline' in partial), 'prefill never overwrites a filled headline');
eq(partial['c-phone'], '9876543210', 'whitespace-only field counts as empty');

eq(F.pharmacyIdentityPrefill(
     { subtype: 'pharmacy_jan_aushadhi', storeName: 'Jan Aushadhi Kendra' }, {})['headline'],
   'Generic medicines from your Jan Aushadhi store', 'jan aushadhi headline');
eq(F.pharmacyIdentityPrefill(
     { subtype: 'pharmacy_wholesale', storeName: 'City Pharma Distributors' }, {})['headline'],
   'Wholesale medicines for medical stores', 'wholesale headline');
eq(F.pharmacyIdentityPrefill(
     { subtype: 'pharmacy_retail', storeName: 'X', headline: 'Profile headline' }, {})['headline'],
   'Profile headline', 'profile headline wins over starter headline');
eq(F.pharmacyIdentityPrefill(
     { storeName: 'X', openingHours: { text: '9 AM - 9 PM' } }, {})['c-hours'],
   '9 AM - 9 PM', 'openingHours {text} shape supported');
eq(Object.keys(F.pharmacyIdentityPrefill({}, {})).length, 0,
   'empty profile prefills nothing (no invented identity)');
eq(Object.keys(F.pharmacyIdentityPrefill(null, null)).length, 0,
   'null profile prefills nothing');

/* ── website-builder.html wiring ───────────────────────────────────── */
const html = fs.readFileSync(path.join(root, 'website-builder.html'), 'utf8');
ok(html.includes('<div class="sec" id="sec-services">'),
   'builder services section has sec-services id (relabel/hide target)');
ok(html.includes('prefillMainFieldsFromPharmacy(dbPharmacy.profile)'),
   'builder prefills main fields from loadProfileForBuilder profile');
ok(html.includes('prefillMainFieldsFromPharmacy(c.pharmacy)'),
   'builder prefills main fields from saved content_json pharmacy');
ok(!html.includes("catch(_){ /* saved website content already prefilled above */ }"),
   'builder no longer silently swallows pharmacy prefill errors');
ok(html.includes('Could not load your saved pharmacy profile'),
   'builder surfaces pharmacy prefill errors to the owner');
ok((html.match(/applyBuilderSections\(true\)/g) || []).length >= 4,
   'builder re-applies sections on sector/subtype/business-type change + init');

console.log(`pharmacy-seams: ${n} assertions passed`);
