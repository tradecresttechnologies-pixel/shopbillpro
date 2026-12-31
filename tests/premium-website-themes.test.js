'use strict';
/* Premium modern-tech website themes + optional product/medicine photos.
   Vinay 2026-12-31: premium website, product photos, modern theme,
   photo optional. Run: node tests/premium-website-themes.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const B = require('../lib/pharmacy-builder.js');
const G = require('../lib/builder-generate.js');
const Core = require('../lib/pharmacy-core.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const profile = {
  subtype: 'pharmacy', storeName: 'Sharma Medical Store', licenceHolder: 'Ramesh Sharma',
  premisesAddress: 'Shop No. 12, Station Road, Gorakhpur 273001', ownerName: 'Ramesh Sharma',
  phone: '9876543210', whatsapp: '9876543210', openingHours: 'Mon–Sun, 8:00 AM – 10:00 PM',
  homeDelivery: true,
  licence20: 'UP-GKP-20-TEST-2026-001', licence20Valid: '2028-12-31',
  licence21: 'UP-GKP-21-TEST-2026-002', licence21Valid: '2028-12-31',
  pharmacistName: 'Anita Sharma', pharmacistReg: 'UP-PC-TEST-54321',
  pharmacistQual: 'B.Pharm', pharmacistPhoto: 'https://x/y.jpg', pharmacistConsent: true
};
const snap = { publishedAt: '2026-12-31T01:55:00.000Z', rows: [
  { brand: 'Paracetamol 650mg', generic: 'Paracetamol', manufacturer: 'Cipla', pack: '15 tablets',
    mrp: 32, schedule: 'OTC', qty: 43, subcategory: 'Fever & Pain',
    photoUrl: 'https://cdn.example.com/para.jpg' },
  { brand: 'Azithromycin 500mg', generic: 'Azithromycin', manufacturer: 'Sun Pharma', pack: '5 tablets',
    mrp: 120, schedule: 'H1', qty: 17, subcategory: 'Antibiotic' }
]};

// ── 4 premium themes + legacy aliases ────────────────────────────────
const EXPECTED = ['teal-medical', 'midnight-tech', 'emerald-fresh', 'royal-indigo'];
eq(Object.keys(B.THEMES).length, 4, 'exactly 4 premium themes');
EXPECTED.forEach(t => {
  const th = B.THEMES[t];
  ok(th, 'theme exists ' + t);
  ok(th.label && th.tagline && th.accent && th.glow && th.bg && th.card && th.hero, t + ' complete vars');
});
eq(B.canonicalTheme('teal'), 'teal-medical', 'legacy teal maps');
eq(B.canonicalTheme('navy'), 'midnight-tech', 'legacy navy maps');
eq(B.canonicalTheme('green'), 'emerald-fresh', 'legacy green maps');
eq(B.canonicalTheme('blue'), 'midnight-tech', 'legacy blue maps');
eq(B.canonicalTheme('bogus'), 'teal-medical', 'unknown falls back');
eq(B.normalizeProfile({ ...profile, theme: 'green' }).theme, 'emerald-fresh', 'saved legacy theme preserved via alias');
ok(B.THEMES['midnight-tech'].dark === true, 'midnight is dark theme');

// ── Every theme renders premium + compliant + Hindi ──────────────────
EXPECTED.forEach(t => {
  const html = B.renderPreviewHtml({ ...profile, theme: t }, snap,
    { inlineCss: read('lib/pharmacy-public.css'), gallery: ['https://x/shop1.jpg', 'https://x/shop2.jpg'] });
  ok(html.includes('pp-theme-' + t), t + ' body class');
  ok(html.includes('--accent:' + B.THEMES[t].accent), t + ' accent var');
  ok(html.includes('UP-GKP-20-TEST-2026-001'), t + ' licence preserved');
  ok(html.includes('Anita Sharma') && html.includes('UP-PC-TEST-54321'), t + ' pharmacist preserved');
  ok(html.includes('data-lang="hi"') && html.includes('हिंदी'), t + ' Hindi toggle');
  ok(html.includes('id="ppOpenStatus"') && html.includes('Asia/Kolkata'), t + ' IST open status');
  ok(!B.guardrailIssues(html, { ...profile, theme: t }, snap).some(i => i.code.indexOf('banned_') === 0), t + ' no banned sale claim');
  eq(B.leakedI18nKeys(html).length, 0, t + ' no placeholder keys');
  eq(B.validateGeneratedHtml(html, { ...profile, theme: t }, snap).length, 0, t + ' guardrail clean');
  ok(html.includes('pp-med-grid'), t + ' stock card grid');
  ok(html.includes('pp-gallery'), t + ' gallery carousel when photos present');
  ok(html.includes('loading="lazy"'), t + ' lazy images');
  ok(html.includes('IntersectionObserver'), t + ' scroll reveal');
});
ok(B.renderPreviewHtml({ ...profile, theme: 'midnight-tech' }, snap, {}).includes('pp-dark'), 'midnight dark class');

// ── Photo optional: photo card vs initials tile ──────────────────────
const html = B.renderPreviewHtml(profile, snap, {});
ok(html.includes('<img src="https://cdn.example.com/para.jpg"'), 'owner medicine photo shown');
ok(html.includes('pp-med-photo-fallback'), 'no-photo medicine gets initials tile');
ok(html.includes('>A5<') || html.includes('pp-med-initials'), 'initials rendered');
ok(html.includes('Antibiotic'), 'subcategory label on tile');
ok(!html.includes('unsplash') && !html.includes('placehold.co'), 'no fake/stock medicine photo');
eq(B.medicineInitials('Paracetamol 650mg'), 'P6', 'initials from brand');
ok(B.medicinePhotoHtml({ brand: 'ORS Powder', subcategory: 'ORS & Electrolytes' }).includes('pp-med-photo-fallback'), 'tile helper');
ok(B.medicinePhotoHtml({ brand: 'X', photoUrl: 'javascript:alert(1)' }).includes('fallback'), 'non-https photo rejected to tile');

// Gallery optional: absent = no carousel, page still complete
const noGal = B.renderPreviewHtml(profile, snap, {});
ok(!noGal.includes('pp-gallery-item'), 'no gallery photos = no carousel');
ok(noGal.includes('pp-hero'), 'gradient hero still renders without gallery');

// Snapshot carries photo through core + builder normalisation
const coreSnap = Core.publicSnapshot(B.normalizeProfile(profile),
  [{ id: 'm1', brand: 'Paracetamol', mrp: 32, schedule: 'OTC', photoUrl: 'https://x/p.jpg' },
   { id: 'm2', brand: 'ORS', mrp: 25, schedule: 'OTC' }],
  [{ medicineId: 'm1', qty: 5, expiry: '2027-12-31' }, { medicineId: 'm2', qty: 5, expiry: '2027-12-31' }],
  new Date('2026-12-31T00:00:00Z'), { onlyInStock: true });
eq(coreSnap.rows[0].brand, 'ORS', 'snapshot sorted');
eq(coreSnap.rows.find(r => r.brand === 'Paracetamol').photoUrl, 'https://x/p.jpg', 'core snapshot photo');
eq(coreSnap.rows.find(r => r.brand === 'ORS').photoUrl, '', 'no photo = empty, tile on site');
eq(B.normalizeSnapshot(profile, snap.rows).rows.find(r => r.brand.startsWith('Paracetamol')).photoUrl, 'https://cdn.example.com/para.jpg', 'builder snapshot photo');

// ── AI prompt carries theme + optional photo rules ───────────────────
const spec = B.buildAiPromptSpec({ ...profile, theme: 'royal-indigo' }, B.normalizeSnapshot(profile, snap.rows));
ok(spec.includes('Royal Indigo'), 'prompt names chosen theme');
ok(/photo.*OPTIONAL|OPTIONAL.*photo/i.test(spec) || spec.includes('Gallery photos are OPTIONAL'), 'prompt photo optional');
ok(spec.includes('never a fake/stock medicine photo'), 'prompt no fake photo');
ok(spec.includes('initials tile'), 'prompt initials tile fallback');

// ── Generic shop template: product cards photo optional ──────────────
const gen = G.buildTemplateHtml({
  shopName: 'Test Store', headline: 'Test Store', phone: '9876543210',
  products: [
    { name: 'Soap Bar', price: 99, category: 'Personal Care' },
    { name: 'Hair Oil', price: 149, photoUrl: 'https://x/oil.jpg' }
  ],
  gallery: ['https://x/g1.jpg']
});
ok(gen.includes('pcard') && gen.includes('pmedia tile'), 'generic no-photo product tile');
ok(gen.includes('<img src="https://x/oil.jpg"'), 'generic product photo shown');
ok(gen.includes('galrow'), 'generic gallery carousel');
ok(gen.includes('backdrop-filter'), 'generic glass header');
ok(gen.includes('data-lang="hi"'), 'generic Hindi toggle preserved');
const genNoPhoto = G.buildTemplateHtml({ shopName: 'Plain Shop' });
ok(!genNoPhoto.includes('class="galfig'), 'generic no gallery = no carousel');

// ── Wiring: builder picker, Drug Database upload, migration, public ──
const builder = read('website-builder.html');
EXPECTED.forEach(t => ok(builder.includes('data-theme="' + t + '"'), 'picker has ' + t));
ok(builder.includes('ph-theme-mock'), 'picker live preview swatches');
ok(builder.includes('gallery: _gallery'), 'builder passes gallery to pharmacy render');
ok(builder.includes('pharmacyPreview();'), 'theme click live-previews');
const pharm = read('pharmacy.html');
ok(pharm.includes('Website Photo (optional)'), 'Drug Database photo column');
ok(pharm.includes('data-med-photo') && pharm.includes('uploadMedicinePhoto'), 'Drug Database photo upload wired');
ok(pharm.includes('data-med-photo-remove'), 'photo remove wired');
const data = read('lib/pharmacy-data.js');
ok(data.includes('updateMedicinePhoto') && data.includes('uploadMedicinePhoto'), 'data layer photo API');
ok(data.includes('photo_url'), 'data layer photo_url mapping');
const mig = read('db/migrations/123_medicine_photo_url.sql');
ok(/ADD COLUMN IF NOT EXISTS photo_url/.test(mig), 'migration 123 idempotent photo_url');
const pub = read('pharmacy-public.html');
ok(pub.includes('pp-med-grid') && pub.includes('medPhoto'), 'public page photo card grid');
ok(pub.includes('midnight-tech'), 'public page themes');
const css = read('lib/pharmacy-public.css');
ok(css.includes('.pp-med-grid') && css.includes('.pp-gallery') && css.includes('.pp-reveal'), 'premium CSS present');
ok(css.includes('backdrop-filter'), 'glass CSS present');
const edge = read('supabase/functions/generate-ai-website/index.ts');
ok(edge.includes('midnight-tech') && edge.includes('initials tile'), 'edge AI prompt theme + photo');

console.log('premium-website-themes: ' + n + ' assertions passed');
