const assert = require('assert');
const fs = require('fs');
const P = require('../lib/pharmacy-core.js');
const D = require('../lib/pharmacy-data.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const rxFull = { prescriberName: 'Dr A', prescriberAddress: 'Clinic', patientName: 'Patient',
  patientAddress: 'Home', prescriptionDate: '2026-12-01', pharmacistName: 'Ph' };

// 1. Prescription image privacy
ok(P.RX_IMAGE_BUCKET === 'pharmacy-prescriptions-private', 'private bucket name');
ok(D.RX_IMAGE_BUCKET === P.RX_IMAGE_BUCKET, 'data layer same private bucket');
ok(P.validatePrescriptionImage({ type: 'image/jpeg', size: 1000 }).length === 0, 'jpg ok');
ok(P.validatePrescriptionImage({ type: 'application/pdf', size: 1000 }).length === 0, 'pdf ok');
ok(P.validatePrescriptionImage({ type: 'text/html', size: 10 }).length === 1, 'html rejected');
ok(P.validatePrescriptionImage({ type: 'image/png', size: 11 * 1024 * 1024 }).length === 1, 'oversize rejected');
const rxPath = P.prescriptionImagePath('shop-123', 'My Rx Photo.JPG', '2026-12-30T10:00:00Z');
ok(rxPath.startsWith('shop-123/2026/12/rx-') && rxPath.endsWith('.jpg'), 'shop-scoped path ' + rxPath);
const dataSrc = fs.readFileSync('lib/pharmacy-data.js', 'utf8');
const rxUpload = dataSrc.slice(dataSrc.indexOf('uploadPrescriptionImage'),
                               dataSrc.indexOf('prescriptionImageSignedUrl'));
