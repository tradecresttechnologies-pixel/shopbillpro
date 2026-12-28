/* Sector premium themes tests. Run: node tests/builder-themes.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../lib/sector-themes.js');
let n = 0;
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg + ` (got ${actual}, want ${expected})`); n++; }
function ok(cond, msg) { assert.ok(cond, msg); n++; }

// ── 9 themes, complete and distinct ──────────────────────────────────
const EXPECTED = ['restaurant', 'retail', 'salon', 'healthcare', 'education',
                  'services', 'wholesale', 'hospitality', 'online_brand'];
eq(T.SECTORS.length, 9, 'nine sectors');
EXPECTED.forEach(s => ok(T.THEMES[s], 'theme exists: ' + s));

const accents = EXPECTED.map(s => T.THEMES[s].palette.accent);
eq(new Set(accents).size, 9, 'all accent colours distinct');
const labels = EXPECTED.map(s => T.THEMES[s].cta.label);
eq(new Set(labels).size, 9, 'all CTA labels distinct');
const heroes = EXPECTED.map(s => T.THEMES[s].heroLayout);
eq(new Set(heroes).size, 9, 'all hero layouts distinct');

const ACTIONS = ['order_whatsapp', 'call', 'book_appointment', 'enquire', 'catalogue'];
EXPECTED.forEach(s => {
  const t = T.THEMES[s];
  eq(t.sector, s, s + ' sector key');
  ['accent', 'accent2', 'ink', 'surface', 'soft'].forEach(k =>
    ok(/^#[0-9A-F]{6}$/i.test(t.palette[k]), s + ' palette.' + k + ' is a hex colour'));
  ok(ACTIONS.includes(t.cta.action), s + ' CTA action is a known type: ' + t.cta.action);
  ok(t.sectionOrder[0] === 'hero' && t.sectionOrder.includes('contact'),
     s + ' section order starts at hero and ends with contact reachable');
  ok(t.trustChips.length >= 3, s + ' has trust chips');
  t.trustChips.forEach(c => ok(c.key && c.label, s + ' chip has key+label'));
  // No fake social proof anywhere in theme copy.
  const copy = JSON.stringify(t).toLowerCase();
  ['rating', 'testimonial', 'reviews', 'customers served', 'best in', 'no. 1', 'number one']
    .forEach(w => ok(!copy.includes(w), s + ' makes no fake claim: ' + w));
});

// ── Mapping: shop_type slugs -> sector, retail fallback ─────────────
const CASES = {
  kirana: 'retail', grocery_store: 'retail', electronics: 'retail', retail: 'retail',
  cafe: 'restaurant', restaurant: 'restaurant', bakery: 'restaurant',
  cloud_kitchen: 'restaurant', food: 'restaurant',
  salon: 'salon', beauty_parlour: 'salon', spa: 'salon',
  dentist: 'healthcare', dental_clinic: 'healthcare', pharmacy: 'healthcare',
  clinic: 'healthcare', hospital: 'healthcare',
  coaching: 'education', tuition: 'education', school: 'education',
  plumber: 'services', repair_service: 'services', laundry: 'services',
  wholesale: 'wholesale', wholesale_grocery: 'wholesale', distributor: 'wholesale',
  hotel: 'hospitality', resort: 'hospitality', pg_hostel: 'hospitality',
  hospitality: 'hospitality',
  online_brand: 'online_brand', d2c_brand: 'online_brand', ecommerce: 'online_brand',
  // Normalisation + fallback
  'Cafe': 'restaurant', ' wholesale-trader ': 'wholesale',
  '': 'retail', 'something_unknown': 'retail'
};
Object.entries(CASES).forEach(([slug, sector]) =>
  eq(T.themeForSector(slug).sector, sector, `map ${JSON.stringify(slug)} -> ${sector}`));
eq(T.themeForSector(null).sector, 'retail', 'null falls back to retail');
eq(T.themeForSector(undefined).sector, 'retail', 'undefined falls back to retail');
eq(T.themeForSector({ shop_type: 'cafe' }).sector, 'restaurant', 'shop record shop_type');
eq(T.themeForSector({ business_type: 'food' }).sector, 'restaurant', 'builder business_type food');
eq(T.themeForSector({ content: { shop_type: 'hotel' } }).sector, 'hospitality', 'content shop_type');

// ── ctaFor: WhatsApp format, phone fallback, null without data ──────
const shop = { shop_name: 'Sharma Store', content: { whatsapp: '98765 43210', phone: '9876543210' } };
let cta = T.ctaFor(T.THEMES.restaurant, shop);
eq(cta.label, 'Order on WhatsApp', 'restaurant CTA label');
eq(cta.action, 'order_whatsapp', 'restaurant CTA action');
ok(cta.href.startsWith('https://wa.me/919876543210?text='), 'wa.me href, 91 prefixed: ' + cta.href);
ok(decodeURIComponent(cta.href.split('?text=')[1]).includes('Sharma Store'), 'message names the shop');

cta = T.ctaFor(T.THEMES.wholesale, { content: { whatsapp: '+91 98765 43210' } });
ok(cta.href.startsWith('https://wa.me/919876543210?text='), 'country code not doubled: ' + cta.href);
ok(decodeURIComponent(cta.href).includes('catalogue'), 'catalogue message');

cta = T.ctaFor(T.THEMES.services, shop);
eq(cta.href, 'tel:9876543210', 'call action dials the phone');
eq(cta.label, 'Call for Service', 'services CTA label');

cta = T.ctaFor(T.THEMES.services, { content: { whatsapp: '9876543210' } });
ok(cta.href.startsWith('https://wa.me/919876543210'), 'call action falls back to WhatsApp');
eq(cta.label, 'Chat on WhatsApp', 'fallback label matches channel');

eq(T.ctaFor(T.THEMES.salon, { content: {} }), null, 'no number -> null CTA');
eq(T.ctaFor(T.THEMES.salon, null), null, 'no shop data -> null CTA');
eq(T.ctaFor(T.THEMES.salon, { content: { whatsapp: '12345' } }), null, 'short number -> null CTA');
eq(T.ctaFor(null, shop), null, 'no theme -> null CTA');

// ── Trust chips are gated by the shop's own data ────────────────────
eq(T.trustChipsFor(T.THEMES.retail, { content: {} }).length, 0, 'no data -> no chips');
let chips = T.trustChipsFor(T.THEMES.retail,
  { content: { upi: 'shop@okhdfc', hours: '9 AM - 9 PM' } }).map(c => c.label);
ok(chips.includes('UPI Accepted'), 'UPI chip only with a UPI id');
ok(!chips.includes('GST Invoice Available'), 'GST chip hidden without GSTIN');
chips = T.trustChipsFor(T.THEMES.wholesale,
  { content: { gst_number: '09ABCDE1234F1Z5' } }).map(c => c.label);
eq(chips.join(','), 'GST Invoice Available', 'GST chip with GSTIN');

// ── applySectorTheme against a fake document ────────────────────────
function fakeDoc() {
  const vars = {}; const attrs = {}; const bodyAttrs = {};
  return {
    _vars: vars, _attrs: attrs, _bodyAttrs: bodyAttrs,
    documentElement: {
      style: {
        setProperty: (k, v) => { vars[k] = v; },
        getPropertyValue: k => vars[k] || ''
      },
      setAttribute: (k, v) => { attrs[k] = v; }
    },
    body: { setAttribute: (k, v) => { bodyAttrs[k] = v; } }
  };
}
let doc = fakeDoc();
eq(T.applySectorTheme(doc, T.THEMES.salon), T.THEMES.salon, 'apply returns theme');
eq(doc._vars['--sbp-sector-accent'], T.THEMES.salon.palette.accent, 'sector accent var set');
eq(doc._vars['--sbp-sector-surface'], T.THEMES.salon.palette.surface, 'sector surface var set');
eq(doc._vars['--acc'], T.THEMES.salon.palette.accent, 'legacy --acc alias set');
eq(doc._attrs['data-sector'], 'salon', 'data-sector on <html>');
eq(doc._attrs['data-hero-layout'], 'editorial', 'data-hero-layout on <html>');
eq(doc._bodyAttrs['data-sector'], 'salon', 'data-sector on <body>');

// An owner-picked inline colour is not overridden.
doc = fakeDoc();
doc.documentElement.style.setProperty('--acc', '#123456');
T.applySectorTheme(doc, T.THEMES.salon);
eq(doc._vars['--acc'], '#123456', 'existing inline --acc preserved');
eq(doc._vars['--sbp-sector-accent'], T.THEMES.salon.palette.accent, 'sector var still set');

eq(T.applySectorTheme(null, T.THEMES.salon), null, 'null document -> null, no throw');
eq(T.applySectorTheme(fakeDoc(), null), null, 'null theme -> null, no throw');

// ── Hooks are present and guarded in the two render files ───────────
const root = path.join(__dirname, '..');
const live = fs.readFileSync(path.join(root, 'lib', 'live-site.js'), 'utf8');
ok(live.includes('window.SBPSectorThemes'), 'live-site feature-detects sector themes');
ok(live.includes('applySectorTheme(shop)'), 'live-site applies theme after shop loads');
const sHtml = fs.readFileSync(path.join(root, 's.html'), 'utf8');
ok(sHtml.includes('/lib/sector-themes.js'), 's.html loads sector-themes.js');
ok(sHtml.indexOf("origin + '/lib/sector-themes.js") !== -1 &&
   sHtml.indexOf("origin + '/lib/sector-themes.js") < sHtml.indexOf("origin + '/lib/live-site.js"),
   'iframe loads sector themes before live-site.js');
['<header class="psp-hero">', '<main>', '<footer class="psp-foot">',
 'aria-label="Breadcrumb"', 'aria-current="page"'].forEach(mark =>
  ok(sHtml.includes(mark), 's.html landmark present: ' + mark));

console.log(`builder-themes: ${n} assertions passed`);
