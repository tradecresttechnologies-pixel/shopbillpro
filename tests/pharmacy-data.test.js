'use strict';
const assert = require('assert');
const D = require('../lib/pharmacy-data.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

const SHOP = '11111111-1111-4111-8111-111111111111';
const MED = '22222222-2222-4222-8222-222222222222';
const BATCH = '33333333-3333-4333-8333-333333333333';
const PHARM = '44444444-4444-4444-8444-444444444444';

// mode selection: demo only explicit or no session/shop
eq(D.chooseMode({ demoParam: true, hasSession: true, shopId: SHOP }), 'demo', 'demo param forces demo');
eq(D.chooseMode({ hasSession: true, shopId: SHOP }), 'live', 'session+shop is live');
eq(D.chooseMode({ hasSession: false, shopId: SHOP }), 'demo', 'no session is demo');
eq(D.chooseMode({ hasSession: true, shopId: null }), 'demo', 'no shop is demo');
eq(D.parseParams('?shop=' + SHOP + '&demo=1').shop, SHOP, 'params parse shop');

// profile mapping round trip
const profile = {
  subtype: 'pharmacy_hospital', storeName: 'City Hospital Pharmacy',
  licenceHolder: 'Dr A', premisesAddress: 'MG Road, Gorakhpur', ownerName: 'Dr A',
  phone: '9876543210', whatsapp: '9876543210', email: 'a@b.in', gstin: '09ABCDE1234F1Z5',
  openingHours: '24 hours', mapsUrl: 'https://maps.example/x', homeDelivery: false,
  stocksScheduleX: true, publicPublished: true,
  licences: [{ form: '20', number: 'UP-20-1', validUntil: '2029-03-31' },
             { form: '20F', number: 'UP-20F-1', validUntil: '2029-03-31' }],
  pharmacists: [{ name: 'Anita Verma', registrationNumber: 'UPPC-1', qualification: 'B.Pharm',
                  photoUrl: 'https://cdn.example/a.jpg', consent: true }]
};
const rows = D.profileToRows(profile, SHOP);
eq(rows.profileRow.pharmacy_type, 'hospital', 'subtype maps to DB type');
eq(rows.profileRow.settings.licence_holder, 'Dr A', 'holder stored in settings');
eq(rows.profileRow.settings.pharmacist_photo_url, 'https://cdn.example/a.jpg', 'photo in settings');
eq(rows.licenceRows[1].licence_type, 'form_20f', 'licence form maps');
eq(rows.pharmacistRows[0].qualification, 'b_pharm', 'qualification maps');
const back = D.rowsToProfile(
  Object.assign({ id: 'p1' }, rows.profileRow),
  rows.licenceRows.map((l, i) => Object.assign({ id: 'l' + i }, l)),
  rows.pharmacistRows.map(r => Object.assign({ id: PHARM }, r)), {});
eq(back.storeName, profile.storeName, 'profile round trip name');
eq(back.subtype, 'pharmacy_hospital', 'profile round trip subtype');
eq(back.licences[0].form, '20', 'licence round trip form');
eq(back.pharmacists[0].qualification, 'B.Pharm', 'qualification round trip');
eq(back.pharmacists[0].photoUrl, 'https://cdn.example/a.jpg', 'photo round trip');
eq(back.openingHours, '24 hours', 'hours round trip');
const blank = D.rowsToProfile(null, [], [], { name: 'New Store', phone: '9000000000' });
eq(blank.storeName, 'New Store', 'blank profile uses shop name, not demo seed');
eq(blank.licences.length, 0, 'blank profile has no invented licences');

// medicine / batch mapping, PTC capped at MRP, PTR from batch cost
const medRow = D.medicineToRow({ brand: 'Para 650', generic: 'Paracetamol', schedule: 'OTC',
  mrp: 32, ptr: 22, ptc: 40, gstRate: 5, reorderLevel: 50 }, SHOP);
eq(medRow.selling_price, 32, 'selling price capped at MRP for DB check');
ok(!('prescription_required' in medRow), 'generated column never inserted');
const batch = D.rowToBatch({ id: BATCH, medicine_id: MED, batch_number: 'B1',
  expiry_date: '2027-06-01', quantity_on_hand: '320', purchase_price: '22' });
eq(batch.qty, 320, 'batch qty numeric');
const med = D.rowToMedicine(Object.assign({ id: MED }, medRow), [batch]);
eq(med.ptr, 22, 'PTR recovered from batch purchase price');
eq(med.ptc, 32, 'PTC from selling price');

// purchase rows reconstruction
const purchases = D.rowsToPurchases(
  [{ id: 'pur1', purchase_date: '2026-12-29', supplier_name: 'MedSupply',
     supplier_licence_number: 'UP-W-1', invoice_number: 'INV1' }],
  [{ purchase_id: 'pur1', medicine_id: MED, batch_number: 'B1',
     expiry_date: '2027-06-01', quantity: 100, unit_cost: 22 }]);
eq(purchases[0].supplierLicence, 'UP-W-1', 'purchase supplier licence mapped');
eq(purchases[0].qty, 100, 'purchase qty mapped');

// sale -> register rows: H1 type, allocation split, pharmacist link
const sale = { billNo: 'PH-1001', items: [{
  medicineId: MED, brand: 'Alprazolam 0.5', schedule: 'H1', qty: 3, price: 60,
  allocations: [{ batchId: BATCH, batchNo: 'ALP77', expiry: '2027-02-01', qty: 3 }],
  prescription: { prescriberName: 'Dr B', patientName: 'Patient C', pharmacistName: 'Anita Verma' }
}]};
const regRows = D.saleToRegisterRows(sale, { shopId: SHOP, pharmacistId: PHARM });
eq(regRows[0].register_type, 'H1', 'H1 register type');
eq(regRows[0].total_amount, 180, 'register total');
eq(regRows[0].pharmacist_id, PHARM, 'pharmacist linked for DB H1 check');
eq(D.registerTypeFor('X'), 'X', 'X register type');
eq(D.registerTypeFor('H'), 'prescription', 'H register type');
eq(D.registerTypeFor('OTC'), 'general', 'OTC register type');
// non-uuid demo ids never sent as FK
const demoRows = D.saleToRegisterRows({ billNo: 'PH-1', items: [{
  medicineId: 'm1', brand: 'X', schedule: 'OTC', qty: 1, price: 10,
  allocations: [{ batchId: 'b1', batchNo: 'B', expiry: '2027-01-01', qty: 1 }], prescription: {}
}]}, { shopId: SHOP, pharmacistId: null });
eq(demoRows[0].medicine_id, null, 'demo medicine id not sent as FK');

// register rows -> sales reconstruction + bill sequence
const sales = D.registerRowsToSales(regRows.map(r => Object.assign(
  { dispensed_at: '2026-12-29T10:00:00Z' }, r)));
eq(sales[0].billNo, 'PH-1001', 'sale reconstructed bill');
eq(sales[0].items[0].prescription.patientName, 'Patient C', 'sale rx reconstructed');
eq(sales[0].total, 180, 'sale total reconstructed');
eq(D.nextBillSeq(sales), 1002, 'next bill seq after PH-1001');
eq(D.nextBillSeq([]), 1001, 'first bill seq');

// publish payload: retail strips PTR/PTC, no patient data, consent gates photo
const snapRetail = { publishedAt: '2026-12-29T00:00:00Z', hospital: false,
  rows: [{ brand: 'Para', generic: 'Paracetamol', schedule: 'OTC', mrp: 32, ptr: 22, ptc: 30, inStock: true }] };
const payload = D.snapshotPayload(profile, snapRetail);
ok(!('ptr' in payload.snapshot.rows[0]), 'retail payload has no PTR');
ok(!JSON.stringify(payload).includes('Patient'), 'payload has no patient data');
const noConsent = JSON.parse(JSON.stringify(profile));
noConsent.pharmacists[0].consent = false;
eq(D.snapshotPayload(noConsent, snapRetail).profile.pharmacists[0].photoUrl, '',
   'photo hidden without consent');
const snapHosp = { publishedAt: '2026-12-29T00:00:00Z', hospital: true,
  rows: [{ brand: 'Para', schedule: 'OTC', mrp: 32, ptr: 22, ptc: 30, inStock: true }] };
eq(D.snapshotPayload(profile, snapHosp).snapshot.rows[0].ptr, 22, 'hospital payload shows PTR');
eq(D.payloadToState(payload).profile.storeName, profile.storeName, 'payload to state');
eq(D.payloadToState({}), null, 'empty payload is not published state');
eq(D.publishVersion([{ snapshot_version: 3 }, { snapshot_version: 7 }]), 8, 'publish version increments');
eq(D.publishVersion([]), 1, 'first publish version');

console.log('pharmacy-data: ' + n + ' assertions passed');

// async flows against a mocked Supabase client (no network)
(async () => {
  const tables = {
    pharmacy_profiles: [], pharmacy_licences: [], pharmacy_pharmacists: [],
    pharmacy_medicines: [], pharmacy_batches: [], pharmacy_purchases: [],
    pharmacy_purchase_items: [], pharmacy_prescriptions: [],
    pharmacy_sales_register: [], pharmacy_public_snapshots: [], pharmacy_publish_log: [], pharmacy_inspections: [],
    shops: [{ id: SHOP, name: 'Old Core Name' }]
  };
  let seq = 0;
  function builder(table) {
    const b = { table, filters: [], op: 'select', payload: null };
    const rows = () => tables[table].filter(r =>
      b.filters.every(([k, v]) => String(r[k]) === String(v)));
    b.select = () => b; b.order = () => b;
    b.eq = (k, v) => { b.filters.push([k, v]); return b; };
    b.limit = () => b;
    b.insert = p => { b.op = 'insert'; b.payload = p; return b; };
    b.update = p => { b.op = 'update'; b.payload = p; return b; };
    b.delete = () => { b.op = 'delete'; return b; };
    b.upsert = p => { b.op = 'upsert'; b.payload = p; return b; };
    b.maybeSingle = async () => ({ data: rows()[0] || null, error: null });
    b.single = async () => {
      const r = await new Promise(res => b.then(res));
      return { data: (r.data || [])[0] || null, error: r.error };
    };
    b.then = (resolve, reject) => {
      let data;
      if (b.op === 'insert') {
        const items = Array.isArray(b.payload) ? b.payload : [b.payload];
        data = items.map(p => { const row = Object.assign({ id: '00000000-0000-4000-8000-' + String(++seq).padStart(12,'0') }, p);
          tables[table].push(row); return row; });
      } else if (b.op === 'upsert') {
        const ex = tables[table].find(r => r.shop_id === b.payload.shop_id);
        if (ex) Object.assign(ex, b.payload); else tables[table].push(Object.assign({ id: '00000000-0000-4000-8000-' + String(++seq).padStart(12,'0') }, b.payload));
        data = [b.payload];
      } else if (b.op === 'update') {
        data = rows(); data.forEach(r => Object.assign(r, b.payload));
      } else if (b.op === 'delete') {
        tables[table] = tables[table].filter(r => !rows().includes(r)); data = [];
      } else data = rows();
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    };
    return b;
  }
  const sb = {
    from: builder,
    auth: { getSession: async () => ({ data: { session: { user: { id: PHARM } } } }) },
    storage: { from: () => ({
      upload: async () => ({ error: { message: 'Bucket not found' } }),
      getPublicUrl: p => ({ data: { publicUrl: 'https://cdn.example/' + p } })
    }) }
  };
  const api = D.create(sb);
  const storage = { getItem: k => k === 'sbp_shop_id' ? SHOP : JSON.stringify({ id: SHOP, name: 'City Hospital Pharmacy' }) };
  const ctx = await api.detectContext('', storage);
  eq(ctx.mode, 'live', 'mock context live');
  await api.saveProfile(SHOP, profile);
  eq(tables.shops[0].name, profile.storeName, 'pharmacy save syncs core shop name');
  eq(tables.shops[0].owner_name, profile.ownerName, 'pharmacy save syncs core owner');
  const medRes = await api.addMedicineWithBatch(SHOP,
    { brand: 'Alprazolam 0.5', generic: 'Alprazolam', schedule: 'H1', mrp: 64, ptr: 41, ptc: 60, gstRate: 5 },
    { batchNo: 'ALP77', expiry: '2027-02-01', qty: 10, cost: 41 });
  ok(medRes.medicineId, 'mock medicine inserted');
  let state = await api.loadAll(SHOP, { name: 'City Hospital Pharmacy' });
  eq(state.profile.storeName, 'City Hospital Pharmacy', 'mock load profile');
  eq(state.medicines.length, 1, 'mock load medicines');
  eq(state.batches[0].qty, 10, 'mock load batch qty');
  const pharmId = state.profile.pharmacists[0].id;
  ok(pharmId, 'mock pharmacist id loaded');
  await api.recordSale(SHOP, { billNo: 'PH-1001', items: [{
    medicineId: state.medicines[0].id, brand: 'Alprazolam 0.5', schedule: 'H1', qty: 3, price: 60,
    allocations: [{ batchId: state.batches[0].id, batchNo: 'ALP77', expiry: '2027-02-01', qty: 3 }],
    prescription: { prescriberName: 'Dr B', patientName: 'Patient C', pharmacistName: 'Anita Verma' }
  }]}, { pharmacistId: pharmId });
  state = await api.loadAll(SHOP, {});
  eq(state.batches[0].qty, 7, 'mock sale deducts FEFO batch');
  eq(state.sales.length, 1, 'mock sale in register');
  eq(tables.pharmacy_prescriptions.length, 1, 'mock prescription saved');
  const pub = await api.publish(SHOP, state.profile,
    { publishedAt: '2026-12-29T00:00:00Z', hospital: true,
      rows: [{ brand: 'Alprazolam 0.5', schedule: 'H1', mrp: 64, ptr: 41, ptc: 60, inStock: true }] }, PHARM);
  ok(pub.ok, 'mock publish ok');
  const pubState = await api.loadPublic({ shop: SHOP });
  ok(pubState.ok && pubState.state.profile.storeName, 'mock public loads published snapshot');
  const photo = await api.uploadPharmacistPhoto(SHOP, { name: 'a.jpg', type: 'image/jpeg' });
  eq(photo.ok, false, 'missing bucket falls back');
  eq(photo.fallback, 'url', 'photo fallback is URL');
  console.log('pharmacy-data async: ' + n + ' total assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
