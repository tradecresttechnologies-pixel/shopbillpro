'use strict';
/* Pharmacy Public Page admin — professional upgrade.
   Status cards, clean slug URL (uuid keeps working), premium A4 QR
   poster EN+HI, published-stock preview search, auto-publish toggle,
   DPCO count/link, publish-log timeline, responsive + print CSS.
   Run: node tests/public-page-pro.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PP = require('../lib/public-page-pro.js');
const Core = require('../lib/pharmacy-core.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const profile = {
  storeName: 'Sharma Medical Store', licenceHolder: 'Ramesh Sharma',
  premisesAddress: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
  phone: '9876543210', whatsapp: '9876543210',
  openingHours: 'Mon–Sun, 8:00 AM – 10:00 PM', autoPublishWeekly: false,
  licences: [
    { form: '20', number: 'UP-GKP-20-TEST-2026-001', validUntil: '2028-12-31' },
    { form: '21', number: 'UP-GKP-21-TEST-2026-002', validUntil: '2028-12-31' }
  ],
  pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-PC-TEST-54321',
    qualification: 'B.Pharm', photoUrl: 'https://x/y.jpg', consent: true, isPrimary: true }],
  ownerName: 'Ramesh Sharma', publicPublished: true
};
const snap = { publishedAt: '2026-12-31T01:55:00.000Z', rows: [
  { brand: 'Paracetamol 650mg', generic: 'Paracetamol', manufacturer: 'Cipla', pack: '15 tablets', mrp: 32, schedule: 'OTC' },
  { brand: 'Azithromycin 500mg', generic: 'Azithromycin', manufacturer: 'Sun Pharma', pack: '5 tablets', mrp: 120, schedule: 'H1' },
  { brand: 'Cetirizine 10mg', generic: 'Cetirizine', manufacturer: 'Dr Reddy', pack: '10 tablets', mrp: 45, schedule: 'H' }
]};

/* 1. Clean slug URL; uuid legacy keeps working; derived slug never shown */
const base = 'https://app.shopbillpro.in/pharmacy-public.html';
const uuid = 'c19ca4f0-bc41-4433-b3e0-237be3fdb9e8';
let u = PP.publicUrls(base, { slug: 'vinay-singh-s-shop', shopId: uuid });
eq(u.display, base + '?slug=vinay-singh-s-shop', 'clean slug URL displayed');
eq(u.legacy, base + '?shop=' + uuid, 'uuid link kept working');
eq(u.isClean, true, 'isClean with real slug');
u = PP.publicUrls(base, { slug: '', shopId: uuid });
eq(u.display, base + '?shop=' + uuid, 'no slug -> uuid link');
eq(u.isClean, false, 'not clean without slug');
u = PP.publicUrls(base, { slug: 'Bad Slug!', shopId: uuid });
eq(u.isClean, false, 'invalid slug rejected');
eq(PP.slugify("Vinay Singh's Shop"), 'vinay-singhs-shop', 'slugify');
eq(PP.publicUrls(base, { demo: true }).display, base + '?demo=1', 'demo URL');

/* 2. Weekly due IST */
let due = PP.weeklyDue(snap, new Date('2026-12-31T04:00:00Z'));
eq(due.published, true, 'published');
eq(due.overdue, false, 'fresh not overdue');
ok(/7 Jan 2027/.test(due.dueLabel), 'due date +7d IST: ' + due.dueLabel);
due = PP.weeklyDue(snap, new Date('2027-01-06T04:00:00Z'));
eq(due.dueSoon, true, 'day 6 due soon');
due = PP.weeklyDue(snap, new Date('2027-01-08T04:00:00Z'));
eq(due.overdue, true, 'day 8 overdue');
eq(PP.weeklyDue(null).label, 'Not published yet', 'unpublished due');
ok(/31 Dec 2026.*IST/.test(PP.istLabel(snap.publishedAt)), 'IST label: ' + PP.istLabel(snap.publishedAt));

/* 3. Status cards model */
const compliance = Core.complianceChecklist(
  Object.assign({}, profile, { gstin: '09ABCDE1234F1Z5' }), snap);
let st = PP.statusModel({ profile, snapshot: snap, compliance, now: new Date('2026-12-31T04:00:00Z') });
eq(st.live, true, 'live');
eq(st.liveLabel, 'Live', 'live label');
eq(st.medicineCount, 3, 'medicine count');
ok(st.complianceScore > 0 && st.complianceTotal > 0, 'compliance score');
st = PP.statusModel({ profile, snapshot: null, compliance });
eq(st.live, false, 'not live without snapshot');
eq(st.liveLabel, 'Not published', 'not published label');

/* 4. Preview search */
eq(PP.filterPreview(snap.rows, '').length, 3, 'empty search all');
eq(PP.filterPreview(snap.rows, 'cipla')[0].brand, 'Paracetamol 650mg', 'search manufacturer');
eq(PP.filterPreview(snap.rows, 'azithro').length, 1, 'search generic');
eq(PP.filterPreview(snap.rows, 'zzz').length, 0, 'no match');

