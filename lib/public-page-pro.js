/* ShopBillPro — Pharmacy Public Page (admin) professional helpers.
   Pure model logic for the Public Website admin screen: clean slug URL,
   weekly due date (IST), status cards, stock preview search, QR poster
   model, WhatsApp share, DPCO summary and publish-log timeline.
   No DOM, no network — pharmacy.html renders, pharmacy-data.js saves.
   Proper software English only. */
(function (global) {
  'use strict';
  var SHOP_TZ = 'Asia/Kolkata';
  function str(v) { return v == null ? '' : String(v).trim(); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function slugify(name) {
    return str(name).toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60).replace(/-+$/g, '');
  }
  function isCleanSlug(s) { return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(str(s)); }

  /* Clean shareable public URL. The website slug (sbp_shop_websites.slug,
     e.g. vinay-singh-s-shop) resolves on pharmacy-public.html?slug=…
     via loadPublic/resolveShopIdBySlug. The uuid link keeps working as
     the legacy fallback — old QR posters never break. A derived slug is
     NEVER used for display: it would not resolve until a website row
     exists, so we only show a slug that came from the database. */
  function publicUrls(base, opts) {
    opts = opts || {};
    var slug = isCleanSlug(opts.slug) ? str(opts.slug) : '';
    var legacy = opts.demo ? base + '?demo=1'
      : (opts.shopId ? base + '?shop=' + encodeURIComponent(opts.shopId) : base);
    var clean = slug ? base + '?slug=' + encodeURIComponent(slug) : '';
    return {
      clean: clean, legacy: legacy,
      display: clean || legacy, isClean: !!clean, slug: slug
    };
  }

  function istLabel(date) {
    var d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString('en-IN', { timeZone: SHOP_TZ, day: 'numeric',
        month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' IST';
    } catch (e) { return d.toISOString(); }
  }
  function istDateLabel(date) {
    var d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleDateString('en-IN', { timeZone: SHOP_TZ, day: 'numeric',
        month: 'short', year: 'numeric' });
    } catch (e) { return d.toISOString().slice(0, 10); }
  }

  /* Weekly publish cadence: due 7 days after the last publish,
     reminder window from day 5 (matches autoPublishDecision). */
  function weeklyDue(snapshot, now) {
    var t = now ? new Date(now).getTime() : Date.now();
    if (!snapshot || !snapshot.publishedAt) {
      return { published: false, overdue: true, dueSoon: false, ageDays: null,
        dueAt: null, dueLabel: 'Publish now', label: 'Not published yet' };
    }
    var pub = new Date(snapshot.publishedAt).getTime();
    var ageDays = Math.floor((t - pub) / 86400000);
    var dueAt = new Date(pub + 7 * 86400000);
    var overdue = ageDays >= 7, dueSoon = ageDays >= 5 && ageDays < 7;
    return {
      published: true, overdue: overdue, dueSoon: dueSoon, ageDays: ageDays,
      dueAt: dueAt.toISOString(), dueLabel: istDateLabel(dueAt),
      label: overdue ? 'Overdue — publish today'
        : dueSoon ? 'Due in ' + (7 - ageDays) + ' day(s)'
        : 'Next update due ' + istDateLabel(dueAt)
    };
  }

  /* Header status cards model. compliance = complianceChecklist() result. */
  function statusModel(input) {
    input = input || {};
    var profile = input.profile || {}, snapshot = input.snapshot || null;
    var compliance = input.compliance || { score: 0, done: 0, total: 0, missing: [] };
    var due = weeklyDue(snapshot, input.now);
    var rows = snapshot && Array.isArray(snapshot.rows) ? snapshot.rows : [];
    var live = !!(snapshot && snapshot.publishedAt);
    return {
      live: live,
      liveLabel: live ? 'Live' : 'Not published',
      liveDetail: live
        ? (due.overdue ? 'Public page is live, weekly stock update is overdue.'
          : 'Customers and inspectors can open your public page.')
        : 'Publish your stock list to make the public page live.',
      medicineCount: rows.length,
      stockLabel: live ? istLabel(snapshot.publishedAt) : 'Not published yet',
      due: due,
      complianceScore: num(compliance.score),
      complianceDone: num(compliance.done), complianceTotal: num(compliance.total),
      complianceMissing: (compliance.missing || []).map(function (m) { return m.label || m.key; }),
      autoPublish: profile.autoPublishWeekly === true
    };
  }

  /* Published-snapshot preview search (brand/generic/manufacturer/
     subcategory/schedule). Expired and out-of-stock rows are already
     excluded from the snapshot at publish time (onlyInStock). */
  function filterPreview(rows, q) {
    var needle = str(q).toLowerCase();
    var list = Array.isArray(rows) ? rows : [];
    if (!needle) return list.slice();
    return list.filter(function (r) {
      return [r.brand, r.generic, r.manufacturer, r.subcategory, r.category, r.schedule]
        .join(' ').toLowerCase().indexOf(needle) >= 0;
    });
  }

  function primaryPharmacist(profile) {
    var list = (profile && profile.pharmacists) || [];
    return list.filter(function (x) { return x.isPrimary; })[0] || list[0] || {};
  }

  /* Counter QR poster content — exact owner-entered data, never invented. */
  function posterModel(profile, url) {
    profile = profile || {};
    var ph = primaryPharmacist(profile);
    return {
      storeName: str(profile.storeName) || 'Medical Store',
      scanEn: 'Scan for drug licence, pharmacist and medicine stock',
      scanHi: 'लाइसेंस, फार्मासिस्ट और स्टॉक जानकारी के लिए स्कैन करें',
      url: str(url),
      licenceHolder: str(profile.licenceHolder),
      licences: (profile.licences || []).filter(function (l) { return str(l.number); })
        .map(function (l) { return 'Form ' + str(l.form) + ' ' + str(l.number); }),
      pharmacistName: str(ph.name),
      pharmacistReg: str(ph.registrationNumber),
      pharmacistQual: str(ph.qualification),
      address: str(profile.premisesAddress),
      phone: str(profile.phone),
      hours: str(profile.openingHours)
    };
  }

  function whatsappShareUrl(storeName, url) {
    var text = str(storeName) + ' — drug licence, pharmacist and medicine stock: ' + str(url);
    return 'https://wa.me/?text=' + encodeURIComponent(text);
  }

  function dpcoModel(medicines) {
    var rows = (medicines || []).filter(function (m) { return num(m.dpcoPrice) > 0; })
      .slice().sort(function (a, b) { return str(a.brand).localeCompare(str(b.brand)); });
    return { count: rows.length, total: (medicines || []).length, rows: rows };
  }

  /* Publish log timeline, newest first, IST labels. */
  function logModel(publishLog, limit) {
    var list = (publishLog || []).filter(function (l) { return l && l.at; })
      .slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
    if (limit) list = list.slice(0, limit);
    return list.map(function (l, i) {
      return { at: l.at, label: istLabel(l.at), count: num(l.count), latest: i === 0 };
    });
  }

  function autoPublishStatus(profile, snapshot, now, decision) {
    var on = !!(profile && profile.autoPublishWeekly === true);
    var due = weeklyDue(snapshot, now);
    if (!on) return { on: false,
      label: 'Off — publish manually, or turn this on so the weekly list refreshes when you open the app.' };
    if (decision && decision.reason === 'publish_blocked') return { on: true,
      label: 'On, but publishing is blocked until licence and primary pharmacist details are complete.' };
    if (due.overdue || due.dueSoon) return { on: true,
      label: 'On — weekly update is ' + (due.overdue ? 'overdue' : 'due soon') +
        '; it will refresh when you open the app, if checks pass.' };
    return { on: true,
      label: 'On — stock refreshes automatically from day 5 when you open the app. ' + due.label + '.' };
  }

  var api = {
    SHOP_TZ: SHOP_TZ, slugify: slugify, isCleanSlug: isCleanSlug,
    publicUrls: publicUrls, istLabel: istLabel, istDateLabel: istDateLabel,
    weeklyDue: weeklyDue, statusModel: statusModel, filterPreview: filterPreview,
    posterModel: posterModel, whatsappShareUrl: whatsappShareUrl,
    dpcoModel: dpcoModel, logModel: logModel, autoPublishStatus: autoPublishStatus
  };
  global.SBPPublicPagePro = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
