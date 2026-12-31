/* Guardrail repair: AI draft missing licence / banned claim / compliant
 * FAQ false positive. Repair must never weaken compliance and never
 * invent owner data. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const B = require('../lib/pharmacy-builder.js');
const G = require('../lib/builder-generate.js');
let n = 0;
function ok(v, m) { assert.ok(v, m); n++; }
function eq(a, b, m) { assert.strictEqual(a, b, m + ' (' + a + ' !== ' + b + ')'); n++; }
/* Quality gate (2026-12-31): bare test drafts have no Hindi toggle /
 * IST status, so r.ok is false by design; compliance repair is judged
 * on non-quality issues. Full gate covered in ai-website-quality. */
function guardrailClean(r) { return r.issuesAfter.filter(i => i.code.indexOf('quality_') !== 0).length === 0; }

const profile = {
  subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store',
  licenceHolder: 'Ramesh Sharma', premisesAddress: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
  ownerName: 'Ramesh Sharma', phone: '9876543210', whatsapp: '9876543210',
  openingHours: 'Mon-Sun, 8:00 AM - 10:00 PM', homeDelivery: true,
  licences: [
    { form: '20', number: 'UP-GKP-20-TEST-2026-001', validUntil: '2028-12-31' },
    { form: '21', number: 'UP-GKP-21-TEST-2026-002', validUntil: '2028-12-31' }
  ],
  pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-PC-TEST-54321',
                  qualification: 'B.Pharm', photoUrl: 'https://example.test/anita.jpg', consent: true }]
};
const snapshot = B.normalizeSnapshot(profile, [
  { brand: 'Paracetamol', strength: '650mg', pack: '15 tablets', mrp: 32, schedule: 'OTC', inStock: true },
  { brand: 'Azithromycin', strength: '500mg', pack: '5 tablets', mrp: 120, schedule: 'H1', inStock: true }
], '2026-12-31T00:00:00.000Z');

/* 1. Draft missing licence/pharmacist/stock/disclaimer -> injected exact. */
const bare = '<!DOCTYPE html><html><body><h1>Sharma Medical Store</h1><p>Welcome to our store.</p></body></html>';
let r = B.repairGeneratedHtml(bare, profile, snapshot);
ok(r.issuesBefore.some(i => i.code === 'missing_licence_20'), 'missing licence detected');
ok(r.issuesBefore.some(i => i.code === 'missing_pharmacist_registration'), 'missing reg detected');
ok(guardrailClean(r), 'compliance repaired: ' + JSON.stringify(r.issuesAfter));
ok(!r.ok && r.issuesAfter.some(i => i.code === 'quality_hindi_toggle_missing'), 'quality gate blocks toggle-less draft');
ok(r.html.includes('UP-GKP-20-TEST-2026-001'), 'exact licence 20 injected');
ok(r.html.includes('UP-GKP-21-TEST-2026-002'), 'exact licence 21 injected');
ok(r.html.includes('Anita Sharma') && r.html.includes('UP-PC-TEST-54321'), 'pharmacist exact injected');
ok(r.html.includes('https://example.test/anita.jpg'), 'pharmacist photo injected');
ok(r.html.includes('Ramesh Sharma'), 'licence holder injected');
ok(r.html.includes('Station Road'), 'premises injected');
ok(r.html.includes('Paracetamol') && r.html.includes('Azithromycin'), 'stock injected');
ok(r.html.includes('not an online medicine store'), 'disclaimer injected');
ok(r.html.indexOf('id="sbp-compliance"') < r.html.indexOf('</body>'), 'block inside body');
eq(B.guardrailIssues(r.html, profile, snapshot).length, 0, 'final HTML clean');
/* No invented data: block contains only entered licence numbers. */
ok(!/UP-GKP-20-TEST-2026-999/.test(r.html), 'nothing invented');

/* 2. Banned claims stripped sentence-wise, compliant text kept. */
const banned = '<!DOCTYPE html><html><body><h1>Sharma Medical Store</h1>' +
  '<p>We are a licensed store. Order medicines online now for fast delivery. Visit us today.</p>' +
  '<p>FSDA approved store. Schedule H1 medicines without a prescription.</p>' +
  '<button>Add to Cart</button></body></html>';
