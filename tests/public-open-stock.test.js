'use strict';
/* Public website open-status (IST) + stock publish.
   Run: node tests/public-open-stock.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../lib/pharmacy-core.js');
const B = require('../lib/pharmacy-builder.js');
const D = require('../lib/pharmacy-data.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const HOURS = 'Mon–Sun, 8:00 AM – 10:00 PM';
// 6:26 AM IST = 00:56 UTC — the live bug (site said Open Now)
let st = P.openStatus(HOURS, new Date('2026-12-31T00:56:00Z'));
eq(st.open, false, 'closed at 6:26 AM IST');
eq(st.label, 'Closed · Opens 8:00 AM', 'closed label with opens time');
eq(st.timezone, 'Asia/Kolkata', 'shop timezone IST');
// 9:00 AM IST = 03:30 UTC
st = P.openStatus(HOURS, new Date('2026-12-31T03:30:00Z'));
eq(st.open, true, 'open at 9 AM IST');
eq(st.label, 'Open Now · Closes 10:00 PM', 'open label with closes time');
// 10:30 PM IST = 17:00 UTC
st = P.openStatus(HOURS, new Date('2026-12-31T17:00:00Z'));
eq(st.open, false, 'closed at 10:30 PM IST');
// Visitor in Kuwait (UTC+3) 3:56 AM = 6:26 IST still closed — IST wins
eq(P.openStatus(HOURS, new Date('2026-12-31T00:56:00Z')).open, false, 'visitor timezone ignored');
// Overnight 8 AM - 2 AM: 1:30 AM IST open, 3 AM IST closed
eq(P.openStatus('8:00 AM - 2:00 AM', new Date('2026-12-31T20:00:00Z')).open, true, 'overnight open 1:30 AM IST');
eq(P.openStatus('8:00 AM - 2:00 AM', new Date('2026-12-31T21:30:00Z')).open, false, 'overnight closed 3 AM IST');
// Formats
eq(P.openStatus('9 AM to 9 PM', new Date('2026-12-31T05:30:00Z')).open, true, 'to format 11 AM IST');
eq(P.openStatus('8 - 10 PM', new Date('2026-12-31T03:30:00Z')).open, true, '8-10 PM means 8 AM open');
eq(P.openStatus('24 hours', new Date('2026-12-31T00:56:00Z')).open, true, '24 hours open');
eq(P.openStatus({ open: '08:00', close: '22:00' }, new Date('2026-12-31T00:56:00Z')).open, false, 'structured hours');
// Sunday closed: 2027-01-03 is a Sunday, 11 AM IST
st = P.openStatus('Mon-Sat, 8:00 AM - 10:00 PM', new Date('2027-01-03T05:30:00Z'));
eq(st.open, false, 'closed Sunday');
ok(/Opens tomorrow 8:00 AM/.test(st.label), 'opens Monday label: ' + st.label);

// Stock snapshot: expired + out excluded when onlyInStock, no batch/ptr
const meds = [
  { id: 'm1', brand: 'Paracetamol 650mg', generic: 'Paracetamol', strength: '650 mg',
    pack: '15 tablets', schedule: 'OTC', subcategory: 'Fever & Pain', mrp: 32, ptr: 22 },
  { id: 'm2', brand: 'ORS Powder', schedule: 'OTC', mrp: 25, ptr: 15 },
  { id: 'm3', brand: 'Azithromycin 500mg', schedule: 'H1', subcategory: 'Antibiotic', mrp: 120, ptr: 85 }
];
const batches = [
  { medicineId: 'm1', batchNo: 'PCM2601', qty: 43, expiry: '2027-12-01' },
  { medicineId: 'm2', batchNo: 'ORS2601', qty: 10, expiry: '2026-01-01' },
  { medicineId: 'm3', batchNo: 'AZI2601', qty: 17, expiry: '2027-06-01' }
];
const snap = P.publicSnapshot({ subtype: 'pharmacy_retail' }, meds, batches,
  new Date('2026-12-31T04:00:00Z'), { onlyInStock: true });
eq(snap.rows.length, 2, 'expired ORS excluded from published stock');
ok(!snap.rows.some(r => r.brand === 'ORS Powder'), 'no expired row');
eq(snap.rows[0].subcategory, 'Antibiotic', 'subcategory carried');
ok(!('ptr' in snap.rows[0]) && !JSON.stringify(snap).includes('PCM2601'),
  'no purchase price / batch in public snapshot');
ok(/Stock updated .* IST/.test(P.stockUpdatedLabel(snap)), 'IST stock timestamp label');

// Publish payload also filters out-of-stock
const payload = D.snapshotPayload({ storeName: 'S', pharmacists: [] },
  { rows: [{ brand: 'A', inStock: true }, { brand: 'B', inStock: false }] });
eq(payload.snapshot.rows.length, 1, 'payload publishes in-stock only');

// Compliance checklist ticks from published snapshot
const profile = { subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store',
  licenceHolder: 'Ramesh Sharma', premisesAddress: 'Station Road, Gorakhpur',
  ownerName: 'Ramesh Sharma', phone: '9876543210', openingHours: HOURS,
  licences: [{ form: '20', number: 'L20', validUntil: '2028-12-31' },
             { form: '21', number: 'L21', validUntil: '2028-12-31' }],
  pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-PC-1',
                  qualification: 'B.Pharm', photoUrl: 'x.jpg', consent: true, isPrimary: true }] };
eq(P.complianceChecklist(profile).score < 100, true, 'not 100 before publish');
eq(P.complianceChecklist(profile, snap).score, 100, '100 after stock snapshot published');

// Auto-publish on stock change when toggle on
eq(P.autoPublishDecision({ ...profile, autoPublishWeekly: true }, snap, new Date(), { changed: true }).shouldPublish,
  true, 'auto refresh on bill/purchase when toggle on');
eq(P.autoPublishDecision({ ...profile, autoPublishWeekly: false }, snap, new Date(), { changed: true }).shouldPublish,
  false, 'no auto refresh when toggle off');

// Template site: live IST status, not hardcoded Open Now; stock + search
const html = B.renderPreviewHtml({ ...profile, theme: 'teal' }, snap);
ok(html.includes('id="ppOpenStatus"'), 'template has live status element');
ok(html.includes('Asia/Kolkata') && html.includes('setInterval(updOpen,60000)'),
  'template recomputes IST status every minute');
ok(!html.includes('data-en="Open Now"'), 'template does not hardcode Open Now');
ok(html.includes('Paracetamol 650mg') && html.includes('Azithromycin 500mg'), 'stock rows in template');
ok(!html.includes('ORS Powder'), 'expired stock not in template');
ok(html.includes('id="stockSearch"'), 'stock search present');
ok(/Stock updated<\/span> · .* IST/.test(html), 'template IST stock timestamp');

// Wiring: Push Live publishes stock; data layer live snapshot + hooks
const builder = read('website-builder.html');
ok(builder.includes('publishPharmacyStockAndRegenerate'), 'Push Live publishes stock + regenerates');
ok(builder.includes('publishLiveStock'), 'builder calls publishLiveStock');
const data = read('lib/pharmacy-data.js');
ok(data.includes('loadLiveSnapshot') && data.includes('maybeAutoRefreshStock'), 'data live snapshot + auto refresh');
ok((data.match(/maybeAutoRefreshStock\(shopId/g) || []).length >= 2, 'bill + purchase auto-refresh hooks');
const pub = read('pharmacy-public.html');
ok(pub.includes('ppOpenStatus') && pub.includes('60000'), 'public page minute status update');
ok(pub.includes("timeZone:'Asia/Kolkata'"), 'public page IST stock timestamp');

console.log('public-open-stock: ' + n + ' assertions passed');
