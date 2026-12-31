/* AI website quality gate: reproduces Vinay's broken live AI site
 * 2026-12-31 (white-on-white hero, orange generic, Book Consultation,
 * empty Gallery, invented Metformin + wrong Cetirizine MRP, visible
 * [MISSING: maps link], mojibake compliance block, duplicate trust,
 * no Hindi toggle, no IST status). Broken must never publish. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const B = require('../lib/pharmacy-builder.js');
const G = require('../lib/builder-generate.js');
let n = 0;
function ok(v, m) { assert.ok(v, m); n++; }
function eq(a, b, m) { assert.strictEqual(a, b, m + ' (' + a + ' !== ' + b + ')'); n++; }

const profile = {
  subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store', theme: 'midnight-tech',
  licenceHolder: 'Ramesh Sharma',
  premisesAddress: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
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
  { brand: 'Azithromycin', strength: '500mg', mrp: 120, schedule: 'H1', inStock: true },
  { brand: 'Cetirizine', strength: '10mg', mrp: 45, schedule: 'H', inStock: true },
  { brand: 'Paracetamol', strength: '650mg', pack: '15 tablets', mrp: 32, schedule: 'OTC', inStock: true }
], '2026-12-31T00:00:00.000Z');

/* The broken screenshot page, faithfully reproduced. */
const moji = '\u00e0\u00a4\u00b2\u00e0\u00a4\u00be\u00e0\u00a4\u0087\u00e0\u00a4\u00b8\u00e0\u00a5\u0087\u00e0\u00a4\u0082\u00e0\u00a4\u00b8';
const broken = '<!DOCTYPE html><html><head><style>' +
  'body{background:#f8fafc}.hero{color:#ffffff;padding:60px}.hero h1{color:#fff}' +
  '.btn{background:#f97316;color:#fff}header b{color:#f97316}</style></head><body>' +
  '<header><b>Sharma Medical Store</b><nav>Services Gallery Weekly Stock Contact</nav></header>' +
  '<section class="hero"><h1>Your neighbourhood medical store</h1>' +
  '<p>Licensed medical store in Gorakhpur.</p>' +
  '<a class="btn" href="#book">Book Consultation</a></section>' +
  '<section><h2>Our Services</h2><div><h3>Prescription Medicines</h3></div></section>' +
  '<section><h2>Gallery</h2><p>No gallery images provided.</p></section>' +
  '<section><h2>Trust &amp; Credentials</h2>' +
  '<div><h3>Licence Holder</h3><p>Ramesh Sharma</p></div>' +
  '<div><h3>Licensed Premises</h3><p>Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001</p></div>' +
  '<div><h3>Drug Licence Form 20</h3><p>UP-GKP-20-TEST-2026-001 (valid / retention due: 2028-12-31)</p></div>' +
  '<div><h3>Drug Licence Form 21</h3><p>UP-GKP-21-TEST-2026-002 (valid / retention due: 2028-12-31)</p></div>' +
  '<div><h3>Registered Pharmacist</h3><p>Anita Sharma, B.Pharm, Registration No: UP-PC-TEST-54321</p></div></section>' +
  '<section><h2>Weekly Medicine Stock</h2>' +
  '<div><h3>Cetirizine 10mg</h3><p>OTC \u2013 In Stock \u2013 MRP: \u20b930</p></div>' +
  '<div><h3>Metformin 500mg</h3><p>Prescription \u2013 In Stock \u2013 MRP: \u20b955</p></div></section>' +
  '<section><h2>Contact Us</h2><p>Phone: 9876543210</p>' +
  '<p>Directions: <a href="#">[MISSING: maps link]</a></p>' +
  '<a class="btn" href="#book">Book Consultation</a></section>' +
  '<section id="sbp-compliance" style="max-width:960px;margin:24px auto;padding:20px">' +
  '<h2>Licence and Pharmacist / ' + moji + '</h2>' +
  '<p>Licensed premises: Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001</p>' +
  '<ul><li>Drug Licence Form 20: <b>UP-GKP-20-TEST-2026-001</b> (valid until 2028-12-31)</li>' +
  '<li>Drug Licence Form 21: <b>UP-GKP-21-TEST-2026-002</b> (valid until 2028-12-31)</li></ul>' +
  '<p>Registered Pharmacist: <b>Anita Sharma</b>, B.Pharm \u00c2\u00b7 Registration No: UP-PC-TEST-54321</p>' +
  '<p><img src="https://example.test/anita.jpg"></p>' +
  '<h3>Weekly medicine stock list / ' + moji + '</h3>' +
  '<ul><li><b>Azithromycin 500mg</b> \u00c2\u00b7 MRP \u00e2\u201a\u00b9120.00 \u00c2\u00b7 H1 \u00c2\u00b7 In Stock</li></ul>' +
  '<p>It is not an online medicine store. Prescription medicines are supplied only against a valid prescription.</p>' +
  '</section></body></html>';

