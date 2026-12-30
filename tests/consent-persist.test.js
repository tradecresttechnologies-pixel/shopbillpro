'use strict';
/* Pharmacist consent persistence (live bug 2026-12-31).
   Vinay ticked consent + uploaded photo; photo/primary/name saved but
   consent reloaded unchecked and the checklist stayed red.
   Root cause: migration 115 added pharmacy_pharmacists.public_consent
   (NOT NULL DEFAULT false) but profileToRows never wrote it — consent
   went only to profiles.settings meta, and rowsToProfile let the
   column's default false win over meta true on load. */
const assert = require('assert');
const D = require('../lib/pharmacy-data.js');
const P = require('../lib/pharmacy-core.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

const SHOP = '11111111-1111-4111-8111-111111111111';
function profile(pharmacists) {
  return {
    subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store',
    licenceHolder: 'Ramesh Sharma', ownerName: 'Ramesh Sharma',
    premisesAddress: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
    phone: '9876543210', whatsapp: '9876543210', email: 'a@b.in',
    gstin: '09ABCDE1234F1Z5', openingHours: 'Mon-Sun, 8 AM - 10 PM',
    mapsUrl: '', homeDelivery: true, stocksScheduleX: false,
    licences: [{ form: '20', number: 'UP-GKP-20-TEST-2026-001', validUntil: '2028-12-31' },
               { form: '21', number: 'UP-GKP-21-TEST-2026-002', validUntil: '2028-12-31' }],
    pharmacists: pharmacists
  };
}
const ANITA = { name: 'Anita Sharma', registrationNumber: 'UP-PC-TEST-54321',
  qualification: 'B.Pharm', photoUrl: 'https://cdn.example/anita.jpg',
  consent: true, isPrimary: true };

// 1) Save payload writes the migration-115 columns.
const rows = D.profileToRows(profile([ANITA]), SHOP);
eq(rows.pharmacistRows[0].public_consent, true, 'payload writes public_consent true');
eq(rows.pharmacistRows[0].photo_url, 'https://cdn.example/anita.jpg', 'payload writes photo_url');
eq(rows.pharmacistRows[0].is_primary, true, 'payload writes is_primary');
eq(rows.profileRow.settings.pharmacist_consent, true, 'settings meta consent kept');
eq(rows.profileRow.settings.pharmacists_meta[0].consent, true, 'per-pharmacist meta consent kept');

// 2) Save -> DB row (with column) -> reload: consent checked, checklist ticks.
function reload(rowsIn, pharmacistRows) {
  return D.rowsToProfile(
    Object.assign({ id: 'p1' }, rowsIn.profileRow),
    rowsIn.licenceRows.map((l, i) => Object.assign({ id: 'l' + i }, l)),
    pharmacistRows, {});
}
const back = reload(rows, rows.pharmacistRows.map(r =>
  Object.assign({ id: '44444444-4444-4444-8444-444444444444' }, r)));
eq(back.pharmacists[0].consent, true, 'consent survives save -> reload');
eq(back.pharmacists[0].photoUrl, ANITA.photoUrl, 'photo survives save -> reload');
const checklist = P.complianceChecklist(back);
ok(checklist.items.find(i => i.key === 'pharmacist_consent').ok,
   'checklist consent item ticks after reload');
ok(checklist.items.find(i => i.key === 'pharmacist_photo').ok,
   'checklist photo item ticks after reload');
eq(P.validateProfile(back).filter(e => /consent/i.test(e)).length, 0,
   'no consent validation error after reload');

// 3) Live pre-fix row heals: column default false + settings meta true.
const legacyRows = D.profileToRows(profile([ANITA]), SHOP);
const legacyPharmRow = Object.assign({}, legacyRows.pharmacistRows[0], {
  id: '44444444-4444-4444-8444-444444444444',
  public_consent: false, photo_url: null, is_primary: false,
  is_pharmacist_in_charge: true
});
const healed = reload(legacyRows, [legacyPharmRow]);
eq(healed.pharmacists[0].consent, true,
   'pre-fix row (column false, meta true) reloads consent checked');
eq(healed.pharmacists[0].photoUrl, ANITA.photoUrl,
   'pre-fix row photo still loads from meta');

// 4) Withdrawing consent persists: save unchecked -> both sources false.
const withdrawn = profile([Object.assign({}, ANITA, { consent: false })]);
const wRows = D.profileToRows(withdrawn, SHOP);
eq(wRows.pharmacistRows[0].public_consent, false, 'withdraw writes column false');
eq(wRows.profileRow.settings.pharmacists_meta[0].consent, false, 'withdraw writes meta false');
const wBack = reload(wRows, wRows.pharmacistRows.map(r =>
  Object.assign({ id: '44444444-4444-4444-8444-444444444444' }, r)));
eq(wBack.pharmacists[0].consent, false, 'withdrawn consent reloads unchecked');
ok(!P.complianceChecklist(wBack).items.find(i => i.key === 'pharmacist_consent').ok,
   'checklist consent red again after withdraw');

// 5) Other pharmacists' consent is independent.
const SECOND = { name: 'Rahul Verma', registrationNumber: 'UP-PC-TEST-99999',
  qualification: 'D.Pharm', photoUrl: '', consent: false, isPrimary: false };
const multi = D.profileToRows(profile([ANITA, SECOND]), SHOP);
eq(multi.pharmacistRows[0].public_consent, true, 'primary consent true in payload');
eq(multi.pharmacistRows[1].public_consent, false, 'second consent false in payload');
eq(multi.pharmacistRows[1].is_primary, false, 'second is_primary false in payload');
const multiBack = reload(multi, multi.pharmacistRows.map((r, i) =>
  Object.assign({ id: '44444444-4444-4444-8444-44444444444' + i }, r)));
eq(multiBack.pharmacists.find(x => x.name === 'Anita Sharma').consent, true,
   'primary consent independent true');
eq(multiBack.pharmacists.find(x => x.name === 'Rahul Verma').consent, false,
   'second consent independent false');
eq(P.publicPharmacists(multiBack).map(x => x.name).join(','), 'Anita Sharma',
   'public list shows only consenting pharmacist');

// 6) Verify-after-write catches a consent mismatch (no blind success).
const mismatch = D.verifyProfileSave(profile([ANITA]),
  profile([Object.assign({}, ANITA, { consent: false })]));
ok(!mismatch.ok, 'verify flags consent mismatch');
ok(mismatch.mismatches.some(m => /consent/.test(m.field)),
   'verify names the consent field');
const match = D.verifyProfileSave(profile([ANITA]), back);
ok(match.ok, 'verify passes when consent persisted: ' +
   JSON.stringify(match.mismatches));

console.log('consent-persist: ' + n + ' assertions passed');
