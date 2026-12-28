/* Builder part 3 — public shop page SEO tests.
   Run: node tests/builder-seo.test.js

   Loads the REAL production helpers from
   supabase/functions/_shared/shop-seo.ts (written in plain
   JS-compatible syntax): strips `export ` prefixes and evaluates the
   file in a vm context. No copied/replicated logic in this test. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const srcPath = path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'shop-seo.ts');
const src = fs.readFileSync(srcPath, 'utf8');
assert.ok(!/^\s*(interface|enum|type)\s/m.test(src), 'shop-seo.ts must stay plain-JS syntax');
const stripped = src.replace(/^export\s+/gm, '');
assert.ok(!/^export\s/m.test(stripped), 'all export prefixes stripped');
const sandbox = { URL, console };
vm.createContext(sandbox);
const seo = vm.runInContext(
  stripped + '\n;({ ROBOTS_META, OG_LOCALE, cleanText, humanizeSlug,' +
  ' businessTypeLabel, locationLabel, buildShopTitle, buildShopDescription,' +
  ' validHttpUrl, collectSameAs, parseGeo, parseOpeningHours,' +
  ' extractSeoFields, buildLocalBusinessJsonLd, buildBreadcrumbJsonLd,' +
  ' safeJsonLdStringify });',
  sandbox, { filename: 'shop-seo.ts' });

let n = 0;
function eq(a, e, msg) { assert.strictEqual(a, e, msg + ` (got ${JSON.stringify(a)}, want ${JSON.stringify(e)})`); n++; }
function deep(a, e, msg) { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), e, msg + ` (got ${JSON.stringify(a)})`); n++; }
function ok(v, msg) { assert.ok(v, msg); n++; }

// ── Title builder ────────────────────────────────────────────────────
eq(seo.buildShopTitle({ name: 'Sharma Sweets', shopType: 'restaurant', area: 'Civil Lines', city: 'Gorakhpur' }),
  'Sharma Sweets — Restaurant in Civil Lines, Gorakhpur | ShopBill Pro', 'title type+area+city');
eq(seo.buildShopTitle({ name: 'Glow Studio', shopType: 'salon', businessSubtype: 'Bridal Makeup Studio', city: 'Lucknow' }),
  'Glow Studio — Bridal Makeup Studio in Lucknow | ShopBill Pro', 'subtype beats shop_type');
eq(seo.buildShopTitle({ name: 'City Gym', shopType: 'gym' }),
  'City Gym — Gym | ShopBill Pro', 'title no location');
eq(seo.buildShopTitle({ name: 'Mystery Shop', city: 'Patna' }),
  'Mystery Shop in Patna | ShopBill Pro', 'title no type');
eq(seo.buildShopTitle({ name: 'Solo Shop' }), 'Solo Shop | ShopBill Pro', 'title bare');
eq(seo.buildShopTitle({ name: 'A Store', shopType: 'kirana', area: 'Gorakhpur', city: 'Gorakhpur' }),
  'A Store — Kirana Store in Gorakhpur | ShopBill Pro', 'area==city deduped');
eq(seo.businessTypeLabel('cloud_kitchen'), 'Cloud Kitchen', 'label map');
eq(seo.businessTypeLabel('some_new_type'), 'Some New Type', 'unknown type humanized');
eq(seo.businessTypeLabel('', '', 'home_services'), 'Home Services', 'sector fallback');
ok(seo.buildShopTitle({ name: 'Very Long Named Restaurant And Banquet Hall', shopType: 'restaurant', area: 'Some Very Long Area Name', city: 'Gorakhpur' }).length <= 80,
  'long title drops area');

// ── Description builder ──────────────────────────────────────────────
eq(seo.buildShopDescription({ name: 'Sharma Sweets', shopType: 'restaurant', area: 'Civil Lines', city: 'Gorakhpur', phone: '+91 98765 43210' }),
  'Sharma Sweets is a Restaurant in Civil Lines, Gorakhpur. Call +91 98765 43210 for timings, services and directions.',
  'fallback desc type+city+phone CTA');
ok(seo.buildShopDescription({ name: 'X', shopType: 'cafe', city: 'Delhi', offersText: 'Flat 20% off on weekdays' })
  .includes('Flat 20% off on weekdays.'), 'offers in fallback desc');
eq(seo.buildShopDescription({ name: 'X', tagline: 'Best thali in town', city: 'Gorakhpur', phone: '9999999999' }),
  'Best thali in town. Visit us in Gorakhpur. Call 9999999999.', 'tagline kept + location + phone');
eq(seo.buildShopDescription({ name: 'X', tagline: 'Gorakhpur ka best khana.' , city: 'Gorakhpur' }),
  'Gorakhpur ka best khana.', 'no duplicate city append');
ok(seo.buildShopDescription({ name: 'X', tagline: 'word '.repeat(60) }).length <= 160, 'desc capped 160');
eq(seo.buildShopDescription({ name: 'Plain Shop' }),
  'Plain Shop. See contact details, address and opening hours.', 'desc no data');

// ── URL validation / sameAs ──────────────────────────────────────────
eq(seo.validHttpUrl('https://instagram.com/shop'), 'https://instagram.com/shop', 'valid https');
eq(seo.validHttpUrl('www.facebook.com/shop'), 'https://www.facebook.com/shop', 'www upgraded');
eq(seo.validHttpUrl('javascript:alert(1)'), '', 'javascript: rejected');
eq(seo.validHttpUrl('data:text/html,hi'), '', 'data: rejected');
eq(seo.validHttpUrl('not a url'), '', 'spaces rejected');
eq(seo.validHttpUrl('https://nodot/path'), '', 'no TLD rejected');
eq(seo.validHttpUrl('https://user:pass@example.com/'), '', 'credentials rejected');
eq(seo.validHttpUrl(''), '', 'empty rejected');
eq(seo.validHttpUrl(null), '', 'null rejected');
deep(seo.collectSameAs({
  google_business_url: 'https://g.page/sharma-sweets',
  instagram_url: 'https://instagram.com/sharma',
  facebook: 'javascript:alert(1)',
  youtube_url: 'www.youtube.com/@sharma',
  socials: { instagram: 'https://instagram.com/sharma' }, // dupe
}), ['https://g.page/sharma-sweets', 'https://instagram.com/sharma', 'https://www.youtube.com/@sharma'],
  'sameAs valid-only, deduped, order GBP>IG>YT');
deep(seo.collectSameAs({}), [], 'sameAs empty');
deep(seo.collectSameAs(null), [], 'sameAs null-safe');

// ── Geo ──────────────────────────────────────────────────────────────
deep(seo.parseGeo('26.7606', 83.3732), { latitude: 26.7606, longitude: 83.3732 }, 'geo strings ok');
eq(seo.parseGeo(0, 0), null, 'geo 0,0 rejected');
eq(seo.parseGeo(91, 80), null, 'geo lat range');
eq(seo.parseGeo('abc', 80), null, 'geo NaN rejected');
eq(seo.parseGeo('', 80), null, 'geo empty rejected');

// ── Opening hours parser ─────────────────────────────────────────────
deep(seo.parseOpeningHours('Mon-Sat 10AM-9PM'),
  [{ '@type': 'OpeningHoursSpecification',
     dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
     opens: '10:00', closes: '21:00' }], 'Mon-Sat 10AM-9PM');
deep(seo.parseOpeningHours('Monday to Saturday: 10:00 AM – 9:30 PM')[0].closes, '21:30', 'long form + minutes');
deep(seo.parseOpeningHours('Daily 9am-10pm')[0].dayOfWeek.length, 7, 'daily = 7 days');
deep(seo.parseOpeningHours('Mon-Fri 10-8, Sat 10-6, Sun closed').map(s => [s.dayOfWeek.length, s.opens, s.closes]),
  [[5, '10:00', '20:00'], [1, '10:00', '18:00']], 'multi-segment, shorthand pm, closed skipped');
deep(seo.parseOpeningHours('24x7')[0], { '@type': 'OpeningHoursSpecification',
  dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  opens: '00:00', closes: '23:59' }, '24x7');
deep(seo.parseOpeningHours('Fri-Mon 11AM-11PM')[0].dayOfWeek,
  ['Friday', 'Saturday', 'Sunday', 'Monday'], 'wrapping day range');
eq(seo.parseOpeningHours('10 AM - 9 PM'), null, 'no days -> not assumed daily');
eq(seo.parseOpeningHours('Whenever we feel like it'), null, 'garbage -> null');
eq(seo.parseOpeningHours(''), null, 'empty -> null');
eq(seo.parseOpeningHours('Mon-Funday 10-9'), null, 'bad day -> null');
eq(seo.parseOpeningHours('Mon 25:00-26:00'), null, 'bad hour -> null');

// ── extractSeoFields (defensive, new + legacy shapes) ────────────────
const full = seo.extractSeoFields({
  shop_name: 'Legacy Name', shop_type: 'restaurant',
  content: {
    name: 'Sharma Sweets', area: 'Civil Lines', city: 'Gorakhpur',
    state: 'Uttar Pradesh', pincode: '273001', address: '12 MG Road',
    phone: '+91 98765 43210', hours: 'Mon-Sun 9AM-10PM',
    geo_lat: '26.7606', geo_lng: '83.3732',
    google_business_url: 'https://g.page/sharma',
    instagram_url: 'https://instagram.com/sharma',
    offers_text: 'Free home delivery above ₹499',
    business_subtype: 'Sweet Shop', sector: 'food',
    price_range: '₹200–₹600',
  },
});
eq(full.label, 'Sweet Shop', 'extract subtype label');
eq(full.postalCode, '273001', 'extract pincode alias');
deep(full.geo, { latitude: 26.7606, longitude: 83.3732 }, 'extract geo');
eq(full.mapsUrl, 'https://g.page/sharma', 'extract GBP url');
eq(full.sameAs.length, 2, 'extract sameAs GBP+IG');

const legacy = seo.extractSeoFields({ shop_name: 'Old Shop', shop_type: 'kirana',
  content: { name: 'Old Shop', city: 'Basti', phone: '12345' } });
eq(legacy.area, '', 'legacy no area');
eq(legacy.geo, null, 'legacy no geo');
deep(legacy.sameAs, [], 'legacy no sameAs');
eq(seo.buildShopTitle(legacy), 'Old Shop — Kirana Store in Basti | ShopBill Pro', 'legacy title still improves');
eq(seo.extractSeoFields(null).name, 'Shop', 'null shop safe');
eq(seo.extractSeoFields({ content: '{"name":"JSON Shop","city":"Agra"}' }).city, 'Agra', 'string content parsed');

// ── JSON-LD ──────────────────────────────────────────────────────────
const url = 'https://app.shopbillpro.in/s/sharma-sweets';
const ld = seo.buildLocalBusinessJsonLd(full, 'Restaurant', url, 'desc');
eq(ld['@type'], 'Restaurant', 'ld type');
eq(ld.address.postalCode, '273001', 'ld postalCode');
eq(ld.address.addressRegion, 'Uttar Pradesh', 'ld addressRegion');
eq(ld.address.addressLocality, 'Gorakhpur', 'ld locality');
eq(ld.address.streetAddress, '12 MG Road, Civil Lines', 'ld street + area');
deep(ld.geo, { '@type': 'GeoCoordinates', latitude: 26.7606, longitude: 83.3732 }, 'ld geo');
eq(ld.hasMap, 'https://g.page/sharma', 'ld hasMap');
deep(ld.sameAs, ['https://g.page/sharma', 'https://instagram.com/sharma'], 'ld sameAs');
eq(ld.priceRange, '₹200–₹600', 'ld priceRange only from data');
eq(ld.openingHoursSpecification[0].opens, '09:00', 'ld hours spec parsed');
ok(!('openingHours' in ld), 'no raw openingHours when spec parsed');

const ldLegacy = seo.buildLocalBusinessJsonLd(
  seo.extractSeoFields({ shop_type: 'kirana', content: { name: 'Old', hours: 'Subah se raat tak' } }),
  'GroceryStore', url, '');
eq(ldLegacy.openingHours, 'Subah se raat tak', 'unparseable hours kept as fallback');
ok(!('geo' in ldLegacy) && !('sameAs' in ldLegacy) && !('priceRange' in ldLegacy) && !('hasMap' in ldLegacy),
  'no invented ld fields for legacy shop');

const crumb = seo.buildBreadcrumbJsonLd(full, url, 'https://shopbillpro.in/');
eq(crumb['@type'], 'BreadcrumbList', 'breadcrumb type');
deep(crumb.itemListElement.map(i => [i.position, i.name, i.item]),
  [[1, 'ShopBill Pro', 'https://shopbillpro.in/'], [2, 'Sharma Sweets', url]], 'breadcrumb items');

ok(!seo.safeJsonLdStringify({ name: '</script><script>alert(1)</script>' }).includes('</script>'),
  'json-ld cannot break out of script tag');
eq(seo.ROBOTS_META, 'index, follow, max-image-preview:large', 'robots meta');
eq(seo.OG_LOCALE, 'en_IN', 'og locale');

// ── Wiring: shop-page imports helpers, weak title gone ───────────────
const shopPage = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'shop-page', 'index.ts'), 'utf8');
ok(shopPage.includes('from "../_shared/shop-seo.ts"'), 'shop-page imports shared helpers');
ok(!shopPage.includes('· ShopBill Pro'), 'weak title removed');
ok(shopPage.includes('og:locale') && shopPage.includes('ROBOTS_META'), 'robots + og:locale wired');
const sitemap = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'shop-sitemap', 'index.ts'), 'utf8');
ok(sitemap.includes('<lastmod>') && sitemap.includes('<changefreq>weekly</changefreq>') &&
   sitemap.includes('<priority>0.8</priority>'), 'sitemap lastmod/weekly/0.8');
ok(sitemap.includes('https://app.shopbillpro.in'), 'sitemap host matches canonical');

console.log(`PASS ${n} assertions`);
