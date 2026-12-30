const assert = require('assert');
const fs = require('fs');
const D = require('../lib/pharmacy-data.js');
const P = require('../lib/pharmacy-core.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// 1. Compression targets
ok(D.PHOTO_MAX_DIMENSION === 800, 'pharmacist photo max 800px');
ok(D.PHOTO_TARGET_BYTES === 200 * 1024, 'pharmacist photo target <=200KB');
ok(D.RX_MAX_DIMENSION === 1600 && D.RX_TARGET_BYTES === 1024 * 1024, 'rx 1600px/1MB');
const plan = D.photoCompressPlan(4000, 3000, 800);
ok(plan.width === 800 && plan.height === 600, '4000x3000 -> 800x600');
const small = D.photoCompressPlan(600, 400, 800);
ok(small.width === 600 && small.height === 400, 'small photo not enlarged');
ok(typeof D.compressPhoto === 'function', 'shared compressPhoto helper exported');

const dataSrc = fs.readFileSync('lib/pharmacy-data.js', 'utf8');
ok(/PHOTO_QUALITY_STEPS = \[0\.85, 0\.7, 0\.55, 0\.4, 0\.3\]/.test(dataSrc),
   'JPEG quality step-down');
ok(/dims = \[maxDim, Math\.round\(maxDim \* 0\.75\), Math\.round\(maxDim \* 0\.5\)\]/.test(dataSrc),
   'dimension step-down after quality');
ok(/HEIC photos from some phones are not supported/.test(dataSrc),
   'HEIC graceful proper-English error');

// 2. Uploads compress before storage
const pharmUp = dataSrc.slice(dataSrc.indexOf('uploadPharmacistPhoto'),
                              dataSrc.indexOf('uploadPrescriptionImage'));
ok(/compressPhoto\(file/.test(pharmUp), 'pharmacist upload compresses first');
ok(!/upload\(path, file/.test(pharmUp), 'raw file never uploaded');
ok(!/create the .* storage bucket/.test(pharmUp), 'no developer bucket message to user');
const rxUp = dataSrc.slice(dataSrc.indexOf('uploadPrescriptionImage'),
                           dataSrc.indexOf('prescriptionImageSignedUrl'));
ok(/compressPhoto\(file/.test(rxUp), 'rx image compresses first');
ok(!/getPublicUrl/.test(rxUp), 'rx still never public URL');

// 3. Profile save not blocked by photo failure
const page = fs.readFileSync('pharmacy.html', 'utf8');
const saveIdx = page.indexOf('Save profile + licences FIRST');
const uploadIdx = page.indexOf('uploadPharmacistPhoto(SHOP_ID, fileEl.files[0])');
ok(saveIdx > 0 && uploadIdx > saveIdx, 'profile saved before photo upload');
ok(!/if\(!up\.ok\)\{ showErr\('profileMsg'/.test(page),
   'photo failure no longer aborts save');
ok(/Profile saved\.<\/strong> Photo could not be uploaded/.test(page),
   'clear profile-saved photo-failed message');
ok(/Publishing stays blocked until the primary pharmacist photograph/.test(page),
   'publish-block note shown');

// 4. Publish still blocked without primary photo (existing rule intact)
const errs = P.publishGuard({
  storeName: 'Sharma Medical Store', licenceHolder: 'Ramesh Sharma',
  premisesAddress: 'Station Road, Gorakhpur', phone: '9876543210',
  openingHours: '8 AM - 10 PM',
  licences: [{ form: '20', number: 'X1' }, { form: '21', number: 'X2' }],
  pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-1',
                  qualification: 'B.Pharm', photoUrl: '', consent: true, isPrimary: true }]
});
ok(errs.some(e => /photograph is required before publishing/.test(e)),
   'publish blocked without primary photo: ' + errs.join(' | '));

// 5. Migration 119 bucket
const mig = fs.readFileSync('db/migrations/119_pharmacy_photos_bucket.sql', 'utf8');
ok(/'pharmacy-photos', 'pharmacy-photos', true/.test(mig), 'bucket public');
ok(/1048576/.test(mig), 'bucket 1MB limit');
ok(/p_pharmacy_photos_public_read/.test(mig) && /TO anon, authenticated/.test(mig),
   'anon read public bucket only');
ok(/lower\(role\) IN \(''manager''/.test(mig), 'write owner/manager only');
ok(!/pharmacy-prescriptions-private', 'pharmacy-prescriptions-private', true/.test(mig),
   'private rx bucket not made public');

// 6. Other uploads audited
const shopImages = fs.readFileSync('lib/shop-images.js', 'utf8');
ok(/dims = \[1, 0\.75, 0\.5, 0\.35\]/.test(shopImages),
   'shop-gallery/website builder dimension step-down');
ok(/quality > 0\.3/.test(shopImages), 'shop-gallery quality step-down to 0.3');
const posAdmin = fs.readFileSync('pos-admin.html', 'utf8');
ok(/canvas\.width=300;canvas\.height=300/.test(posAdmin),
   'product photo already 300px (no bug)');

console.log('photo-compress: ' + n + ' assertions passed');
