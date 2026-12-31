'use strict';
/* AI Website Builder — pharmacy vertical tests.
   Run: node tests/pharmacy-builder.test.js */
const assert = require('assert');
const B = require('../lib/pharmacy-builder.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }

const retail = {
  subtype: 'pharmacy', storeName: 'Sharma Medical Store', licenceHolder: 'Rajesh Sharma',
  premisesAddress: 'Shop 12, Station Road, Gorakhpur 273001', ownerName: 'Rajesh Sharma',
  phone: '9876543210', whatsapp: '9876543210', openingHours: '8:00 AM - 10:00 PM, all days',
  mapsUrl: 'https://maps.app.goo.gl/example', homeDelivery: true, theme: 'teal',
  licences: [
    { form: '20', number: 'UP-GKP-20-12345', validUntil: '2029-03-31' },
    { form: '21', number: 'UP-GKP-21-12346', validUntil: '2029-03-31' }
  ],
  pharmacists: [{ name: 'Anita Verma', registrationNumber: 'UPPC-45678',
                  qualification: 'B.Pharm', photoUrl: 'https://example.com/a.jpg', consent: true }]
};
const rows = [
  { brand: 'Paracetamol 650', generic: 'Paracetamol', manufacturer: 'Cipla', pack: '15 tablets', mrp: 32, ptr: 22, ptc: 30, schedule: 'OTC', qty: 40 },
  { brand: 'Azithromycin 250', generic: 'Azithromycin', manufacturer: 'Sun Pharma', pack: '6 tablets', mrp: 118, ptr: 80, ptc: 110, schedule: 'H', qty: 12 }
];

// Subtype mapping (builder slugs + wizard codes)
eq(B.canonicalSubtype('pharmacy'), 'pharmacy_retail', 'builder pharmacy slug');
eq(B.canonicalSubtype('hospital_pharmacy'), 'pharmacy_hospital', 'hospital slug');
eq(B.canonicalSubtype('pharmacy_wholesale'), 'pharmacy_wholesale', 'wholesale code');
eq(B.canonicalSubtype('pharmacy_retail_wholesale'), 'pharmacy_retail_wholesale', 'retail+wholesale code');
eq(B.canonicalSubtype('jan_aushadhi'), 'pharmacy_jan_aushadhi', 'jan aushadhi slug');
eq(B.canonicalSubtype('clinic'), '', 'clinic is not pharmacy');
ok(B.isPharmacySubtype('pharmacy_jan_aushadhi'), 'jan aushadhi is pharmacy');

// Flat builder fields normalise
const flat = B.normalizeProfile({
  subtype: 'pharmacy', storeName: 'X', licence20: 'L20', licence20Valid: '2029-03-31',
  licence21: 'L21', licence21Valid: '2029-03-31', pharmacistName: 'A',
  pharmacistReg: 'R1', pharmacistQual: 'D.Pharm', pharmacistPhoto: 'p.jpg', pharmacistConsent: true
});
eq(flat.licences.length, 2, 'flat licences collected');
eq(flat.pharmacists[0].registrationNumber, 'R1', 'flat pharmacist collected');

// Mandatory validation / publish block
eq(B.validateForPublish(retail).length, 0, 'complete retail profile can publish');
const missing = B.validateForPublish({ subtype: 'pharmacy' });
ok(missing.length >= 10, 'empty pharmacy lists mandatory errors');
ok(missing.some(e => /Form 20/.test(e)), 'missing Form 20 named');
ok(missing.some(e => /registration number/.test(e)), 'missing pharmacist reg named');
ok(missing.some(e => /consent/.test(e)), 'missing consent named');
const wholesale = Object.assign({}, retail, { subtype: 'pharmacy_wholesale' });
ok(B.validateForPublish(wholesale).some(e => /20B/.test(e)), 'wholesale needs 20B/21B');
const withX = Object.assign({}, retail, { stocksScheduleX: true });
ok(B.validateForPublish(withX).some(e => /20F/.test(e)), 'Schedule X needs 20F');
const noPhoto = JSON.parse(JSON.stringify(retail));
noPhoto.pharmacists[0].photoUrl = '';
ok(B.validateForPublish(noPhoto).some(e => /photograph/.test(e)), 'photo mandatory for publish');

// Completeness meter
const snap = B.normalizeSnapshot(retail, rows, new Date());
eq(B.completeness(retail, snap).score, 100, 'complete profile + stock = 100%');
ok(B.completeness({ subtype: 'pharmacy' }).score < 20, 'empty profile low completeness');
ok(B.completeness(retail, null).missing.some(i => i.key === 'stock'), 'stock missing flagged');

// Snapshot visibility: retail hides PTR/PTC, hospital shows
ok(!('ptr' in snap.rows[0]) && !('ptc' in snap.rows[0]), 'retail snapshot strips PTR/PTC');
const hospSnap = B.normalizeSnapshot(Object.assign({}, retail, { subtype: 'pharmacy_hospital' }), rows, new Date());
eq(hospSnap.rows.find(r => r.brand.startsWith('Paracetamol')).ptr, 22, 'hospital PTR kept');
eq(hospSnap.rows.find(r => r.brand.startsWith('Paracetamol')).ptc, 30, 'hospital PTC kept');
const manual = B.snapshotFromManual(retail, 'Dolo 650 | Paracetamol | Micro Labs | 15 tablets | 34 | OTC | In stock\nBad | | | | | H | Out of stock');
eq(manual.rows.length, 2, 'manual stock lines parsed');
eq(manual.rows.find(r => r.brand === 'Bad').inStock, false, 'manual out-of-stock parsed');
const csv = B.snapshotFromCSV(retail, 'Item Name,Generic,Company,Pack,MRP,Schedule,Qty\nCetirizine 10,Cetirizine,Dr Reddy,10 tablets,42,OTC,25');
eq(csv.snapshot.rows[0].brand, 'Cetirizine 10', 'CSV stock parsed');
ok(B.weeklyStatus({ publishedAt: new Date(Date.now() - 9 * 86400000).toISOString(), rows: [] }).stale, 'stale after 7 days');
ok(!B.weeklyStatus(snap).stale, 'fresh snapshot not stale');

// AI prompt guardrails
const spec = B.buildAiPromptSpec(retail, snap);
ok(spec.includes('UP-GKP-20-12345') && spec.includes('UPPC-45678'), 'spec carries exact licence + reg');
ok(/never invent/i.test(spec), 'spec forbids inventing data');
ok(/never claim government, FSDA/i.test(spec), 'spec forbids approval claim');
ok(/NOT an online medicine store/i.test(spec), 'spec forbids online sale');
ok(/only against a valid doctor prescription/i.test(spec), 'spec prescription wording');
ok(/never show PTR/i.test(spec), 'retail spec hides PTR');
const hospSpec = B.buildAiPromptSpec(Object.assign({}, retail, { subtype: 'pharmacy_hospital' }), hospSnap);
ok(/PTR and PTC/.test(hospSpec), 'hospital spec shows PTR/PTC');
const emptySpec = B.buildAiPromptSpec({ subtype: 'pharmacy' }, null);
ok(emptySpec.includes('[MISSING:'), 'missing data flagged, not invented');
ok(!/UP-GKP/.test(emptySpec), 'no invented licence in empty spec');

// Generated HTML guardrail check
const goodHtml = '<html>Drug Licence 20: UP-GKP-20-12345 · 21: UP-GKP-21-12346 · UPPC-45678' +
  '<p>It is not an online medicine store.</p></html>';
eq(B.validateGeneratedHtml(goodHtml, retail).length, 0, 'compliant HTML passes');
ok(B.validateGeneratedHtml(goodHtml + ' FSDA approved', retail).length > 0, 'FSDA claim blocked');
ok(B.validateGeneratedHtml(goodHtml + ' Order medicines online', retail).length > 0, 'online sale blocked');
ok(B.validateGeneratedHtml(goodHtml + ' no prescription needed', retail).length > 0, 'prescription-free blocked');
ok(B.validateGeneratedHtml('<html>no licence here</html>', retail).length >= 3, 'missing licence/reg blocked');
ok(B.validateGeneratedHtml(goodHtml + ' PTR 22', retail).length > 0, 'retail PTR blocked');

// SEO / schema
const seo = B.seoFor(retail, { area: 'Station Road', city: 'Gorakhpur' });
ok(/Sharma Medical Store/.test(seo.title) && /Gorakhpur/.test(seo.title), 'SEO title local');
ok(/weekly medicine stock/i.test(seo.description), 'SEO description stock');
eq(seo.jsonLd['@type'], 'Pharmacy', 'schema type Pharmacy');
eq(seo.jsonLd.identifier.length, 2, 'schema licence identifiers');
eq(seo.jsonLd.identifier[0].value, 'UP-GKP-20-12345', 'schema licence value exact');
eq(seo.jsonLd.employee.name, 'Anita Verma', 'schema pharmacist');
eq(seo.jsonLd.employee.identifier, 'UPPC-45678', 'schema pharmacist reg');
ok(/medical store/.test(seo.keywords), 'local keywords');

// Premium preview rendering
const html = B.renderPreviewHtml(retail, snap, { place: { area: 'Station Road', city: 'Gorakhpur' } });
ok(html.includes('pharmacy-public.css'), 'preview uses pharmacy design system');
ok(html.includes('UP-GKP-20-12345') && html.includes('Anita Verma'), 'preview licence + pharmacist');
ok(html.includes('Weekly medicine stock list') && html.includes('Paracetamol 650'), 'preview stock section');
ok(html.includes('Open Now') && html.includes('WhatsApp') && html.includes('Directions'), 'preview top bar actions');
ok(html.includes('data-lang="hi"'), 'preview Hindi toggle');
ok(!/\bPTR\b/.test(html), 'retail preview has no PTR');
ok(html.includes('application/ld+json') && html.includes('"@type":"Pharmacy"'), 'preview schema');
const hospHtml = B.renderPreviewHtml(Object.assign({}, retail, { subtype: 'pharmacy_hospital' }), hospSnap, {});
ok(/\bPTR\b/.test(hospHtml) && /\bPTC\b/.test(hospHtml), 'hospital preview shows PTR/PTC');
const navyHtml = B.renderPreviewHtml(Object.assign({}, retail, { theme: 'navy' }), snap, {});
ok(navyHtml.includes('#070b1e') && navyHtml.includes('pp-theme-midnight-tech'), 'legacy navy maps to Midnight Tech theme');
const staleHtml = B.renderPreviewHtml(retail,
  B.normalizeSnapshot(retail, rows, new Date(Date.now() - 10 * 86400000)), {});
ok(/Stock update overdue/.test(staleHtml), 'stale warning in preview');

console.log('pharmacy-builder: ' + n + ' assertions passed');
