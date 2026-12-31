'use strict';
/* Pharmacy template placeholders + Hindi toggle.
   Live bug 2026-12-31: services s1t/s1p..., FAQ q1/a1..., Hindi toggle
   dead, header "closed · opens". Root cause: website-builder.html never
   loaded lib/public-i18n.js, so pharmacy-builder captured I18n=null.
   Run: node tests/template-i18n-placeholder.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const I = require('../lib/public-i18n.js');
const B = require('../lib/pharmacy-builder.js');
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
const snap = { rows: [
  { brand: 'Paracetamol 650mg', generic: 'Paracetamol', manufacturer: 'Cipla', pack: '15 tablets', mrp: 32, schedule: 'OTC', qty: 43 },
  { brand: 'Azithromycin 500mg', generic: 'Azithromycin', manufacturer: 'Sun Pharma', pack: '5 tablets', mrp: 120, schedule: 'H1', qty: 17 }
], publishedAt: new Date().toISOString() };

/* 1. Builder page loads i18n BEFORE pharmacy-builder / builder-generate */
const wb = read('website-builder.html');
const iI18n = wb.indexOf('lib/public-i18n.js');
ok(iI18n > 0, 'website-builder loads public-i18n.js');
ok(iI18n < wb.indexOf('lib/pharmacy-builder.js'), 'i18n before pharmacy-builder');
ok(iI18n < wb.indexOf('lib/builder-generate.js'), 'i18n before builder-generate');

/* 2. Full template EN: real services + FAQ, zero leaked keys */
const html = B.renderPreviewHtml(profile, snap);
eq(B.leakedI18nKeys(html).length, 0, 'no leaked keys: ' + B.leakedI18nKeys(html));
['Prescription Medicines', 'OTC and Wellness', 'Surgical Items', 'Home Delivery Enquiry']
  .forEach(t => ok(html.includes('>' + t + '<'), 'service card: ' + t));
['Do I need a prescription?', 'Is the stock list live?',
 'Can I ask for a generic alternative?', 'Can I order medicines online from this page?']
  .forEach(t => ok(html.includes(t), 'FAQ: ' + t));
ok(!/>s[1-4][tp]</.test(html) && !/>q[1-4]</.test(html) && !/>a[1-4]</.test(html), 'no placeholder text nodes');
eq(B.validateGeneratedHtml(html, profile, snap).length, 0, 'template passes guardrail');

/* 3. Hindi embedded: dictionary + toggle + ?lang= + persistence */
ok(html.includes('प्रिस्क्रिप्शन दवाएं'), 'Hindi service in embedded dictionary');
ok(html.includes('क्या मुझे पर्चा चाहिए?'), 'Hindi FAQ in embedded dictionary');
ok(html.includes('बंद है'), 'Hindi closed label embedded');
ok(html.includes('data-lang="hi"') && html.includes('data-lang="en"'), 'EN/हिंदी toggle buttons');
ok(html.includes('sbp_public_lang'), 'lang persistence key in inline script');
ok(html.includes('URLSearchParams'), '?lang= read in inline script');
ok(html.includes('Sharma Medical Store') && html.includes('Anita Sharma') &&
   html.includes('UP-GKP-20-TEST-2026-001'), 'proper nouns untouched');