/* 5. Poster model exact owner data EN+HI */
const poster = PP.posterModel(profile, u.display);
eq(poster.storeName, 'Sharma Medical Store', 'poster store');
eq(poster.licenceHolder, 'Ramesh Sharma', 'poster holder');
ok(poster.licences.join(' ').includes('UP-GKP-20-TEST-2026-001'), 'poster licence 20');
eq(poster.pharmacistName, 'Anita Sharma', 'poster pharmacist');
ok(/स्कैन/.test(poster.scanHi), 'poster Hindi scan text');
eq(PP.posterModel({}, '').storeName, 'Medical Store', 'poster fallback name');

/* 6. WhatsApp share + DPCO + log + auto status */
ok(PP.whatsappShareUrl('Sharma Medical Store', base + '?slug=x')
  .startsWith('https://wa.me/?text='), 'whatsapp share url');
ok(decodeURIComponent(PP.whatsappShareUrl('A B', 'https://x')).includes('A B'), 'share text');
const dpco = PP.dpcoModel([
  { brand: 'B Med', dpcoPrice: 50 }, { brand: 'A Med', dpcoPrice: 0 },
  { brand: 'C Med', dpcoPrice: 80 }]);
eq(dpco.count, 2, 'dpco count'); eq(dpco.total, 3, 'dpco total');
eq(dpco.rows[0].brand, 'B Med', 'dpco sorted');
const log = PP.logModel([
  { at: '2026-12-24T04:00:00Z', count: 4 },
  { at: '2026-12-31T01:55:00Z', count: 5 }], 10);
eq(log[0].count, 5, 'log newest first'); eq(log[0].latest, true, 'log latest flag');
ok(/IST/.test(log[0].label), 'log IST label');
eq(PP.autoPublishStatus(profile, snap).on, false, 'auto off');
ok(/Off/.test(PP.autoPublishStatus(profile, snap).label), 'auto off label');
const onProfile = Object.assign({}, profile, { autoPublishWeekly: true });
eq(PP.autoPublishStatus(onProfile, snap, new Date('2026-12-31T04:00:00Z'),
  { reason: 'fresh' }).on, true, 'auto on');
ok(/blocked/.test(PP.autoPublishStatus(onProfile, snap, new Date(),
  { reason: 'publish_blocked' }).label), 'auto blocked label');

/* 7. pharmacy.html wiring */
const html = read('pharmacy.html');
ok(html.includes('lib/public-page-pro.js'), 'pro lib loaded');
ok(html.includes('pp-status-grid'), 'status cards rendered');
ok(html.includes('id="copyUrlBtn"'), 'copy link button');
ok(html.includes('WhatsApp Share'), 'whatsapp share button');
ok(html.includes('id="autoPublishToggle"'), 'auto-publish toggle switch');
ok(html.includes('DATA.setAutoPublish'), 'toggle saves via data layer');
ok(html.includes('id="previewSearch"'), 'preview search');
ok(html.includes('Published Stock Preview'), 'preview section');
ok(html.includes('Expired and out-of-stock medicines are excluded'), 'expired excluded note');
ok(html.includes('printing-poster'), 'print poster class');
ok(html.includes('pp-timeline'), 'publish log timeline');
ok(html.includes('Open Drug Database'), 'dpco quick link');
ok(html.includes("FB.setLoading(btn,true,'Publishing...')"), 'republish saving state');
ok(html.includes('state.websiteSlug'), 'slug from state');
ok(!html.includes("public page address:<br>"), 'old uuid address block gone');

/* 8. pharmacy-data slug load + setAutoPublish verify */
const data = read('lib/pharmacy-data.js');
ok(data.includes("sb.from('sbp_shop_websites').select('slug')"), 'slug loaded in loadAll');
ok(data.includes('websiteSlug:'), 'websiteSlug in state');
ok(data.includes('async function setAutoPublish'), 'setAutoPublish exists');
ok(data.includes('setAutoPublish: setAutoPublish'), 'setAutoPublish exported');
ok(data.includes('auto_publish_weekly: on === true'), 'settings merge write');
ok(data.includes('could not be verified'), 'verify-after-write');

/* 9. CSS premium + responsive + A4 print */
const css = read('lib/pharmacy.css');
ok(css.includes('.pp-status-grid'), 'status grid css');
ok(css.includes('.pp-switch'), 'switch css');
ok(css.includes('@page{size:A4'), 'A4 page');
ok(css.includes('body.printing-poster #poster'), 'poster-only print');
ok(css.includes('min-height:262mm'), 'poster A4 height');
ok(css.includes('@media(max-width:640px)'), 'mobile css');
ok(css.includes('.pp-poster-band'), 'poster band');

/* 10. Inline JS syntax clean */
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
scripts.forEach(c => new Function(c));
ok(scripts.length >= 3, 'inline scripts parse');

console.log('public-page-pro: ' + n + ' assertions passed');
