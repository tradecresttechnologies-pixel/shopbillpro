/* Website Builder sector taxonomy tests.
 * Run: node tests/builder-taxonomy.test.js */
'use strict';
const assert = require('assert');
const Tax = require('../lib/sector-taxonomy.js');

let n = 0;
function eq(actual, expected, msg) {
  assert.strictEqual(actual, expected, msg + ` (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`);
  n++;
}
function deepEq(actual, expected, msg) {
  assert.deepStrictEqual(actual, expected, msg + ` (got ${JSON.stringify(actual)})`);
  n++;
}
function ok(value, msg) { assert.ok(value, msg); n++; }

/* ── Taxonomy shape: 9 sectors, >= 60 subtypes ───────────────────── */
eq(Tax.SECTORS.length, 9, 'nine sectors');
deepEq(
  Tax.SECTORS.map(s => s.key),
  ['food', 'retail', 'salon', 'healthcare', 'education', 'services', 'wholesale', 'hospitality', 'online_brand'],
  'sector keys in order'
);

const allSubtypes = Tax.SECTORS.flatMap(s => s.subtypes);
ok(allSubtypes.length >= 60, `at least 60 subtypes (got ${allSubtypes.length})`);

const seenSlugs = new Set();
for (const sector of Tax.SECTORS) {
  ok(sector.label, `sector ${sector.key} has a label`);
  ok(sector.macro, `sector ${sector.key} maps to a legacy macro`);
  ok(/^#[0-9A-Fa-f]{6}$/.test(sector.accent), `sector ${sector.key} accent is a hex colour`);
  ok(sector.subtypes.length >= 5, `sector ${sector.key} has at least 5 subtypes`);
  for (const sub of sector.subtypes) {
    ok(!seenSlugs.has(sub.slug), `subtype slug ${sub.slug} is unique`);
    seenSlugs.add(sub.slug);
    ok(sub.label, `${sub.slug} has a label`);
    ok(/^[A-Z][A-Za-z]+$/.test(sub.schemaType), `${sub.slug} has a schema.org type (${sub.schemaType})`);
    ok(sub.heroCta, `${sub.slug} has a hero CTA`);
    ok(Array.isArray(sub.sections) && sub.sections.length >= 4, `${sub.slug} has website sections`);
    ok(/^#[0-9A-Fa-f]{6}$/.test(sub.accent), `${sub.slug} accent is a hex colour`);
    eq(sub.sector, sector.key, `${sub.slug} belongs to ${sector.key}`);
    eq(Tax.sectorForSubtype(sub.slug), sector.key, `sectorForSubtype(${sub.slug})`);
  }
}

/* Legacy macro sync: every sector macro is a builder business-type value. */
const builderMacros = ['retail', 'food', 'salon', 'hospitality', 'healthcare', 'services', 'education', 'wholesale', 'online_brand'];
for (const sector of Tax.SECTORS) {
  ok(builderMacros.includes(sector.macro), `sector ${sector.key} macro ${sector.macro} is a builder value`);
  eq(Tax.sectorForMacro(sector.macro), sector.key, `sectorForMacro(${sector.macro})`);
}
eq(Tax.sectorForMacro('beauty'), 'salon', 'sidebar beauty macro maps to salon sector');
eq(Tax.sectorForMacro('online'), 'online_brand', 'sidebar online macro maps to online_brand sector');
eq(Tax.sectorForMacro('nope'), null, 'unknown macro -> null');

/* Reused sidebar shop_type slugs + new wholesale subtypes. */
for (const slug of ['kirana', 'cafe', 'dentist', 'coaching', 'restaurant', 'salon', 'hotel', 'distributor', 'manufacturer']) {
  ok(Tax.subtypeFor(slug), `sidebar slug ${slug} exists as a subtype`);
}
for (const slug of ['wholesale_kirana', 'wholesale_garments', 'exporter']) {
  eq(Tax.sectorForSubtype(slug), 'wholesale', `${slug} is a wholesale subtype`);
}
eq(Tax.sectorForSubtype('kirana'), 'retail', 'kirana is retail');
eq(Tax.sectorForSubtype('cafe'), 'food', 'cafe is food');
eq(Tax.sectorForSubtype('dentist'), 'healthcare', 'dentist is healthcare');
eq(Tax.sectorForSubtype('pharmacy'), 'healthcare', 'pharmacy is healthcare, not retail');
eq(Tax.sectorForSubtype('hospital_pharmacy'), 'healthcare', 'hospital_pharmacy is healthcare');
eq(Tax.subtypeFor('pharmacy').label, 'Medical Store / Pharmacy', 'pharmacy label');
eq(Tax.subtypeFor('pharmacy').schemaType, 'Pharmacy', 'pharmacy schema type');
eq(Tax.subtypeFor('hospital_pharmacy').schemaType, 'Pharmacy', 'hospital pharmacy schema type');
eq(Tax.subtypesFor('retail').length, 17, 'retail subtype count after pharmacy move');
eq(Tax.subtypesFor('healthcare').length, 13, 'healthcare subtype count after pharmacy move');
eq(allSubtypes.length, 105, 'total subtype count after pharmacy subtypes');
eq(Tax.sectorForSubtype('unknown_slug'), null, 'unknown subtype -> null');
eq(Tax.subtypesFor('wholesale').length, Tax.SECTORS.find(s => s.key === 'wholesale').subtypes.length, 'subtypesFor(wholesale)');
deepEq(Tax.subtypesFor('nope'), [], 'subtypesFor(unknown) -> []');

/* ── slugify ─────────────────────────────────────────────────────── */
eq(Tax.slugify('Sharma Kirana & Sons', 'Gorakhpur'), 'sharma-kirana-and-sons-gorakhpur', 'slugify name + city');
eq(Tax.slugify('Cafe Aroma', 'Lucknow'), 'cafe-aroma-lucknow', 'slugify cafe');
eq(Tax.slugify('Hotel Grand Gorakhpur', 'Gorakhpur'), 'hotel-grand-gorakhpur', 'city not duplicated');
eq(Tax.slugify("D'Souza Salon!", ''), 'dsouza-salon', 'apostrophe and punctuation removed');
eq(Tax.slugify('  Multiple   Spaces  ', 'New Delhi'), 'multiple-spaces-new-delhi', 'whitespace collapsed');
eq(Tax.slugify('', 'Pune'), 'pune', 'empty name falls back to city');
eq(Tax.slugify('', ''), '', 'empty name and city -> empty slug');
eq(Tax.slugify(null, null), '', 'null inputs -> empty slug');
ok(Tax.slugify('A'.repeat(80), 'City').length <= 60, 'slug capped at 60 characters');

/* ── Validation: only filled fields can fail ─────────────────────── */
deepEq(Tax.validateBuilderForm({}), {}, 'empty form is valid');
deepEq(Tax.validateBuilderForm({
  phone: '', whatsapp: '', pincode: '', email: '',
  google_business_url: '', instagram_url: '', facebook_url: '', youtube_url: '',
  geo_lat: '', geo_lng: '', sector: '', business_subtype: ''
}), {}, 'blank optional fields never block saving');

deepEq(Tax.validateBuilderForm({
  phone: '9876543210', whatsapp: '+91 98765 43210', pincode: '273001',
  email: 'shop@example.com',
  google_business_url: 'https://maps.app.goo.gl/abc123',
  instagram_url: 'https://instagram.com/myshop',
  facebook_url: 'facebook.com/myshop',
  youtube_url: 'https://youtube.com/@myshop',
  geo_lat: '26.7606', geo_lng: '83.3732',
  sector: 'retail', business_subtype: 'kirana'
}), {}, 'fully valid form passes');

ok(Tax.validateBuilderForm({ phone: '1234567890' }).phone, 'phone starting with 1 rejected');
ok(Tax.validateBuilderForm({ phone: '98765' }).phone, 'short phone rejected');
ok(Tax.validateBuilderForm({ phone: '98765432101' }).phone, '11-digit phone without 0 prefix rejected');
deepEq(Tax.validateBuilderForm({ phone: '09876543210' }), {}, 'phone with 0 prefix accepted');
deepEq(Tax.validateBuilderForm({ phone: '+919876543210' }), {}, 'phone with +91 accepted');
ok(Tax.validateBuilderForm({ whatsapp: 'abcdefghij' }).whatsapp, 'non-numeric WhatsApp rejected');

ok(Tax.validateBuilderForm({ pincode: '27301' }).pincode, '5-digit pincode rejected');
ok(Tax.validateBuilderForm({ pincode: '073001' }).pincode, 'pincode starting with 0 rejected');
ok(Tax.validateBuilderForm({ pincode: '27300A' }).pincode, 'alphanumeric pincode rejected');

ok(Tax.validateBuilderForm({ email: 'not-an-email' }).email, 'invalid email rejected');

ok(Tax.validateBuilderForm({ instagram_url: 'not a url' }).instagram_url, 'URL with spaces rejected');
ok(Tax.validateBuilderForm({ facebook_url: 'https://' }).facebook_url, 'URL without host rejected');
ok(Tax.validateBuilderForm({ youtube_url: 'javascript://example.com' }).youtube_url, 'non-http scheme rejected');
ok(Tax.validateBuilderForm({ google_business_url: 'example' }).google_business_url, 'host without dot rejected');

ok(Tax.validateBuilderForm({ geo_lat: '91', geo_lng: '83' }).geo_lat, 'latitude above 90 rejected');
ok(Tax.validateBuilderForm({ geo_lat: '26', geo_lng: '181' }).geo_lng, 'longitude above 180 rejected');
ok(Tax.validateBuilderForm({ geo_lat: 'abc', geo_lng: '83' }).geo_lat, 'non-numeric latitude rejected');
ok(Tax.validateBuilderForm({ geo_lat: '26.76' }).geo_lng, 'latitude without longitude rejected');
ok(Tax.validateBuilderForm({ geo_lng: '83.37' }).geo_lat, 'longitude without latitude rejected');
deepEq(Tax.validateBuilderForm({ geo_lat: -90, geo_lng: 180 }), {}, 'geo boundary values accepted');

ok(Tax.validateBuilderForm({ sector: 'nope' }).sector, 'unknown sector rejected');
ok(Tax.validateBuilderForm({ business_subtype: 'nope' }).business_subtype, 'unknown subtype rejected');
ok(Tax.validateBuilderForm({ sector: 'food', business_subtype: 'kirana' }).business_subtype,
  'subtype from another sector rejected');
deepEq(Tax.validateBuilderForm({ sector: 'wholesale', business_subtype: 'exporter' }), {},
  'matching wholesale sector/subtype accepted');

/* ── Opening hours parser ────────────────────────────────────────── */
function spec(text) { return Tax.openingHoursSpec(text); }

deepEq(spec('Mon-Sat 9 AM-9 PM'), [{
  '@type': 'OpeningHoursSpecification',
  dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  opens: '09:00', closes: '21:00'
}], 'Mon-Sat 9 AM-9 PM');

deepEq(spec('Mon–Sat 9 AM–9 PM · Sun closed'), [{
  '@type': 'OpeningHoursSpecification',
  dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  opens: '09:00', closes: '21:00'
}], 'en dashes with Sunday closed');

eq(spec('Monday to Friday 9:30 AM - 6:30 PM')[0].opens, '09:30', 'full day names, minutes kept');
eq(spec('Monday to Friday 9:30 AM - 6:30 PM')[0].closes, '18:30', 'PM converted to 24-hour');
deepEq(spec('Monday to Friday 9:30 AM - 6:30 PM')[0].dayOfWeek,
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], 'weekday range');

eq(spec('Daily 10 AM - 10 PM')[0].dayOfWeek.length, 7, 'Daily means all seven days');
eq(spec('9 AM - 9 PM')[0].dayOfWeek.length, 7, 'no days mentioned means all seven days');
eq(spec('Mon-Fri 09:00-21:00')[0].closes, '21:00', '24-hour format kept');
eq(spec('Mon-Fri 9-5')[0].opens, '09:00', 'bare 9-5 opens 09:00');
eq(spec('Mon-Fri 9-5')[0].closes, '17:00', 'bare 9-5 closes 17:00');

const twoPart = spec('Mon-Fri 9 AM-6 PM, Sat 10 AM-2 PM');
eq(twoPart.length, 2, 'two day groups produce two specifications');
deepEq(twoPart[1].dayOfWeek, ['Saturday'], 'Saturday group days');
eq(twoPart[1].closes, '14:00', 'Saturday closing time');

const splitShift = spec('Mon-Sat 9 AM-1 PM & 4 PM-9 PM');
eq(splitShift.length, 2, 'split shift produces two specifications');
eq(splitShift[0].closes, '13:00', 'morning shift close');
eq(splitShift[1].opens, '16:00', 'evening shift open');

const dayList = spec('Mon, Wed, Fri 9 AM-5 PM');
eq(dayList.length, 1, 'day list produces one specification');
deepEq(dayList[0].dayOfWeek, ['Monday', 'Wednesday', 'Friday'], 'day list days');

const always = spec('Open 24 hours');
eq(always[0].opens, '00:00', '24 hours opens at midnight');
eq(always[0].closes, '23:59', '24 hours closes at 23:59');
eq(always[0].dayOfWeek.length, 7, '24 hours covers all days');
eq(spec('24/7')[0].closes, '23:59', '24/7 shorthand');

eq(spec(''), null, 'empty hours -> null');
eq(spec(null), null, 'null hours -> null');
eq(spec('Call us for timings'), null, 'unparseable hours -> null');
eq(spec('Sun closed'), null, 'closed-only text -> null');

console.log(`PASS ${n} assertions (${allSubtypes.length} subtypes across ${Tax.SECTORS.length} sectors)`);