r = B.repairGeneratedHtml(banned, profile, snapshot);
ok(guardrailClean(r), 'banned draft compliance repaired: ' + JSON.stringify(r.issuesAfter));
ok(!/order medicines online/i.test(r.html.replace(/not an online medicine store/gi, '')), 'online claim stripped');
ok(!/fsda approved/i.test(r.html), 'FSDA claim stripped');
ok(!/add to cart/i.test(r.html), 'cart button stripped');
ok(r.html.includes('We are a licensed store.'), 'compliant sentence kept');
ok(r.html.includes('Visit us today.'), 'neighbour sentence kept');
ok(r.repaired.includes('banned_online_sale'), 'repair log code online');
ok(r.repaired.includes('banned_government_approval'), 'repair log code govt');

/* 3. Compliant FAQ/disclaimer/OTC wording: NO false positive. */
const compliant = '<!DOCTYPE html><html><body><h1>Sharma Medical Store</h1>' +
  '<p>Ramesh Sharma, Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001</p>' +
  '<p>Drug Licence Form 20: UP-GKP-20-TEST-2026-001, Form 21: UP-GKP-21-TEST-2026-002</p>' +
  '<p>Registered Pharmacist Anita Sharma (UP-PC-TEST-54321)</p>' +
  '<img src="https://example.test/anita.jpg">' +
  '<p>Paracetamol 650mg in stock.</p>' +
  '<details><summary>Can I order medicines online?</summary>' +
  '<div>No. This page is for information and enquiry only. Please call or WhatsApp the store.</div></details>' +
  '<p>OTC medicines are available without a prescription. Prescription medicines cannot be supplied without a prescription.</p>' +
  '<p>This page displays licence, pharmacist and stock information for transparency. It is not an online medicine store. ' +
  'Prescription medicines are supplied only against a valid prescription, by or under the supervision of a registered pharmacist.</p>' +
  '</body></html>';
eq(B.guardrailIssues(compliant, profile, snapshot).length, 0,
   'compliant FAQ no false positive: ' + JSON.stringify(B.guardrailIssues(compliant, profile, snapshot)));
r = B.repairGeneratedHtml(compliant, profile, snapshot);
ok(guardrailClean(r) && !r.html.includes('id="sbp-compliance"'), 'compliant draft untouched, no duplicate block');

/* 4. Retail PTR/PTC stripped; hospital keeps them. */
const ptr = compliant.replace('</body>', '<table><tr><th>Medicine</th><th>PTR</th><th>PTC</th></tr>' +
  '<tr><td>Paracetamol</td><td>20</td><td>25</td></tr></table></body>');
r = B.repairGeneratedHtml(ptr, profile, snapshot);
ok(guardrailClean(r), 'retail PTR repaired: ' + JSON.stringify(r.issuesAfter));
ok(!/\bPTR\b|\bPTC\b/.test(r.html), 'retail PTR/PTC gone');
const hospital = Object.assign({}, profile, { subtype: 'pharmacy_hospital' });
ok(!B.guardrailIssues(ptr, hospital, snapshot).some(i => i.code === 'retail_ptr_ptc'), 'hospital PTR allowed');

/* 5. No snapshot: weekly placeholder injected, no invented medicines. */
r = B.repairGeneratedHtml(bare, profile, null);
ok(guardrailClean(r) && r.html.includes('Stock list will be updated weekly'), 'stock placeholder injected');
ok(!r.html.includes('Paracetamol'), 'no invented stock');

/* 6. Owner message plain, support code kept. */
const e = G.explainGenerationError({ message: 'pharmacy_guardrail_failed: banned_online_sale' });
eq(e.code, 'pharmacy_guardrail_failed', 'support code kept');
ok(/automatic repair/.test(e.plain), 'plain repair message');

/* 7. Server mirror: repair + retry + logging present in edge function. */
const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/generate-ai-website/index.ts'), 'utf8');
ok(/function repairGeneratedHtml/.test(ts), 'server repair fn');
ok(/function complianceBlockHtml/.test(ts), 'server compliance block');
ok(/stage=repair-retry/.test(ts), 'server repair retry logged');
ok(/\[guardrail\] stage=initial codes=/.test(ts), 'guardrail codes logged');
ok(/guardrail_repaired/.test(ts), 'repaired codes returned');
ok(!/pharmacyHtmlErrors/.test(ts), 'legacy reject-only checker removed');

console.log('guardrail-repair: ' + n + ' assertions passed');