const codes = B.qualityIssues(broken, profile, snapshot).map(i => i.code);
['quality_mojibake', 'quality_missing_placeholder', 'quality_book_consultation',
 'quality_gallery_empty', 'quality_hero_contrast', 'quality_invented_stock',
 'quality_wrong_mrp', 'quality_theme_not_applied', 'quality_hindi_toggle_missing',
 'quality_open_status_missing', 'quality_duplicate_sections'].forEach(c =>
  ok(codes.includes(c), 'screenshot defect detected: ' + c + ' in ' + codes.join(',')));

/* Repair: everything fixable is fixed; Hindi toggle + IST status are
 * NOT faked, so this draft still fails the gate => template fallback,
 * broken site never recorded/published. */
let r = B.repairGeneratedHtml(broken, profile, snapshot);
ok(!r.ok, 'broken draft does NOT pass gate');
ok(r.issuesAfter.some(i => i.code === 'quality_hindi_toggle_missing'), 'hindi toggle still failing');
ok(r.issuesAfter.some(i => i.code === 'quality_open_status_missing'), 'IST status still failing');
ok(!/Metformin/.test(r.html), 'invented Metformin removed');
ok(!/\[MISSING/.test(r.html), 'no visible MISSING placeholder');
ok(/google\.com\/maps\/search/.test(r.html), 'directions link built from address');
ok(!/Book Consultation/.test(r.html) && /WhatsApp Enquiry/.test(r.html), 'consultation CTA replaced');
ok(/wa\.me\/919876543210/.test(r.html), 'CTA points to WhatsApp');
ok(!/No gallery images/.test(r.html), 'empty gallery removed');
ok(!/\u00e0\u00a4|\u00e2\u201a\u00b9|\u00c2\u00b7/.test(r.html), 'mojibake gone');
ok(r.html.includes('sbp-quality-theme'), 'theme override injected');
ok(r.html.includes('#070b1e') || r.html.includes('#2563eb'), 'midnight theme colours applied');
eq((r.html.match(/UP-GKP-20-TEST-2026-001/g) || []).length, 1, 'licence shown once, no duplicate block');
ok(!/MRP: \u20b930/.test(r.html), 'wrong Cetirizine MRP gone with invented stock section');

/* A genuinely good AI draft passes: theme colours, dark hero, Hindi
 * toggle, IST status, exact stock, licence/pharmacist/disclaimer. */
const good = '<!DOCTYPE html><html><head><style>' +
  '.hero{background:linear-gradient(125deg,#04061a,#0a1030);color:#ffffff}' +
  '.btn{background:#2563eb;color:#fff}</style></head><body>' +
  '<header><b>Sharma Medical Store</b><span id="openStatus">Closed \u00b7 Opens 8:00 AM</span>' +
  '<button data-lang="en">EN</button><button data-lang="hi">\u0939\u093f\u0928\u094d\u0926\u0940</button></header>' +
  '<section class="hero"><h1>Sharma Medical Store</h1><a class="btn" href="https://wa.me/919876543210">WhatsApp Enquiry</a></section>' +
  '<section><h2>Trust</h2><p>Ramesh Sharma, Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001</p>' +
  '<p>Drug Licence Form 20: UP-GKP-20-TEST-2026-001, Form 21: UP-GKP-21-TEST-2026-002</p>' +
  '<p>Registered Pharmacist Anita Sharma, B.Pharm, Registration No: UP-PC-TEST-54321</p>' +
  '<img src="https://example.test/anita.jpg" style="width:140px;border-radius:14px"></section>' +
  '<section><h2>Weekly Medicine Stock</h2>' +
  '<div><h3>Cetirizine 10mg</h3><p>H \u2013 In Stock \u2013 MRP: \u20b945</p></div>' +
  '<div><h3>Azithromycin 500mg</h3><p>H1 \u2013 In Stock \u2013 MRP: \u20b9120</p></div></section>' +
  '<footer><p>It is not an online medicine store. Prescription medicines are supplied ' +
  'only against a valid prescription, by or under the supervision of a registered pharmacist.</p></footer>' +
  '<script>var tz="Asia/Kolkata";localStorage.getItem("sbp_public_lang");</script>' +
  '</body></html>';
eq(B.qualityIssues(good, profile, snapshot).length, 0,
   'good draft quality clean: ' + JSON.stringify(B.qualityIssues(good, profile, snapshot)));
r = B.repairGeneratedHtml(good, profile, snapshot);
ok(r.ok, 'good draft passes gate: ' + JSON.stringify(r.issuesAfter));
ok(!r.html.includes('sbp-compliance'), 'no compliance block injected into good draft');

/* Wrong MRP alone is corrected in place, medicine kept. */
const wrongMrp = good.replace('MRP: \u20b945', 'MRP: \u20b930');
ok(B.qualityIssues(wrongMrp, profile, snapshot).some(i => i.code === 'quality_wrong_mrp'), 'wrong MRP detected');
r = B.repairGeneratedHtml(wrongMrp, profile, snapshot);
ok(r.ok && /MRP: \u20b945/.test(r.html), 'MRP corrected to stock 45, draft passes');

/* Compliance block: premium styled, unicode-escaped source, compact
 * only-missing injection, photo capped, real Hindi/rupee rendered. */
const block = B.complianceBlockHtml(profile, snapshot);
ok(block.includes('border-radius:22px') && block.includes('linear-gradient'), 'compliance block premium styled');
ok(block.includes('width:140px'), 'pharmacist photo capped 140px');
ok(block.includes('\u0932\u093e\u0907\u0938\u0947\u0902\u0938'), 'real Hindi rendered');
ok(block.includes('\u20b945.00'), 'real rupee rendered');
ok(!/\u00e0\u00a4|\u00e2\u201a\u00b9/.test(block), 'no mojibake in block');
const compact = B.complianceBlockHtml(profile, snapshot, { onlyCodes: ['missing_stock_list'] });
ok(compact.includes('Cetirizine') && !compact.includes('UP-GKP-20'), 'compact block: stock only, no duplicate licence');
const clientSrc = fs.readFileSync(path.join(__dirname, '..', 'lib/pharmacy-builder.js'), 'utf8');
const blockSrc = clientSrc.slice(clientSrc.indexOf('function complianceBlockHtml'),
                                 clientSrc.indexOf('function repairGeneratedHtml'));
ok(blockSrc.includes('\\u0932') && blockSrc.includes('\\u20b9') && blockSrc.includes('\\u00b7'),
   'client compliance source uses unicode escapes');
ok(!/[\u0900-\u097f]/.test(blockSrc), 'no raw Devanagari in client compliance source (paste-safe)');

/* Prompt hardening: exact stock enumerated, no placeholder instruction,
 * contrast/CTA/gallery/toggle rules. */
const spec = B.buildAiPromptSpec(profile, snapshot);
ok(spec.includes('Cetirizine 10mg MRP 45'), 'prompt enumerates exact stock + MRP');
ok(spec.includes('EXACT STOCK ONLY'), 'prompt exact-stock rule');
ok(!/flagged \[MISSING/.test(spec), 'prompt never asks for visible placeholder');
ok(/white hero text ONLY on a dark hero/.test(spec), 'prompt contrast rule');
ok(/never Book Consultation/.test(spec), 'prompt no-consultation rule');
ok(/OMIT the Gallery section/.test(spec), 'prompt gallery-omit rule');
ok(spec.includes('#070b1e'), 'prompt carries chosen theme colours');

/* Owner message for quality failure: plain + support code. */
const e = G.explainGenerationError({ message: 'pharmacy_quality_failed: quality_hero_contrast' });
eq(e.code, 'ai_quality_failed', 'quality support code');
ok(/quality check/.test(e.plain) && /not published/.test(e.plain), 'plain quality message');

/* Server mirror in edge function. */
const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/generate-ai-website/index.ts'), 'utf8');
ok(/function qualityIssues/.test(ts) && /function repairQuality/.test(ts), 'server quality gate present');
ok(/pharmacy_quality_failed/.test(ts), 'server quality error code');
ok(/qualityIssues\(html, body\)/.test(ts), 'server gate runs before record');
const tsBlock = ts.slice(ts.indexOf('function complianceBlockHtml'), ts.indexOf('function repairGeneratedHtml'));
ok(tsBlock.includes('\\u0932') && tsBlock.includes('\\u20b9'), 'edge compliance unicode escapes');
ok(!/[\u0900-\u097f]/.test(tsBlock), 'no raw Devanagari in edge compliance source (paste-safe)');
ok(/EXACT STOCK ONLY/.test(ts), 'edge prompt exact-stock rule');

console.log('ai-website-quality: ' + n + ' assertions passed');
