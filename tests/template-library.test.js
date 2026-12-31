'use strict';
/* High-class website template library: 8 distinct layouts owner chooses.
   Vinay 2026-12-31. Run: node tests/template-library.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../lib/template-library.js');
const B = require('../lib/pharmacy-builder.js');
const G = require('../lib/builder-generate.js');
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

// ── Catalog: 8 distinct layouts, not just colours ────────────────────
eq(L.TEMPLATES.length, 8, '8 templates');
const ids = L.TEMPLATES.map(t => t.id);
eq(new Set(ids).size, 8, 'unique ids');
['modern-tech-glass','classic-trust','minimal-clean','bold-hero','compact-catalog',
 'premium-dark','friendly-neighbourhood','luxury-serif'].forEach(id =>
  ok(ids.includes(id), 'template ' + id));
L.TEMPLATES.forEach(t => {
  ok(t.label && t.bestFor && t.desc && t.mock && t.theme, t.id + ' gallery metadata');
  ok(t.sectors.length && t.styles.length, t.id + ' filter tags');
  ok(t.layout.hero && t.layout.typography && t.layout.density && t.layout.cards, t.id + ' layout spec');
  eq(t.order.length, 6, t.id + ' full section order');
  eq(new Set(t.order).size, 6, t.id + ' order unique');
});
ok(new Set(L.TEMPLATES.map(t => t.order.join(','))).size >= 6, 'section orders genuinely differ');
ok(new Set(L.TEMPLATES.map(t => t.layout.hero)).size === 8, 'heroes genuinely differ');
eq(L.canonicalTemplate('bold'), 'bold-hero', 'alias bold');
eq(L.canonicalTemplate('elegant'), 'luxury-serif', 'alias elegant');
eq(L.canonicalTemplate('bogus'), 'modern-tech-glass', 'unknown falls back');
eq(L.defaultForSector('pharmacy'), 'modern-tech-glass', 'pharmacy default');
eq(L.defaultForSector('restaurant'), 'bold-hero', 'restaurant default');
eq(L.defaultForSector('wholesale'), 'compact-catalog', 'wholesale default');
ok(L.filterTemplates('pharmacy').length >= 5, 'pharmacy filter');
ok(L.filterTemplates('dark').some(t => t.id === 'premium-dark'), 'style filter');
eq(L.filterTemplates('all').length, 8, 'all filter');
ok(L.aiDirection('compact-catalog').includes('Compact Catalog'), 'AI direction names template');

// ── Every template renders compliant EN+HI pharmacy site ─────────────
ids.forEach(id => {
  const p = { ...profile, template: id };
  eq(B.normalizeProfile(p).template, id, id + ' choice persists in profile');
  const html = B.renderPreviewHtml(p, snap,
    { inlineCss: read('lib/pharmacy-public.css'), gallery: ['https://x/shop1.jpg'] });
  ok(html.includes('pp-template-' + id), id + ' body class');
  ok(html.includes('data-template="' + id + '"'), id + ' data attr');
  ok(html.includes('UP-GKP-20-TEST-2026-001') && html.includes('UP-GKP-21-TEST-2026-002'), id + ' licences');
  ok(html.includes('Anita Sharma') && html.includes('UP-PC-TEST-54321'), id + ' pharmacist');
  ok(html.includes('Ramesh Sharma'), id + ' licence holder');
  ok(html.includes('data-lang="hi"') && html.includes('हिंदी'), id + ' Hindi toggle');
  ok(html.includes('id="ppOpenStatus"') && html.includes('Asia/Kolkata'), id + ' IST open status');
  ok(html.includes('https://wa.me/919876543210') && html.includes('tel:+919876543210'), id + ' WhatsApp/Call');
  ok(html.includes('Directions'), id + ' Directions');
  ok(html.includes('pp-gallery'), id + ' gallery carousel');
  ok(html.includes('<img src="https://cdn.example.com/para.jpg"'), id + ' medicine photo');
  ok(html.includes('pp-med-photo-fallback'), id + ' initials tile when no photo');
  ok(html.includes('not an online medicine store'), id + ' disclaimer');
  ok(!/add to cart/i.test(html.replace(/<script[\s\S]*?<\/script>/gi, '')), id + ' no add-to-cart');
  eq(B.leakedI18nKeys(html).length, 0, id + ' no placeholder keys');
  eq(B.validateGeneratedHtml(html, p, snap).length, 0, id + ' guardrail clean');
  ok(B.buildAiPromptSpec(p, snap).includes(L.getTemplate(id).label), id + ' AI prompt follows template');
});
// Distinct section order actually applied
const compact = B.renderPreviewHtml({ ...profile, template: 'compact-catalog' }, snap, {});
ok(compact.indexOf('id="stock"') < compact.indexOf('What We Offer'), 'compact stock first');
const classic = B.renderPreviewHtml({ ...profile, template: 'classic-trust' }, snap, {});
ok(classic.indexOf('Registered Pharmacist') < classic.indexOf('What We Offer'), 'classic trust first');
const modern = B.renderPreviewHtml({ ...profile, template: 'modern-tech-glass' }, snap, {});
ok(modern.indexOf('What We Offer') < modern.indexOf('id="stock"'), 'modern services before stock');
ok(B.renderPreviewHtml({ ...profile, template: 'premium-dark' }, snap, {}).includes('pp-dark'), 'premium dark class');
ok(L.pharmacyCss('luxury-serif').includes('Georgia'), 'luxury serif typography');
ok(L.pharmacyCss('bold-hero').includes('uppercase'), 'bold hero typography');
eq(B.normalizeProfile({ ...profile, template: 'bogus' }).template, 'modern-tech-glass', 'bogus template safe');
eq(B.normalizeProfile(profile).template, 'modern-tech-glass', 'old profile defaults modern');

// ── Generic shop templates ───────────────────────────────────────────
ids.forEach(id => {
  const html = G.buildTemplateHtml({ template: id, shopName: 'City Salon',
    headline: 'Best Haircut', description: 'Premium salon', phone: '9876543210',
    whatsapp: '9876543210', address: 'Civil Lines', hours: '9 AM - 9 PM',
    services: ['Haircut'], gallery: ['https://x/salon.jpg'],
    products: [{ name: 'Hair Spa', price: 499 }, { name: 'Facial', photoUrl: 'https://x/f.jpg' }] });
  ok(html.includes('tpl-' + id), id + ' generic class');
  ok(html.includes('City Salon') && html.includes('Haircut'), id + ' generic content');
  ok(html.includes('data-lang="hi"'), id + ' generic Hindi toggle');
  ok(html.includes('tile'), id + ' generic initials tile');
});
const gCompact = G.buildTemplateHtml({ template: 'compact-catalog', shopName: 'Shop',
  services: ['Service A'], products: [{ name: 'Product A' }] });
ok(gCompact.indexOf('Our Products') < gCompact.indexOf('Our Services'), 'generic compact products first');

// ── Gallery UI + persistence wiring ──────────────────────────────────
const wb = read('website-builder.html');
ok(wb.includes('id="tpl-gallery"'), 'gallery container');
ok(wb.includes('id="tpl-filters"'), 'gallery filters');
ok(wb.includes('Website Template Library'), 'gallery heading');
ok(wb.includes('lib/template-library.js'), 'library loaded');
ok(wb.includes('renderTemplateGallery') && wb.includes('selectWebsiteTemplate'), 'gallery render/select');
ok(wb.includes('Best for:'), 'best-for label');
ok(wb.includes('website_template:    _websiteTemplate'), 'choice saved to content');
ok(wb.includes('website_template:  _websiteTemplate'), 'choice saved to draft');
ok(wb.includes('c.website_template') && wb.includes('d.website_template'), 'choice restored');
ok(wb.includes('template: _websiteTemplate'), 'template passed to renderers');
ok(wb.includes('template_id:'), 'template sent to AI');
ok(wb.includes('_templateDirty'), 'push live publishes chosen template');
const edge = read('supabase/functions/generate-ai-website/index.ts');
ok(edge.includes('TEMPLATE_DIRECTIONS') && edge.includes('templateDirectionBlock'), 'edge AI template direction');
ids.forEach(id => ok(edge.includes('"' + id + '"'), 'edge knows ' + id));

console.log('template-library: ' + n + ' assertions passed');
