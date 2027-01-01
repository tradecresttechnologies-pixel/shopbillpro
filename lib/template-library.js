/* ShopBillPro Website Template Library (UMD, no dependencies).
 * High-class distinct layouts (not just colours) the owner chooses by
 * preference. Each template = different hero, section order, card style,
 * typography and density. Shared by website-builder.html (gallery),
 * lib/pharmacy-builder.js + lib/builder-generate.js (rendering) and tests.
 * Template mode is never blocked by AI quota/key: rendering is local. */
(function (root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SBPTemplateLibrary = factory();
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  /* order: pharmacy section keys. Generic order derived in builder-generate. */
  var TEMPLATES = [
    { id: 'modern-tech-glass', label: 'Modern Tech Glass',
      bestFor: 'Pharmacy · Retail · Services', sectors: ['pharmacy', 'retail', 'services', 'healthcare'],
      styles: ['modern', 'tech', 'glass'], theme: 'teal-medical',
      desc: 'Gradient-mesh hero, glass badges, rounded premium cards.',
      mock: 'radial-gradient(90px 50px at 85% 0%,rgba(20,217,176,.85),transparent),linear-gradient(140deg,#0ca678,#06283d)',
      layout: { hero: 'gradient mesh, left aligned', typography: 'modern sans', density: 'comfortable', cards: 'glass rounded' },
      order: ['services', 'gallery', 'trust', 'stock', 'visit', 'faq'] },
    { id: 'classic-trust', label: 'Classic Trust',
      bestFor: 'Pharmacy · Clinic · Wholesale', sectors: ['pharmacy', 'healthcare', 'wholesale'],
      styles: ['classic', 'trust', 'formal'], theme: 'teal-medical',
      desc: 'Licence and pharmacist first. Calm, formal, inspector-friendly.',
      mock: 'linear-gradient(140deg,#e6f6f1,#0a7c72 55%,#06283d)',
      layout: { hero: 'light trust banner', typography: 'serif headings', density: 'comfortable', cards: 'flat bordered' },
      order: ['trust', 'services', 'stock', 'gallery', 'visit', 'faq'] },
    { id: 'minimal-clean', label: 'Minimal Clean',
      bestFor: 'Clinic · Salon · Education', sectors: ['healthcare', 'salon', 'education', 'pharmacy'],
      styles: ['minimal', 'clean', 'light'], theme: 'emerald-fresh',
      desc: 'White space, small type, no decoration. Fast and quiet.',
      mock: 'linear-gradient(140deg,#ffffff,#d7e8e4 60%,#0a7c72)',
      layout: { hero: 'plain white, compact', typography: 'light sans', density: 'airy', cards: 'flat, no shadow' },
      order: ['services', 'stock', 'trust', 'faq', 'visit', 'gallery'] },
    { id: 'bold-hero', label: 'Bold Hero',
      bestFor: 'Restaurant · Retail · Salon', sectors: ['restaurant', 'retail', 'salon', 'food'],
      styles: ['bold', 'big', 'poster'], theme: 'royal-indigo',
      desc: 'Huge poster headline, gallery early, strong call buttons.',
      mock: 'radial-gradient(100px 60px at 15% 0%,rgba(255,209,102,.9),transparent),linear-gradient(140deg,#7c3aed,#1e1b4b)',
      layout: { hero: 'full-height poster, uppercase', typography: 'extra-bold display', density: 'spacious', cards: 'large radius' },
      order: ['gallery', 'services', 'stock', 'trust', 'visit', 'faq'] },
    { id: 'compact-catalog', label: 'Compact Catalog',
      bestFor: 'Pharmacy · Wholesale · Retail', sectors: ['pharmacy', 'wholesale', 'retail'],
      styles: ['compact', 'catalog', 'stock-first'], theme: 'teal-medical',
      desc: 'Stock list first, slim hero, dense cards for quick search.',
      mock: 'linear-gradient(140deg,#0a3d57,#0ca678)',
      layout: { hero: 'slim strip', typography: 'compact sans', density: 'dense', cards: 'small grid tiles' },
      order: ['stock', 'services', 'trust', 'visit', 'faq', 'gallery'] },
    { id: 'premium-dark', label: 'Premium Dark',
      bestFor: 'Pharmacy · Tech · Hotel', sectors: ['pharmacy', 'services', 'hospitality', 'retail'],
      styles: ['dark', 'premium', 'neon'], theme: 'midnight-tech',
      desc: 'Dark glass, neon accent, gallery and stock up front.',
      mock: 'radial-gradient(90px 50px at 85% 0%,rgba(34,211,238,.9),transparent),linear-gradient(140deg,#2563eb,#070b1e)',
      layout: { hero: 'dark neon glass', typography: 'modern sans, light on dark', density: 'comfortable', cards: 'dark glass' },
      order: ['gallery', 'stock', 'services', 'trust', 'visit', 'faq'] },
    { id: 'friendly-neighbourhood', label: 'Friendly Neighbourhood',
      bestFor: 'Medical Store · Kirana · Restaurant', sectors: ['pharmacy', 'retail', 'restaurant', 'food'],
      styles: ['friendly', 'warm', 'rounded'], theme: 'emerald-fresh',
      desc: 'Warm colours, extra-rounded cards, visit details early.',
      mock: 'radial-gradient(90px 50px at 85% 0%,rgba(255,183,77,.9),transparent),linear-gradient(140deg,#34d399,#065f46)',
      layout: { hero: 'warm rounded banner', typography: 'friendly rounded sans', density: 'comfortable', cards: 'extra rounded' },
      order: ['services', 'gallery', 'visit', 'stock', 'trust', 'faq'] },
    { id: 'luxury-serif', label: 'Luxury Serif',
      bestFor: 'Hotel · Salon · Premium Retail', sectors: ['hospitality', 'salon', 'retail', 'pharmacy'],
      styles: ['luxury', 'serif', 'elegant'], theme: 'royal-indigo',
      desc: 'Centred serif hero, gold accents, editorial spacing.',
      mock: 'radial-gradient(90px 50px at 50% 0%,rgba(201,162,75,.85),transparent),linear-gradient(140deg,#312e81,#120f38)',
      layout: { hero: 'centred editorial', typography: 'Georgia serif', density: 'spacious', cards: 'sharp, gold line' },
      order: ['trust', 'gallery', 'services', 'stock', 'visit', 'faq'] }
  ];
  var BY_ID = {};
  TEMPLATES.forEach(function (t) { BY_ID[t.id] = t; });
  var ALIASES = { modern: 'modern-tech-glass', tech: 'modern-tech-glass', glass: 'modern-tech-glass',
    classic: 'classic-trust', trust: 'classic-trust', minimal: 'minimal-clean', minimalist: 'minimal-clean',
    clean: 'minimal-clean', bold: 'bold-hero', catalog: 'compact-catalog', compact: 'compact-catalog',
    dark: 'premium-dark', friendly: 'friendly-neighbourhood', luxury: 'luxury-serif',
    serif: 'luxury-serif', elegant: 'luxury-serif', playful: 'friendly-neighbourhood' };

  function canonicalTemplate(id) {
    var t = String(id == null ? '' : id).trim().toLowerCase();
    if (BY_ID[t]) return t;
    return ALIASES[t] || 'modern-tech-glass';
  }
  function getTemplate(id) { return BY_ID[canonicalTemplate(id)]; }
  function defaultForSector(sector) {
    var s = String(sector || '').toLowerCase();
    if (/pharmacy|medical|health/.test(s)) return 'modern-tech-glass';
    if (/restaurant|food|cafe/.test(s)) return 'bold-hero';
    if (/hotel|hospitality|salon|beauty/.test(s)) return 'luxury-serif';
    if (/wholesale/.test(s)) return 'compact-catalog';
    if (/retail|kirana|shop/.test(s)) return 'friendly-neighbourhood';
    return 'modern-tech-glass';
  }
  /* filter: 'all' | sector | style tag */
  function filterTemplates(filter) {
    var f = String(filter || 'all').toLowerCase();
    if (!f || f === 'all') return TEMPLATES.slice();
    return TEMPLATES.filter(function (t) {
      return t.sectors.indexOf(f) >= 0 || t.styles.indexOf(f) >= 0;
    });
  }
  function aiDirection(id) {
    var t = getTemplate(id);
    return 'Owner-chosen website template: ' + t.label + ' (' + t.id + '). Layout direction: hero = ' +
      t.layout.hero + '; typography = ' + t.layout.typography + '; density = ' + t.layout.density +
      '; cards = ' + t.layout.cards + '; section order after hero = ' + t.order.join(' → ') +
      ' (trust = licence/pharmacist, stock = weekly stock list). Follow this layout closely; ' +
      'it is a design direction only — all compliance, bilingual and exact-data rules still apply.';
  }

  /* Per-template layout CSS for the pharmacy design system (pp-* classes).
   * Markup/compliance/Hindi/open-status identical in every template;
   * only presentation + section order change. */
  function pharmacyCss(id) {
    var t = canonicalTemplate(id), c = '.pp-template-' + t + ' ';
    var map = {
      'modern-tech-glass': '',
      'classic-trust': c + '.pp-hero{background:linear-gradient(125deg,#e6f6f1,#ffffff 70%);color:var(--ink)}' +
        c + '.pp-hero .pp-eyebrow{color:var(--teal)}' + c + '.pp-hero-sub{color:var(--ink2)}' +
        c + '.pp-hero h1,' + c + '.pp-h2{font-family:Georgia,"Times New Roman",serif;font-weight:600}' +
        c + '.pp-badge{background:#fff;border-color:var(--line);color:var(--ink)}' +
        c + '.pp-lic-strip{background:var(--navy)}' + c + '.pp-card{border-radius:8px;box-shadow:none}' + c + '.pp-med-card{border-radius:10px}' + c + '.pp-med-photo{border-radius:7px}' +
        c + '.pp-btn{border-radius:8px}',
      'minimal-clean': c + '.pp-hero{background:#fff;color:var(--ink)}' + c + '.pp-hero::before{display:none}' +
        c + '.pp-hero-in{padding-top:36px}' + c + '.pp-hero h1{font-size:clamp(26px,3.6vw,38px);font-weight:650}' +
        c + '.pp-hero-sub{color:var(--ink2);font-size:15.5px}' + c + '.pp-hero .pp-eyebrow{color:var(--teal)}' +
        c + '.pp-badge{background:#fff;border-color:var(--line);color:var(--ink2);font-weight:600}' +
        c + '.pp-lic-strip{background:#f4f7f7;color:var(--ink)}' + c + '.pp-lic-strip b{color:var(--teal)}' +
        c + '.pp-section{padding-top:36px}' + c + '.pp-card{border-radius:6px;box-shadow:none}' + c + '.pp-med-card{border-radius:8px;box-shadow:none}' + c + '.pp-med-photo{border-radius:5px}' +
        c + '.pp-btn{border-radius:6px;box-shadow:none}' + c + '.pp-stock{box-shadow:none;border-radius:8px}',
      'bold-hero': c + '.pp-hero-in{padding-top:96px}' +
        c + '.pp-hero h1{font-size:clamp(44px,8vw,84px);text-transform:uppercase;font-weight:900;line-height:.98}' +
        c + '.pp-hero-sub{font-size:20px;max-width:760px}' + c + '.pp-badge{background:var(--accent);border-color:transparent;color:#10222e}' +
        c + '.pp-btn.big{padding:17px 32px;font-size:17px}' + c + '.pp-card{border-radius:28px;padding:28px}' +
        c + '.pp-h2{font-size:36px;font-weight:900}' + c + '.pp-section{padding-top:64px}',
      'compact-catalog': c + '.pp-hero-in{padding-top:26px}' + c + '.pp-hero h1{font-size:clamp(24px,3.4vw,34px);margin-bottom:6px}' +
        c + '.pp-hero-sub{font-size:14.5px;margin-bottom:14px}' + c + '.pp-badges{margin-bottom:16px}' +
        c + '.pp-hero-cta{padding-bottom:24px}' + c + '.pp-section{padding-top:28px}' +
        c + '.pp-card{border-radius:12px;padding:16px}' + c + '.pp-med-grid{grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}' +
        c + '.pp-h2{font-size:24px}',
      'premium-dark': c + '{--bg:#070b1e;--card:#101736;--ink:#eef2ff;--ink2:#aebadd;--line:#24305e;--mint:#131c3f}' +
        c + '.pp-top{background:rgba(7,11,30,.88)}' + c + '.pp-store b{color:#eef2ff}' +
        c + '.pp-card{background:#101736;border-color:#24305e;color:#eef2ff}' +
        c + '.pp-card p{color:#aebadd}' + c + '.pp-stock{background:#101736;border-color:#24305e}' +
        c + '.pp-pharm{background:linear-gradient(150deg,#101736,#131c3f 130%)}' +
        c + '.pp-btn.dir{background:#131c3f;color:#eef2ff;border-color:#24305e}',
      'friendly-neighbourhood': c + '{--bg:#fff8ef}' + c + '.pp-hero{border-radius:0 0 44px 44px}' +
        c + '.pp-hero h1{font-weight:800}' + c + '.pp-badge{background:rgba(255,255,255,.22)}' +
        c + '.pp-card{border-radius:32px;padding:26px}' + c + '.pp-stock{border-radius:32px}' + c + '.pp-med-card{border-radius:30px}' + c + '.pp-med-photo{border-radius:24px}' +
        c + '.pp-photo,' + c + '.pp-photo-fallback{border-radius:50%}',
      'luxury-serif': c + '{--accent:#c9a24b}' +
        c + '.pp-hero h1,' + c + '.pp-h2{font-family:Georgia,"Times New Roman",serif}' +
        c + '.pp-hero-in{text-align:center;padding-top:84px}' +
        c + '.pp-hero h1{font-weight:500;margin-left:auto;margin-right:auto}' +
        c + '.pp-hero-sub{margin-left:auto;margin-right:auto}' +
        c + '.pp-badges,' + c + '.pp-hero-cta{justify-content:center}' +
        c + '.pp-eyebrow{letter-spacing:.28em}' +
        c + '.pp-card{border-radius:4px;box-shadow:none;border-top:2px solid #c9a24b}' + c + '.pp-med-card{border-radius:6px}' + c + '.pp-med-photo{border-radius:3px;border-color:#e3d3a8}' +
        c + '.pp-btn{border-radius:2px;letter-spacing:.06em;text-transform:uppercase;font-size:12.5px}' +
        c + '.pp-section{padding-top:68px}'
    };
    return map[t] || '';
  }
  /* Generic-shop template CSS (builder-generate classes). */
  function genericCss(id) {
    var t = canonicalTemplate(id), c = '.tpl-' + t + ' ';
    var map = {
      'modern-tech-glass': '',
      'classic-trust': c + '.hero{background:linear-gradient(125deg,#eef4f1,#fff);color:#17202a}' +
        c + '.hero h1,' + c + 'h2{font-family:Georgia,serif;font-weight:600}' +
        c + '.card{border-radius:8px;box-shadow:none}' + c + '.btn{border-radius:8px}',
      'minimal-clean': c + 'body{background:#fff}' + c + '.hero{background:#fff;color:#17202a}' +
        c + '.hero .wrap{padding:40px 20px}' + c + '.hero h1{font-size:clamp(26px,4vw,38px);font-weight:650}' +
        c + '.card{border-radius:6px;box-shadow:none}' + c + '.btn{border-radius:6px;box-shadow:none}',
      'bold-hero': c + '.hero .wrap{padding:110px 20px}' +
        c + '.hero h1{font-size:clamp(44px,8vw,80px);text-transform:uppercase;font-weight:900;line-height:.98}' +
        c + '.card{border-radius:28px;padding:28px}' + c + 'h2{font-size:36px;font-weight:900}',
      'compact-catalog': c + '.hero .wrap{padding:30px 20px}' + c + '.hero h1{font-size:30px}' +
        c + '.wrap{padding:18px 20px}' + c + '.grid{grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}' +
        c + '.card{border-radius:12px;padding:14px}' + c + '.pmedia{aspect-ratio:1/1}' + c + '.pcard{padding:7px 7px 0}',
      'premium-dark': c + '{background:#070b1e;color:#eef2ff}' +
        c + 'header{background:rgba(7,11,30,.88)}' + c + '.bar b{color:#eef2ff}' +
        c + '.card{background:#101736;border-color:#24305e;color:#eef2ff}' +
        c + '.card h3{color:#eef2ff}' + c + 'h2{color:#eef2ff}',
      'friendly-neighbourhood': c + '{background:#fff8ef}' + c + '.hero{border-radius:0 0 44px 44px}' +
        c + '.card{border-radius:32px;padding:26px}' + c + '.pcard{border-radius:30px}' + c + '.pmedia{border-radius:24px}',
      'luxury-serif': c + '.hero h1,' + c + 'h2{font-family:Georgia,serif;font-weight:500}' +
        c + '.hero{text-align:center}' + c + '.hero .wrap{padding:90px 20px}' +
        c + '.hero p{margin-left:auto;margin-right:auto}' + c + '.cta{justify-content:center}' +
        c + '.card{border-radius:4px;box-shadow:none;border-top:2px solid #c9a24b}' + c + '.pcard{border-radius:6px}' + c + '.pmedia{border-radius:3px}' +
        c + '.btn{border-radius:2px;text-transform:uppercase;letter-spacing:.06em;font-size:12.5px}'
    };
    return map[t] || '';
  }
  /* Generic section order mapped from pharmacy order keys. */
  function genericOrder(id) {
    var map = { services: 'services', gallery: 'gallery', trust: 'about',
                stock: 'products', visit: 'visit', faq: 'about' };
    var seen = {}, out = [];
    getTemplate(id).order.forEach(function (k) {
      var g = map[k]; if (g && !seen[g]) { seen[g] = 1; out.push(g); }
    });
    ['about', 'services', 'products', 'gallery', 'visit'].forEach(function (g) {
      if (!seen[g]) out.push(g);
    });
    return out;
  }

  return { TEMPLATES: TEMPLATES, canonicalTemplate: canonicalTemplate,
           getTemplate: getTemplate, defaultForSector: defaultForSector,
           filterTemplates: filterTemplates, aiDirection: aiDirection,
           pharmacyCss: pharmacyCss, genericCss: genericCss, genericOrder: genericOrder };
});
