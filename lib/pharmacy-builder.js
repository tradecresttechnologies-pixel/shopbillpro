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
    module.exports = factory(core);
  } else {
    root.SBPPharmacyBuilder = factory(root.SBPPharmacy || null);
  }
})(typeof window !== 'undefined' ? window : this, function (Core) {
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
  var THEMES = {
    teal:  { label: 'Teal',  navy: '#06283d', navy2: '#0a3d57', teal: '#0a7c72', teal2: '#0ca678', mint: '#e6f6f1', hero: 'linear-gradient(125deg,#041c2c 0%,#06283d 38%,#0a4d5c 72%,#0a7c72 115%)' },
    navy:  { label: 'Navy',  navy: '#0a1f44', navy2: '#123a7d', teal: '#1d4ed8', teal2: '#38bdf8', mint: '#e8f0fe', hero: 'linear-gradient(125deg,#050f26 0%,#0a1f44 40%,#123a7d 75%,#1d4ed8 115%)' },
    green: { label: 'Green', navy: '#06351f', navy2: '#0a5230', teal: '#087f5b', teal2: '#12b886', mint: '#e6fcf5', hero: 'linear-gradient(125deg,#03240f 0%,#06351f 40%,#0a5230 75%,#087f5b 115%)' },
    blue:  { label: 'Blue',  navy: '#082f49', navy2: '#075985', teal: '#0284c7', teal2: '#06b6d4', mint: '#e0f2fe', hero: 'linear-gradient(125deg,#041e33 0%,#082f49 40%,#075985 75%,#0284c7 115%)' }
  };

  function str(v) { return String(v == null ? '' : v).trim(); }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function esc(s) {
    return str(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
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
        theme: THEMES[str(i.theme)] ? str(i.theme) : 'teal',
        stockSource: str(i.stockSource) || 'snapshot',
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
      theme: i.theme, stockSource: i.stockSource, licences: licences,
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
    return { title: title, description: description, keywords: keywords, jsonLd: jsonLd };
  }

  /* ── AI prompt guardrails ───────────────────────────────────────── */
  function buildAiPromptSpec(input, snapshot) {
    var p = normalizeProfile(input), ph = p.pharmacists[0] || {};
    function val(v, label) { return str(v) ? str(v) : '[MISSING: ' + label + ' — show a clearly flagged placeholder, do not invent]'; }
    var licenceLines = requiredLicenceForms(p).map(function (form) {
      var lic = p.licences.filter(function (l) { return l.form === form; })[0] || {};
      return '  - Drug Licence Form ' + form + ': ' + val(lic.number, 'Form ' + form + ' number') +
             ' (valid / retention due: ' + val(lic.validUntil, 'Form ' + form + ' validity') + ')';
    }).join('\n');
    var stockLine = snapshot && snapshot.rows && snapshot.rows.length
      ? snapshot.rows.length + ' medicines, last updated ' + snapshot.publishedAt +
        '. Show search + In Stock / Prescription (H/H1/X) / OTC filter chips, MRP and availability' +
        (isHospital(p) ? ', plus PTR and PTC columns with manufacturer and generic name.' : '. Never show PTR, PTC or purchase prices.')
      : '[MISSING: weekly stock list — show "Stock list will be updated weekly" placeholder, do not invent medicines or prices]';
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
      '  1. Never invent licence numbers, pharmacist names/registration, qualifications, prices, medicines, ratings, reviews, years of experience or claims. Missing data stays a flagged [MISSING: ...] placeholder.',
      '  2. Never claim government, FSDA, drug-department or any authority approval/certification.',
      '  3. This is an information page, NOT an online medicine store: no "order medicines online", "buy online", cart or checkout wording. Call/WhatsApp is for enquiry only.',
      '  4. Prescription wording must be exact in meaning: Schedule H, H1 and X medicines are supplied only against a valid doctor prescription, by or under the supervision of the registered pharmacist. Never suggest prescription medicines without a prescription, and never suggest substituting a prescribed Schedule H/H1/X medicine.',
      isHospital(p)
        ? '  5. Hospital pharmacy: show manufacturer, generic name, PTR and PTC in the stock/price list.'
        : '  5. Retail pharmacy: never show PTR, PTC, purchase price or margins anywhere.',
      '  6. Footer disclaimer: licence/pharmacist/stock information for transparency; not an online medicine store.',
      '  7. SEO: Pharmacy schema JSON-LD with the exact licence identifiers, pharmacist, hours and address above; local title/description with area and city.',
      '  8. Theme: ' + p.theme + ' healthcare palette, pharmacy-public design system, mobile stock cards (no wide table on phones), Hindi/English toggle.'
    ].join('\n');
  }

  var FORBIDDEN = [
    { re: /fsda[\s-]*approved|government[\s-]*approved|approved by (the )?(fsda|government|drug)/i, label: 'government/FSDA approval claim' },
    { re: /order medicines online|buy medicines online|order online|online medicine store|add to cart|checkout/i, label: 'online medicine sale claim' },
    { re: /no prescription (needed|required)|without (a )?prescription/i, label: 'prescription-free claim' }
  ];
  /* Post-generation guardrail check on AI HTML. */
  function validateGeneratedHtml(html, input) {
    var p = normalizeProfile(input), text = String(html || ''), errors = [];
    FORBIDDEN.forEach(function (f) {
      /* The required disclaimer legitimately says "not an online medicine
       * store" — strip negated disclaimer sentences before checking. */
      /* Strip negated/FAQ contexts: disclaimer, the FAQ question itself,
         and OTC wording ("OTC ... without prescription") are compliant. */
      var cleaned = text
        .replace(/not an online medicine store/gi, '')
        .replace(/can i order medicines online[^<]*/gi, '')
        .replace(/\bOTC\b[\s\S]{0,160}?without (a )?prescription/gi, 'OTC')
        .replace(/[^<>]*do not need a prescription[^<>]*/gi, '');
      if (f.re.test(cleaned)) errors.push('Generated website contains a forbidden ' + f.label + '.');
    });
    p.licences.filter(function (l) { return l.number; }).forEach(function (l) {
      if (text.indexOf(l.number) < 0) errors.push('Generated website is missing Drug Licence Form ' + l.form + ' number ' + l.number + '.');
    });
    var ph = p.pharmacists[0] || {};
    if (ph.registrationNumber && text.indexOf(ph.registrationNumber) < 0) {
      errors.push('Generated website is missing pharmacist registration number ' + ph.registrationNumber + '.');
    }
    if (!isHospital(p) && /\bPTR\b|\bPTC\b/.test(text)) {
      errors.push('Retail pharmacy website must not show PTR/PTC.');
    }
    return errors;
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
        : '<span class="pp-tag t-rx">Schedule ' + esc(s) + ' · Prescription required</span>';
    }
    function avail(r) {
      return r.inStock ? '<span class="pp-tag t-in">In Stock</span>' : '<span class="pp-tag t-out">Out of Stock</span>';
    }
    var rows = snap ? snap.rows : [];
    var openSt = Core && Core.openStatus ? Core.openStatus(p.openingHours)
      : { known: false, open: false, label: p.openingHours };
    var hospital = isHospital(p);
    var table = rows.length
      ? '<table class="pp"><thead><tr><th>Medicine</th><th>Generic</th><th>Manufacturer</th><th>Pack</th><th>MRP</th>' +
        (hospital ? '<th>PTR</th><th>PTC</th>' : '') + '<th>Availability</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr data-search="' + esc((r.brand + ' ' + r.generic + ' ' + r.manufacturer + ' ' + (r.subcategory || r.category || '')).toLowerCase()) +
            '" data-chip="' + (r.inStock ? 'in ' : '') + (['H', 'H1', 'X'].indexOf(r.schedule) >= 0 ? 'rx' : 'otc') + '">' +
            '<td class="pp-med"><b>' + esc(r.brand + (r.strength && r.brand.indexOf(r.strength.split(' ')[0]) < 0 ? ' ' + r.strength : '')) +
            '</b><small>' + tag(r) + '</small></td><td>' + esc(r.generic || '—') + '</td><td>' +
            esc(r.manufacturer || '—') + '</td><td>' + esc(r.pack || '—') + '</td><td class="pp-price">' + inr(r.mrp) + '</td>' +
            (hospital ? '<td class="pp-price">' + inr(r.ptr) + '</td><td class="pp-price">' + inr(r.ptc) + '</td>' : '') +
            '<td>' + avail(r) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<div class="pp-cards">' + rows.map(function (r) {
          return '<article class="pp-med-card" data-search="' + esc((r.brand + ' ' + r.generic + ' ' + r.manufacturer + ' ' + (r.subcategory || r.category || '')).toLowerCase()) +
            '" data-chip="' + (r.inStock ? 'in ' : '') + (['H', 'H1', 'X'].indexOf(r.schedule) >= 0 ? 'rx' : 'otc') + '">' +
            '<div class="top"><div><b>' + esc(r.brand) + '</b><div class="gen">' +
            esc([r.generic, r.manufacturer, r.pack].filter(Boolean).join(' · ')) + '</div></div>' + avail(r) + '</div>' +
            '<div class="meta">' + tag(r) + '<span class="mrp"><span class="pp-price">' + inr(r.mrp) +
            '<small>MRP</small></span></span></div>' +
            (hospital ? '<div class="meta"><span>PTR <b>' + inr(r.ptr) + '</b></span><span>PTC <b>' + inr(r.ptc) + '</b></span></div>' : '') +
            '</article>';
        }).join('') + '</div>'
      : '<div class="pp-empty"><b>Stock list will be updated weekly</b>Please call the store to confirm medicine availability.</div>';

    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(seo.title) + '</title>' +
      '<meta name="description" content="' + esc(seo.description) + '">' +
      '<meta name="keywords" content="' + esc(seo.keywords) + '">' +
      (o.inlineCss
        ? '<style>' + String(o.inlineCss).replace(/<\/style/gi, '<\\/style') + '</style>'
        : '<link rel="stylesheet" href="' + esc(o.cssHref || 'lib/pharmacy-public.css') + '">') +
      '<style>:root{--navy:' + theme.navy + ';--navy2:' + theme.navy2 + ';--teal:' + theme.teal +
      ';--teal2:' + theme.teal2 + ';--mint:' + theme.mint + '}.pp-hero{background:' + theme.hero + '}</style>' +
      '<script type="application/ld+json">' + JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c') + '<\/script>' +
      '</head><body>' +
      '<header class="pp-top"><div class="pp-wrap pp-top-in"><div class="pp-logo">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 4v16M4 12h16"/></svg></div>' +
      '<div class="pp-store"><b>' + esc(p.storeName) + '</b><span><span class="pp-dot ' +
      (openSt.known ? (openSt.open ? 'open' : 'closed') : '') + '" id="ppOpenDot"></span>' +
      '<span id="ppOpenStatus" data-hours="' + esc(p.openingHours) + '">' +
      esc(openSt.known ? openSt.label : p.openingHours) + '</span>' +
      '<em class="pp-hours-txt"> · ' + esc(p.openingHours) + '</em></span></div>' +
      '<div class="pp-lang"><button class="on" data-lang="en">EN</button><button data-lang="hi">हिंदी</button></div>' +
      '<nav class="pp-top-actions">' +
      (wa ? '<a class="pp-btn wa" href="https://wa.me/91' + wa + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
      '<a class="pp-btn dir" href="' + esc(maps) + '" target="_blank" rel="noopener">Directions</a>' +
      (phone ? '<a class="pp-btn call" href="tel:+91' + phone + '">Call</a>' : '') +
      '</nav></div></header>' +
      '<section class="pp-hero"><div class="pp-wrap pp-hero-in pp-fade">' +
      '<p class="pp-eyebrow" data-en="Licensed Medical Store" data-hi="लाइसेंस प्राप्त मेडिकल स्टोर">Licensed Medical Store</p>' +
      '<h1>' + esc(p.storeName) + '</h1>' +
      '<p class="pp-hero-sub">Your neighbourhood pharmacy — verified licence, a registered pharmacist on duty, and a medicine stock list updated every week.</p>' +
      '<div class="pp-badges"><span class="pp-badge">Licensed Pharmacy</span>' +
      '<span class="pp-badge">Registered Pharmacist' + (ph.name ? ' · ' + esc(ph.name) : '') + '</span>' +
      '<span class="pp-badge">Weekly Stock Updated</span></div>' +
      '<div class="pp-hero-cta"><a class="pp-btn call big" href="#stock">Check Medicine Stock</a>' +
      (phone ? '<a class="pp-btn glass big" href="tel:+91' + phone + '">' + esc(p.phone) + '</a>' : '') + '</div></div>' +
      '<div class="pp-lic-strip"><div class="pp-wrap pp-lic-strip-in">' +
      p.licences.filter(function (l) { return l.number; }).map(function (l) {
        return '<div><b>Drug Licence ' + esc(l.form) + '</b><span>' + esc(l.number) + '</span></div>';
      }).join('') +
      '<div><b>Licence Holder</b><span>' + esc(p.licenceHolder) + '</span></div></div></div></section>' +
      '<section class="pp-section"><div class="pp-wrap"><p class="pp-eyebrow">What We Offer</p>' +
      '<h2 class="pp-h2">Care for every need, under one roof</h2>' +
      '<p class="pp-lead">Prescription medicines are dispensed only against a valid prescription, under the supervision of our registered pharmacist.</p>' +
      '<div class="pp-grid">' +
      [['Prescription Medicines', 'Schedule H, H1 and other prescription medicines, dispensed by or under our registered pharmacist against your doctor’s prescription.'],
       ['OTC and Wellness', 'Everyday care without prescription — pain relief, ORS, vitamins, personal care and wellness essentials.'],
       ['Surgical Items', 'Dressings, BP monitors, glucometers, supports and home-care medical supplies.']]
        .concat(p.homeDelivery ? [['Home Delivery Enquiry', 'Call or WhatsApp us to ask about home delivery in your area. Medicines are supplied from our licensed store only.']] : [])
        .map(function (s) {
          return '<article class="pp-card"><h3>' + esc(s[0]) + '</h3><p>' + esc(s[1]) + '</p>' +
            '<a class="pp-link" href="#stock">View stock list →</a></article>';
        }).join('') + '</div></div></section>' +
      '<section class="pp-section"><div class="pp-wrap"><div class="pp-cols">' +
      '<article class="pp-card pp-pharm"><p class="pp-eyebrow">Registered Pharmacist</p><div class="pp-pharm-in">' +
      (ph.photoUrl && ph.consent ? '<img class="pp-photo" src="' + esc(ph.photoUrl) + '" alt="' + esc(ph.name) + '">'
        : '<div class="pp-photo-fallback" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-5.5 8-5.5s6.5 1.5 8 5.5"/></svg></div>') +
      '<div><h3>' + esc(ph.name || '—') + '</h3>' +
      (ph.qualification ? '<div class="qual">' + esc(ph.qualification) + '</div>' : '') +
      '<p style="color:var(--ink2);margin:10px 0 0;font-size:14.5px">Every prescription at our store is checked and dispensed under a registered pharmacist.</p>' +
      (ph.registrationNumber ? '<span class="pp-reg">Registration No: ' + esc(ph.registrationNumber) + '</span>' : '') +
      '</div></div></article>' +
      '<article class="pp-card"><p class="pp-eyebrow">Licence and Compliance</p>' +
      '<h3 style="font-size:21px;margin:0 0 8px">Licence details</h3>' +
      p.licences.filter(function (l) { return l.number; }).map(function (l) {
        return '<div class="pp-lic-row"><span class="f">Drug Licence ' + esc(l.form) + '</span><span class="n">' +
          esc(l.number) + (l.validUntil ? '<span class="v">Valid / retention due: ' + esc(l.validUntil) + '</span>' : '') + '</span></div>';
      }).join('') +
      '<dl class="pp-kv"><dt>Licence Holder</dt><dd>' + esc(p.licenceHolder) + '</dd>' +
      '<dt>Owner</dt><dd>' + esc(p.ownerName) + '</dd>' +
      '<dt>Licensed Premises</dt><dd>' + esc(p.premisesAddress) + '</dd></dl></article>' +
      '</div></div></section>' +
      '<section class="pp-section" id="stock"><div class="pp-wrap"><p class="pp-eyebrow">Medicine Availability</p>' +
      '<h2 class="pp-h2">Weekly medicine stock list</h2>' +
      '<p class="pp-lead">Search the medicines available at our store. Stock changes daily, so please call to confirm before visiting.</p>' +
      '<div class="pp-stock"><div class="pp-stock-head"><div class="pp-fresh' + (weekly.stale && snap ? ' stale' : '') + '"><div>' +
      '<b>' + (snap ? (weekly.stale ? 'Stock update overdue' : 'Stock updated') + ' · ' +
        esc(new Date(snap.publishedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' IST')
        : 'Stock list not published yet') + '</b>' +
      '<span>' + (weekly.stale && snap ? 'This list may be out of date. Please call the store to confirm availability.'
        : 'Published from our billing stock. Updated at least once a week.') + '</span></div></div>' +
      '<div class="pp-search"><input id="stockSearch" type="search" placeholder="Search medicine, generic name or manufacturer"></div>' +
      '<div class="pp-chips">' +
      [['all', 'All Medicines'], ['in', 'In Stock'], ['rx', 'Prescription (H / H1 / X)'], ['otc', 'OTC']]
        .map(function (c, i) { return '<button class="pp-chip' + (i === 0 ? ' on' : '') + '" data-chip="' + c[0] + '">' + c[1] + '</button>'; }).join('') +
      '</div></div><div class="pp-count">Showing ' + rows.length + ' of ' + rows.length + ' medicines</div>' +
      table + '</div></div></section>' +
      '<section class="pp-section"><div class="pp-wrap"><p class="pp-eyebrow">Visit Us</p>' +
      '<h2 class="pp-h2">Store information</h2><div class="pp-info" style="margin-top:22px">' +
      '<article class="pp-card">' +
      '<div class="pp-hours"><span>Address</span><b style="text-align:right;max-width:62%">' + esc(p.premisesAddress) + '</b></div>' +
      '<div class="pp-hours"><span>Opening Hours</span><b>' + esc(p.openingHours) + '</b></div>' +
      (phone ? '<div class="pp-hours"><span>Phone</span><b>' + esc(p.phone) + '</b></div>' : '') +
      '<div class="pp-hours"><span>Drug Licence</span><b>' +
      esc(p.licences.filter(function (l) { return l.number; }).map(function (l) { return 'Form ' + l.form + ': ' + l.number; }).join(' · ')) +
      '</b></div></article>' +
      '<div class="pp-map"><div><b style="color:#fff;font-size:18px;display:block;margin-bottom:6px">' + esc(p.storeName) + '</b>' +
      '<span style="font-size:14px">' + esc(p.premisesAddress) + '</span><br>' +
      '<a class="pp-btn call" style="margin-top:18px" href="' + esc(maps) + '" target="_blank" rel="noopener">Get Directions</a>' +
      '</div></div></div></div></section>' +
      '<section class="pp-section"><div class="pp-wrap"><p class="pp-eyebrow">Good to Know</p>' +
      '<h2 class="pp-h2">Frequently asked questions</h2><div class="pp-faq" style="margin-top:22px">' +
      [['Do I need a prescription?', 'Yes, for Schedule H, H1 and X medicines a valid doctor’s prescription is required by law. OTC medicines and wellness products do not need a prescription.'],
       ['Is the stock list live?', 'The list is published from our billing stock at least once a week and shows its last updated date. Stock changes daily, so please call or WhatsApp to confirm before visiting.'],
       ['Can I ask for a generic alternative?', 'You can ask our pharmacist about generic options. A prescribed Schedule H, H1 or X medicine is never substituted without the prescriber’s direction.'],
       ['Can I order medicines online from this page?', 'This page shows licence, pharmacist and stock information only. Medicines are sold at our licensed store, against a valid prescription where required. Call or WhatsApp us for any enquiry.']]
        .map(function (f, i) {
          return '<details' + (i === 0 ? ' open' : '') + '><summary>' + esc(f[0]) + '</summary><div class="ans">' + esc(f[1]) + '</div></details>';
        }).join('') + '</div></div></section>' +
      '<footer class="pp-footer"><div class="pp-wrap pp-footer-in"><h3>' + esc(p.storeName) + '</h3>' +
      '<p class="lic">' + esc(p.licences.filter(function (l) { return l.number; })
        .map(function (l) { return 'Drug Licence ' + l.form + ': ' + l.number; }).join(' · ')) +
      (ph.name ? ' · Registered Pharmacist: ' + esc(ph.name) + (ph.registrationNumber ? ' (' + esc(ph.registrationNumber) + ')' : '') : '') + '</p>' +
      '<p>' + esc(p.premisesAddress) + (phone ? ' · ' + esc(p.phone) : '') + '</p>' +
      '<p>This page displays licence, pharmacist and stock information for transparency. It is not an online medicine store. ' +
      'Prescription medicines are supplied only against a valid prescription, by or under the supervision of a registered pharmacist.</p>' +
      '<div class="pp-powered"><span>© ' + new Date().getFullYear() + ' ' + esc(p.storeName) + '</span>' +
      '<span>Powered by <b>ShopBillPro</b></span></div></div></footer>' +
      '<script>(function(){function updOpen(){var el=document.getElementById("ppOpenStatus");if(!el)return;' +
      'var text=el.dataset.hours||"";var m=text.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(AM|PM)?\\s*(?:[-–—]|to)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(AM|PM)?/i);' +
      'if(/24\\s*(hours|hrs)/i.test(text)){el.textContent="Open Now · 24 Hours";return;}if(!m)return;' +
      'function mins(h,mi,ap){h=parseInt(h,10);if(ap){h=h%12;if(ap.toUpperCase()==="PM")h+=12;}return h*60+parseInt(mi||"0",10);}' +
      'function fmt(x){x=((x%1440)+1440)%1440;var h=Math.floor(x/60),mi=x%60;return (h%12||12)+":"+(mi<10?"0":"")+mi+" "+(h>=12?"PM":"AM");}' +
      'var from=mins(m[1],m[2],m[3]),to=mins(m[4],m[5],m[6]);if(!m[3]&&m[6]&&from>=to)from=Math.max(0,from-720);' +
      'var parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()),o={};' +
      'parts.forEach(function(x){o[x.type]=x.value;});var cur=(parseInt(o.hour,10)%24)*60+parseInt(o.minute,10);' +
      'var end=to<=from?to+1440:to;var open=(cur>=from&&cur<end)||(cur+1440>=from&&cur+1440<end);' +
      'el.textContent=open?("Open Now · Closes "+fmt(to)):("Closed · Opens "+fmt(from));' +
      'var dot=document.getElementById("ppOpenDot");if(dot)dot.className="pp-dot "+(open?"open":"closed");}' +
      'updOpen();setInterval(updOpen,60000);var chip="all",q="";function apply(){' +
      'document.querySelectorAll("[data-search]").forEach(function(el){' +
      'var okQ=!q||el.dataset.search.indexOf(q)>=0;' +
      'var okC=chip==="all"||(" "+el.dataset.chip+" ").indexOf(" "+chip+" ")>=0;' +
      'el.style.display=(okQ&&okC)?"":"none";});}' +
      'var s=document.getElementById("stockSearch");if(s)s.oninput=function(e){q=e.target.value.trim().toLowerCase();apply();};' +
      'document.querySelectorAll(".pp-chip").forEach(function(b){b.onclick=function(){chip=b.dataset.chip;' +
      'document.querySelectorAll(".pp-chip").forEach(function(x){x.classList.toggle("on",x===b);});apply();};});' +
      'document.querySelectorAll(".pp-lang button").forEach(function(b){b.onclick=function(){' +
      'document.querySelectorAll(".pp-lang button").forEach(function(x){x.classList.toggle("on",x===b);});' +
      'document.querySelectorAll("[data-en]").forEach(function(el){el.textContent=el.dataset[b.dataset.lang]||el.dataset.en;});' +
      'document.documentElement.lang=b.dataset.lang;};});})();<\/script>' +
      '</body></html>';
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
    renderPreviewHtml: renderPreviewHtml
  };
});