ok(!/getPublicUrl/.test(rxUpload), 'rx upload never creates public URL');
ok(/createSignedUrl\(path, 300\)/.test(dataSrc), 'signed URL 5 minutes');
const mig = fs.readFileSync('db/migrations/115_pharmacy_complete.sql', 'utf8');
ok(/pharmacy-prescriptions-private', 'pharmacy-prescriptions-private', false/.test(mig), 'bucket private in migration');
ok(/p_rx_images_select/.test(mig) && /TO authenticated/.test(mig), 'rx storage policies authenticated only');
ok(!/p_rx_images[^;]*TO anon/.test(mig), 'no anon rx policy');

// 2. Repeat-count enforcement
ok(P.repeatGuard({ repeatLimit: 1, repeatUsed: 0 }).ok, 'first dispense ok');
ok(!P.repeatGuard({ repeatLimit: 1, repeatUsed: 1, repeatAllowed: true }).ok, 'repeat beyond limit 1 blocked');
ok(P.repeatGuard({ repeatLimit: 3, repeatUsed: 1, repeatAllowed: true }).ok, 'repeat 2 of 3 ok');
ok(!P.repeatGuard({ repeatLimit: 3, repeatUsed: 3, repeatAllowed: true }).ok, 'repeat 4 of 3 blocked');
ok(!P.repeatGuard({ repeatLimit: 3, repeatUsed: 1, repeatAllowed: false }).ok, 'repeat without permission blocked');
ok(P.repeatGuard({ repeatLimit: 3, repeatUsed: 1, repeatAllowed: true }).repeatNumber === 2, 'repeat number recorded');
const salesHist = [{ items: [{ medicineId: 'm1', brand: 'Azithromycin',
  prescription: { patientName: 'Patient', prescriberName: 'Dr A', prescriptionDate: '2026-12-01' } }] },
  { items: [{ medicineId: 'm2', brand: 'Other',
  prescription: { patientName: 'Patient', prescriberName: 'Dr A', prescriptionDate: '2026-12-01' } }] }];
ok(P.countPriorDispenses(salesHist, rxFull, 'm1', 'Azithromycin') === 1, 'prior dispenses counted');
ok(P.countPriorDispenses(salesHist, rxFull, 'm9', 'Nope') === 0, 'other medicine not counted');
const guardRepeat = P.posLineGuard({ schedule: 'H', mrp: 100 }, { price: 90 },
  Object.assign({}, rxFull, { repeatAllowed: true, repeatLimit: 1, repeatUsed: 1 }));
ok(!guardRepeat.ok && guardRepeat.errors.some(e => /Repeat limit reached/.test(e)), 'POS blocks repeat beyond limit');

// 3. Reminders + WhatsApp deep link
const prof = { storeName: 'Sharma Medical', phone: '9876543210', whatsapp: '9876543210',
  licenceHolder: 'H', premisesAddress: 'A', openingHours: '9-9',
  licences: [{ form: '20', number: '1', validUntil: '2027-01-20' }, { form: '21', number: '2', validUntil: '2028-01-01' }],
  pharmacists: [{ name: 'Ph', registrationNumber: 'R', qualification: 'B.Pharm', photoUrl: 'x.jpg', consent: true, isPrimary: true }] };
const rems = P.reminders(prof, { publishedAt: '2026-12-20T00:00:00Z' },
  [{ id: 'm', brand: 'Insulin', coldChain: true, reorderLevel: 5 }],
  [{ medicineId: 'm', batchNo: 'B1', qty: 2, expiry: '2027-02-01' }], '2026-12-30T00:00:00Z');
ok(rems.some(r => /overdue|Publish weekly/.test(r.text)), 'weekly reminder');
ok(rems.some(r => /licence retention/.test(r.text)), 'licence reminder');
ok(rems.some(r => /cold-chain/.test(r.text)), 'cold-chain reminder');
ok(rems.every(r => r.whatsappText.startsWith('Sharma Medical reminder:')), 'whatsapp text prepared');
ok(P.whatsappReminderUrl('9876543210', 'Hi there') === 'https://wa.me/919876543210?text=Hi%20there', 'wa deep link');
const pushSrc = fs.readFileSync('supabase/functions/push-send/index.ts', 'utf8');
ok(/pharmacy_reminder/.test(pushSrc) && /shop\?\.owner_id !== u\.user\.id/.test(pushSrc), 'push reminder owner-checked');

// 4. Auto-publish: default off, blocks hold
ok(P.autoPublishDecision(prof, null).reason === 'auto_publish_off', 'auto-publish default off');
const profAuto = Object.assign({}, prof, { autoPublishWeekly: true });
ok(P.autoPublishDecision(profAuto, { publishedAt: '2026-12-24T00:00:00Z' }, '2026-12-30T00:00:00Z').shouldPublish, 'day 6 auto-publish due');
ok(!P.autoPublishDecision(profAuto, { publishedAt: '2026-12-29T00:00:00Z' }, '2026-12-30T00:00:00Z').shouldPublish, 'fresh snapshot not republished');
const profBlocked = JSON.parse(JSON.stringify(profAuto));
profBlocked.pharmacists[0].photoUrl = '';
const blocked = P.autoPublishDecision(profBlocked, null);
ok(!blocked.shouldPublish && blocked.reason === 'publish_blocked' &&
   blocked.errors.some(e => /photograph/.test(e)), 'publish block still holds under auto-publish');
const profNoConsent = JSON.parse(JSON.stringify(profAuto));
profNoConsent.pharmacists[0].consent = false;
ok(!P.autoPublishDecision(profNoConsent, null).shouldPublish, 'consent block holds');

// 5. Form 35 inspection log
ok(P.validateInspection({ inspectionDate: '2026-12-01', inspectorName: 'Inspector' }).length === 0, 'inspection ok');
ok(P.validateInspection({}).length === 2, 'inspection required fields');
ok(P.validateInspection({ inspectionDate: '2026-12-10', inspectorName: 'I', nextInspectionDate: '2026-12-01' }).length === 1, 'next date order');
const inspRows = P.inspectionRows([
  { inspectionDate: '2026-06-01', inspectorName: 'B', remarks: 'OK' },
  { inspectionDate: '2025-06-01', inspectorName: 'A', actionTaken: 'Fixed' }]);
ok(inspRows[0][2] === 'A' && inspRows[1][0] === 2, 'inspection rows sorted + serial');
ok(/CREATE TABLE IF NOT EXISTS pharmacy_inspections/.test(mig), 'inspections table in migration');
ok(D.inspectionToRow({ inspectionDate: '2026-12-01', inspectorName: 'I' }, 's').shop_id === 's', 'inspection row mapping');

// 6. DPCO: owner-entered only, price guard, snapshot
const snap = P.publicSnapshot({ subtype: 'pharmacy_retail' },
  [{ id: 'a', brand: 'A', schedule: 'H', mrp: 100, dpcoPrice: 80 },
   { id: 'b', brand: 'B', schedule: 'OTC', mrp: 50 }],
  [{ medicineId: 'a', qty: 5, expiry: '2028-01-01' }, { medicineId: 'b', qty: 5, expiry: '2028-01-01' }]);
ok(snap.rows[0].dpcoPrice === 80, 'dpco shown when entered');
ok(snap.rows[1].dpcoPrice === null, 'dpco never invented');
ok(!P.posLineGuard({ schedule: 'OTC', mrp: 100, dpcoPrice: 80 }, { price: 90 }, {}).ok, 'price above DPCO blocked');
ok(P.posLineGuard({ schedule: 'OTC', mrp: 100, dpcoPrice: 80 }, { price: 80 }, {}).ok, 'price at DPCO ok');
ok(P.filterStock(snap.rows, { chip: 'dpco' }).length === 1, 'dpco filter');
ok(D.medicineToRow({ brand: 'A', mrp: 100, dpcoPrice: 80 }, 's').dpco_ceiling_price === 80, 'dpco row mapping');
ok(D.medicineToRow({ brand: 'A', mrp: 100 }, 's').dpco_ceiling_price === null, 'dpco null when not entered');

// 7. Cold chain
const snapCold = P.publicSnapshot({ subtype: 'pharmacy_retail' },
  [{ id: 'c', brand: 'Insulin', schedule: 'C', mrp: 685, coldChain: true, storageRequirement: 'refrigerated' }],
  [{ medicineId: 'c', qty: 3, expiry: '2028-01-01' }]);
ok(snapCold.rows[0].coldChain === true, 'cold chain in snapshot');
ok(P.filterStock(snapCold.rows, { chip: 'cold' }).length === 1, 'cold filter');
const alerts = P.stockAlerts([{ id: 'c', brand: 'Insulin', coldChain: true }],
  [{ medicineId: 'c', batchNo: 'B', qty: 3, expiry: '2027-02-01' }], '2026-12-30');
ok(alerts.coldChain.length === 1 && alerts.coldExpiring.length === 1, 'cold-chain expiry alert');
ok(D.medicineToRow({ brand: 'I', mrp: 10, coldChain: true }, 's').storage_requirement === 'refrigerated', 'cold chain storage default');
ok(D.rowToMedicine({ id: 'c', brand: 'I', cold_chain: true, storage_requirement: 'refrigerated' }, []).coldChain, 'cold chain read back');

// 8. Multiple pharmacists
const profMulti = Object.assign({}, prof, { pharmacists: [
  { name: 'Second', registrationNumber: 'R2', qualification: 'D.Pharm', consent: true },
  { name: 'Primary', registrationNumber: 'R1', qualification: 'B.Pharm', photoUrl: 'p.jpg', consent: true, isPrimary: true },
  { name: 'NoConsent', registrationNumber: 'R3', qualification: 'B.Pharm', consent: false }] });
ok(P.primaryPharmacist(profMulti).name === 'Primary', 'primary selection');
ok(P.publicPharmacists(profMulti).map(x => x.name).join(',') === 'Primary,Second', 'public list consent + primary first');
ok(P.publishGuard(profMulti).length === 0, 'publish ok with primary complete');
const payload = D.snapshotPayload(profMulti, snap);
ok(payload.profile.pharmacists.length === 2 &&
   payload.profile.pharmacists[0].name === 'Primary', 'payload pharmacists consent-only');
ok(!JSON.stringify(payload).includes('imagePath') && !JSON.stringify(payload).includes('patient'),
   'payload has no patient/image data');
const rows = D.profileToRows(profMulti, 'shop-1');
ok(rows.pharmacistRows.length === 3 &&
   rows.pharmacistRows.filter(r => r.is_pharmacist_in_charge).length === 1, 'one in-charge row');
ok(rows.profileRow.settings.pharmacists_meta.length === 3, 'pharmacist meta persisted');
const back = D.rowsToProfile(rows.profileRow,
  rows.licenceRows.map(l => ({ licence_type: 'form_' + l.licence_type.replace('form_', ''),
    licence_number: l.licence_number, expires_on: null })),
  rows.pharmacistRows.map((r, i) => Object.assign({ id: 'id' + i }, r)), {});
ok(back.pharmacists.length === 3 && back.pharmacists[0].name === 'Primary', 'multi pharmacist round-trip primary first');
ok(back.autoPublishWeekly === false, 'auto-publish default off round-trip');
const profNoReg = JSON.parse(JSON.stringify(profMulti));
profNoReg.pharmacists[0].registrationNumber = '';
ok(P.validateProfile(profNoReg).some(e => /Second/.test(e)), 'every pharmacist needs registration');

// 9. Test-shop sitemap exclusion
ok(P.isTestShopSlug('audit-test-hotel-delete'), 'audit test slug excluded');
ok(P.isTestShopSlug('testshop'), 'testshop slug excluded');
ok(P.isTestShopSlug('demo-store'), 'demo slug excluded');
ok(!P.isTestShopSlug('sharma-medical-store'), 'real shop kept');
ok(!P.isTestShopSlug('latest-medicines'), 'latest not false-positive');
const sitemapSrc = fs.readFileSync('supabase/functions/shop-sitemap/index.ts', 'utf8');
ok(/isTestSlug\(r\.slug\)/.test(sitemapSrc), 'sitemap edge excludes test slugs');

// UI wiring spot checks (proper English labels, no FSDA approval claim)
const app = fs.readFileSync('pharmacy.html', 'utf8');
for (const label of ['Add Pharmacist', 'Primary Pharmacist', 'Total Dispenses Allowed',
  'Prescription Image (private, optional)', 'Inspection Book (Form 35)',
  'DPCO Ceiling Price', 'Cold Chain', 'Auto-Publish Weekly Stock', 'Reminders'])
  ok(app.includes(label), 'UI label: ' + label);
ok(!/FSDA approved|government approved/i.test(app), 'no government approval claim in app');
const pub = fs.readFileSync('pharmacy-public.html', 'utf8');
ok(pub.includes('DPCO Price List') && pub.includes('coldTag'), 'public DPCO + cold chain');

console.log('pharmacy-complete:', n, 'assertions passed');
