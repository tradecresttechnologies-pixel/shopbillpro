'use strict';
/* Public website Hindi + English bilingual.
   Run: node tests/bilingual-website.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I = require('../lib/public-i18n.js');
const B = require('../lib/pharmacy-builder.js');
const G = require('../lib/builder-generate.js');
const P = require('../lib/pharmacy-core.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* Every UI key has en + hi, Hindi is Devanagari (except brand terms) */
const enKeys = Object.keys(I.STRINGS.en), hiKeys = Object.keys(I.STRINGS.hi);
eq(enKeys.length, hiKeys.length, 'same key count en/hi');
enKeys.forEach(k => {
  ok(I.STRINGS.en[k] && I.STRINGS.hi[k], 'key present both: ' + k);
  if (!['whatsapp', 'chipOtc', 'thMrp', 'poweredBy'].includes(k)) {
    ok(/[\u0900-\u097F]/.test(I.STRINGS.hi[k]), 'Hindi Devanagari: ' + k);
  }
});
eq(I.t('hi', 'checkStock'), 'दवा स्टॉक देखें', 'hi lookup');
eq(I.t('en', 'checkStock'), 'Check Medicine Stock', 'en lookup');
eq(I.t('xx', 'call'), 'Call', 'unknown lang falls back en');

/* Lang resolution: url > stored > english default + hindi suggest */
eq(I.resolveLang({ urlLang: 'hi', stored: 'en', browserLang: 'en' }).lang, 'hi', '?lang=hi wins');
eq(I.resolveLang({ urlLang: '', stored: 'hi', browserLang: 'en' }).lang, 'hi', 'stored hi');
eq(I.resolveLang({ urlLang: '', stored: '', browserLang: 'hi-IN' }).lang, 'en', 'default english, no forced redirect');
eq(I.resolveLang({ urlLang: '', stored: '', browserLang: 'hi-IN' }).suggestHindi, true, 'hindi browser suggestion');
eq(I.resolveLang({ urlLang: '', stored: 'en', browserLang: 'hi' }).suggestHindi, false, 'no suggestion after choice');
eq(I.resolveLang({ urlLang: 'fr', stored: '', browserLang: 'en' }).lang, 'en', 'invalid lang ignored');

/* Open status Hindi labels (IST) */
let st = P.openStatus('Mon–Sun, 8:00 AM – 10:00 PM', new Date('2026-12-31T00:56:00Z')); // 6:26 IST
eq(st.labelHi, 'बंद है · खुलेगा 8:00 AM', 'closed label Hindi');
st = P.openStatus('Mon–Sun, 8:00 AM – 10:00 PM', new Date('2026-12-31T03:30:00Z')); // 9 AM IST
eq(st.labelHi, 'अभी खुला है · बंद होगा 10:00 PM', 'open label Hindi');

/* Pharmacy template site: full bilingual wiring, proper nouns untouched */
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
const html = B.renderPreviewHtml(profile, snap);
const keysUsed = [...html.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]);
ok(keysUsed.length >= 40, 'template uses many i18n keys: ' + keysUsed.length);
[...new Set(keysUsed)].forEach(k => ok(I.STRINGS.en[k] && I.STRINGS.hi[k], 'template key in dict: ' + k));
['heroSub', 'servicesH', 's1t', 's4t', 'pharmacistP', 'licenceH', 'stockH', 'searchPh',
 'chipAll', 'thMedicine', 'inStock', 'rxRequired', 'visitH', 'q1', 'a4', 'disclaimer',
 'directions', 'call', 'checkStock', 'stockUpdated'].forEach(k =>
  ok(html.includes('data-i18n="' + k + '"') || html.includes('data-i18n-ph="' + k + '"'), 'template translates ' + k));