/* Inline script actually switches: run it against a fake DOM */
(function () {
  const els = [];
  function el(key) {
    const e = { dataset: { i18n: key }, textContent: I.STRINGS.en[key], classList: { toggle() {} }, setAttribute() {} };
    els.push(e); return e;
  }
  const service = el('s1t'), faq = el('q1'), hero = el('heroEyebrow');
  const buttons = ['en', 'hi'].map(l => ({ dataset: { lang: l }, classList: { toggle() {} }, setAttribute() {}, onclick: null }));
  const store = {};
  const sandbox = {
    window: {}, document: {
      documentElement: {}, title: '',
      querySelectorAll(sel) {
        if (sel === '[data-i18n]') return els;
        if (sel.includes('pp-lang')) return buttons;
        return [];
      },
      querySelector() { return null; },
      getElementById() { return null; }
    },
    location: { search: '?lang=hi', href: 'https://app.shopbillpro.in/s/x?lang=hi' },
    localStorage: { getItem: k => store[k] || '', setItem: (k, v) => { store[k] = v; } },
    navigator: { language: 'en' },
    history: { replaceState() {} },
    URLSearchParams, URL
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(I.inlineScript(), sandbox);
  eq(service.textContent, 'प्रिस्क्रिप्शन दवाएं', '?lang=hi switches service card');
  eq(faq.textContent, 'क्या मुझे पर्चा चाहिए?', '?lang=hi switches FAQ');
  eq(hero.textContent, I.STRINGS.hi.heroEyebrow, '?lang=hi switches hero');
  buttons[0].onclick();
  eq(service.textContent, 'Prescription Medicines', 'EN toggle switches back');
  eq(store.sbp_public_lang, 'en', 'toggle choice persisted');
  buttons[1].onclick();
  eq(service.textContent, 'प्रिस्क्रिप्शन दवाएं', 'हिंदी toggle switches');
  eq(store.sbp_public_lang, 'hi', 'Hindi choice persisted');
})();

/* 4. Browser load-order trap: pharmacy-builder loaded BEFORE i18n,
      i18n arrives later -> render must still embed Hindi script */
(function () {
  const sandbox = { console, Intl, Date, JSON, encodeURIComponent };
  sandbox.window = sandbox; sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('lib/pharmacy-core.js'), sandbox);
  vm.runInContext(read('lib/pharmacy-builder.js'), sandbox); // no SBPPublicI18n yet
  vm.runInContext(read('lib/public-i18n.js'), sandbox);      // arrives late
  const late = sandbox.SBPPharmacyBuilder.renderPreviewHtml(profile, snap);
  eq(sandbox.SBPPharmacyBuilder.leakedI18nKeys(late).length, 0, 'late i18n: no leaked keys');
  ok(late.includes('प्रिस्क्रिप्शन दवाएं'), 'late i18n: Hindi dictionary embedded');
  ok(late.includes('>Prescription Medicines<'), 'late i18n: real EN service text');
})();

/* 5. i18n never loads: still real EN text + capitalized open label */
(function () {
  const sandbox = { console, Intl, Date, JSON, encodeURIComponent };
  sandbox.window = sandbox; sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('lib/pharmacy-core.js'), sandbox);
  vm.runInContext(read('lib/pharmacy-builder.js'), sandbox);
  const noI18n = sandbox.SBPPharmacyBuilder.renderPreviewHtml(profile, snap);
  eq(sandbox.SBPPharmacyBuilder.leakedI18nKeys(noI18n).length, 0, 'no i18n: no leaked keys');
  ok(noI18n.includes('>Prescription Medicines<') && noI18n.includes('Do I need a prescription?'),
     'no i18n: fallback EN service/FAQ text');
  ok(noI18n.includes('"Closed"') && noI18n.includes('"Open Now"'),
     'no i18n: capitalized Closed/Open Now fallback, never raw keys');
})();

/* 6. Owner-entered services win over defaults, untouched */
const own = B.renderPreviewHtml(Object.assign({}, profile, {
  services: [{ name: 'BP and Sugar Check', description: 'Walk-in check at the counter' },
             { name: 'Nebulizer on Rent', description: '' }]
}), snap);
ok(own.includes('>BP and Sugar Check<') && own.includes('Walk-in check at the counter'), 'owner service 1');
ok(own.includes('>Nebulizer on Rent<'), 'owner service 2');
ok(!own.includes('>Prescription Medicines<'), 'defaults replaced by owner services');
eq(B.leakedI18nKeys(own).length, 0, 'owner services: no leaked keys');
eq(B.normalizeProfile(Object.assign({}, profile, { services: ['X-Ray Enquiry'] })).services[0].name,
   'X-Ray Enquiry', 'string services normalised');

/* 7. Placeholder guard: leaked keys fail validation, repair fixes them */
const dirty = html.replace('>Prescription Medicines<', '>s1t<').replace('>Do I need a prescription?<', '>q1<');
eq(B.leakedI18nKeys(dirty).join(','), 's1t,q1', 'leaked keys detected');
ok(B.guardrailIssues(dirty, profile, snap).some(i => i.code === 'leaked_i18n_keys'), 'guardrail flags leaked keys');
ok(B.validateGeneratedHtml(dirty, profile, snap).length > 0, 'validation fails on leaked keys');
const repaired = B.repairGeneratedHtml(dirty, profile, snap);
eq(B.leakedI18nKeys(repaired.html).length, 0, 'repair removes leaked keys');
ok(repaired.html.includes('>Prescription Medicines<'), 'repair restores real service text');
ok(repaired.ok, 'repaired html passes guardrail');

console.log('template-i18n-placeholder: ' + n + ' assertions passed');
