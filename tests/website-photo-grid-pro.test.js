/* Website medicine photo grid / frame pro (2027-01-01).
   Vinay: "website ka bhi photo grid/frame professional banna hoga" —
   stock cards were a large empty gradient with initials; photo and
   tile must share one premium uniform frame. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const Builder = require(path.join(root, 'lib/pharmacy-builder.js'));
const Gen = require(path.join(root, 'lib/builder-generate.js'));
const Tpl = require(path.join(root, 'lib/template-library.js'));
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }

const css = fs.readFileSync(path.join(root, 'lib/pharmacy-public.css'), 'utf8');
const pub = fs.readFileSync(path.join(root, 'pharmacy-public.html'), 'utf8');

/* 1. Uniform premium frame CSS */
ok(css.includes('Medicine photo grid / frame pro'), 'pro frame section present');
ok(/\.pp-med-photo\{[^}]*aspect-ratio:4\/3/.test(css), 'consistent 4:3 frame aspect');
ok(/\.pp-med-photo\{[^}]*border-radius:16px/.test(css), 'rounded inset frame');
ok(css.includes('.pp-med-photo img{position:absolute;inset:0;padding:14px;object-fit:contain'),
  'pack photo contain, never cropped');
ok(!/\.pp-med-photo img\{[^}]*object-fit:cover/.test(css.split('frame pro')[1] || ''),
  'no cover crop in pro frame');
ok(css.includes('drop-shadow(0 12px 18px'), 'photo soft shadow on backdrop');
ok(css.includes('.pp-med-card:hover .pp-med-photo img{transform:scale(1.06)}'), 'hover zoom desktop');
ok(css.includes('.pp-frame-badge.sched{top:10px;left:10px'), 'schedule badge overlay top-left');
ok(css.includes('.pp-frame-badge.stock{top:10px;right:10px'), 'stock pill overlay top-right');
ok(css.includes('.pp-frame-badge.stock.out'), 'out-of-stock pill variant');
ok(css.includes('.pp-frame-cat{position:absolute'), 'subcategory pill overlay');
ok(css.includes('.pp-med-photo-fallback .pp-med-mono{'), 'glass monogram medallion tile');
ok(/\.pp-med-mono\{[^}]*width:84px;height:84px;border-radius:50%/.test(css) ||
   css.includes('width:84px;height:84px;border-radius:50%'), 'monogram circle size');
ok(css.includes('.pp-dark .pp-med-photo-fallback .pp-med-mono'), 'dark theme monogram');
ok(css.includes('.pp-med-card{height:100%'), 'equal-height cards');
ok(css.includes('-webkit-line-clamp:2'), 'title/gen clamp for alignment');
ok(css.includes('.pp-med-body .meta{margin-top:auto'), 'MRP footer pinned to bottom');
ok(css.includes('@media(max-width:640px)') &&
   css.includes('.pp-med-grid{grid-template-columns:repeat(2,1fr)'), 'mobile 2-column compact');
ok(css.includes('.pp-med-photo{aspect-ratio:1/1'), 'mobile square frame');

/* 2. Template website card markup: photo + tile share frame/badges */
const profile = { storeName: 'Sharma Medical Store', subtype: 'pharmacy_retail',
  licenceHolder: 'Ramesh Sharma', premisesAddress: 'Station Road, Gorakhpur',
  ownerName: 'Ramesh Sharma', phone: '9876543210',
  openingHours: 'Mon-Sun, 8:00 AM - 10:00 PM',
  licences: [{ form: '20', number: 'UP-TEST-20', validUntil: '2028-12-31' }],
  pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-PC-1', qualification: 'B.Pharm',
    photoUrl: 'https://example.com/ph.jpg', consent: true, isPrimary: true }] };
