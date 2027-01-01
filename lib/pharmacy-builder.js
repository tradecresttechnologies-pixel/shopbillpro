/* ShopBillPro AI Website Builder — Pharmacy vertical (UMD, no dependencies).
 * Pure logic shared by website-builder.html and tests: subtype mapping,
 * mandatory-field validation, compliance completeness, AI prompt guardrails,
 * SEO/schema, stock snapshot normalisation and premium preview rendering
 * (lib/pharmacy-public.css design system).
 * Hard rules: AI must never invent licence numbers, pharmacist details or
 * claims; no online medicine sale claim; no government/FSDA approval claim;
 * retail hides PTR/PTC, hospital pharmacy shows them. */
(function (root, factory) {
  'use strict';
  var core = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { core = require('./pharmacy-core.js'); } catch (e) { core = null; }
    var i18n = null;
    try { i18n = require('./public-i18n.js'); } catch (e) { i18n = null; }
    var tpl = null;
    try { tpl = require('./template-library.js'); } catch (e) { tpl = null; }
    module.exports = factory(core, i18n, tpl);
  } else {
    root.SBPPharmacyBuilder = factory(root.SBPPharmacy || null, root.SBPPublicI18n || null, root.SBPTemplateLibrary || null);
  }
})(typeof window !== 'undefined' ? window : this, function (Core, I18n, Tpl) {
  'use strict';

  /* Builder taxonomy slugs + wizard shop_type codes -> canonical subtype. */
  var SUBTYPE_MAP = {
    pharmacy: 'pharmacy_retail',
    pharmacy_retail: 'pharmacy_retail',
    medical_store: 'pharmacy_retail',
    hospital_pharmacy: 'pharmacy_hospital',
    pharmacy_hospital: 'pharmacy_hospital',
    pharmacy_wholesale: 'pharmacy_wholesale',
    wholesale_pharmacy: 'pharmacy_wholesale',
    pharmacy_retail_wholesale: 'pharmacy_retail_wholesale',
    retail_wholesale_pharmacy: 'pharmacy_retail_wholesale',
    jan_aushadhi: 'pharmacy_jan_aushadhi',
    pharmacy_jan_aushadhi: 'pharmacy_jan_aushadhi'
  };
  var SUBTYPE_LABELS = {
    pharmacy_retail: 'Medical Store / Pharmacy',
    pharmacy_hospital: 'Hospital Pharmacy',
    pharmacy_wholesale: 'Pharmacy Wholesale',
    pharmacy_retail_wholesale: 'Pharmacy Retail and Wholesale',
    pharmacy_jan_aushadhi: 'Jan Aushadhi Store'
  };
  /* Premium modern-tech themes. Legacy ids (teal/navy/green/blue) stay
   * valid forever so saved shops never lose their choice; the picker
   * shows the four premium names. Each theme drives CSS variables:
   * page bg, card surface, ink, accent + glow for mesh hero/glass. */
  var THEMES = {
    'teal-medical':  { label: 'Teal Medical', tagline: 'Calm clinical teal', navy: '#06283d', navy2: '#0a3d57', teal: '#0a7c72', teal2: '#0ca678', mint: '#e6f6f1', accent: '#14d9b0', glow: 'rgba(20,217,176,.55)', bg: '#eef6f5', card: '#ffffff', ink: '#0a2233', ink2: '#33566b', line: '#d7e8e4', dark: false, hero: 'linear-gradient(125deg,#041c2c 0%,#06283d 38%,#0a4d5c 72%,#0a7c72 115%)' },
    'midnight-tech': { label: 'Midnight Tech', tagline: 'Dark glass + neon', navy: '#070b1e', navy2: '#101736', teal: '#2563eb', teal2: '#22d3ee', mint: '#131c3f', accent: '#22d3ee', glow: 'rgba(34,211,238,.55)', bg: '#070b1e', card: '#101736', ink: '#eef2ff', ink2: '#aebadd', line: '#24305e', dark: true, hero: 'linear-gradient(125deg,#04061a 0%,#0a1030 42%,#14225c 74%,#0e7490 118%)' },
    'emerald-fresh': { label: 'Emerald Fresh', tagline: 'Fresh green premium', navy: '#04301e', navy2: '#075233', teal: '#059669', teal2: '#34d399', mint: '#e7fbf2', accent: '#a3e635', glow: 'rgba(52,211,153,.55)', bg: '#effaf3', card: '#ffffff', ink: '#0a2a1c', ink2: '#2f5b47', line: '#d3ecdd', dark: false, hero: 'linear-gradient(125deg,#02240f 0%,#04301e 40%,#065f46 75%,#059669 115%)' },
    'royal-indigo':  { label: 'Royal Indigo', tagline: 'Indigo + violet glow', navy: '#1e1b4b', navy2: '#312e81', teal: '#4f46e5', teal2: '#8b5cf6', mint: '#eef0ff', accent: '#c084fc', glow: 'rgba(167,139,250,.55)', bg: '#f2f1fb', card: '#ffffff', ink: '#1c1a3a', ink2: '#454270', line: '#dedbf3', dark: false, hero: 'linear-gradient(125deg,#120f38 0%,#1e1b4b 40%,#3730a3 74%,#7c3aed 118%)' }
  };
  var THEME_ALIASES = { teal: 'teal-medical', navy: 'midnight-tech', blue: 'midnight-tech', green: 'emerald-fresh', indigo: 'royal-indigo' };
  function canonicalTheme(id) {
    var t = str(id).toLowerCase();
    if (THEMES[t]) return t;
    return THEME_ALIASES[t] || 'teal-medical';
  }
  /* Template library: distinct layouts, not just colours. Lazy resolve
   * like i18n so script load order can never break rendering. */
  var TEMPLATE_IDS = ['modern-tech-glass','classic-trust','minimal-clean','bold-hero',
    'compact-catalog','premium-dark','friendly-neighbourhood','luxury-serif'];
  function tplLib() {
    if (Tpl) return Tpl;
    if (typeof window !== 'undefined' && window.SBPTemplateLibrary) return window.SBPTemplateLibrary;
    if (typeof globalThis !== 'undefined' && globalThis.SBPTemplateLibrary) return globalThis.SBPTemplateLibrary;
    return null;
  }
  function canonicalTemplate(id) {
    var lib = tplLib();
    if (lib) return lib.canonicalTemplate(id);
    var t = str(id).toLowerCase();
    return TEMPLATE_IDS.indexOf(t) >= 0 ? t : 'modern-tech-glass';
  }
  function templateOrder(id) {
    var lib = tplLib();
    return lib ? lib.getTemplate(id).order.slice()
               : ['services','gallery','trust','stock','visit','faq'];
  }
  function templateCss(id) {
    var lib = tplLib();
    return lib ? lib.pharmacyCss(id) : '';
  }

  function str(v) { return String(v == null ? '' : v).trim(); }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function esc(s) {
    return str(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* i18n may load after this file in some pages: resolve lazily at render
   * time, never capture a null at factory time. Fallback EN text below
   * guarantees service/FAQ cards never leak raw keys (s1t/q1) even if
   * public-i18n.js failed to load; the Hindi toggle script is embedded
   * from public-i18n when available. */
  function i18n() {
    if (I18n) return I18n;
    if (typeof window !== 'undefined' && window.SBPPublicI18n) return window.SBPPublicI18n;
    if (typeof globalThis !== 'undefined' && globalThis.SBPPublicI18n) return globalThis.SBPPublicI18n;
    return null;
  }
  var FALLBACK_EN = {
    s1t:'Prescription Medicines', s1p:'Schedule H, H1 and other prescription medicines, dispensed by or under our registered pharmacist against your doctor\u2019s prescription.',
    s2t:'OTC and Wellness', s2p:'Everyday care without prescription \u2014 pain relief, ORS, vitamins, personal care and wellness essentials.',
    s3t:'Surgical Items', s3p:'Dressings, BP monitors, glucometers, supports and home-care medical supplies.',
    s4t:'Home Delivery Enquiry', s4p:'Call or WhatsApp us to ask about home delivery in your area. Medicines are supplied from our licensed store only.',
    q1:'Do I need a prescription?', a1:'Yes, for Schedule H, H1 and X medicines a valid doctor\u2019s prescription is required by law. OTC medicines and wellness products do not need a prescription.',
    q2:'Is the stock list live?', a2:'The list is published from our billing stock at least once a week and shows its last updated date. Stock changes daily, so please call or WhatsApp to confirm before visiting.',
    q3:'Can I ask for a generic alternative?', a3:'You can ask our pharmacist about generic options. A prescribed Schedule H, H1 or X medicine is never substituted without the prescriber\u2019s direction.',
    q4:'Can I order medicines online from this page?', a4:'This page shows licence, pharmacist and stock information only. Medicines are sold at our licensed store, against a valid prescription where required. Call or WhatsApp us for any enquiry.'
  };
  function enText(key) {
    var i = i18n();
    return (i && i.STRINGS && i.STRINGS.en && i.STRINGS.en[key]) || FALLBACK_EN[key] || key;
  }
  /* Leaked dictionary keys in generated HTML (visible text only, not
   * data-i18n attributes / script dictionary). */
  function leakedI18nKeys(html) {
    var text = String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    var found = [], re = /\b(s[1-9][tp]|q[1-9]|a[1-9])\b/g, m;
    while ((m = re.exec(text))) if (found.indexOf(m[1]) < 0) found.push(m[1]);
    return found;
  }
  function canonicalSubtype(slug) {
    return SUBTYPE_MAP[str(slug).toLowerCase()] || '';
  }
  function isPharmacySubtype(slug) { return !!canonicalSubtype(slug); }
  function isHospital(p) { return !!p && canonicalSubtype(p.subtype) === 'pharmacy_hospital'; }

  function requiredLicenceForms(p) {
    if (Core) return Core.requiredLicenceForms({ subtype: canonicalSubtype(p && p.subtype) || 'pharmacy_retail', stocksScheduleX: !!(p && p.stocksScheduleX) });
    var sub = canonicalSubtype(p && p.subtype) || 'pharmacy_retail', forms = [];
    if (sub !== 'pharmacy_wholesale') forms.push('20', '21');
    if (sub === 'pharmacy_wholesale' || sub === 'pharmacy_retail_wholesale') forms.push('20B', '21B');
    if (p && p.stocksScheduleX) forms.push('20F');
    return forms;
  }

  /* Normalise builder form values into the pharmacy profile shape used by
   * pharmacy-core / pharmacy-public. Accepts flat builder fields or an
   * already-shaped profile. */
  function normalizeProfile(input) {
    var i = input || {};
    if (i.licences || i.pharmacists) {
      return {
        subtype: canonicalSubtype(i.subtype) || 'pharmacy_retail',
        storeName: str(i.storeName), licenceHolder: str(i.licenceHolder),
        premisesAddress: str(i.premisesAddress), ownerName: str(i.ownerName),
        phone: str(i.phone), whatsapp: str(i.whatsapp), openingHours: str(i.openingHours),
        mapsUrl: str(i.mapsUrl), homeDelivery: i.homeDelivery === true,
        stocksScheduleX: i.stocksScheduleX === true,
        theme: canonicalTheme(i.theme),
        template: canonicalTemplate(i.template || i.templateId || i.websiteTemplate),
        stockSource: str(i.stockSource) || 'snapshot',
        gallery: (i.gallery || []).map(str).filter(function (u) { return /^https?:\/\//.test(u); }).slice(0, 6),
        services: (i.services || []).map(function (sv) {
          return typeof sv === 'string' ? { name: str(sv), description: '' }
            : { name: str(sv && (sv.name || sv.title)), description: str(sv && sv.description) };
        }).filter(function (sv) { return sv.name; }).slice(0, 6),
        licences: (i.licences || []).map(function (l) {
          return { form: str(l.form).toUpperCase(), number: str(l.number), validUntil: str(l.validUntil || l.retentionDue) };
        }).filter(function (l) { return l.form; }),
        pharmacists: (i.pharmacists || []).map(function (ph) {
          return { name: str(ph.name), registrationNumber: str(ph.registrationNumber),
                   qualification: str(ph.qualification), photoUrl: str(ph.photoUrl),
                   consent: ph.consent === true };
        })
      };
    }
    var licences = [];
    [['20', i.licence20, i.licence20Valid], ['21', i.licence21, i.licence21Valid],
     ['20B', i.licence20B, i.licence20BValid], ['21B', i.licence21B, i.licence21BValid],
     ['20F', i.licence20F, i.licence20FValid]].forEach(function (r) {
      if (str(r[1]) || str(r[2])) licences.push({ form: r[0], number: str(r[1]), validUntil: str(r[2]) });
    });
    return normalizeProfile({
      subtype: i.subtype, storeName: i.storeName, licenceHolder: i.licenceHolder,
      premisesAddress: i.premisesAddress, ownerName: i.ownerName, phone: i.phone,
      whatsapp: i.whatsapp, openingHours: i.openingHours, mapsUrl: i.mapsUrl,
      homeDelivery: i.homeDelivery, stocksScheduleX: i.stocksScheduleX,
      theme: i.theme, template: i.template || i.templateId, stockSource: i.stockSource, gallery: i.gallery, services: i.services, licences: licences,
      pharmacists: [{ name: i.pharmacistName, registrationNumber: i.pharmacistReg,
                      qualification: i.pharmacistQual, photoUrl: i.pharmacistPhoto,
                      consent: i.pharmacistConsent }]
    });
  }

  /* Mandatory before a pharmacy site can be generated or published.
   * Returns a clear error list (empty = ready). */
  function validateForPublish(input) {
    var p = normalizeProfile(input), errors = [];
    if (!isPharmacySubtype(p.subtype)) errors.push('Select a Medical Store / Pharmacy business type.');
    if (!p.storeName) errors.push('Pharmacy name (as on drug licence) is required.');
    if (!p.licenceHolder) errors.push('Licence holder name is required.');
    if (!p.premisesAddress) errors.push('Licensed premises address is required.');
    requiredLicenceForms(p).forEach(function (form) {
      var lic = p.licences.filter(function (l) { return l.form === form; })[0];
      if (!lic || !lic.number) errors.push('Drug licence Form ' + form + ' number is required.');
      else if (!lic.validUntil) errors.push('Drug licence Form ' + form + ' validity / retention date is required.');
    });
    var ph = p.pharmacists[0] || {};
    if (!ph.name) errors.push('Registered pharmacist name is required.');
    if (!ph.registrationNumber) errors.push('Pharmacist registration number is required.');
    if (!ph.qualification) errors.push('Pharmacist qualification is required.');
    if (!ph.photoUrl) errors.push('Pharmacist photograph is required for the public website.');
    if (ph.consent !== true) errors.push('Pharmacist consent for public display of name, registration and photo is required.');
    if (!p.ownerName) errors.push('Owner name is required.');
    if (!/^[6-9][0-9]{9}$/.test(p.phone.replace(/\D/g, '').slice(-10))) errors.push('Valid 10-digit store phone number is required.');
    if (!p.openingHours) errors.push('Opening hours are required.');
    return errors;
  }

  function completeness(input, snapshot) {
    var p = normalizeProfile(input), items = [];
    function add(key, label, ok) { items.push({ key: key, label: label, ok: !!ok }); }
    add('store', 'Pharmacy name', p.storeName);
    add('holder', 'Licence holder', p.licenceHolder);
    add('premises', 'Licensed premises', p.premisesAddress);
    requiredLicenceForms(p).forEach(function (form) {
      var lic = p.licences.filter(function (l) { return l.form === form && l.number; })[0];
      add('licence_' + form, 'Drug licence Form ' + form, lic);
      if (lic) add('licence_' + form + '_valid', 'Form ' + form + ' validity date', lic.validUntil);
    });
    var ph = p.pharmacists[0] || {};
    add('pharmacist', 'Registered pharmacist', ph.name);
    add('pharmacist_reg', 'Pharmacist registration number', ph.registrationNumber);
    add('pharmacist_qual', 'Pharmacist qualification', ph.qualification);
    add('pharmacist_photo', 'Pharmacist photograph', ph.photoUrl);
    add('pharmacist_consent', 'Pharmacist display consent', ph.consent);
    add('owner', 'Owner name', p.ownerName);
    add('phone', 'Store phone', /^[6-9][0-9]{9}$/.test(p.phone.replace(/\D/g, '').slice(-10)));
    add('whatsapp', 'WhatsApp number', p.whatsapp);
    add('hours', 'Opening hours', p.openingHours);
    add('maps', 'Google Maps link', p.mapsUrl);
    add('stock', 'Weekly stock list published', snapshot && snapshot.publishedAt && (snapshot.rows || []).length);
    var done = items.filter(function (i) { return i.ok; }).length;
    return { score: Math.round(done * 100 / items.length), done: done, total: items.length,
             items: items, missing: items.filter(function (i) { return !i.ok; }) };
  }

  /* ── Stock snapshot ─────────────────────────────────────────────── */
  function normalizeSnapshot(profile, rows, publishedAt) {
    var hospital = isHospital(profile);
    var out = (rows || []).filter(function (r) { return r && str(r.brand); }).map(function (r) {
      var schedule = str(r.schedule).toUpperCase().replace('SCHEDULE ', '') || 'OTC';
      var row = {
        brand: str(r.brand), generic: str(r.generic), strength: str(r.strength),
        manufacturer: str(r.manufacturer), pack: str(r.pack), schedule: schedule,
        subcategory: str(r.subcategory || r.category),
        category: str(r.subcategory || r.category) || (Core ? Core.defaultCategory(schedule) : 'OTC and Wellness'),
        mrp: num(r.mrp),
        photoUrl: /^https?:\/\//.test(str(r.photoUrl || r.photo_url)) ? str(r.photoUrl || r.photo_url) : '',
        inStock: r.inStock != null ? !!r.inStock : num(r.qty) > 0
      };
      if (hospital) { row.ptr = num(r.ptr); row.ptc = num(r.ptc) || num(r.mrp); }
      return row;
    }).sort(function (a, b) { return a.brand.localeCompare(b.brand); });
    return { publishedAt: publishedAt ? new Date(publishedAt).toISOString() : new Date().toISOString(),
             hospital: hospital, rows: out };
  }
  /* Manual lines: Brand | Generic | Manufacturer | Pack | MRP | Schedule | In stock */
  function snapshotFromManual(profile, text, publishedAt) {
    var rows = str(text).split(/\n/).map(function (line) {
      var c = line.split('|').map(str);
      if (!c[0]) return null;
      return { brand: c[0], generic: c[1], manufacturer: c[2], pack: c[3], mrp: c[4],
               schedule: c[5] || 'OTC', inStock: !/out|no|false|0/i.test(c[6] || 'in') };
    }).filter(Boolean);
    return normalizeSnapshot(profile, rows, publishedAt);
  }
  function snapshotFromCSV(profile, csvText, publishedAt) {
    if (!Core) return { snapshot: normalizeSnapshot(profile, [], publishedAt), errors: ['CSV parser unavailable.'] };
    var parsed = Core.importStockCSV(csvText);
    return { snapshot: normalizeSnapshot(profile, parsed.items, publishedAt), errors: parsed.errors };
  }
  function weeklyStatus(snapshot, now) {
    if (Core) return Core.weeklyStatus(snapshot, now);
    if (!snapshot || !snapshot.publishedAt) return { published: false, stale: true, label: 'Not published yet' };
    var age = Math.floor(((now ? new Date(now) : new Date()) - new Date(snapshot.publishedAt)) / 86400000);
    return { published: true, stale: age >= 7, ageDays: age,
             label: age >= 7 ? 'Stock update overdue (' + age + ' days old)' : 'Stock updated ' + age + ' day(s) ago' };
  }

  /* ── SEO ────────────────────────────────────────────────────────── */
  function seoFor(input, place) {
    var p = normalizeProfile(input), pl = place || {};
    var label = SUBTYPE_LABELS[p.subtype] || 'Medical Store / Pharmacy';
    var loc = [str(pl.area), str(pl.city)].filter(Boolean).join(', ');
    var title = p.storeName + ' — ' + label + (loc ? ' in ' + loc : '') + ' | Licence, Pharmacist and Stock';
    var description = p.storeName + ' is a licensed ' + label.toLowerCase() + (loc ? ' in ' + loc : '') +
      '. View drug licence, registered pharmacist, opening hours and the weekly medicine stock list. ' +
      'Prescription medicines are supplied only against a valid prescription.';
    if (description.length > 300) description = description.slice(0, 297).replace(/\s+\S*$/, '') + '…';
    var keywords = ['medical store', 'pharmacy', 'medicine stock', 'drug licence', 'registered pharmacist',
      label.toLowerCase(), str(pl.area), str(pl.city),
      p.subtype === 'pharmacy_jan_aushadhi' ? 'jan aushadhi generic medicines' : '',
      isHospital(p) ? 'hospital pharmacy PTR PTC price list' : ''].filter(Boolean).join(', ');
    var ph = p.pharmacists[0] || {};
    var jsonLd = {
      '@context': 'https://schema.org', '@type': 'Pharmacy', name: p.storeName,
      description: description,
      address: { '@type': 'PostalAddress', streetAddress: p.premisesAddress,
                 addressLocality: str(pl.city) || undefined, addressCountry: 'IN' },
      telephone: p.phone ? '+91' + p.phone.replace(/\D/g, '').slice(-10) : undefined,
      openingHours: p.openingHours || undefined,
      hasMap: p.mapsUrl || undefined,
      identifier: p.licences.filter(function (l) { return l.number; }).map(function (l) {
        return { '@type': 'PropertyValue', name: 'Drug Licence Form ' + l.form, value: l.number };
      }),
      employee: ph.name ? { '@type': 'Person', name: ph.name, jobTitle: 'Registered Pharmacist',
        identifier: ph.registrationNumber || undefined,
        hasCredential: ph.qualification || undefined } : undefined
    };
    var titleHi = p.storeName + ' — लाइसेंस प्राप्त मेडिकल स्टोर' + (loc ? ' (' + loc + ')' : '') + ' | लाइसेंस, फार्मासिस्ट और स्टॉक';
    var descriptionHi = p.storeName + ' एक लाइसेंस प्राप्त मेडिकल स्टोर है। ड्रग लाइसेंस, पंजीकृत फार्मासिस्ट, खुलने का समय और साप्ताहिक दवा स्टॉक सूची देखें। प्रिस्क्रिप्शन दवाएं केवल वैध पर्चे पर दी जाती हैं।';
    return { title: title, description: description, keywords: keywords, jsonLd: jsonLd,
             titleHi: titleHi, descriptionHi: descriptionHi };
  }

  /* ── AI prompt guardrails ───────────────────────────────────────── */
  function buildAiPromptSpec(input, snapshot) {
    var p = normalizeProfile(input), ph = p.pharmacists[0] || {};
    function val(v, label) { return str(v) ? str(v) : '(not provided — OMIT this item/section entirely; NEVER print a placeholder such as [MISSING: ...] on the page, and never invent it)'; }
    var licenceLines = requiredLicenceForms(p).map(function (form) {
      var lic = p.licences.filter(function (l) { return l.form === form; })[0] || {};
      return '  - Drug Licence Form ' + form + ': ' + val(lic.number, 'Form ' + form + ' number') +
             ' (valid / retention due: ' + val(lic.validUntil, 'Form ' + form + ' validity') + ')';
    }).join('\n');
    var stockLine = snapshot && snapshot.rows && snapshot.rows.length
      ? snapshot.rows.length + ' medicines, last updated ' + snapshot.publishedAt +
        '. Show search + In Stock / Prescription (H/H1/X) / OTC filter chips, MRP and availability' +
        (isHospital(p) ? ', plus PTR and PTC columns with manufacturer and generic name.' : '. Never show PTR, PTC or purchase prices.') +
        ' EXACT STOCK ONLY — these are the ONLY medicines and MRPs you may show, copy name/strength/MRP character for character, add NO other medicine and change NO price: ' +
        snapshot.rows.map(function (r) { return r.brand + (r.strength ? ' ' + r.strength : '') + ' MRP ' + r.mrp + ' ' + (r.schedule || 'OTC') + (r.inStock ? ' In Stock' : ' Out of Stock'); }).join('; ') + '.'
      : 'No stock snapshot: show only the line "Stock list will be updated weekly" — invent NO medicine names or prices, print NO placeholder.';
    return [
      'PHARMACY WEBSITE — STRICT COMPLIANCE SPEC (overrides any generic instruction):',
      'Business: ' + (SUBTYPE_LABELS[p.subtype] || 'Medical Store / Pharmacy') + '. Premium healthcare design, calm and trustworthy, no hype.',
      'Required sections in order: sticky top bar (store name, Open/Closed status computed live in Asia/Kolkata time from opening hours (never hardcode Open Now; show Closed · Opens <time> when closed, update every minute), Call / WhatsApp / Directions, Hindi/English toggle); hero with trust badges (Licensed Pharmacy, Registered Pharmacist, Weekly Stock Updated); licence strip in hero; services (Prescription Medicines, OTC and Wellness, Surgical Items' +
        (p.homeDelivery ? ', Home Delivery Enquiry — enquiry wording only' : '') +
        '); registered pharmacist card; licence details card; weekly medicine stock search; store information and hours; FAQ; footer with licence, pharmacist and disclaimer.',
      'EXACT ENTERED DATA — copy character for character, never alter or invent:',
      '  - Store name: ' + val(p.storeName, 'store name'),
      '  - Licence holder: ' + val(p.licenceHolder, 'licence holder'),
      '  - Licensed premises: ' + val(p.premisesAddress, 'premises address'),
      '  - Owner: ' + val(p.ownerName, 'owner name'),
      licenceLines,
      '  - Registered pharmacist: ' + val(ph.name, 'pharmacist name') + ', ' + val(ph.qualification, 'pharmacist qualification') +
        ', Registration No: ' + val(ph.registrationNumber, 'pharmacist registration number'),
      '  - Phone: ' + val(p.phone, 'phone') + ' · WhatsApp: ' + val(p.whatsapp || p.phone, 'WhatsApp') +
        ' · Hours: ' + val(p.openingHours, 'opening hours') + ' · Maps: ' + val(p.mapsUrl, 'maps link'),
      '  - Weekly stock: ' + stockLine,
      'HARD RULES:',
      '  1. Never invent licence numbers, pharmacist names/registration, qualifications, prices, medicines, ratings, reviews, years of experience or claims. Missing data is OMITTED entirely — never print [MISSING: ...] or any placeholder text on the page. If no Maps link is given, build the Directions link as a Google Maps search for the exact store name + premises address.',
      '  2. Never claim government, FSDA, drug-department or any authority approval/certification.',
      '  3. This is an information page, NOT an online medicine store: no "order medicines online", "buy online", cart or checkout wording. Call/WhatsApp is for enquiry only.',
      '  4. Prescription wording must be exact in meaning: Schedule H, H1 and X medicines are supplied only against a valid doctor prescription, by or under the supervision of the registered pharmacist. Never suggest prescription medicines without a prescription, and never suggest substituting a prescribed Schedule H/H1/X medicine.',
      isHospital(p)
        ? '  5. Hospital pharmacy: show manufacturer, generic name, PTR and PTC in the stock/price list.'
        : '  5. Retail pharmacy: never show PTR, PTC, purchase price or margins anywhere.',
      '  6. Footer disclaimer: licence/pharmacist/stock information for transparency; not an online medicine store.',
      '  7. SEO: Pharmacy schema JSON-LD with the exact licence identifiers, pharmacist, hours and address above; local title/description with area and city.',
      '  8. ' + (tplLib() ? tplLib().aiDirection(p.template) + ' ' : '') + 'Theme: ' + (THEMES[p.theme] ? THEMES[p.theme].label : p.theme) + ' premium modern-tech design — gradient-mesh hero with subtle grid/glow, sticky glass header, glass trust badges, rounded premium cards, scroll-reveal motion, professional type scale. Medicine stock as a responsive card grid with search/filter: show the owner-uploaded medicine photo when one is provided, otherwise a premium initials tile with subcategory label — never a fake/stock medicine photo, never a broken image. Photo grid frame: uniform 4:3 inset rounded frame, pack photo object-fit:contain on a soft gradient backdrop (never cropped), schedule badge top-left, In Stock pill top-right, equal-height cards, 2-column compact grid on mobile. Gallery photos are OPTIONAL: use them in a hero/about carousel only when provided, otherwise a gradient art panel. No heavy libraries; lazy-load images.',
      '  9. BILINGUAL (mandatory): complete Hindi (Devanagari, simple proper Hindi) + English versions of EVERY UI string — hero, badges, services, licence/pharmacist labels, stock list, search placeholder, filter chips, open/closed status, call/directions/WhatsApp, home-delivery enquiry, FAQ, footer disclaimer, title and meta description. Prominent EN | हिंदी toggle in header; choice saved in localStorage (sbp_public_lang); ?lang=hi shareable link; default English; Hindi browser shows a हिंदी में देखें suggestion, never forced redirect; html lang switches en/hi; hreflang en/hi/x-default alternate links. Owner-entered store name, address, licence numbers, pharmacist name/registration and medicine names stay EXACTLY as entered in both languages — never translate proper nouns or numbers. Open/Closed computed in Asia/Kolkata and labelled in the selected language.',
      '  10. QUALITY (a draft failing any of these is rejected and replaced by the premium template): hero text must be readable — white hero text ONLY on a dark hero background (use the theme hero gradient ' + (THEMES[p.theme] ? THEMES[p.theme].hero : '') + '), never white/light text on a white/light background; use the chosen theme colours exactly (navy ' + (THEMES[p.theme] ? THEMES[p.theme].navy : '') + ', teal ' + (THEMES[p.theme] ? THEMES[p.theme].teal : '') + ', accent ' + (THEMES[p.theme] ? THEMES[p.theme].accent : '') + ') — no generic orange design; CTA buttons are Call / WhatsApp Enquiry / Directions ONLY — never Book Consultation, Book Appointment or any booking/order CTA; if no gallery photos are provided, OMIT the Gallery section completely (never write "No gallery images provided"); pharmacist photo small rounded card (max 160px), never a huge raw image; do not repeat licence/stock sections; Hindi toggle (EN | \u0939\u093f\u0928\u094d\u0926\u0940, data-lang buttons + localStorage sbp_public_lang) and live Asia/Kolkata Open/Closed header status are MANDATORY in the HTML.'
    ].join('\n');
  }

  var FORBIDDEN = [
    { code: 'banned_government_approval', re: /fsda[\s-]*approved|government[\s-]*approved|approved by (the )?(fsda|government|drug)/i, label: 'government/FSDA approval claim' },
    { code: 'banned_online_sale', re: /order medicines online|buy medicines online|order online|buy online|online medicine store|add to cart|checkout/i, label: 'online medicine sale claim' },
    { code: 'banned_prescription_free', re: /no prescription (needed|required)|without (a )?prescription/i, label: 'prescription-free claim' }
  ];
  /* Remove compliant negated/FAQ/OTC contexts before banned-claim checks
   * so a correct disclaimer never false-positives, while a real claim
   * ("Order medicines online", "H1 without a prescription") still fires. */
  function guardrailCleaned(text) {
    return String(text || '')
      .replace(/can i order medicines online[^<]*/gi, '')
      .replace(/[^<>]*\b(not|never|cannot|can not|can't|do not|does not|is not|isn't)\b[^<>]*\b(online medicine store|order medicines online|buy medicines online|order online|buy online|sell medicines online|government[\s-]*approved|fsda[\s-]*approved)\b[^<>]*/gi, '')
      .replace(/[^<>]*\b(enquiry|enquiries) only\b[^<>]*/gi, '')
      .replace(/\bOTC\b[\s\S]{0,160}?without (a )?prescription/gi, 'OTC')
      .replace(/over[-\s]the[-\s]counter[\s\S]{0,160}?without (a )?prescription/gi, 'OTC')
      .replace(/[^<>]*\b(cannot|can not|can't|not|never|only against|only with)\b[^<>]*without (a )?prescription[^<>]*/gi, '')
      .replace(/[^<>]*do not need a prescription[^<>]*/gi, '');
  }
  /* Structured guardrail issues: {code,label}. Codes are logged server-side
   * (support detail); owners only ever see a plain message. */
  function guardrailIssues(html, input, snapshot) {
    var p = normalizeProfile(input), text = String(html || ''), issues = [];
    var cleaned = guardrailCleaned(text);
    FORBIDDEN.forEach(function (f) {
      if (f.re.test(cleaned)) issues.push({ code: f.code, label: 'forbidden ' + f.label });
    });
    p.licences.filter(function (l) { return l.number; }).forEach(function (l) {
      if (text.indexOf(l.number) < 0) issues.push({ code: 'missing_licence_' + l.form.toLowerCase(), label: 'missing Drug Licence Form ' + l.form + ' number' });
    });
    var ph = p.pharmacists[0] || {};
    if (ph.registrationNumber && text.indexOf(ph.registrationNumber) < 0) {
      issues.push({ code: 'missing_pharmacist_registration', label: 'missing pharmacist registration number' });
    }
    if (ph.name && text.indexOf(ph.name) < 0) issues.push({ code: 'missing_pharmacist_name', label: 'missing pharmacist name' });
    if (ph.photoUrl && ph.consent && text.indexOf(ph.photoUrl) < 0) issues.push({ code: 'missing_pharmacist_photo', label: 'missing pharmacist photograph' });
    if (p.licenceHolder && text.indexOf(p.licenceHolder) < 0) issues.push({ code: 'missing_licence_holder', label: 'missing licence holder' });
    if (p.premisesAddress && text.indexOf(p.premisesAddress) < 0) issues.push({ code: 'missing_premises_address', label: 'missing licensed premises address' });
    if (!/not an online medicine store/i.test(text) || !/only against a valid (doctor )?prescription/i.test(text)) {
      issues.push({ code: 'missing_disclaimer', label: 'missing footer disclaimer' });
    }
    var rows = snapshot && snapshot.rows ? snapshot.rows : [];
    if (rows.length) {
      var anyBrand = rows.some(function (r) { return r.brand && text.indexOf(r.brand) >= 0; });
      if (!anyBrand) issues.push({ code: 'missing_stock_list', label: 'missing weekly stock list' });
    } else if (!/stock list will be updated weekly|weekly medicine stock/i.test(text)) {
      issues.push({ code: 'missing_stock_list', label: 'missing weekly stock list' });
    }
    if (!isHospital(p) && /\bPTR\b|\bPTC\b/.test(text)) {
      issues.push({ code: 'retail_ptr_ptc', label: 'retail site must not show PTR/PTC' });
    }
    var leaked = leakedI18nKeys(text);
    if (leaked.length) issues.push({ code: 'leaked_i18n_keys', label: 'untranslated placeholder text (' + leaked.join(', ') + ')' });
    return issues;
  }
  /* Post-generation guardrail check on AI HTML (labels, back-compat). */
  function validateGeneratedHtml(html, input, snapshot) {
    /* Back-compat scope (template-fallback check): banned claims, licence
     * numbers, pharmacist registration, retail PTR/PTC. The full repair
     * check (holder/premises/photo/disclaimer/stock) is guardrailIssues. */
    return guardrailIssues(html, input, snapshot).filter(function (i) {
      return i.code.indexOf('banned_') === 0 || (i.code.indexOf('missing_licence_') === 0 && i.code !== 'missing_licence_holder') ||
             i.code === 'missing_pharmacist_registration' || i.code === 'retail_ptr_ptc' || i.code === 'leaked_i18n_keys';
    }).map(function (i) {
      return i.code.indexOf('banned_') === 0
        ? 'Generated website contains a forbidden ' + i.label.replace(/^forbidden /, '') + '.'
        : i.code === 'retail_ptr_ptc' ? 'Retail pharmacy website must not show PTR/PTC.'
        : 'Generated website is ' + i.label + '.';
    });
  }
  /* Strip the offending sentence/element for a banned claim. Compliant
   * negated text is preserved: only text nodes still matching after
   * guardrailCleaned() logic are removed, sentence by sentence. */
  function stripBannedClaims(html, input) {
    var p = normalizeProfile(input), out = String(html || ''), removed = [];
    // Whole interactive elements that are themselves a sale claim.
    out = out.replace(/<(button|a)\b[^>]*>(?:(?!<\/\1>)[\s\S])*?(add to cart|checkout|order medicines online|buy medicines online|order online|buy online)(?:(?!<\/\1>)[\s\S])*?<\/\1>/gi,
      function () { removed.push('banned_online_sale'); return ''; });
    FORBIDDEN.forEach(function (f) {
      out = out.replace(/[^<>]+/g, function (node) {
        if (!f.re.test(guardrailCleaned(node))) return node;
        // Keep compliant sentences in the same text node, drop only the
        // sentence carrying the banned claim.
        var kept = node.split(/(?<=[.!?।])\s+/).filter(function (sent) {
          if (f.re.test(guardrailCleaned(sent))) { removed.push(f.code); return false; }
          return true;
        });
        return kept.join(' ');
      });
    });
    if (!isHospital(p) && /\bPTR\b|\bPTC\b/.test(out)) {
      out = out.replace(/<(th|td|li|span|p|small|div)\b[^>]*>(?:(?!<\/?\1\b)[\s\S])*?\b(PTR|PTC)\b(?:(?!<\/?\1\b)[\s\S])*?<\/\1>/gi,
        function () { removed.push('retail_ptr_ptc'); return ''; });
      // Any PTR/PTC token left in plain text: drop that sentence too.
      out = out.replace(/[^<>]+/g, function (node) {
        if (!/\bPTR\b|\bPTC\b/.test(node)) return node;
        return node.split(/(?<=[.!?।])\s+/).filter(function (sent) {
          if (/\bPTR\b|\bPTC\b/.test(sent)) { removed.push('retail_ptr_ptc'); return false; }
          return true;
        }).join(' ');
      });
    }
    return { html: out, removed: removed };
  }
  /* ── AI website quality gate ─────────────────────────────────────
   * Screenshot defects 2026-12-31: white hero text on white, generic
   * orange ignoring theme, Book Consultation CTA, empty Gallery text,
   * invented medicine/MRP, visible [MISSING: ...], mojibake Hindi in
   * the raw compliance block, duplicate licence/stock, no Hindi
   * toggle, no IST open status, huge pharmacist photo. A draft that
   * still fails after repair is NOT recorded/published — the client
   * falls back to the premium template. Broken never goes live. */
  var MOJIBAKE_RE = /\u00e0\u00a4|\u00e0\u00a5|\u00e2\u201a\u00b9|\u00c2\u00b7|\u00c3[\u0080-\u00bf]|\ufffd/;
  function visibleText(html) {
    return String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
  }
  /* Medicine mentions with MRP: text nodes in order; an MRP node looks
   * back for the medicine name node (card heading) before it. */
  function stockMentions(html) {
    var nodes = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ').split(/<[^>]+>/)
      .map(function (t) { return t.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var out = [];
    nodes.forEach(function (node, i) {
      var m = node.match(/MRP[:\s]*(?:\u20b9|Rs\.?)?\s*([0-9]+(?:\.[0-9]+)?)/i);
      if (!m) return;
      for (var j = i; j >= Math.max(0, i - 3); j--) {
        var nm = nodes[j].match(/^([A-Z][A-Za-z][A-Za-z ]*?)\s+(\d+(?:\.\d+)?\s*(?:mg|ml|g|mcg|K|IU))\b/);
        if (nm) { out.push({ name: nm[1].trim(), strength: nm[2].replace(/\s+/g, ''), mrp: parseFloat(m[1]) }); break; }
      }
    });
    return out;
  }
  function qualityIssues(html, input, snapshot) {
    var p = normalizeProfile(input), text = String(html || ''), vis = visibleText(text), issues = [];
    var theme = THEMES[p.theme] || THEMES['teal-medical'];
    function add(code, label) { issues.push({ code: code, label: label }); }
    if (MOJIBAKE_RE.test(text)) add('quality_mojibake', 'mojibake/broken encoding text');
    if (/\[MISSING[^\]]*\]/i.test(vis)) add('quality_missing_placeholder', 'visible [MISSING: ...] placeholder');
    if (/book (a )?(consultation|appointment)|schedule (a )?(consultation|appointment)/i.test(vis)) {
      add('quality_book_consultation', 'Book Consultation/appointment CTA on pharmacy site');
    }
    if (/no gallery (images|photos)( provided)?|no images provided/i.test(vis)) {
      add('quality_gallery_empty', 'empty Gallery section text');
    }
    /* Hero contrast: white/light hero or h1 text without a dark hero bg. */
    var css = (text.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) || []).join(' ');
    var heroWhite = false, heroDark = false, ruleRe = /([^{}]*)\{([^}]*)\}/g, rm;
    while ((rm = ruleRe.exec(css))) {
      var sel = rm[1], body = rm[2];
      var whiteText = /color\s*:\s*(#fff\b|#ffffff|white|rgba\(\s*255)/i.test(body);
      var darkBg = /background[^;]*(linear-gradient|#0[0-9a-f]{5}|#1[0-9a-f]{5}|navy|teal)/i.test(body) &&
                   !/background[^;]*:\s*(#fff\b|#ffffff|white|#f[0-9a-f]{5})/i.test(body);
      if (/hero/i.test(sel)) { if (whiteText) heroWhite = true; if (darkBg) heroDark = true; }
      if (/(^|,|\s)h1\b/i.test(sel) && whiteText) heroWhite = true;
    }
    if (/class="[^"]*hero[^"]*"[^>]*style="[^"]*color\s*:\s*(#fff|white)/i.test(text)) heroWhite = true;
    if (heroWhite && !heroDark && text.indexOf('sbp-quality-theme') < 0) {
      add('quality_hero_contrast', 'white hero text without dark hero background');
    }
    /* Invented medicines / wrong MRP vs snapshot (exact stock only). */
    var rows = snapshot && snapshot.rows ? snapshot.rows : [];
    if (rows.length) {
      stockMentions(text).forEach(function (men) {
        var row = rows.filter(function (r) {
          return str(r.brand).toLowerCase() === men.name.toLowerCase() ||
                 str(r.brand).toLowerCase().indexOf(men.name.toLowerCase()) === 0;
        })[0];
        if (!row) add('quality_invented_stock', 'invented medicine not in stock: ' + men.name);
        else if (Math.abs(num(row.mrp) - men.mrp) > 0.01) {
          add('quality_wrong_mrp', 'wrong MRP for ' + men.name + ' (shown ' + men.mrp + ', stock ' + row.mrp + ')');
        }
      });
    }
    var lower = text.toLowerCase();
    if (lower.indexOf(theme.navy) < 0 && lower.indexOf(theme.teal) < 0 && lower.indexOf(theme.accent) < 0) {
      add('quality_theme_not_applied', 'chosen theme colours not used');
    }
    if (!/data-lang=["']hi["']|sbp_public_lang/.test(text)) {
      add('quality_hindi_toggle_missing', 'Hindi/English toggle missing');
    }
    if (!/Asia\/Kolkata/.test(text) || !/(Open Now|Closed)/.test(vis)) {
      add('quality_open_status_missing', 'live IST Open/Closed header status missing');
    }
    if (text.indexOf('id="sbp-compliance"') >= 0 && /Trust (&amp;|&) Credentials|Licence Holder/i.test(vis) &&
        p.licences[0] && p.licences[0].number &&
        text.split(p.licences[0].number).length - 1 >= 2) {
      add('quality_duplicate_sections', 'duplicate licence/stock sections');
    }
    return issues;
  }
  function themeOverrideStyle(p) {
    var t = THEMES[p.theme] || THEMES['teal-medical'];
    return '<style id="sbp-quality-theme">' +
      '.hero,[class*="hero"]{background:' + t.hero + ' !important;color:#ffffff !important}' +
      '.hero h1,.hero h2,.hero p,[class*="hero"] h1,[class*="hero"] p{color:#ffffff !important}' +
      'header{border-bottom:3px solid ' + t.teal + '}' +
      '.btn,button[class*="cta"],a[class*="cta"]{background:' + t.teal + ' !important;color:#ffffff !important}' +
      '#sbp-compliance img{max-width:140px !important;width:140px;height:auto;border-radius:14px}' +
      '</style>';
  }
  /* Deterministic repairs for quality defects. Hindi toggle / IST
   * status are NOT faked: if the AI omitted them the draft fails the
   * gate (after one AI repair-retry server-side) and the premium
   * template — fully bilingual with live status — is used instead. */
  function repairQuality(html, input, snapshot) {
    var p = normalizeProfile(input), out = String(html || ''), repaired = [];
    var issues = qualityIssues(out, input, snapshot);
    var has = function (c) { return issues.some(function (i) { return i.code === c; }); };
    if (has('quality_duplicate_sections') || (has('quality_mojibake') && out.indexOf('id="sbp-compliance"') >= 0)) {
      out = out.replace(/<section id="sbp-compliance"[\s\S]*?<\/section>/i, '');
      repaired.push('quality:removed_raw_compliance_block');
    }
    if (MOJIBAKE_RE.test(out)) {
      out = out.replace(/[^<>]+/g, function (node) {
        return MOJIBAKE_RE.test(node) ? '' : node;
      });
      repaired.push('quality:stripped_mojibake');
    }
    if (/\[MISSING[^\]]*\]/i.test(out)) {
      var maps = p.mapsUrl || (p.premisesAddress
        ? 'https://www.google.com/maps/search/?api=1&query=' +
          encodeURIComponent((p.storeName + ' ' + p.premisesAddress).trim()) : '');
      out = out.replace(/<a\b[^>]*>\s*\[MISSING[^\]]*\]\s*<\/a>/gi, maps ? '<a href="' + esc(maps) + '" target="_blank" rel="noopener">Get Directions</a>' : '');
      out = out.replace(/\[MISSING:\s*maps link\]/gi, maps ? 'Get Directions' : '');
      out = out.replace(/\s*\[MISSING[^\]]*\]\s*/gi, ' ');
      repaired.push('quality:missing_placeholder_removed');
    }
    if (/book (a )?(consultation|appointment)/i.test(out)) {
      var wa = (p.whatsapp || p.phone || '').replace(/\D/g, '').slice(-10);
      out = out.replace(/book (a )?(consultation|appointment)/gi, 'WhatsApp Enquiry');
      if (wa) out = out.replace(/href="[^"]*(consult|appointment|book)[^"]*"/gi,
        'href="https://wa.me/91' + wa + '" target="_blank" rel="noopener"');
      repaired.push('quality:consultation_cta_replaced');
    }
    if (/no gallery (images|photos)/i.test(out)) {
      out = out.replace(/<section\b[^>]*>(?:(?!<\/section>)[\s\S])*?no gallery (?:images|photos)(?:(?!<\/section>)[\s\S])*?<\/section>/gi, '');
      out = out.replace(/[^<>]*no gallery (images|photos)( provided)?\.?[^<>]*/gi, '');
      repaired.push('quality:empty_gallery_removed');
    }
    var rows = snapshot && snapshot.rows ? snapshot.rows : [];
    if (rows.length && has('quality_invented_stock')) {
      /* Invented medicine in the AI stock section: drop that whole
       * section; the compact exact-stock block is injected below. */
      out = out.replace(/<section\b[^>]*>(?:(?!<\/section>)[\s\S])*?(?:Weekly (?:Medicine )?Stock|MRP)(?:(?!<\/section>)[\s\S])*?<\/section>/gi,
        function (sec) {
          return qualityIssues(sec, input, snapshot).some(function (i) { return i.code === 'quality_invented_stock'; }) ? '' : sec;
        });
      repaired.push('quality:invented_stock_section_removed');
    }
    if (rows.length && has('quality_wrong_mrp')) {
      stockMentions(out).forEach(function (men) {
        var row = rows.filter(function (r) { return str(r.brand).toLowerCase().indexOf(men.name.toLowerCase()) === 0; })[0];
        if (row && Math.abs(num(row.mrp) - men.mrp) > 0.01) {
          var re = new RegExp('(MRP[:\\s]*(?:\\u20b9|Rs\\.?)?\\s*)' + String(men.mrp).replace('.', '\\.') + '\\b', 'i');
          out = out.replace(re, '$1' + num(row.mrp));
          repaired.push('quality:mrp_corrected_' + men.name.toLowerCase());
        }
      });
    }
    if ((has('quality_theme_not_applied') || has('quality_hero_contrast')) &&
        out.indexOf('sbp-quality-theme') < 0) {
      var style = themeOverrideStyle(p);
      out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, style + '</head>') : style + out;
      repaired.push('quality:theme_override_applied');
    }
    return { html: out, repaired: repaired };
  }
  /* Deterministic compliance block built ONLY from owner-entered data.
   * Premium styled card matching the chosen theme; Hindi/rupee/middle
   * dot are \uXXXX escapes so copy-paste deploy can never mojibake.
   * opts.onlyCodes: inject ONLY the missing pieces (no duplicate
   * licence/stock when the AI already has a trust section). */
  function complianceBlockHtml(input, snapshot, opts) {
    var p = normalizeProfile(input), ph = p.pharmacists[0] || {}, hospital = isHospital(p);
    var t = THEMES[p.theme] || THEMES['teal-medical'];
    var only = opts && opts.onlyCodes ? opts.onlyCodes : null;
    function want(code) { return !only || only.indexOf(code) >= 0; }
    var rows = snapshot && snapshot.rows ? snapshot.rows : [];
    function inr(n) { return '\u20b9' + num(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    var lic = p.licences.filter(function (l) { return l.number; }).map(function (l) {
      return '<li>Drug Licence Form ' + esc(l.form) + ': <b>' + esc(l.number) + '</b>' +
        (l.validUntil ? ' (valid until ' + esc(l.validUntil) + ')' : '') + '</li>';
    }).join('');
    var stock = rows.length
      ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px">' + rows.map(function (r) {
          return '<div style="background:#ffffff;border:1px solid ' + t.line + ';border-radius:14px;padding:12px 14px">' +
            '<b>' + esc(r.brand + (r.strength ? ' ' + r.strength : '')) + '</b>' +
            (r.pack ? '<div style="opacity:.75;font-size:13px">' + esc(r.pack) + '</div>' : '') +
            '<div>MRP ' + inr(r.mrp) + ' \u00b7 ' + esc(r.schedule || 'OTC') + ' \u00b7 ' + (r.inStock ? 'In Stock' : 'Out of Stock') +
            (hospital && (r.ptr || r.ptc) ? ' \u00b7 PTR ' + inr(r.ptr) + ' \u00b7 PTC ' + inr(r.ptc) : '') + '</div></div>';
        }).join('') + '</div>' +
        (snapshot.publishedAt ? '<p style="opacity:.75">Stock updated ' + esc(String(snapshot.publishedAt).slice(0, 10)) + '</p>' : '')
      : '<p>Stock list will be updated weekly. Please call the store to confirm medicine availability.</p>';
    var parts = [];
    if (want('missing_licence_20') || want('missing_licence_21') || want('missing_licence_20b') ||
        want('missing_licence_21b') || want('missing_licence_holder') || want('missing_premises_address')) {
      parts.push('<h2 style="margin:0 0 10px">Licence and Pharmacist / \u0932\u093e\u0907\u0938\u0947\u0902\u0938 \u0914\u0930 \u092b\u093e\u0930\u094d\u092e\u093e\u0938\u093f\u0938\u094d\u091f</h2>' +
        (p.storeName ? '<p><b>' + esc(p.storeName) + '</b></p>' : '') +
        (p.licenceHolder ? '<p>Licence holder: ' + esc(p.licenceHolder) + '</p>' : '') +
        (p.premisesAddress ? '<p>Licensed premises: ' + esc(p.premisesAddress) + '</p>' : '') +
        (lic ? '<ul>' + lic + '</ul>' : ''));
    }
    if (want('missing_pharmacist_name') || want('missing_pharmacist_registration') || want('missing_pharmacist_photo')) {
      parts.push('<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">' +
        (ph.photoUrl && ph.consent ? '<img src="' + esc(ph.photoUrl) + '" alt="' + esc(ph.name || 'Registered Pharmacist') +
          '" style="width:140px;max-width:140px;height:auto;border-radius:14px;object-fit:cover">' : '') +
        '<div>' + (ph.name ? '<p style="margin:0">Registered Pharmacist: <b>' + esc(ph.name) + '</b>' +
          (ph.qualification ? ', ' + esc(ph.qualification) : '') +
          (ph.registrationNumber ? ' \u00b7 Registration No: ' + esc(ph.registrationNumber) : '') + '</p>' : '') +
        (p.phone ? '<p style="margin:6px 0 0">Phone: ' + esc(p.phone) + (p.openingHours ? ' \u00b7 Hours: ' + esc(p.openingHours) : '') + '</p>' : '') +
        '</div></div>');
    }
    if (want('missing_stock_list')) {
      parts.push('<h3>Weekly medicine stock list / \u0938\u093e\u092a\u094d\u0924\u093e\u0939\u093f\u0915 \u0926\u0935\u093e \u0938\u094d\u091f\u0949\u0915 \u0938\u0942\u091a\u0940</h3>' + stock);
    }
    if (want('missing_disclaimer')) {
      parts.push('<p>This page displays licence, pharmacist and stock information for transparency. It is not an online medicine store. ' +
        'Prescription medicines are supplied only against a valid prescription, by or under the supervision of a registered pharmacist.</p>' +
        '<p>\u092f\u0939 \u092a\u0947\u091c \u092a\u093e\u0930\u0926\u0930\u094d\u0936\u093f\u0924\u093e \u0915\u0947 \u0932\u093f\u090f \u0932\u093e\u0907\u0938\u0947\u0902\u0938, \u092b\u093e\u0930\u094d\u092e\u093e\u0938\u093f\u0938\u094d\u091f \u0914\u0930 \u0938\u094d\u091f\u0949\u0915 \u0915\u0940 \u091c\u093e\u0928\u0915\u093e\u0930\u0940 \u0926\u093f\u0916\u093e\u0924\u093e \u0939\u0948\u0964 \u092f\u0939 \u0911\u0928\u0932\u093e\u0907\u0928 \u0926\u0935\u093e \u0926\u0941\u0915\u093e\u0928 \u0928\u0939\u0940\u0902 \u0939\u0948\u0964 ' +
        '\u092a\u094d\u0930\u093f\u0938\u094d\u0915\u094d\u0930\u093f\u092a\u094d\u0936\u0928 \u0926\u0935\u093e\u090f\u0902 \u0915\u0947\u0935\u0932 \u0935\u0948\u0927 \u092a\u0930\u094d\u091a\u0947 \u092a\u0930, \u092a\u0902\u091c\u0940\u0915\u0943\u0924 \u092b\u093e\u0930\u094d\u092e\u093e\u0938\u093f\u0938\u094d\u091f \u0915\u0940 \u0926\u0947\u0916\u0930\u0947\u0916 \u092e\u0947\u0902 \u0926\u0940 \u091c\u093e\u0924\u0940 \u0939\u0948\u0902\u0964</p>');
    }
    if (!parts.length) return '';
    return '<section id="sbp-compliance" style="max-width:1080px;margin:28px auto;padding:26px;border-radius:22px;' +
      'background:linear-gradient(160deg,' + t.mint + ',#ffffff);border:1px solid ' + t.line + ';' +
      'box-shadow:0 18px 44px rgba(6,40,61,.12);font-family:system-ui,sans-serif;line-height:1.55;color:' + t.ink + '">' +
      parts.join('') + '</section>';
  }
  /* Repair an AI draft, then QUALITY-GATE it: strip banned claims,
   * fix quality defects, inject only missing compliance pieces, and
   * re-check compliance + quality. ok=false => caller must NOT record
   * or publish this draft (premium template fallback instead). */
  function repairGeneratedHtml(html, input, snapshot) {
    var before = guardrailIssues(html, input, snapshot)
      .concat(qualityIssues(html, input, snapshot));
    var stripped = stripBannedClaims(html, input);
    var out = stripped.html, repaired = stripped.removed.slice();
    var q = repairQuality(out, input, snapshot);
    out = q.html; repaired = repaired.concat(q.repaired);
    leakedI18nKeys(out).forEach(function (k) {
      out = out.replace(new RegExp('>' + k + '<', 'g'), '>' + esc(enText(k)) + '<');
      repaired.push('placeholder:' + k);
    });
    var mid = guardrailIssues(out, input, snapshot);
    var missing = mid.filter(function (i) { return i.code.indexOf('missing_') === 0; });
    if (missing.length && out.indexOf('id="sbp-compliance"') < 0) {
      var block = complianceBlockHtml(input, snapshot,
        { onlyCodes: missing.map(function (i) { return i.code; }) });
      if (block) {
        out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, block + '</body>') : out + block;
        missing.forEach(function (i) { repaired.push('injected:' + i.code); });
      }
    }
    var after = guardrailIssues(out, input, snapshot)
      .concat(qualityIssues(out, input, snapshot));
    return { html: out, issuesBefore: before, issuesAfter: after,
             repaired: repaired, ok: after.length === 0 };
  }

  /* Optional medicine photo tile: owner photo when present, else a
   * premium initials tile (never a fake medicine photo, never broken). */
  var SUBCAT_ICONS = [
    [/antibiotic/i, 'M9 3h6v4H9zM7 7h10v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z'],
    [/fever|pain/i, 'M12 3v18M5 8c4 3 10 3 14 0M5 16c4-3 10-3 14 0'],
    [/vitamin|supplement/i, 'M12 3a7 7 0 1 0 7 7M12 3v7h7'],
    [/diabetes|sugar/i, 'M12 3c3 5 6 8.5 6 12a6 6 0 1 1-12 0c0-3.5 3-7 6-12z'],
    [/bp|heart|cardio/i, 'M12 20s-7-4.6-9.3-9A5.2 5.2 0 0 1 12 6a5.2 5.2 0 0 1 9.3 5C19 15.4 12 20 12 20z'],
    [/skin|derma/i, 'M5 19C5 10 12 4 20 4c0 9-6 15-15 15zM5 19c3-6 7-9 11-11'],
    [/eye|ear/i, 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
    [/baby|child/i, 'M12 21s-6-3.8-8-7.5A4.6 4.6 0 0 1 12 8a4.6 4.6 0 0 1 8 5.5C18 17.2 12 21 12 21z'],
    [/ors|electrolyte|hydration/i, 'M7 3h10l-1.5 18h-7zM7.5 10h9'],
    [/cough|cold/i, 'M4 14c3-6 13-6 16 0M12 4v4M8 20h8']
  ];
  function medicineInitials(brand) {
    var w = str(brand).replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!w.length) return 'Rx';
    return (w[0].charAt(0) + (w[1] ? w[1].charAt(0) : w[0].charAt(1) || '')).toUpperCase();
  }
  /* Premium frame: overlay schedule + stock badges, subcategory pill,
   * glass monogram tile when no photo. Same frame either way. */
  function medicinePhotoHtml(r) {
    var name = str(r.brand);
    var cat = str(r.subcategory || r.category);
    var sched = str(r.schedule).toUpperCase() || 'OTC';
    var badges = '<span class="pp-frame-badge sched' + (sched === 'OTC' ? ' otc' : '') + '">' +
        esc(sched === 'OTC' ? 'OTC' : 'Schedule ' + sched) + '</span>' +
      '<span class="pp-frame-badge stock' + (r.inStock ? '' : ' out') + '" data-i18n="' +
        (r.inStock ? 'inStock' : 'outStock') + '">' + (r.inStock ? 'In Stock' : 'Out of Stock') + '</span>';
    var mono = '<span class="pp-med-mono" aria-hidden="true"><span class="pp-med-initials">' +
      esc(medicineInitials(name)) + '</span></span>';
    if (r.photoUrl && /^https?:\/\//.test(r.photoUrl)) {
      return '<div class="pp-med-photo"><img src="' + esc(r.photoUrl) + '" alt="' + esc(name) +
        '" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'pp-med-photo-fallback\');this.remove()">' +
        mono + badges +
        (cat ? '<span class="pp-frame-cat">' + esc(cat) + '</span>' : '') + '</div>';
    }
    var icon = null;
    for (var i = 0; i < SUBCAT_ICONS.length; i++) if (SUBCAT_ICONS[i][0].test(cat)) { icon = SUBCAT_ICONS[i][1]; break; }
    return '<div class="pp-med-photo pp-med-photo-fallback">' + mono +
      (icon ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + icon + '"/></svg>' : '') +
      (cat ? '<span class="pp-med-cat">' + esc(cat) + '</span>' : '') + badges + '</div>';
  }

  /* ── Premium preview rendering (pharmacy-public design system) ──── */
  function renderPreviewHtml(input, snapshot, opts) {
    var p = normalizeProfile(input), o = opts || {};
    var theme = THEMES[p.theme] || THEMES.teal;
    var seo = seoFor(p, o.place || {});
    var snap = snapshot ? normalizeSnapshot(p, snapshot.rows || [], snapshot.publishedAt) : null;
    var weekly = weeklyStatus(snap);
    var ph = p.pharmacists[0] || {};
    var phone = p.phone.replace(/\D/g, '').slice(-10);
    var wa = (p.whatsapp || p.phone).replace(/\D/g, '').slice(-10);
    var maps = p.mapsUrl || 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(p.storeName + ' ' + p.premisesAddress);
    function inr(n) { return '₹' + num(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function tag(r) {
      var s = str(r.schedule).toUpperCase() || 'OTC';
      return s === 'OTC' ? '<span class="pp-tag t-otc">OTC</span>'
        : '<span class="pp-tag t-rx">Schedule ' + esc(s) + ' · <span data-i18n="rxRequired">Prescription required</span></span>';
    }
    function avail(r) {
      return r.inStock ? '<span class="pp-tag t-in" data-i18n="inStock">In Stock</span>' : '<span class="pp-tag t-out" data-i18n="outStock">Out of Stock</span>';
    }
    var rows = snap ? snap.rows : [];
    var openSt = Core && Core.openStatus ? Core.openStatus(p.openingHours)
      : { known: false, open: false, label: p.openingHours };
    var hospital = isHospital(p);
    var table = rows.length
      ? '<div class="pp-med-grid">' + rows.map(function (r) {
          return '<article class="pp-med-card pp-reveal" data-search="' + esc((r.brand + ' ' + r.generic + ' ' + r.manufacturer + ' ' + (r.subcategory || r.category || '')).toLowerCase()) +
            '" data-chip="' + (r.inStock ? 'in ' : '') + (['H', 'H1', 'X'].indexOf(r.schedule) >= 0 ? 'rx' : 'otc') + '">' +
            medicinePhotoHtml(r) +
            '<div class="pp-med-body"><div class="top"><div><b>' + esc(r.brand + (r.strength && r.brand.indexOf(r.strength.split(' ')[0]) < 0 ? ' ' + r.strength : '')) + '</b>' +
            '<div class="gen">' + esc([r.generic, r.manufacturer, r.pack].filter(Boolean).join(' \u00b7 ')) + '</div></div></div>' +
            '<div class="meta">' + tag(r) + '<span class="mrp"><span class="pp-price">' + inr(r.mrp) +
            '<small>MRP</small></span></span></div>' +
            (hospital ? '<div class="meta"><span>PTR <b>' + inr(r.ptr) + '</b></span><span>PTC <b>' + inr(r.ptc) + '</b></span></div>' : '') +
            '</div></article>';
        }).join('') + '</div>'
      : '<div class="pp-empty"><b data-i18n="stockEmptyT">Stock list will be updated weekly</b><span data-i18n="stockEmptyP">Please call the store to confirm medicine availability.</span></div>';
    var gallery = (o.gallery || p.gallery || []).map(str)
      .filter(function (u) { return /^https?:\/\//.test(u); }).slice(0, 6);
    var galleryHtml = gallery.length
      ? '<section class="pp-section pp-gallery-sec"><div class="pp-wrap"><p class="pp-eyebrow" data-i18n="gallery">Gallery</p>' +
        '<div class="pp-gallery" role="region" aria-label="Gallery">' + gallery.map(function (u, gi) {
          return '<figure class="pp-gallery-item pp-reveal"><img src="' + esc(u) + '" alt="' + esc(p.storeName) +
            '" loading="lazy" decoding="async"' + (gi === 0 ? ' fetchpriority="high"' : '') + '></figure>';
        }).join('') + '</div></div></section>'
      : '';

    var headHeroHtml = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(seo.title) + '</title>' +
      '<meta name="description" content="' + esc(seo.description) + '">' +
      '<meta name="keywords" content="' + esc(seo.keywords) + '">' +
      '<link rel="alternate" hreflang="en" href="?lang=en">' +
      '<link rel="alternate" hreflang="hi" href="?lang=hi">' +
      '<link rel="alternate" hreflang="x-default" href="?lang=en">' +
      (o.inlineCss
        ? '<style>' + String(o.inlineCss).replace(/<\/style/gi, '<\\/style') + '</style>'
        : '<link rel="stylesheet" href="' + esc(o.cssHref || 'lib/pharmacy-public.css') + '">') +
      '<style>:root{--navy:' + theme.navy + ';--navy2:' + theme.navy2 + ';--teal:' + theme.teal +
      ';--teal2:' + theme.teal2 + ';--mint:' + theme.mint + ';--accent:' + theme.accent +
      ';--glow:' + theme.glow + ';--bg:' + theme.bg + ';--card:' + theme.card +
      ';--ink:' + theme.ink + ';--ink2:' + theme.ink2 + ';--line:' + theme.line +
      '}.pp-hero{background:' + theme.hero + '}' + templateCss(p.template) + '</style>' +
      '<script type="application/ld+json">' + JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c') + '<\/script>' +
      '</head><body class="pp-theme-' + p.theme + ' pp-template-' + p.template + (theme.dark || p.template === 'premium-dark' ? ' pp-dark' : '') + '" data-template="' + p.template + '">' +
      '<header class="pp-top"><div class="pp-wrap pp-top-in"><div class="pp-logo">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 4v16M4 12h16"/></svg></div>' +
      '<div class="pp-store"><b>' + esc(p.storeName) + '</b><span><span class="pp-dot ' +
      (openSt.known ? (openSt.open ? 'open' : 'closed') : '') + '" id="ppOpenDot"></span>' +
      '<span id="ppOpenStatus" data-hours="' + esc(p.openingHours) + '">' +
      esc(openSt.known ? openSt.label : p.openingHours) + '</span>' +
      '<em class="pp-hours-txt"> · ' + esc(p.openingHours) + '</em></span></div>' +
      '<div class="pp-lang" role="group" aria-label="Language / भाषा"><button class="on" data-lang="en" aria-pressed="true">EN</button><button data-lang="hi" aria-pressed="false">हिंदी</button></div>' +
      '<button id="ppLangSuggest" class="pp-btn dir" style="display:none">हिंदी में देखें</button>' +
      '<nav class="pp-top-actions">' +
      (wa ? '<a class="pp-btn wa" href="https://wa.me/91' + wa + '" target="_blank" rel="noopener" data-i18n="whatsapp">WhatsApp</a>' : '') +
      '<a class="pp-btn dir" href="' + esc(maps) + '" target="_blank" rel="noopener" data-i18n="directions">Directions</a>' +
      (phone ? '<a class="pp-btn call" href="tel:+91' + phone + '" data-i18n="call">Call</a>' : '') +
      '</nav></div></header>' +
      '<section class="pp-hero"><div class="pp-wrap pp-hero-in pp-fade">' +
      '<p class="pp-eyebrow" data-i18n="heroEyebrow">Licensed Medical Store</p>' +
      '<h1>' + esc(p.storeName) + '</h1>' +
      '<p class="pp-hero-sub" data-i18n="heroSub">Your neighbourhood pharmacy — verified licence, a registered pharmacist on duty, and a medicine stock list updated every week.</p>' +
      '<div class="pp-badges"><span class="pp-badge" data-i18n="badgeLicensed">Licensed Pharmacy</span>' +
      '<span class="pp-badge"><span data-i18n="badgePharmacist">Registered Pharmacist</span>' + (ph.name ? ' · ' + esc(ph.name) : '') + '</span>' +
      '<span class="pp-badge" data-i18n="badgeStock">Weekly Stock Updated</span></div>' +
      '<div class="pp-hero-cta"><a class="pp-btn call big" href="#stock" data-i18n="checkStock">Check Medicine Stock</a>' +
      (phone ? '<a class="pp-btn glass big" href="tel:+91' + phone + '">' + esc(p.phone) + '</a>' : '') + '</div></div>' +
      '<div class="pp-lic-strip"><div class="pp-wrap pp-lic-strip-in">' +
      p.licences.filter(function (l) { return l.number; }).map(function (l) {
        return '<div><b><span data-i18n="drugLicence">Drug Licence</span> ' + esc(l.form) + '</b><span>' + esc(l.number) + '</span></div>';
      }).join('') +
      '<div><b data-i18n="licenceHolder">Licence Holder</b><span>' + esc(p.licenceHolder) + '</span></div></div></div></section>';
    var servicesHtml = '<section class="pp-section"><div class="pp-wrap"><p class="pp-eyebrow" data-i18n="servicesEyebrow">What We Offer</p>' +
      '<h2 class="pp-h2" data-i18n="servicesH">Care for every need, under one roof</h2>' +
      '<p class="pp-lead" data-i18n="servicesP">Prescription medicines are dispensed only against a valid prescription, under the supervision of our registered pharmacist.</p>' +
      '<div class="pp-grid">' +
      ((o.services && o.services.length) || (p.services && p.services.length)
        ? (o.services && o.services.length ? o.services : p.services).slice(0, 6).map(function (sv) {
            var name = typeof sv === 'string' ? sv : (sv.name || sv.title || '');
            var desc = typeof sv === 'string' ? '' : (sv.description || '');
            return '<article class="pp-card"><h3>' + esc(name) + '</h3>' +
              (desc ? '<p>' + esc(desc) + '</p>' : '') +
              '<a class="pp-link" href="#stock"><span data-i18n="viewStock">View stock list</span> \u2192</a></article>';
          }).join('')
        : [['s1t', 's1p'], ['s2t', 's2p'], ['s3t', 's3p']]
          .concat(p.homeDelivery ? [['s4t', 's4p']] : [])
          .map(function (s) {
            return '<article class="pp-card"><h3 data-i18n="' + s[0] + '">' + esc(enText(s[0])) + '</h3><p data-i18n="' + s[1] + '">' + esc(enText(s[1])) + '</p>' +
              '<a class="pp-link" href="#stock"><span data-i18n="viewStock">View stock list</span> \u2192</a></article>';
          }).join('')) + '</div></div></section>';
    var trustHtml = '<section class="pp-section"><div class="pp-wrap"><div class="pp-cols">' +
      '<article class="pp-card pp-pharm"><p class="pp-eyebrow" data-i18n="pharmacistEyebrow">Registered Pharmacist</p><div class="pp-pharm-in">' +
      (ph.photoUrl && ph.consent ? '<img class="pp-photo" src="' + esc(ph.photoUrl) + '" alt="' + esc(ph.name) + '">'
        : '<div class="pp-photo-fallback" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-5.5 8-5.5s6.5 1.5 8 5.5"/></svg></div>') +
      '<div><h3>' + esc(ph.name || '—') + '</h3>' +
      (ph.qualification ? '<div class="qual">' + esc(ph.qualification) + '</div>' : '') +
      '<p style="color:var(--ink2);margin:10px 0 0;font-size:14.5px" data-i18n="pharmacistP">Every prescription at our store is checked and dispensed under a registered pharmacist.</p>' +
      (ph.registrationNumber ? '<span class="pp-reg"><span data-i18n="registrationNo">Registration No</span>: ' + esc(ph.registrationNumber) + '</span>' : '') +
      '</div></div></article>' +
      '<article class="pp-card"><p class="pp-eyebrow" data-i18n="licenceEyebrow">Licence and Compliance</p>' +
      '<h3 style="font-size:21px;margin:0 0 8px" data-i18n="licenceH">Licence details</h3>' +
      p.licences.filter(function (l) { return l.number; }).map(function (l) {
        return '<div class="pp-lic-row"><span class="f"><span data-i18n="drugLicence">Drug Licence</span> ' + esc(l.form) + '</span><span class="n">' +
          esc(l.number) + (l.validUntil ? '<span class="v"><span data-i18n="validDue">Valid / retention due</span>: ' + esc(l.validUntil) + '</span>' : '') + '</span></div>';
      }).join('') +
      '<dl class="pp-kv"><dt data-i18n="licenceHolder">Licence Holder</dt><dd>' + esc(p.licenceHolder) + '</dd>' +
      '<dt data-i18n="owner">Owner</dt><dd>' + esc(p.ownerName) + '</dd>' +
      '<dt data-i18n="premises">Licensed Premises</dt><dd>' + esc(p.premisesAddress) + '</dd></dl></article>' +
      '</div></div></section>';
    var stockHtml = '<section class="pp-section" id="stock"><div class="pp-wrap"><p class="pp-eyebrow" data-i18n="stockEyebrow">Medicine Availability</p>' +
      '<h2 class="pp-h2" data-i18n="stockH">Weekly medicine stock list</h2>' +
      '<p class="pp-lead" data-i18n="stockP">Search the medicines available at our store. Stock changes daily, so please call to confirm before visiting.</p>' +
      '<div class="pp-stock"><div class="pp-stock-head"><div class="pp-fresh' + (weekly.stale && snap ? ' stale' : '') + '"><div>' +
      '<b>' + (snap ? '<span data-i18n="' + (weekly.stale ? 'stockOverdue' : 'stockUpdated') + '">' + (weekly.stale ? 'Stock update overdue' : 'Stock updated') + '</span> · ' +
        esc(new Date(snap.publishedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' IST')
        : '<span data-i18n="stockNotPublished">Stock list not published yet</span>') + '</b>' +
      '<span data-i18n="' + (weekly.stale && snap ? 'stockStaleSub' : 'stockFreshSub') + '">' + (weekly.stale && snap ? 'This list may be out of date. Please call the store to confirm availability.'
        : 'Published from our billing stock. Updated at least once a week.') + '</span></div></div>' +
      '<div class="pp-search"><input id="stockSearch" type="search" data-i18n-ph="searchPh" placeholder="Search medicine, generic name or manufacturer"></div>' +
      '<div class="pp-chips">' +
      [['all', 'chipAll', 'All Medicines'], ['in', 'chipIn', 'In Stock'], ['rx', 'chipRx', 'Prescription (H / H1 / X)'], ['otc', 'chipOtc', 'OTC']]
        .map(function (c, i) { return '<button class="pp-chip' + (i === 0 ? ' on' : '') + '" data-chip="' + c[0] + '" data-i18n="' + c[1] + '">' + c[2] + '</button>'; }).join('') +
      '</div></div><div class="pp-count" data-stock-count="' + rows.length + '">Showing ' + rows.length + ' of ' + rows.length + ' medicines</div>' +
      table + '</div></div></section>';
    var visitHtml = '<section class="pp-section"><div class="pp-wrap"><p class="pp-eyebrow" data-i18n="visitEyebrow">Visit Us</p>' +
      '<h2 class="pp-h2" data-i18n="visitH">Store information</h2><div class="pp-info" style="margin-top:22px">' +
      '<article class="pp-card">' +
      '<div class="pp-hours"><span data-i18n="address">Address</span><b style="text-align:right;max-width:62%">' + esc(p.premisesAddress) + '</b></div>' +
      '<div class="pp-hours"><span data-i18n="openingHours">Opening Hours</span><b>' + esc(p.openingHours) + '</b></div>' +
      (phone ? '<div class="pp-hours"><span data-i18n="phone">Phone</span><b>' + esc(p.phone) + '</b></div>' : '') +
      '<div class="pp-hours"><span data-i18n="drugLicence">Drug Licence</span><b>' +
      p.licences.filter(function (l) { return l.number; }).map(function (l) { return '<span data-i18n="formLabel">Form</span> ' + esc(l.form) + ': ' + esc(l.number); }).join(' · ') +
      '</b></div></article>' +
      '<div class="pp-map"><div><b style="color:#fff;font-size:18px;display:block;margin-bottom:6px">' + esc(p.storeName) + '</b>' +
      '<span style="font-size:14px">' + esc(p.premisesAddress) + '</span><br>' +
      '<a class="pp-btn call" style="margin-top:18px" href="' + esc(maps) + '" target="_blank" rel="noopener" data-i18n="getDirections">Get Directions</a>' +
      '</div></div></div></div></section>';
    var faqHtml = '<section class="pp-section"><div class="pp-wrap"><p class="pp-eyebrow" data-i18n="faqEyebrow">Good to Know</p>' +
      '<h2 class="pp-h2" data-i18n="faqH">Frequently asked questions</h2><div class="pp-faq" style="margin-top:22px">' +
      [['q1', 'a1'], ['q2', 'a2'], ['q3', 'a3'], ['q4', 'a4']]
        .map(function (f, i) {
          return '<details' + (i === 0 ? ' open' : '') + '><summary data-i18n="' + f[0] + '">' + esc(enText(f[0])) + '</summary><div class="ans" data-i18n="' + f[1] + '">' + esc(enText(f[1])) + '</div></details>';
        }).join('') + '</div></div></section>';
    var footerHtml = '<footer class="pp-footer"><div class="pp-wrap pp-footer-in"><h3>' + esc(p.storeName) + '</h3>' +
      '<p class="lic">' + p.licences.filter(function (l) { return l.number; })
        .map(function (l) { return '<span data-i18n="drugLicence">Drug Licence</span> ' + esc(l.form) + ': ' + esc(l.number); }).join(' · ') +
      (ph.name ? ' · <span data-i18n="badgePharmacist">Registered Pharmacist</span>: ' + esc(ph.name) + (ph.registrationNumber ? ' (' + esc(ph.registrationNumber) + ')' : '') : '') + '</p>' +
      '<p>' + esc(p.premisesAddress) + (phone ? ' · ' + esc(p.phone) : '') + '</p>' +
      '<p data-i18n="disclaimer">This page displays licence, pharmacist and stock information for transparency. It is not an online medicine store. ' +
      'Prescription medicines are supplied only against a valid prescription, by or under the supervision of a registered pharmacist.</p>' +
      '<div class="pp-powered"><span>© ' + new Date().getFullYear() + ' ' + esc(p.storeName) + '</span>' +
      '<span><span data-i18n="poweredBy">Powered by</span> <b>ShopBillPro</b></span></div></div></footer>' +
      '<script>window.__SBP_SEO=' + JSON.stringify({ en: { title: seo.title, desc: seo.description }, hi: { title: seo.titleHi, desc: seo.descriptionHi } }).replace(/</g, '\\u003c') + ';' +
      'window.__SBP_OPEN=' + JSON.stringify({ known: !!openSt.known, open: !!openSt.open, always: !!openSt.always, opensAt: openSt.opensAt || '', closesAt: openSt.closesAt || '', opensWhen: openSt.opensWhen || '' }) + ';<\/script>' +
      '<script>(function(){function updOpen(){var el=document.getElementById("ppOpenStatus");if(!el)return;' +
      'var text=el.dataset.hours||"";var m=text.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(AM|PM)?\\s*(?:[-–—]|to)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(AM|PM)?/i);' +
      'var T=window.__SBP_T||function(k){return ({openNow:"Open Now",closed:"Closed",closes:"Closes",opens:"Opens",open24:"Open Now \u00b7 24 Hours"})[k]||k;};' +
      'if(/24\\s*(hours|hrs)/i.test(text)){el.textContent=T("open24");return;}if(!m)return;' +
      'function mins(h,mi,ap){h=parseInt(h,10);if(ap){h=h%12;if(ap.toUpperCase()==="PM")h+=12;}return h*60+parseInt(mi||"0",10);}' +
      'function fmt(x){x=((x%1440)+1440)%1440;var h=Math.floor(x/60),mi=x%60;return (h%12||12)+":"+(mi<10?"0":"")+mi+" "+(h>=12?"PM":"AM");}' +
      'var from=mins(m[1],m[2],m[3]),to=mins(m[4],m[5],m[6]);if(!m[3]&&m[6]&&from>=to)from=Math.max(0,from-720);' +
      'var parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()),o={};' +
      'parts.forEach(function(x){o[x.type]=x.value;});var cur=(parseInt(o.hour,10)%24)*60+parseInt(o.minute,10);' +
      'var end=to<=from?to+1440:to;var open=(cur>=from&&cur<end)||(cur+1440>=from&&cur+1440<end);' +
      'el.textContent=open?(T("openNow")+" · "+T("closes")+" "+fmt(to)):(T("closed")+" · "+T("opens")+" "+fmt(from));' +
      'if(window.__SBP_OPEN){window.__SBP_OPEN.open=open;window.__SBP_OPEN.known=true;window.__SBP_OPEN.closesAt=fmt(to);window.__SBP_OPEN.opensAt=fmt(from);}' +
      'var dot=document.getElementById("ppOpenDot");if(dot)dot.className="pp-dot "+(open?"open":"closed");}' +
      'updOpen();setInterval(updOpen,60000);var chip="all",q="";function apply(){' +
      'document.querySelectorAll("[data-search]").forEach(function(el){' +
      'var okQ=!q||el.dataset.search.indexOf(q)>=0;' +
      'var okC=chip==="all"||(" "+el.dataset.chip+" ").indexOf(" "+chip+" ")>=0;' +
      'el.style.display=(okQ&&okC)?"":"none";});}' +
      'var s=document.getElementById("stockSearch");if(s)s.oninput=function(e){q=e.target.value.trim().toLowerCase();apply();};' +
      'document.querySelectorAll(".pp-chip").forEach(function(b){b.onclick=function(){chip=b.dataset.chip;' +
      'document.querySelectorAll(".pp-chip").forEach(function(x){x.classList.toggle("on",x===b);});apply();};});' +
      '})();<\/script>' +
      '<script>(function(){var els=document.querySelectorAll(".pp-reveal,.pp-section,.pp-card");' +
      'if(!("IntersectionObserver" in window)){els.forEach(function(e){e.classList.add("pp-in");});return;}' +
      'var io=new IntersectionObserver(function(en){en.forEach(function(x){if(x.isIntersecting){x.target.classList.add("pp-in");io.unobserve(x.target);}});},{threshold:.08});' +
      'els.forEach(function(e){e.classList.add("pp-reveal");io.observe(e);});})();<\/script>' +
      '<script>' + (i18n() ? i18n().inlineScript() : '') + '<\/script>' +
      '</body></html>';
    var sectionMap = { services: servicesHtml, gallery: galleryHtml, trust: trustHtml,
                       stock: stockHtml, visit: visitHtml, faq: faqHtml };
    return headHeroHtml + templateOrder(p.template).map(function (k) { return sectionMap[k] || ''; }).join('') + footerHtml;
  }

  return {
    SUBTYPE_MAP: SUBTYPE_MAP, SUBTYPE_LABELS: SUBTYPE_LABELS, THEMES: THEMES,
    canonicalSubtype: canonicalSubtype, isPharmacySubtype: isPharmacySubtype,
    isHospital: isHospital, requiredLicenceForms: requiredLicenceForms,
    normalizeProfile: normalizeProfile, validateForPublish: validateForPublish,
    completeness: completeness, normalizeSnapshot: normalizeSnapshot,
    snapshotFromManual: snapshotFromManual, snapshotFromCSV: snapshotFromCSV,
    weeklyStatus: weeklyStatus, seoFor: seoFor,
    buildAiPromptSpec: buildAiPromptSpec, validateGeneratedHtml: validateGeneratedHtml,
    guardrailIssues: guardrailIssues, stripBannedClaims: stripBannedClaims,
    complianceBlockHtml: complianceBlockHtml, repairGeneratedHtml: repairGeneratedHtml,
    qualityIssues: qualityIssues, repairQuality: repairQuality, stockMentions: stockMentions,
    leakedI18nKeys: leakedI18nKeys, canonicalTheme: canonicalTheme,
    canonicalTemplate: canonicalTemplate, templateCss: templateCss, TEMPLATE_IDS: TEMPLATE_IDS,
    medicineInitials: medicineInitials, medicinePhotoHtml: medicinePhotoHtml,
    renderPreviewHtml: renderPreviewHtml
  };
});
