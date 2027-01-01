/* Medicine photo panel + website photo flow (2027-01-01).
   Bug: photo uploaded in Drug Database but public card kept the
   initials tile — snapshotPayload dropped photoUrl, the only
   public read path. Panel was crude big orange blocks. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const D = require(path.join(root, 'lib/pharmacy-data.js'));
const Core = require(path.join(root, 'lib/pharmacy-core.js'));
const Builder = require(path.join(root, 'lib/pharmacy-builder.js'));
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + JSON.stringify(a) + ')'); }

const PHOTO = 'https://example.supabase.co/storage/v1/object/public/pharmacy-photos/shop/med-1.jpg';
const profile = { storeName: 'Sharma Medical Store', subtype: 'pharmacy_retail',
  licenceHolder: 'Ramesh Sharma', premisesAddress: 'Station Road, Gorakhpur',
  ownerName: 'Ramesh Sharma', phone: '9876543210', openingHours: 'Mon-Sun, 8:00 AM - 10:00 PM',
  licences: [{ form: '20', number: 'UP-TEST-20', validUntil: '2028-12-31' }],
  pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-PC-1', qualification: 'B.Pharm',
    photoUrl: 'https://example.com/ph.jpg', consent: true, isPrimary: true }] };
const meds = [
  { id: 'm1', brand: 'Azithromycin', generic: 'Azithromycin', strength: '500mg',
    manufacturer: 'Sun Pharma', pack: '3 tablets', schedule: 'H1', subcategory: 'Antibiotic',
    mrp: 120, photoUrl: PHOTO },
  { id: 'm2', brand: 'Paracetamol', generic: 'Paracetamol', strength: '650mg',
    manufacturer: 'Cipla', pack: '15 tablets', schedule: 'OTC', subcategory: 'Other', mrp: 32 }
];
const batches = [
  { medicineId: 'm1', batchNo: 'AZI2601', expiry: '2027-06', qty: 18 },
  { medicineId: 'm2', batchNo: 'PCM2601', expiry: '2027-12', qty: 43 }
];

/* 1. Core snapshot carries photoUrl */
const snap = Core.publicSnapshot(profile, meds, batches, new Date('2027-01-01'), { onlyInStock: true });
eq(snap.rows[0].photoUrl, PHOTO, 'core snapshot photoUrl');
eq(snap.rows[1].photoUrl, '', 'no-photo row empty photoUrl');

/* 2. Public payload (anon read path) must NOT drop photoUrl — root cause */
const payload = D.snapshotPayload(profile, snap);
eq(payload.snapshot.rows[0].photoUrl, PHOTO, 'payload keeps photoUrl');
eq(payload.snapshot.rows[1].photoUrl, '', 'payload no-photo stays empty');
ok(!('ptr' in payload.snapshot.rows[0]), 'retail payload still hides PTR');

/* 3. Unsafe photo values stripped */
const evil = D.snapshotPayload(profile, { rows: [{ brand: 'X', mrp: 1, inStock: true, photoUrl: 'javascript:alert(1)' }] });
eq(evil.snapshot.rows[0].photoUrl, '', 'non-http photoUrl stripped');

/* 4. Template website card shows photo; no-photo keeps initials tile */
const html = Builder.renderPreviewHtml(profile, payload.snapshot, {});
ok(html.includes(PHOTO), 'template card renders uploaded photo');
ok(html.includes('pp-med-photo-fallback'), 'no-photo initials tile preserved');
ok(html.includes('P6') || html.includes('pp-med-initials'), 'initials tile content present');

/* 5. pharmacy-public card code reads photoUrl from snapshot rows */
const pub = fs.readFileSync(path.join(root, 'pharmacy-public.html'), 'utf8');
ok(/r\.photoUrl/.test(pub), 'pharmacy-public uses row photoUrl');
ok(pub.includes('pp-med-photo-fallback'), 'pharmacy-public initials fallback preserved');

/* 6. Professional panel markup + CSS */
const page = fs.readFileSync(path.join(root, 'pharmacy.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'lib/pharmacy.css'), 'utf8');
ok(page.includes('med-photo-cell') || page.includes('data-med-photo-cell'), 'compact photo cell');
ok(page.includes('med-photo-thumb'), 'rounded thumb class');
ok(page.includes('med-photo-empty'), 'dashed initials placeholder');
ok(page.includes('med-photo-btn'), 'small pill actions');
ok(!page.includes("ph-btn secondary\" style=\"cursor:pointer;display:inline-block;padding:6px 10px"), 'crude big orange Add photo block gone');
ok(page.includes('Shown on website stock card'), 'photo hint text');
ok(page.includes('Optional - initials tile shown'), 'no-photo hint text');
ok(page.includes('med-photo-spin') && page.includes('Uploading...'), 'uploading spinner state');
ok(css.includes('.med-photo-thumb{width:56px;height:56px'), '56px thumb CSS');
ok(css.includes('.med-photo-btn:hover'), 'hover state CSS');
ok(css.includes('@media(max-width:640px)'), 'mobile photo cell CSS');

/* 7. Auto-republish after photo save/remove when stock already public */
ok(page.includes('DATA.publishLiveStock(SHOP_ID); published=true'), 'photo save auto-refreshes published snapshot');
ok((page.match(/publishLiveStock\(SHOP_ID\)/g) || []).length >= 2, 'photo remove also refreshes snapshot');
ok(page.includes('Republish stock (Pharmacy Public Page)'), 'clear republish hint when not yet published');
ok(page.includes('Push Live in Website Builder'), 'clear Push Live hint for website card');

/* 8. Table columns intact (schedule/subcat/stock/batches not eaten) */
['data-med-schedule', 'data-med-subcat', 'Batches (FEFO)', 'Sellable Stock'].forEach(function (k) {
  ok(page.includes(k), 'drug table keeps ' + k);
});

console.log('photo-panel-website: ' + n + ' assertions passed');
