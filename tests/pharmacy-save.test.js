'use strict';
/* Verified profile save (verify-after-write) + medicine qty return.
   Mocked Supabase only — no network, no secrets. */
const assert = require('assert');
const D = require('../lib/pharmacy-data.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

const SHOP = '11111111-1111-4111-8111-111111111111';
const profile = {
  subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store',
  licenceHolder: 'Rajesh Sharma', premisesAddress: 'Station Road, Gorakhpur',
  ownerName: 'Rajesh Sharma', phone: '9876543210', whatsapp: '9876543210',
  email: 'shop@example.in', gstin: '09ABCDE1234F1Z5',
  openingHours: '8 AM - 10 PM', mapsUrl: '', homeDelivery: true,
  stocksScheduleX: false, publicPublished: false,
  licences: [{ form: '20', number: 'UP-20-1', validUntil: '2029-03-31' },
             { form: '21', number: 'UP-21-1', validUntil: '2029-03-31' }],
  pharmacists: [{ name: 'Anita Verma', registrationNumber: 'UPPC-1',
                  qualification: 'B.Pharm', photoUrl: '', consent: true }]
};

/* ---------- pure verifyProfileSave ---------- */
eq(D.verifyProfileSave(profile, JSON.parse(JSON.stringify(profile))).ok, true,
   'identical profile verifies');
// licence order and qualification spelling are not mismatches
const reordered = JSON.parse(JSON.stringify(profile));
reordered.licences.reverse();
reordered.pharmacists[0].qualification = 'BPharm';
eq(D.verifyProfileSave(profile, reordered).ok, true,
   'licence order / qualification spelling tolerated');
const wrong = JSON.parse(JSON.stringify(profile));
wrong.storeName = 'Other Store';
wrong.licences[0].number = 'UP-20-OTHER';
wrong.pharmacists[0].registrationNumber = 'UPPC-OTHER';
const check = D.verifyProfileSave(profile, wrong);
eq(check.ok, false, 'changed fields fail verification');
const fields = check.mismatches.map(m => m.field);
ok(fields.includes('storeName'), 'storeName mismatch reported');
ok(fields.includes('licences'), 'licence mismatch reported');
ok(fields.includes('pharmacist.registrationNumber'), 'pharmacist mismatch reported');
// publish state is owned by the publish flow, not the profile form
const published = JSON.parse(JSON.stringify(profile));
published.publicPublished = true;
eq(D.verifyProfileSave(profile, published).ok, true, 'publicPublished not compared');

/* ---------- mocked Supabase ---------- */
// transform(table, row) may rewrite a row as stored, simulating a DB
// trigger / concurrent writer / partial write the verify step must catch.
function mockSb(transform) {
  const tables = {
    pharmacy_profiles: [], pharmacy_licences: [], pharmacy_pharmacists: [],
    pharmacy_medicines: [], pharmacy_batches: [], shops: [{ id: SHOP, name: 'Old Core Name' }]
  };
  let seq = 0;
  const newId = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0');
  function builder(table) {
    const b = { filters: [], op: 'select', payload: null };
    const rows = () => tables[table].filter(r =>
      b.filters.every(([k, v]) => String(r[k]) === String(v)));
    const stored = p => {
      const row = Object.assign({ id: newId() }, JSON.parse(JSON.stringify(p)));
      return transform ? transform(table, row) : row;
    };
    b.select = () => b;
    b.eq = (k, v) => { b.filters.push([k, v]); return b; };
    b.insert = p => { b.op = 'insert'; b.payload = p; return b; };
    b.update = p => { b.op = 'update'; b.payload = p; return b; };
    b.delete = () => { b.op = 'delete'; return b; };
    b.upsert = p => { b.op = 'upsert'; b.payload = p; return b; };
    b.maybeSingle = async () => ({ data: rows()[0] || null, error: null });
    b.single = async () => {
      const r = await new Promise(res => b.then(res));
      return { data: (r.data || [])[0] || null, error: r.error };
    };
    b.then = resolve => {
      let data;
      if (b.op === 'insert') {
        const items = Array.isArray(b.payload) ? b.payload : [b.payload];
        data = items.map(p => { const row = stored(p); tables[table].push(row); return row; });
      } else if (b.op === 'upsert') {
        const ex = tables[table].find(r => r.shop_id === b.payload.shop_id);
        const row = stored(b.payload);
        if (ex) Object.assign(ex, row); else tables[table].push(row);
        data = [row];
      } else if (b.op === 'update') {
        data = rows();
        data.forEach(r => Object.assign(r, transform
          ? transform(table, Object.assign({}, r, b.payload)) : b.payload));
      } else if (b.op === 'delete') {
        tables[table] = tables[table].filter(r => !rows().includes(r));
        data = [];
      } else data = rows();
      resolve({ data, error: null });
    };
    return b;
  }
  return { sb: { from: builder }, tables };
}

(async () => {
  // happy path: save verifies against the re-read DB rows
  const good = mockSb(null);
  const api = D.create(good.sb);
  const saved = await api.saveProfile(SHOP, profile);
  eq(saved.ok, true, 'saveProfile ok');
  eq(saved.verified, true, 'saveProfile verified');
  eq(saved.profile.storeName, profile.storeName, 'verified profile returned');
  eq(saved.profile.licences.length, 2, 'verified licences returned');
  // second save (pharmacist update path) also verifies
  const saved2 = await api.saveProfile(SHOP, profile);
  eq(saved2.verified, true, 're-save verifies via pharmacist update');

  // mismatch: licence number stored differently -> throw, not blind success
  const badLic = mockSb((table, row) => {
    if (table === 'pharmacy_licences' && row.licence_type === 'form_20') {
      row.licence_number = 'UP-20-CHANGED';
    }
    return row;
  });
  let err = null;
  try { await D.create(badLic.sb).saveProfile(SHOP, profile); } catch (e) { err = e; }
  ok(err, 'licence mismatch throws');
  eq(err.code, 'PROFILE_VERIFY_MISMATCH', 'mismatch error code');
  ok(err.mismatches.some(m => m.field === 'licences'), 'mismatch names licences');
  ok(/could not be verified/.test(err.message), 'mismatch message is explicit');

  // mismatch: pharmacist registration stored differently
  const badPh = mockSb((table, row) => {
    if (table === 'pharmacy_pharmacists') row.registration_number = 'UPPC-CHANGED';
    return row;
  });
  err = null;
  try { await D.create(badPh.sb).saveProfile(SHOP, profile); } catch (e) { err = e; }
  ok(err && err.code === 'PROFILE_VERIFY_MISMATCH', 'pharmacist mismatch throws');
  ok(err.mismatches.some(m => m.field === 'pharmacist.registrationNumber'),
     'mismatch names pharmacist registration');

  // mismatch: profile row itself stored differently (e.g. phone)
  const badProfile = mockSb((table, row) => {
    if (table === 'pharmacy_profiles') row.phone = '9000000000';
    return row;
  });
  err = null;
  try { await D.create(badProfile.sb).saveProfile(SHOP, profile); } catch (e) { err = e; }
  ok(err && err.mismatches.some(m => m.field === 'phone'), 'profile field mismatch throws');

  /* ---------- medicine add: DB batch row + saved qty returned ---------- */
  const added = await api.addMedicineWithBatch(SHOP,
    { brand: 'Paracetamol 650', generic: 'Paracetamol', schedule: 'OTC',
      mrp: 32, ptr: 22, ptc: 30, gstRate: 5 },
    { batchNo: 'PCM1', expiry: '2027-06-01', qty: 25, cost: 22 });
  eq(added.ok, true, 'medicine added');
  ok(added.medicineId, 'medicine id returned');
  eq(added.requestedQty, 25, 'requested qty returned');
  eq(added.savedQty, 25, 'DB saved qty returned');
  eq(added.batch.batchNo, 'PCM1', 'inserted batch row returned');
  eq(added.batch.qty, 25, 'batch row qty matches saved qty');
  eq(good.tables.pharmacy_batches[0].quantity_on_hand, 25, 'qty stored in DB');

  // no batch: saved qty is honestly 0, batch null
  const noBatch = await api.addMedicineWithBatch(SHOP,
    { brand: 'ORS', schedule: 'OTC', mrp: 22, gstRate: 5 }, null);
  eq(noBatch.savedQty, 0, 'no-batch saved qty 0');
  eq(noBatch.batch, null, 'no-batch batch null');
  eq(noBatch.requestedQty, 0, 'no-batch requested qty 0');

  // DB stores a different qty than entered: return the DB value so the
  // UI can warn with savedQty !== requestedQty instead of echoing input
  const adjusted = mockSb((table, row) => {
    if (table === 'pharmacy_batches') row.quantity_on_hand = 20;
    return row;
  });
  const adj = await D.create(adjusted.sb).addMedicineWithBatch(SHOP,
    { brand: 'Cetirizine 10', schedule: 'OTC', mrp: 42, ptr: 28, ptc: 40, gstRate: 5 },
    { batchNo: 'CET1', expiry: '2027-01-01', qty: 25, cost: 28 });
  eq(adj.requestedQty, 25, 'adjusted: requested qty kept');
  eq(adj.savedQty, 20, 'adjusted: DB saved qty reported, not input qty');

  console.log('pharmacy-save: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
