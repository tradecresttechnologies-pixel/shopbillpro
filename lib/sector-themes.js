/* ShopBillPro sector premium themes for the public shop page.
 *
 * One distinct identity per sector: accent palette, hero layout variant,
 * section order, primary call-to-action and trust-chip labels.
 *
 * Honesty rules:
 *  - No ratings, testimonials, customer counts or quality claims live here.
 *  - Trust chips are labels only. trustChipsFor() returns a chip ONLY when
 *    the shop's own data proves it (for example "UPI Accepted" needs a UPI
 *    id in the shop data). Never render theme.trustChips directly.
 *  - ctaFor() returns null when the shop has no usable WhatsApp/phone
 *    number, so callers hide the button instead of linking nowhere.
 *
 * UMD: window.SBPSectorThemes in the browser, module.exports in Node.
 * Pure data + helpers; applying a theme never fetches or renders content.
 */
(function (global) {
  'use strict';

  function chip(key, label) { return Object.freeze({ key: key, label: label }); }

  var THEMES = {
    restaurant: {
      sector: 'restaurant',
      label: 'Restaurant & Cafe',
      palette: { accent: '#B91C1C', accent2: '#D97706', ink: '#292524', surface: '#FFF7ED', soft: '#FFEDD5' },
      heroLayout: 'menu-forward',
      sectionOrder: ['hero', 'menu', 'gallery', 'about', 'info', 'contact'],
      cta: { label: 'Order on WhatsApp', action: 'order_whatsapp' },
      trustChips: [chip('upi', 'UPI Accepted'), chip('hours', 'Opening Hours Listed'),
                   chip('address', 'Visit Us'), chip('gst', 'GST Invoice Available')]
    },
    retail: {
      sector: 'retail',
      label: 'Retail Store',
      palette: { accent: '#1D4ED8', accent2: '#F59E0B', ink: '#111827', surface: '#EFF6FF', soft: '#DBEAFE' },
      heroLayout: 'storefront',
      sectionOrder: ['hero', 'products', 'about', 'gallery', 'info', 'contact'],
      cta: { label: 'WhatsApp to Order', action: 'order_whatsapp' },
      trustChips: [chip('upi', 'UPI Accepted'), chip('hours', 'Store Hours Listed'),
                   chip('address', 'Visit Our Store'), chip('gst', 'GST Invoice Available')]
    },
    salon: {
      sector: 'salon',
      label: 'Salon & Beauty',
      palette: { accent: '#A21CAF', accent2: '#EC4899', ink: '#3B0764', surface: '#FDF4FF', soft: '#FAE8FF' },
      heroLayout: 'editorial',
      sectionOrder: ['hero', 'services', 'gallery', 'about', 'info', 'contact'],
      cta: { label: 'Book an Appointment', action: 'book_appointment' },
      trustChips: [chip('upi', 'UPI Accepted'), chip('hours', 'Opening Hours Listed'),
                   chip('address', 'Visit Our Salon'), chip('whatsapp', 'Chat on WhatsApp')]
    },
    healthcare: {
      sector: 'healthcare',
      label: 'Healthcare',
      palette: { accent: '#0F766E', accent2: '#0284C7', ink: '#134E4A', surface: '#F0FDF9', soft: '#CCFBF1' },
      heroLayout: 'calm-clinical',
      sectionOrder: ['hero', 'services', 'about', 'info', 'gallery', 'contact'],
      cta: { label: 'Book a Consultation', action: 'book_appointment' },
      trustChips: [chip('hours', 'Clinic Hours Listed'), chip('address', 'Clinic Address'),
                   chip('phone', 'Call the Clinic'), chip('upi', 'UPI Accepted')]
    },
    education: {
      sector: 'education',
      label: 'Education & Coaching',
      palette: { accent: '#6D28D9', accent2: '#2563EB', ink: '#2E1065', surface: '#F5F3FF', soft: '#EDE9FE' },
      heroLayout: 'programme-led',
      sectionOrder: ['hero', 'courses', 'about', 'gallery', 'info', 'contact'],
      cta: { label: 'Enquire About Courses', action: 'enquire' },
      trustChips: [chip('address', 'Visit Our Centre'), chip('hours', 'Batch Timings Listed'),
                   chip('phone', 'Call to Enquire'), chip('whatsapp', 'Chat on WhatsApp')]
    },
    services: {
      sector: 'services',
      label: 'Local Services',
      palette: { accent: '#C2410C', accent2: '#0F766E', ink: '#1C1917', surface: '#FFF4E5', soft: '#FED7AA' },
      heroLayout: 'service-list',
      sectionOrder: ['hero', 'services', 'about', 'info', 'gallery', 'contact'],
      cta: { label: 'Call for Service', action: 'call' },
      trustChips: [chip('phone', 'Call Directly'), chip('whatsapp', 'Chat on WhatsApp'),
                   chip('address', 'Service Address Listed'), chip('upi', 'UPI Accepted')]
    },
    wholesale: {
      sector: 'wholesale',
      label: 'Wholesale & Distribution',
      palette: { accent: '#334155', accent2: '#B45309', ink: '#0F172A', surface: '#F8FAFC', soft: '#E2E8F0' },
      heroLayout: 'catalogue-led',
      sectionOrder: ['hero', 'catalogue', 'about', 'info', 'gallery', 'contact'],
      cta: { label: 'Request the Catalogue', action: 'catalogue' },
      trustChips: [chip('gst', 'GST Invoice Available'), chip('address', 'Warehouse Address Listed'),
                   chip('phone', 'Call for Trade Enquiries'), chip('upi', 'UPI Accepted')]
    },
    hospitality: {
      sector: 'hospitality',
      label: 'Hotel & Stay',
      palette: { accent: '#92400E', accent2: '#166534', ink: '#292524', surface: '#FFFBEB', soft: '#FEF3C7' },
      heroLayout: 'stay-showcase',
      sectionOrder: ['hero', 'rooms', 'amenities', 'gallery', 'info', 'contact'],
      cta: { label: 'Check Availability', action: 'book_appointment' },
      trustChips: [chip('address', 'Property Address'), chip('phone', 'Call the Property'),
                   chip('upi', 'UPI Accepted'), chip('gst', 'GST Invoice Available')]
    },
    online_brand: {
      sector: 'online_brand',
      label: 'Online Brand',
      palette: { accent: '#111827', accent2: '#DB2777', ink: '#030712', surface: '#FDF2F8', soft: '#FCE7F3' },
      heroLayout: 'brand-story',
      sectionOrder: ['hero', 'products', 'about', 'gallery', 'info', 'contact'],
      cta: { label: 'Shop on WhatsApp', action: 'order_whatsapp' },
      trustChips: [chip('upi', 'UPI Accepted'), chip('whatsapp', 'Chat on WhatsApp'),
                   chip('email', 'Email Us'), chip('gst', 'GST Invoice Available')]
    }
  };

  Object.keys(THEMES).forEach(function (k) {
    var t = THEMES[k];
    Object.freeze(t.palette); Object.freeze(t.cta);
    Object.freeze(t.sectionOrder); Object.freeze(t.trustChips);
    Object.freeze(t);
  });
  Object.freeze(THEMES);

  /* shop_type / business_type slug -> sector. Order matters: wholesale and
   * online are checked before the broader retail/services buckets, and
   * "food" (the builder's business_type for restaurants) maps to restaurant.
   * Unknown or empty input falls back to retail, the generic storefront. */
  var RULES = [
    [/wholesale|distribut|b2b|bulk_trade|trader/, 'wholesale'],
    [/online|d2c|ecommerce|e_commerce|brand/, 'online_brand'],
    [/hotel|motel|resort|hostel|pg_|guest_house|homestay|hospitality|lodge/, 'hospitality'],
    [/salon|beauty|spa|nail|barber|stylist|makeup/, 'salon'],
    [/dentist|dental|clinic|pharmacy|medical|hospital|doctor|optical|diagnostic|lab|health|ayurved|physio/, 'healthcare'],
    [/coaching|tuition|school|college|institute|education|library|academy|course/, 'education'],
    [/restaurant|cafe|food|bakery|tiffin|sweet|dhaba|cloud_kitchen|pizza|burger|juice|tea_stall|catering/, 'restaurant'],
    [/plumber|electrician|repair|carpenter|laundry|cleaning|tailor|garage|service|painter|packers|photograph|event|consult/, 'services'],
    [/kirana|grocery|retail|general_store|garment|clothing|electronics|jewellery|jewelry|hardware|stationery|footwear|mobile_shop|furniture|shop|store|mart/, 'retail']
  ];

  function slugOf(input) {
    if (!input) return '';
    if (typeof input === 'object') {
      var c = input.content || {};
      input = input.shop_type || input.business_type || input.sector ||
              c.shop_type || c.business_type || '';
    }
    return String(input).toLowerCase().trim().replace(/[\s-]+/g, '_');
  }

  function themeForSector(sectorOrShopType) {
    var slug = slugOf(sectorOrShopType);
    if (slug && THEMES[slug]) return THEMES[slug];
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][0].test(slug)) return THEMES[RULES[i][1]];
    }
    return THEMES.retail;
  }

  /* Sets sector CSS variables + data-sector / data-hero-layout on <html>
   * (and data-sector on <body> when present). The generic aliases
   * --sbp-accent / --acc are set only when nothing has set them inline,
   * so a colour the owner picked in the builder is not overridden.
   * Returns the applied theme, or null for unusable input. Never throws. */
  function applySectorTheme(doc, theme) {
    try {
      if (!doc || !doc.documentElement || !theme || !theme.palette) return null;
      var root = doc.documentElement;
      var p = theme.palette;
      var vars = {
        '--sbp-sector-accent': p.accent,
        '--sbp-sector-accent-2': p.accent2,
        '--sbp-sector-ink': p.ink,
        '--sbp-sector-surface': p.surface,
        '--sbp-sector-soft': p.soft
      };
      if (root.style && typeof root.style.setProperty === 'function') {
        Object.keys(vars).forEach(function (name) { root.style.setProperty(name, vars[name]); });
        var hasInline = function (name) {
          return typeof root.style.getPropertyValue === 'function' &&
                 !!String(root.style.getPropertyValue(name) || '').trim();
        };
        if (!hasInline('--sbp-accent')) root.style.setProperty('--sbp-accent', p.accent);
        if (!hasInline('--acc')) root.style.setProperty('--acc', p.accent);
        if (!hasInline('--acc2')) root.style.setProperty('--acc2', p.accent2);
      }
      if (typeof root.setAttribute === 'function') {
        root.setAttribute('data-sector', theme.sector);
        root.setAttribute('data-hero-layout', theme.heroLayout);
      }
      if (doc.body && typeof doc.body.setAttribute === 'function') {
        doc.body.setAttribute('data-sector', theme.sector);
      }
      return theme;
    } catch (e) {
      return null;
    }
  }

  function fieldsOf(shopData) {
    var s = shopData || {};
    var c = s.content || {};
    function pick() {
      for (var i = 0; i < arguments.length; i++) {
        var v = c[arguments[i]] != null && c[arguments[i]] !== '' ? c[arguments[i]] : s[arguments[i]];
        if (v != null && v !== '') return v;
      }
      return '';
    }
    return {
      name: pick('name') || s.shop_name || '',
      whatsapp: pick('whatsapp', 'wa'),
      phone: pick('phone'),
      email: pick('email'),
      upi: pick('upi', 'upi_id'),
      gst: pick('gst_number', 'gstin', 'gst'),
      hours: pick('hours'),
      address: pick('address')
    };
  }

  function digits(s) { return String(s || '').replace(/\D/g, ''); }

  function whatsAppHref(num, message) {
    var n = digits(num);
    if (n.length < 10) return null;
    if (n.length === 10) n = '91' + n; // Indian mobile without country code
    return 'https://wa.me/' + n + (message ? '?text=' + encodeURIComponent(message) : '');
  }

  function telHref(num) {
    var raw = String(num || '').trim();
    if (digits(raw).length < 10) return null;
    return 'tel:' + (raw.charAt(0) === '+' ? '+' : '') + digits(raw);
  }

  var CTA_MESSAGE = {
    order_whatsapp: 'Hi {name}, I would like to place an order.',
    book_appointment: 'Hi {name}, I would like to book an appointment.',
    enquire: 'Hi {name}, I would like to enquire.',
    catalogue: 'Hi {name}, please share your catalogue and price list.',
    call: 'Hi {name}, I would like to enquire about your services.'
  };
  /* Label used when the preferred channel is missing and we fall back to
   * the other one, so the button never promises WhatsApp but dials. */
  var CTA_FALLBACK_LABEL = {
    order_whatsapp: 'Call to Order',
    book_appointment: 'Call to Book',
    enquire: 'Call to Enquire',
    catalogue: 'Call for Catalogue',
    call: 'Chat on WhatsApp'
  };

  /* Primary CTA for a theme + shop data. Accepts the shop record
   * ({shop_name, content:{whatsapp, phone, ...}}) or a flat object.
   * Returns {label, href, action} or null when no usable number exists. */
  function ctaFor(theme, shopData) {
    if (!theme || !theme.cta) return null;
    var f = fieldsOf(shopData);
    var action = theme.cta.action;
    var message = (CTA_MESSAGE[action] || CTA_MESSAGE.enquire)
      .replace('{name}', f.name || 'there');

    if (action === 'call') {
      var tel = telHref(f.phone);
      if (tel) return { label: theme.cta.label, href: tel, action: action };
      var wa = whatsAppHref(f.whatsapp || f.phone, message);
      return wa ? { label: CTA_FALLBACK_LABEL.call, href: wa, action: action } : null;
    }
    var waHref = whatsAppHref(f.whatsapp || f.phone, message);
    if (waHref) return { label: theme.cta.label, href: waHref, action: action };
    var telHref2 = telHref(f.phone);
    return telHref2
      ? { label: CTA_FALLBACK_LABEL[action] || 'Call Us', href: telHref2, action: action }
      : null;
  }

  /* Trust chips proven by the shop's own data, as [{key, label}].
   * A chip whose backing field is absent/empty is dropped. */
  function trustChipsFor(theme, shopData) {
    if (!theme || !Array.isArray(theme.trustChips)) return [];
    var f = fieldsOf(shopData);
    var proven = {
      upi: !!f.upi, gst: !!f.gst, hours: !!f.hours, address: !!f.address,
      phone: digits(f.phone).length >= 10,
      whatsapp: digits(f.whatsapp || f.phone).length >= 10,
      email: !!f.email
    };
    return theme.trustChips.filter(function (c) { return !!proven[c.key]; });
  }

  var api = {
    THEMES: THEMES,
    SECTORS: Object.keys(THEMES),
    themeForSector: themeForSector,
    applySectorTheme: applySectorTheme,
    ctaFor: ctaFor,
    trustChipsFor: trustChipsFor
  };
  global.SBPSectorThemes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