const snap = { publishedAt: '2027-01-01', rows: [
  { brand: 'Azithromycin', generic: 'Azithromycin', strength: '500mg', manufacturer: 'Sun Pharma',
    pack: '3 tablets', schedule: 'H1', subcategory: 'Antibiotic', mrp: 120, inStock: true,
    photoUrl: 'https://example.com/med.jpg' },
  { brand: 'Paracetamol', generic: 'Paracetamol', strength: '650mg', manufacturer: 'Cipla',
    pack: '15 tablets', schedule: 'OTC', subcategory: 'Other', mrp: 32, inStock: false, photoUrl: '' }
] };
const html = Builder.renderPreviewHtml(profile, snap, {});
ok(html.includes('https://example.com/med.jpg'), 'photo card renders photo');
ok(html.includes('pp-frame-badge sched">Schedule H1'), 'H1 schedule overlay badge');
ok(html.includes('pp-frame-badge sched otc">OTC'), 'OTC overlay badge');
ok(html.includes('pp-frame-badge stock" data-i18n="inStock"'), 'In Stock overlay pill (Hindi-ready)');
ok(html.includes('pp-frame-badge stock out" data-i18n="outStock"'), 'Out of Stock overlay pill (Hindi-ready)');
ok(html.includes('pp-frame-cat">Antibiotic'), 'subcategory pill on photo frame');
ok(html.includes('pp-med-mono'), 'monogram tile markup');
ok(html.includes('pp-med-photo-fallback'), 'initials tile preserved');
ok((html.match(/pp-med-photo/g) || []).length >= 2, 'photo and tile same frame class');
ok(html.includes('data-i18n="rxRequired"'), 'prescription label preserved');
ok(!html.includes('pp-tag t-in'), 'duplicate In Stock pill removed from body');

/* 3. All 8 templates + themes keep the frame */
const ids = ['modern-tech-glass', 'classic-trust', 'minimal-clean', 'bold-hero',
  'compact-catalog', 'premium-dark', 'friendly-neighbourhood', 'luxury-serif'];
ids.forEach(function (id) {
  const h = Builder.renderPreviewHtml(Object.assign({}, profile, { template: id }), snap, {});
  ok(h.includes('pp-frame-badge sched'), id + ' keeps frame badges');
  ok(typeof Tpl.pharmacyCss(id) === 'string', id + ' pharmacy css ok');
  ok(typeof Tpl.genericCss(id) === 'string', id + ' generic css ok');
});
ok(Tpl.pharmacyCss('classic-trust').includes('.pp-med-photo{border-radius:7px}'), 'classic frame radius');
ok(Tpl.pharmacyCss('friendly-neighbourhood').includes('.pp-med-photo{border-radius:24px}'), 'friendly frame radius');
ok(Tpl.genericCss('compact-catalog').includes('.pmedia{aspect-ratio:1/1}'), 'compact generic frame aspect, no fixed height crop');

/* 4. pharmacy-public page same frame markup + Hindi stock label */
ok(pub.includes('pp-frame-badge sched'), 'public page schedule overlay');
ok(pub.includes("t(r.inStock?'inStock':'outStock')"), 'public page Hindi stock pill');
ok(pub.includes('pp-med-mono'), 'public page monogram tile');
ok(pub.includes('pp-frame-cat'), 'public page subcategory pill');

/* 5. Generic shop product grid same pro frame */
const gen = Gen.buildTemplateHtml ? Gen.buildTemplateHtml({
    shopName: 'Test Shop', headline: 'Test Shop', description: 'd', phone: '9876543210',
    products: [
      { name: 'Widget Pro', category: 'Tools', price: 499, photoUrl: 'https://example.com/w.jpg' },
      { name: 'Gadget Mini', category: 'Tools', price: 299 }
    ] }) : '';
if (gen) {
  ok(gen.includes('aspect-ratio:4/3'), 'generic frame aspect');
  ok(gen.includes('object-fit:contain'), 'generic photo contain');
  ok(gen.includes('pmono'), 'generic monogram tile');
  ok(gen.includes('grid-template-columns:repeat(2,1fr)'), 'generic mobile 2-col');
} else {
  const src = fs.readFileSync(path.join(root, 'lib/builder-generate.js'), 'utf8');
  ok(src.includes('aspect-ratio:4/3') && src.includes('object-fit:contain'), 'generic frame css in source');
  ok(src.includes('pmono'), 'generic monogram in source');
}

console.log('website-photo-grid-pro: ' + n + ' assertions passed');