ok(html.includes('data-i18n-ph="searchPh"'), 'search placeholder bilingual');
ok(html.includes('hreflang="hi"') && html.includes('hreflang="en"') && html.includes('hreflang="x-default"'), 'hreflang links');
ok(html.includes('ppLangSuggest') && html.includes('हिंदी में देखें'), 'hindi suggestion button');
ok(html.includes('sbp_public_lang'), 'persistence key');
ok(html.includes('URLSearchParams'), '?lang param handling');
ok(html.includes('__SBP_SEO') && html.includes('लाइसेंस प्राप्त मेडिकल स्टोर'), 'Hindi title/meta embedded');
ok(html.includes('__SBP_OPEN'), 'open status structured for bilingual label');
/* Proper nouns / numbers exact, never translated */
['Sharma Medical Store', 'Ramesh Sharma', 'Anita Sharma', 'UP-GKP-20-TEST-2026-001',
 'UP-PC-TEST-54321', 'Paracetamol 650mg', 'Azithromycin 500mg', '9876543210']
  .forEach(v => ok(html.includes(v), 'proper noun untouched: ' + v));
ok(!html.includes('data-en='), 'old single-string toggle gone');

/* SEO hi */
const seo = B.seoFor(profile, { area: 'Station Road', city: 'Gorakhpur' });
ok(/[\u0900-\u097F]/.test(seo.titleHi) && seo.titleHi.includes('Sharma Medical Store'), 'Hindi SEO title keeps store name');
ok(/[\u0900-\u097F]/.test(seo.descriptionHi), 'Hindi meta description');

/* AI prompt spec bilingual + guardrails */
const spec = B.buildAiPromptSpec(profile, snap);
ok(/BILINGUAL/.test(spec) && /Devanagari/.test(spec), 'AI spec bilingual');
ok(/sbp_public_lang/.test(spec) && /\?lang=hi/.test(spec), 'AI spec persistence + shareable');
ok(/never translate proper nouns/i.test(spec), 'AI spec proper nouns');
ok(/Never invent licence/.test(spec), 'guardrail kept');

/* Generic template bilingual */
const g = G.buildTemplateHtml({ shopName: 'City Salon', headline: 'Best Haircut',
  description: 'Salon in Gorakhpur', about: 'About text', services: ['Haircut'],
  phone: '9876543210', address: 'Gorakhpur', hours: '9 AM - 9 PM', email: 'a@b.in' });
['callNow', 'whatsappUs', 'getDirections', 'aboutUs', 'ourServices', 'visitUs', 'address', 'openingHours']
  .forEach(k => ok(g.includes('data-i18n="' + k + '"'), 'generic template translates ' + k));
ok(g.includes('हिंदी') && g.includes('hreflang="hi"'), 'generic toggle + hreflang');
ok(g.includes('City Salon') && g.includes('Haircut'), 'generic owner content untouched');

/* pharmacy-public.html gaps closed */
const pp = read('pharmacy-public.html');
ok(pp.includes("get('lang')"), 'public page ?lang param');
ok(pp.includes('suggestHindi') && pp.includes('हिंदी में देखें'), 'public page hindi suggestion');
ok(pp.includes('labelHi'), 'public page hindi open status');
ok(pp.includes('hreflang="hi"'), 'public page hreflang');
ok(pp.includes('sbp_public_lang'), 'public page shared persistence');
ok(pp.includes('लाइसेंस, फार्मासिस्ट और स्टॉक'), 'public page hindi title');

/* s.html generic public page */
const sh = read('s.html');
ok(sh.includes('public-i18n.js') && sh.includes('data-lang="hi"'), 's.html toggle');
ok(sh.includes('data-i18n="directions"') && sh.includes('data-i18n="share"'), 's.html actions bilingual');
ok(sh.includes('hreflang="hi"'), 's.html hreflang');

/* Edge function prompt bilingual (needs redeploy) */
const edge = read('supabase/functions/generate-ai-website/index.ts');
ok(/BILINGUAL \(mandatory, all shop types\)/.test(edge), 'edge generic bilingual prompt');
ok(/sbp_public_lang/.test(edge), 'edge persistence spec');

/* Inline script syntax valid */
new Function(I.inlineScript().replace(/\(function\(\)\{/, 'return (function(){'));
n++;

console.log('bilingual-website: ' + n + ' assertions passed');
