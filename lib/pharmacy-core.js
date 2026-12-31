/* ShopBillPro Pharmacy Core — compliance logic (UMD, no dependencies).
 * Pure functions shared by pharmacy.html, pharmacy-public.html and tests.
 * Proper English UI labels. No claim of government approval anywhere. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SBPPharmacy = api;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';
  var SCHEDULES = ['OTC', 'H', 'H1', 'X', 'C'];
  var RX_SCHEDULES = ['H', 'H1', 'X'];
  /* POS subcategories (counter-fast filter chips). Stored in the existing
     pharmacy_medicines.category column (migration 108) — no new column.
     Suggestions only: owner can type a free-text subcategory. Blank means
     uncategorised and shows under the POS "Other" chip. */
  var SUBCATEGORIES = ['Fever & Pain', 'Antibiotic', 'Allergy', 'Acidity & Gas',
    'Vitamins & Supplements', 'Cough & Cold', 'Diabetes', 'BP & Heart',
    'Skin', 'Eye & Ear', 'Baby Care', 'First Aid', 'ORS & Electrolytes', 'Other'];
  function normalizeSubcategory(raw) {
    var v = str(raw).replace(/\s+/g, ' ').slice(0, 60);
    if (!v) return '';
    var hit = SUBCATEGORIES.filter(function (s) {
      return s.toLowerCase() === v.toLowerCase();
    })[0];
    return hit || v;
  }
  /* Effective POS chip for a medicine: its subcategory, else Other. */
  function posSubcategory(med) {
    return normalizeSubcategory(med && (med.subcategory || med.category)) || 'Other';
  }
  var SUBTYPES = [
    { code: 'pharmacy_retail', label: 'Medical Store / Pharmacy (Retail)' },
    { code: 'pharmacy_hospital', label: 'Hospital Pharmacy' },
    { code: 'pharmacy_wholesale', label: 'Pharmacy Wholesale' },
    { code: 'pharmacy_retail_wholesale', label: 'Retail + Wholesale Pharmacy' },
    { code: 'pharmacy_jan_aushadhi', label: 'Jan Aushadhi Store' }
  ];
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function str(v) { return String(v == null ? '' : v).trim(); }
  function esc(s) {
    return str(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isHospital(p) { return !!p && (p.subtype === 'pharmacy_hospital' || p.isHospital === true); }
  function needsWholesale(p) { return !!p && (p.subtype === 'pharmacy_wholesale' || p.subtype === 'pharmacy_retail_wholesale'); }
  function needsRetail(p) { return !p || p.subtype !== 'pharmacy_wholesale'; }
  /* Primary pharmacist: explicit isPrimary flag wins, else first listed.
   * Only the primary must be complete for publishing; other pharmacists
   * are shown publicly only with their own consent. */
  function primaryPharmacist(p) {
    var list = ((p && p.pharmacists) || []).filter(function (x) { return x && str(x.name); });
    return list.filter(function (x) { return x.isPrimary === true; })[0] || list[0] || {};
  }
  function publicPharmacists(p) {
    var primary = primaryPharmacist(p);
    return ((p && p.pharmacists) || []).filter(function (x) {
      return x && str(x.name) && x.consent === true;
    }).sort(function (a, b) {
      return (b === primary || b.isPrimary === true ? 1 : 0) - (a === primary || a.isPrimary === true ? 1 : 0);
    });
  }

  /* Required licence forms for a profile. Retail: 20+21. Wholesale: 20B+21B.
   * Schedule X stocking adds 20F. */
  function requiredLicenceForms(p) {
    var forms = [];
    if (needsRetail(p)) forms.push('20', '21');
    if (needsWholesale(p)) forms.push('20B', '21B');
    if (p && p.stocksScheduleX) forms.push('20F');
    return forms;
  }
  function validateGSTIN(g) {
    g = str(g).toUpperCase();
    if (!g) return false;
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g);
  }
  /* Compliance checklist: returns {score, items:[{key,label,ok,detail}]} */
  function complianceChecklist(p, snapshot) {
    p = p || {};
    var licences = Array.isArray(p.licences) ? p.licences : [];
    var pharmacists = Array.isArray(p.pharmacists) ? p.pharmacists : [];
    var items = [];
    function add(key, label, ok, detail) { items.push({ key: key, label: label, ok: !!ok, detail: detail || '' }); }
    add('store_name', 'Pharmacy name (as on licence)', !!str(p.storeName));
    add('holder', 'Licence holder name', !!str(p.licenceHolder));
    add('premises', 'Licensed premises address', !!str(p.premisesAddress));
    requiredLicenceForms(p).forEach(function (form) {
      var lic = licences.filter(function (l) { return str(l.form).toUpperCase() === form && str(l.number); })[0];
      add('licence_' + form, 'Drug licence Form ' + form, !!lic, lic ? lic.number : 'Missing');
      if (lic) add('licence_' + form + '_validity', 'Form ' + form + ' validity / retention date', !!str(lic.validUntil || lic.retentionDue));
    });
    var pharm = primaryPharmacist(p);
    add('pharmacist_name', 'Registered pharmacist name', !!str(pharm.name));
    add('pharmacist_reg', 'Pharmacist registration number', !!str(pharm.registrationNumber));
    add('pharmacist_qual', 'Pharmacist qualification', !!str(pharm.qualification));
    add('pharmacist_photo', 'Pharmacist photograph', !!str(pharm.photoUrl));
    add('pharmacist_consent', 'Pharmacist consent for public display', pharm.consent === true);
    add('owner', 'Owner name', !!str(p.ownerName));
    add('phone', 'Store phone number', /^[6-9][0-9]{9}$/.test(str(p.phone).replace(/\D/g, '').slice(-10)));
    add('timings', 'Opening hours', !!str(p.openingHours));
    if (str(p.gstin)) add('gstin', 'GSTIN format', validateGSTIN(p.gstin));
    if (pharmacists.length > 1) add('pharmacists_all_reg', 'All pharmacists have registration numbers',
      pharmacists.every(function (x) { return !str(x.name) || str(x.registrationNumber); }));
    add('public_page', 'Public compliance page published', p.publicPublished === true || !!(snapshot && snapshot.publishedAt && (snapshot.rows || []).length));
    var done = items.filter(function (i) { return i.ok; }).length;
    return { score: items.length ? Math.round(done * 100 / items.length) : 0, done: done, total: items.length, items: items,
             missing: items.filter(function (i) { return !i.ok; }) };
  }
  function validateProfile(p) {
    var errors = [];
    if (!str(p.storeName)) errors.push('Pharmacy name is required.');
    if (!str(p.licenceHolder)) errors.push('Licence holder name is required.');
    if (!str(p.premisesAddress)) errors.push('Licensed premises address is required.');
    requiredLicenceForms(p).forEach(function (form) {
      var ok = (p.licences || []).some(function (l) { return str(l.form).toUpperCase() === form && str(l.number); });
      if (!ok) errors.push('Drug licence Form ' + form + ' number is required.');
    });
    var ph = primaryPharmacist(p);
    if (!str(ph.name)) errors.push('Registered pharmacist name is required.');
    ((p && p.pharmacists) || []).forEach(function (x, i) {
      if (str(x.name) && !str(x.registrationNumber))
        errors.push('Pharmacist ' + (i + 1) + ' (' + str(x.name) + '): registration number is required.');
    });
    if (!str(ph.registrationNumber)) errors.push('Pharmacist registration number is required.');
    if (str(p.gstin) && !validateGSTIN(p.gstin)) errors.push('GSTIN format is not valid.');
    return errors;
  }
  function isExpired(batch, today) {
    if (!batch || !batch.expiry) return false;
    var t = today ? new Date(today) : new Date();
    var exp = new Date(batch.expiry);
    // Expiry month end: a batch expiring 2027-03 is sellable through March.
    var end = new Date(exp.getFullYear(), exp.getMonth() + 1, 0, 23, 59, 59);
    return end < t;
  }
  function daysToExpiry(batch, today) {
    if (!batch || !batch.expiry) return null;
    var t = today ? new Date(today) : new Date();
    var exp = new Date(batch.expiry);
    var end = new Date(exp.getFullYear(), exp.getMonth() + 1, 0);
    return Math.round((end - t) / 86400000);
  }
  /* FEFO: earliest expiry first, expired excluded, allocate qty. */
  function fefoAllocate(batches, qty, today) {
    var sorted = (batches || []).filter(function (b) { return num(b.qty) > 0 && !isExpired(b, today); })
      .slice().sort(function (a, b) { return new Date(a.expiry) - new Date(b.expiry); });
    var need = num(qty), alloc = [];
    for (var i = 0; i < sorted.length && need > 0; i++) {
      var take = Math.min(need, num(sorted[i].qty));
      alloc.push({ batchId: sorted[i].id, batchNo: sorted[i].batchNo, expiry: sorted[i].expiry, qty: take });
      need -= take;
    }
    return { allocations: alloc, fulfilled: num(qty) - need, shortfall: need };
  }
  function sellableQty(batches, today) {
    return (batches || []).reduce(function (s, b) { return s + (isExpired(b, today) ? 0 : num(b.qty)); }, 0);
  }
  /* POS guard for one line. Returns {ok, errors[], warnings[]} */
  function posLineGuard(medicine, line, prescription) {
    var errors = [], warnings = [];
    var schedule = str(medicine && medicine.schedule).toUpperCase() || 'OTC';
    var price = num(line && line.price), mrp = num(medicine && medicine.mrp);
    if (mrp > 0 && price > mrp) errors.push('Selling price cannot exceed MRP (Rs ' + mrp.toFixed(2) + ').');
    var dpco = num(medicine && (medicine.dpcoPrice != null ? medicine.dpcoPrice : medicine.dpcoCeilingPrice));
    if (dpco > 0 && price > dpco) errors.push('Selling price cannot exceed the DPCO ceiling price entered for this medicine (Rs ' + dpco.toFixed(2) + ').');
    if (RX_SCHEDULES.indexOf(schedule) >= 0) {
      var rx = prescription || {};
      if (!str(rx.prescriberName)) errors.push('Schedule ' + schedule + ': prescriber name is required.');
      if (!str(rx.patientName)) errors.push('Schedule ' + schedule + ': patient name is required.');
      if (!str(rx.pharmacistName)) errors.push('Schedule ' + schedule + ': dispensing pharmacist is required.');
      if (!str(rx.patientAddress)) errors.push('Schedule ' + schedule + ': patient address is required for the register.');
      if (!str(rx.prescriberAddress)) errors.push('Schedule ' + schedule + ': prescriber address is required for the register.');
      if (!str(rx.prescriptionDate)) errors.push('Schedule ' + schedule + ': prescription date is required.');
      if (schedule === 'X' && rx.duplicateRetained !== true) errors.push('Schedule X: duplicate prescription copy must be retained (2 years).');
      if (schedule === 'X' && rx.has20F !== true) errors.push('Schedule X: Form 20F licence is required to sell Schedule X medicines.');
      var rep = repeatGuard(rx);
      rep.errors.forEach(function (e) { errors.push(e); });
      warnings.push('Do not substitute the prescribed Schedule ' + schedule + ' medicine.');
    }
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }
  /* Public stock snapshot: retail hides PTR/purchase price; hospital shows PTR/PTC.
   * Never includes patient or prescription data. */
  function publicSnapshot(profile, medicines, batches, now, opts) {
    var hospital = isHospital(profile);
    var byMed = {};
    (batches || []).forEach(function (b) { (byMed[b.medicineId] = byMed[b.medicineId] || []).push(b); });
    var rows = (medicines || []).map(function (m) {
      var qty = sellableQty(byMed[m.id] || [], now);
      var schedule = str(m.schedule).toUpperCase() || 'OTC';
      var row = {
        brand: str(m.brand), generic: str(m.generic), strength: str(m.strength),
        manufacturer: str(m.manufacturer), pack: str(m.pack),
        schedule: schedule, subcategory: str(m.subcategory || m.category),
        category: str(m.subcategory || m.category) || defaultCategory(schedule),
        mrp: num(m.mrp), inStock: qty > 0,
        photoUrl: /^https?:\/\//.test(str(m.photoUrl || m.photo_url)) ? str(m.photoUrl || m.photo_url) : '',
        coldChain: m.coldChain === true,
        storageRequirement: str(m.storageRequirement) || 'room_temperature',
        // DPCO ceiling is shown only when the owner entered it; never invented.
        dpcoPrice: num(m.dpcoPrice) > 0 ? num(m.dpcoPrice) : null
      };
      if (hospital) { row.ptr = num(m.ptr); row.ptc = num(m.ptc) || num(m.mrp); }
      return row;
    }).filter(function (r) { return !(opts && opts.onlyInStock) || r.inStock; })
      .sort(function (a, b) { return a.brand.localeCompare(b.brand); });
    return { publishedAt: (now ? new Date(now) : new Date()).toISOString(), hospital: hospital, rows: rows };
  }
  function defaultCategory(schedule) {
    return RX_SCHEDULES.indexOf(schedule) >= 0 || schedule === 'C'
      ? 'Prescription Medicines' : 'OTC and Wellness';
  }
  /* Public stock filter: search text + schedule/category chip + availability.
   * chip: 'all' | 'in' | 'rx' | 'otc' | schedule code | category name. */
  function filterStock(rows, opts) {
    opts = opts || {};
    var q = str(opts.q).toLowerCase(), chip = str(opts.chip) || 'all';
    return (rows || []).filter(function (r) {
      if (q && (r.brand + ' ' + r.generic + ' ' + r.manufacturer + ' ' + (r.category || ''))
        .toLowerCase().indexOf(q) < 0) return false;
      if (chip === 'all') return true;
      if (chip === 'in') return !!r.inStock;
      if (chip === 'rx') return RX_SCHEDULES.indexOf(str(r.schedule).toUpperCase()) >= 0;
      if (chip === 'otc') return str(r.schedule).toUpperCase() === 'OTC';
      if (chip === 'cold') return r.coldChain === true;
      if (chip === 'dpco') return num(r.dpcoPrice) > 0;
      if (SCHEDULES.indexOf(chip.toUpperCase()) >= 0) return str(r.schedule).toUpperCase() === chip.toUpperCase();
      return str(r.category) === chip;
    });
  }
  /* Open/Closed in SHOP timezone (Asia/Kolkata), never visitor time.
   * Parses free text ("Mon–Sun, 8:00 AM – 10:00 PM", "Mon-Sat 9-9",
   * "8 AM to 2 AM", "24 hours", "Closed on Sunday") and structured
   * {open, close, days:[0..6]}. Returns detailed label. */
  var SHOP_TZ = 'Asia/Kolkata';
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function istParts(now) {
    var t = now ? new Date(now) : new Date();
    try {
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: SHOP_TZ,
        weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(t), o = {};
      parts.forEach(function (x) { o[x.type] = x.value; });
      return { day: DAY_NAMES.indexOf(o.weekday),
               mins: (parseInt(o.hour, 10) % 24) * 60 + parseInt(o.minute, 10) };
    } catch (e) { // IST = UTC+5:30 fallback
      var u = new Date(t.getTime() + 330 * 60000);
      return { day: u.getUTCDay(), mins: u.getUTCHours() * 60 + u.getUTCMinutes() };
    }
  }
  function fmtMins(mins) {
    var h24 = Math.floor(((mins % 1440) + 1440) % 1440 / 60), mi = ((mins % 60) + 60) % 60;
    var ap = h24 >= 12 ? 'PM' : 'AM', h = h24 % 12 || 12;
    return h + ':' + (mi < 10 ? '0' : '') + mi + ' ' + ap;
  }
  function parseTimeToken(h, mi, ap, otherAp) {
    h = parseInt(h, 10);
    if (ap) { h = h % 12; if (ap.toUpperCase() === 'PM') h += 12; }
    else if (otherAp && h <= 12) { /* inherit meridiem only if sane below */ }
    return h * 60 + parseInt(mi || '0', 10);
  }
  function parseOpeningHours(input) {
    if (input && typeof input === 'object') {
      var o = input.open || input.from || input.opens, c = input.close || input.to || input.closes;
      var om = str(o).match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
      var cm = str(c).match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
      if (!om || !cm) return null;
      return { from: parseTimeToken(om[1], om[2], om[3]), to: parseTimeToken(cm[1], cm[2], cm[3]),
               days: Array.isArray(input.days) && input.days.length ? input.days.slice() : [0,1,2,3,4,5,6] };
    }
    var text = str(input);
    if (!text) return null;
    if (/24\s*(hours|hrs|hour|x7|\/7)/i.test(text) || /open\s+24/i.test(text))
      return { from: 0, to: 1440, days: [0,1,2,3,4,5,6], always: true };
    var m = text.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:[-–—]|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (!m) return null;
    var from = parseTimeToken(m[1], m[2], m[3]), to = parseTimeToken(m[4], m[5], m[6]);
    if (!m[3] && m[6] && from >= to) from = Math.max(0, from - 720); // "8 - 10 PM" = 8 AM
    if (!m[6] && m[3] && to <= from) to += 720; // "8 AM - 10" = 10 PM
    var days = [0,1,2,3,4,5,6], lower = text.toLowerCase();
    var range = lower.match(/(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s*(?:[-–—]|to)\s*(sun|mon|tue|wed|thu|fri|sat)/);
    if (range) {
      var a = DAY_NAMES.map(function(d){return d.toLowerCase();}).indexOf(range[1]);
      var b = DAY_NAMES.map(function(d){return d.toLowerCase();}).indexOf(range[2]);
      days = []; for (var d = a; ; d = (d + 1) % 7) { days.push(d); if (d === b) break; }
    }
    var closed = lower.match(/closed\s+(?:on\s+)?(sun|mon|tue|wed|thu|fri|sat)/);
    if (closed) {
      var cd = DAY_NAMES.map(function(d){return d.toLowerCase();}).indexOf(closed[1]);
      days = days.filter(function (x) { return x !== cd; });
    }
    return { from: from, to: to, days: days };
  }
  function openStatus(openingHours, now) {
    var spec = parseOpeningHours(openingHours);
    if (!spec) return { known: false, open: false, label: str(openingHours && openingHours.text || openingHours), timezone: SHOP_TZ };
    if (spec.always) return { known: true, open: true, always: true, label: 'Open Now · 24 Hours',
      labelHi: 'अभी खुला है · 24 घंटे',
      shortLabel: 'Open Now', shortLabelHi: 'अभी खुला है', closesAt: '', opensAt: '', timezone: SHOP_TZ };
    var ist = istParts(now), cur = ist.mins, today = ist.day;
    var to = spec.to <= spec.from ? spec.to + 1440 : spec.to; // overnight
    function sessionOpen(dayOffset) {
      var day = ((today + dayOffset) % 7 + 7) % 7;
      if (spec.days.indexOf(day) < 0) return false;
      var c = cur - dayOffset * 1440;
      return c >= spec.from && c < to;
    }
    if (sessionOpen(0) || sessionOpen(-1)) {
      return { known: true, open: true, timezone: SHOP_TZ,
        closesAt: fmtMins(spec.to), opensAt: fmtMins(spec.from),
        shortLabel: 'Open Now', shortLabelHi: 'अभी खुला है',
        label: 'Open Now · Closes ' + fmtMins(spec.to),
        labelHi: 'अभी खुला है · बंद होगा ' + fmtMins(spec.to) };
    }
    for (var off = 0; off < 8; off++) {
      var day2 = (today + off) % 7;
      if (spec.days.indexOf(day2) < 0) continue;
      if (off === 0 && cur >= spec.from) continue;
      var when = off === 0 ? '' : (off === 1 ? 'tomorrow ' : DAY_NAMES[day2] + ' ');
      var whenHi = off === 0 ? '' : (off === 1 ? 'कल ' : DAY_NAMES[day2] + ' ');
      return { known: true, open: false, timezone: SHOP_TZ,
        closesAt: fmtMins(spec.to), opensAt: fmtMins(spec.from),
        opensWhen: off === 1 ? 'tomorrow' : (off > 1 ? DAY_NAMES[day2] : ''),
        shortLabel: 'Closed', shortLabelHi: 'बंद है',
        label: 'Closed · Opens ' + when + fmtMins(spec.from),
        labelHi: 'बंद है · खुलेगा ' + whenHi + fmtMins(spec.from) };
    }
    return { known: true, open: false, label: 'Closed', labelHi: 'बंद है', shortLabel: 'Closed', shortLabelHi: 'बंद है', timezone: SHOP_TZ };
  }
  function stockUpdatedLabel(snapshot) {
    if (!snapshot || !snapshot.publishedAt) return 'Stock list not published yet';
    try {
      return 'Stock updated ' + new Date(snapshot.publishedAt).toLocaleString('en-IN',
        { timeZone: SHOP_TZ, day: 'numeric', month: 'short', year: 'numeric',
          hour: 'numeric', minute: '2-digit' }) + ' IST';
    } catch (e) { return 'Stock updated ' + snapshot.publishedAt; }
  }
  function weeklyStatus(snapshot, now) {
    if (!snapshot || !snapshot.publishedAt) return { published: false, stale: true, ageDays: null, label: 'Not published yet' };
    var age = Math.floor(((now ? new Date(now) : new Date()) - new Date(snapshot.publishedAt)) / 86400000);
    return { published: true, stale: age >= 7, dueSoon: age >= 5 && age < 7, ageDays: age,
             label: age >= 7 ? 'Stock update overdue (' + age + ' days old)' : (age >= 5 ? 'Weekly stock publish due in ' + (7-age) + ' day(s)' : 'Stock updated ' + age + ' day(s) ago') };
  }
  /* Flexible CSV parse for Marg / Busy / Vyapar style exports. */
  var COLUMN_ALIASES = {
    brand: ['brand', 'item name', 'itemname', 'product', 'product name', 'medicine', 'medicine name', 'name', 'particulars'],
    generic: ['generic', 'generic name', 'salt', 'composition', 'molecule'],
    manufacturer: ['manufacturer', 'company', 'mfg', 'maker', 'brand company'],
    pack: ['pack', 'packing', 'pack size', 'unit'],
    batchNo: ['batch', 'batch no', 'batch number', 'lot', 'lot no'],
    expiry: ['expiry', 'exp', 'expiry date', 'exp date', 'exp.'],
    qty: ['qty', 'quantity', 'stock', 'closing stock', 'balance', 'qty in hand'],
    mrp: ['mrp', 'm.r.p', 'retail price'],
    ptr: ['ptr', 'purchase rate', 'purchase price', 'cost', 'rate'],
    ptc: ['ptc', 'sale price', 'selling price', 'price'],
    schedule: ['schedule', 'schedule type', 'drug schedule', 'drug schedule type'],
    /* Category/Subcategory is the POS subcategory — never the schedule. */
    subcategory: ['subcategory', 'sub category', 'sub-category', 'category',
                  'medicine category', 'group', 'item group']
  };
  function parseCSV(text) {
    var rows = [], row = [], cell = '', quoted = false;
    text = String(text || '');
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(function (x) { return str(x); })) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some(function (x) { return str(x); })) rows.push(row);
    return rows;
  }
  /* Normalize a schedule cell: 'Schedule H1', 'h-1', ' H ' -> 'H1'/'H'.
     Returns null for blank/unrecognised so callers can warn instead of
     silently treating an H1 medicine as OTC (Rx bypass risk). */
  function normalizeSchedule(raw) {
    var v = str(raw).toUpperCase().replace(/^SCHEDULE[\s\-:]*/, '')
      .replace(/[\s\-\.]/g, '');
    if (v === 'NONSCHEDULE' || v === 'GENERAL' || v === 'NONE') v = 'OTC';
    return SCHEDULES.indexOf(v) >= 0 ? v : null;
  }
  function importStockCSV(text) {
    var rows = parseCSV(text);
    if (rows.length < 2) return { items: [], errors: ['CSV has no data rows.'], warnings: [] };
    var header = rows[0].map(function (h) { return str(h).toLowerCase(); });
    var colFor = {};
    Object.keys(COLUMN_ALIASES).forEach(function (field) {
      for (var i = 0; i < header.length; i++) {
        if (COLUMN_ALIASES[field].indexOf(header[i]) >= 0) { colFor[field] = i; break; }
      }
    });
    var errors = [], warnings = [], otcDefaulted = 0;
    var scheduleColumnPresent = colFor.schedule != null;
    if (colFor.brand == null) errors.push('Could not find medicine name column (Item Name / Product / Medicine).');
    var items = [];
    for (var r = 1; r < rows.length; r++) {
      var get = function (f) { return colFor[f] != null ? str(rows[r][colFor[f]]) : ''; };
      var brand = get('brand');
      if (!brand) { errors.push('Row ' + (r + 1) + ': medicine name missing, skipped.'); continue; }
      var rawSchedule = get('schedule');
      var schedule = normalizeSchedule(rawSchedule);
      var scheduleWarning = null;
      if (!schedule) {
        schedule = 'OTC'; otcDefaulted++;
        scheduleWarning = rawSchedule
          ? 'Schedule "' + rawSchedule + '" was not recognised — imported as OTC. Please check this medicine.'
          : 'No schedule in CSV — imported as OTC. Please check this medicine.';
        if (rawSchedule) warnings.push('Row ' + (r + 1) + ' (' + brand + '): ' + scheduleWarning);
      }
      items.push({
        brand: brand, generic: get('generic'), manufacturer: get('manufacturer'), pack: get('pack'),
        batchNo: get('batchNo'), expiry: normalizeExpiry(get('expiry')), qty: num(get('qty')),
        mrp: num(get('mrp')), ptr: num(get('ptr')), ptc: num(get('ptc')), schedule: schedule,
        subcategory: normalizeSubcategory(get('subcategory')),
        category: normalizeSubcategory(get('subcategory')),
        scheduleWarning: scheduleWarning
      });
    }
    if (otcDefaulted > 0) warnings.unshift(otcDefaulted +
      ' medicine(s) imported as OTC — check Schedule H/H1 medicines' +
      (scheduleColumnPresent ? ' with blank or unrecognised schedule.'
        : ': this CSV has no Schedule column. Add a Schedule column (OTC/H/H1/X) or correct each medicine after import.'));
    return { items: items, errors: errors, warnings: warnings, columns: colFor,
             scheduleColumnPresent: scheduleColumnPresent, otcDefaulted: otcDefaulted };
  }
  function normalizeExpiry(v) {
    v = str(v);
    var m = v.match(/^(\d{1,2})[\/\-](\d{2,4})$/); // MM/YY or MM/YYYY
    if (m) { var y = m[2].length === 2 ? '20' + m[2] : m[2]; return y + '-' + ('0' + m[1]).slice(-2) + '-01'; }
    m = v.match(/^(\d{4})-(\d{1,2})/);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-01';
    m = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/); // DD/MM/YYYY
    if (m) { var yy = m[3].length === 2 ? '20' + m[3] : m[3]; return yy + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
    return v;
  }
  function stockAlerts(medicines, batches, today) {
    var byMed = {};
    (batches || []).forEach(function (b) { (byMed[b.medicineId] = byMed[b.medicineId] || []).push(b); });
    var low = [], expiring = [], expired = [];
    (medicines || []).forEach(function (m) {
      var bs = byMed[m.id] || [];
      if (sellableQty(bs, today) <= num(m.reorderLevel || 10)) low.push(m);
      bs.forEach(function (b) {
        if (num(b.qty) <= 0) return;
        if (isExpired(b, today)) expired.push({ medicine: m, batch: b });
        else if (daysToExpiry(b, today) <= 90) expiring.push({ medicine: m, batch: b, days: daysToExpiry(b, today) });
      });
    });
    var coldChain = (medicines || []).filter(function (m) { return m.coldChain === true; });
    var coldExpiring = expiring.filter(function (e) { return e.medicine.coldChain === true; });
    return { low: low, expiring: expiring, expired: expired,
             coldChain: coldChain, coldExpiring: coldExpiring };
  }
  function stockValue(medicines, batches, today) {
    var med = {};
    (medicines || []).forEach(function (m) { med[m.id] = m; });
    return (batches || []).reduce(function (s, b) {
      if (isExpired(b, today) || !med[b.medicineId]) return s;
      return s + num(b.qty) * (num(b.cost) || num(med[b.medicineId].ptr));
    }, 0);
  }
  function retentionDueDate(issueDate, now) {
    if (!issueDate) return null;
    var d = new Date(issueDate); if (isNaN(d)) return null;
    var t = now ? new Date(now) : new Date();
    while (d <= t) d.setFullYear(d.getFullYear() + 5);
    return d.toISOString().slice(0,10);
  }
  function licenceAlerts(p, now) {
    var t = now ? new Date(now) : new Date(), out = [];
    ((p && p.licences) || []).forEach(function(l){
      var due = str(l.validUntil || l.retentionDue) || retentionDueDate(l.issueDate, t);
      if (!due) { out.push({level:'warn', text:'Form '+l.form+' licence retention/validity date is missing.'}); return; }
      var days = Math.ceil((new Date(due) - t)/86400000);
      if (days < 0) out.push({level:'bad', text:'Form '+l.form+' licence retention may be overdue ('+due+') — verify with licensing authority.'});
      else if (days <= 90) out.push({level: days<=30?'bad':'warn', text:'Form '+l.form+' licence retention fee due in '+days+' day(s) ('+due+').'});
    });
    return out;
  }
  function publishGuard(p) {
    p = p || {}; var errors = validateProfile(p), ph = primaryPharmacist(p);
    if (!str(ph.qualification)) errors.push('Pharmacist qualification is required before publishing.');
    if (!str(ph.photoUrl)) errors.push('Pharmacist photograph is required before publishing the public page.');
    if (ph.consent !== true) errors.push('Pharmacist consent for public display is required before publishing.');
    if (!str(p.openingHours)) errors.push('Opening hours are required before publishing.');
    if (!str(p.phone)) errors.push('Store phone is required before publishing.');
    return errors;
  }
  function retentionUntil(kind, dateStr) {
    var years = kind === 'h1' ? 3 : 2, d = new Date(dateStr || Date.now());
    d.setFullYear(d.getFullYear() + years); return d.toISOString().slice(0,10);
  }
  function complianceAlerts(p, snapshot, medicines, batches, now) {
    var out = licenceAlerts(p, now), w = weeklyStatus(snapshot, now);
    if (!w.published) out.push({level:'warn', text:'Public stock list not published yet. Publish weekly stock and display counter QR.'});
    else if (w.stale) out.push({level:'bad', text:w.label+'. Publish weekly stock now.'});
    else if (w.dueSoon) out.push({level:'warn', text:w.label+'.'});
    var ph=primaryPharmacist(p);
    if (!str(ph.name)) out.push({level:'bad', text:'No registered pharmacist on profile — Schedule H/H1/X sale must not be done.'});
    var a = stockAlerts(medicines||[], batches||[], now);
    if (a.expired.length) out.push({level:'bad', text:a.expired.length+' expired batch(es) blocked — keep separately marked Not for Sale.'});
    if (a.coldExpiring && a.coldExpiring.length) out.push({level:'warn', text:a.coldExpiring.length+' cold-chain batch(es) expiring within 90 days — check refrigerator storage and sell/return first.'});
    return out;
  }
  /* Repeat dispensing: repeatLimit = total dispenses allowed on this
   * prescription INCLUDING the first (1 = no repeat). repeatUsed = how
   * many times it was already dispensed before this bill. A repeat
   * (repeatUsed >= 1) needs prescriber repeat permission, and dispensing
   * beyond the limit is a hard block. */
  function repeatGuard(rx) {
    rx = rx || {};
    var limit = Math.floor(num(rx.repeatLimit));
    if (!limit || limit < 1) limit = 1;
    var used = Math.max(0, Math.floor(num(rx.repeatUsed)));
    var errors = [];
    if (used >= 1 && rx.repeatAllowed !== true)
      errors.push('Repeat dispensing is not allowed on this prescription. A fresh prescription is required.');
    if (used >= limit)
      errors.push('Repeat limit reached: this prescription allows ' + limit +
        ' dispense(s) in total and ' + used + ' are already recorded. A fresh prescription is required.');
    return { ok: errors.length === 0, errors: errors, limit: limit, used: used,
             repeatNumber: used + 1, remainingAfter: Math.max(0, limit - used - 1) };
  }
  /* Count earlier dispenses of the same prescription + medicine from
   * sales history (same patient, prescriber and prescription date). */
  function countPriorDispenses(sales, rx, medicineId, brand) {
    rx = rx || {};
    var key = function (x) { return str(x).toLowerCase(); };
    if (!str(rx.patientName) || !str(rx.prescriptionDate)) return 0;
    var count = 0;
    (sales || []).forEach(function (sale) {
      (sale.items || []).forEach(function (i) {
        var r = i.prescription || {};
        var sameMed = medicineId && i.medicineId ? String(i.medicineId) === String(medicineId)
                                                 : key(i.brand) === key(brand);
        if (sameMed && key(r.patientName) === key(rx.patientName) &&
            key(r.prescriberName) === key(rx.prescriberName) &&
            str(r.prescriptionDate).slice(0, 10) === str(rx.prescriptionDate).slice(0, 10)) count++;
      });
    });
    return count;
  }
  /* Owner reminders: weekly publish, licence retention, expiry and
   * cold-chain. In-app first; WhatsApp text is for the owner to send to
   * himself/his staff — nothing is auto-sent to customers. */
  function reminders(p, snapshot, medicines, batches, now) {
    var out = complianceAlerts(p, snapshot, medicines, batches, now).map(function (a) {
      return { kind: 'compliance', level: a.level, text: a.text };
    });
    var a = stockAlerts(medicines || [], batches || [], now);
    if (a.expiring.length) out.push({ kind: 'expiry', level: 'warn',
      text: a.expiring.length + ' batch(es) expiring within 90 days. Sell first (FEFO) or return to supplier.' });
    if (a.low.length) out.push({ kind: 'low_stock', level: 'warn',
      text: a.low.length + ' medicine(s) at or below reorder level.' });
    var store = str(p && p.storeName) || 'Pharmacy';
    out.forEach(function (r) {
      r.whatsappText = store + ' reminder: ' + r.text;
      r.pushTitle = store + ' — Pharmacy Reminder';
    });
    return out;
  }
  function whatsappReminderUrl(phone, text) {
    var digits = str(phone).replace(/\D/g, '');
    if (digits.length === 10) digits = '91' + digits;
    if (!digits) return 'https://wa.me/?text=' + encodeURIComponent(str(text));
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(str(text));
  }
  /* Auto-publish decision. Default OFF (owner toggle). When on, refresh
   * is due from day 5 so the weekly list never goes stale, but publish
   * blocks (licence / primary pharmacist photo / consent / hours /
   * phone) still stop it. Runs when the owner opens the pharmacy app;
   * there is no server cron behind this. */
  function autoPublishDecision(p, snapshot, now, opts) {
    p = p || {};
    if (p.autoPublishWeekly !== true)
      return { shouldPublish: false, reason: 'auto_publish_off', errors: [] };
    var errors = publishGuard(p);
    if (errors.length)
      return { shouldPublish: false, reason: 'publish_blocked', errors: errors };
    var w = weeklyStatus(snapshot, now);
    if (opts && opts.changed) return { shouldPublish: true, reason: 'stock_changed', errors: [] };
    if (!w.published) return { shouldPublish: true, reason: 'never_published', errors: [] };
    if (w.ageDays >= 5) return { shouldPublish: true, reason: 'weekly_due', errors: [] };
    return { shouldPublish: false, reason: 'fresh', errors: [] };
  }
  /* Inspection Book (Form 35) entry validation. */
  function validateInspection(entry) {
    entry = entry || {};
    var errors = [];
    if (!str(entry.inspectionDate)) errors.push('Inspection date is required.');
    if (!str(entry.inspectorName)) errors.push('Inspector name is required.');
    if (str(entry.nextInspectionDate) && str(entry.inspectionDate) &&
        str(entry.nextInspectionDate) < str(entry.inspectionDate))
      errors.push('Next inspection date cannot be before the inspection date.');
    return errors;
  }
  function inspectionRows(entries) {
    return (entries || []).slice()
      .sort(function (a, b) { return str(a.inspectionDate).localeCompare(str(b.inspectionDate)); })
      .map(function (e, i) {
        return [i + 1, str(e.inspectionDate), str(e.inspectorName), str(e.inspectorDesignation),
                str(e.remarks), str(e.actionTaken), str(e.nextInspectionDate)];
      });
  }
  /* Prescription image privacy: private bucket only, shop-scoped path,
   * image/PDF only, size cap. A public URL for a prescription image is
   * never acceptable — viewing uses a short-lived signed URL. */
  var RX_IMAGE_BUCKET = 'pharmacy-prescriptions-private';
  var RX_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
  function validatePrescriptionImage(file) {
    var errors = [];
    if (!file) return ['No prescription image selected.'];
    var type = str(file.type).toLowerCase();
    if (['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].indexOf(type) < 0)
      errors.push('Prescription image must be JPG, PNG, WebP or PDF.');
    if (num(file.size) > RX_IMAGE_MAX_BYTES)
      errors.push('Prescription image is larger than 10 MB. Please upload a smaller file.');
    return errors;
  }
  function prescriptionImagePath(shopId, fileName, now) {
    var ext = (str(fileName).split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    var d = now ? new Date(now) : new Date();
    return str(shopId) + '/' + d.getFullYear() + '/' +
      ('0' + (d.getMonth() + 1)).slice(-2) + '/rx-' + d.getTime() + '.' + ext;
  }
  function isTestShopSlug(slug, name) {
    var s = (str(slug) + ' ' + str(name)).toLowerCase();
    return /(^|[-_\s])(test|testing|demo|audit|delete|dummy|sample)([-_\s]|$)/.test(s) ||
           /^(test|demo|dummy)/.test(str(slug).toLowerCase()) ||
           /delete$/.test(str(slug).toLowerCase());
  }
  function round2(n){return Math.round(num(n)*100)/100;}
  /* GST-inclusive bill totals: taxable + CGST/SGST split per line. */
  function billTotals(items){
    var lines=(items||[]).map(function(i){
      var qty=num(i.qty),price=num(i.price),rate=num(i.gstRate!=null?i.gstRate:i.gst_rate);
      var total=round2(qty*price),taxable=rate>0?round2(total/(1+rate/100)):total;
      var gst=round2(total-taxable),cgst=round2(gst/2);
      return {qty:qty,price:price,gstRate:rate,total:total,taxable:taxable,gst:gst,cgst:cgst,sgst:round2(gst-cgst)};
    });
    function sum(k){return round2(lines.reduce(function(s,l){return s+l[k];},0));}
    return {lines:lines,taxable:sum('taxable'),gst:sum('gst'),cgst:sum('cgst'),sgst:sum('sgst'),total:sum('total')};
  }
  /* Batches minus qty already reserved in cart (prevents double allocation). */
  function availableBatches(batches,cart,medicineId){
    var reserved={};
    (cart||[]).forEach(function(i){ if(i.medicineId===medicineId)
      (i.allocations||[]).forEach(function(a){reserved[a.batchId]=num(reserved[a.batchId])+num(a.qty);});});
    return (batches||[]).map(function(b){
      return Object.assign({},b,{qty:Math.max(0,num(b.qty)-num(reserved[b.id]))});});
  }
  /* Professional printable pharmacy bill (A5 / thermal friendly). */
  function formatBillHtml(profile,sale){
    profile=profile||{}; sale=sale||{};
    var ph=primaryPharmacist(profile), items=sale.items||[];
    var t=billTotals(items), rx=(items.filter(function(i){return i.prescription&&str(i.prescription.patientName);})[0]||{}).prescription||{};
    var lics=(profile.licences||[]).filter(function(l){return str(l.number);})
      .map(function(l){return 'Form '+esc(l.form)+': '+esc(l.number);}).join(' &nbsp;|&nbsp; ');
    if(!lics&&sale.licenceNo) lics='Drug Licence No: '+esc(sale.licenceNo);
    function money(n){return 'Rs '+num(n).toFixed(2);}
    var rows=items.map(function(i,idx){
      var l=t.lines[idx];
      var batches=(i.allocations||[]).map(function(a){
        return esc(a.batchNo||'-')+' / '+esc(String(a.expiry||'').slice(0,7)||'-')+' ('+num(a.qty)+')';}).join('<br>');
      return '<tr><td><strong>'+esc(i.brand)+'</strong>'
        +(i.generic?'<br><small>'+esc(i.generic)+(i.manufacturer?' · '+esc(i.manufacturer):'')+'</small>':'')
        +'<br><small>Schedule '+esc(i.schedule||'OTC')+'</small></td>'
        +'<td>'+batches+'</td><td class="r">'+num(i.qty)+'</td>'
        +'<td class="r">'+(num(i.mrp)?money(i.mrp):'-')+'</td>'
        +'<td class="r">'+money(i.price)+'</td>'
        +'<td class="r">'+num(l.gstRate)+'%</td>'
        +'<td class="r"><strong>'+money(l.total)+'</strong></td></tr>';
    }).join('');
    return '<!doctype html><html><head><meta charset="utf-8"><title>Bill '+esc(sale.billNo)+'</title>'
      +'<style>@page{size:A5;margin:10mm}body{font-family:Arial,sans-serif;color:#111;max-width:640px;margin:0 auto;padding:16px}'
      +'h2{margin:0;text-align:center}.c{text-align:center}small{color:#444}table{width:100%;border-collapse:collapse;margin:12px 0}'
      +'th,td{border:1px solid #999;padding:6px;font-size:13px;text-align:left;vertical-align:top}.r{text-align:right}'
      +'.tot{width:55%;margin-left:auto}.tot td{border:none;padding:3px 6px}.sign{margin-top:36px;text-align:right}'
      +'@media print{body{padding:0}}</style></head><body>'
      +'<h2>'+esc(profile.storeName||'Medical Store')+'</h2>'
      +'<p class="c">'+esc(profile.premisesAddress||'')
      +(profile.phone?'<br>Phone: '+esc(profile.phone):'')
      +(profile.gstin?'<br>GSTIN: '+esc(profile.gstin):'')
      +'<br><strong>Drug Licence — '+lics+'</strong></p>'
      +'<p><strong>Bill No:</strong> '+esc(sale.billNo)+' &nbsp; <strong>Date:</strong> '+esc(sale.date)
      +(rx.patientName?'<br><strong>Patient:</strong> '+esc(rx.patientName)+(rx.patientAddress?', '+esc(rx.patientAddress):''):'')
      +(rx.prescriberName?'<br><strong>Prescriber:</strong> '+esc(rx.prescriberName)+(rx.prescriberAddress?', '+esc(rx.prescriberAddress):'')
        +(rx.prescriptionDate?' · Rx Date: '+esc(rx.prescriptionDate):''):'')
      +'</p><table><tr><th>Medicine</th><th>Batch / Expiry</th><th class="r">Qty</th>'
      +'<th class="r">MRP</th><th class="r">Rate</th><th class="r">GST</th><th class="r">Amount</th></tr>'
      +rows+'</table>'
      +'<table class="tot"><tr><td>Taxable Amount</td><td class="r">'+money(t.taxable)+'</td></tr>'
      +'<tr><td>CGST</td><td class="r">'+money(t.cgst)+'</td></tr>'
      +'<tr><td>SGST</td><td class="r">'+money(t.sgst)+'</td></tr>'
      +'<tr><td><strong>Grand Total (incl. GST)</strong></td><td class="r"><strong>'+money(t.total)+'</strong></td></tr></table>'
      +'<p><small>Medicines once sold will not be taken back. Schedule H/H1/X medicines are sold only against a valid prescription.</small></p>'
      +'<div class="sign">Dispensing Pharmacist<br><strong>'+esc(rx.pharmacistName||ph.name||'')+'</strong>'
      +(ph.registrationNumber?'<br>Reg. No: '+esc(ph.registrationNumber):'')
      +(ph.qualification?' · '+esc(ph.qualification):'')+'<br><br>Signature</div>'
      +'</body></html>';
  }

  /* ---------- AI Stock Update (photo / scan extraction) ----------
   * AI output is untrusted. sanitizeAiStockExtraction NEVER invents a
   * value: unreadable / invalid fields become null plus a warning.
   * Stock is only changed after owner review (see reviewAiStockRows /
   * planAiStockApply); extraction alone writes nothing. */
  var AI_STOCK_MODES = ['purchase_bill', 'medicine_box', 'shelf_list', 'expiry_check'];
  var AI_STOCK_MAX_ITEMS = 200;
  var AI_STOCK_DAILY_LIMIT = 10; // sized for Rs 499 Business plan; env-overridable server-side
  function aiStr(v, max) {
    if (v == null) return null;
    var t = str(v).slice(0, max || 160);
    return t ? t : null;
  }
  function aiNum(v) {
    if (v == null || v === '') return null;
    var n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : null;
  }
  function sanitizeAiStockItem(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var warnings = (Array.isArray(raw.warnings) ? raw.warnings : [])
      .map(function (w) { return aiStr(w, 200); }).filter(Boolean).slice(0, 6);
    var schedule = aiStr(raw.schedule, 12);
    schedule = schedule ? schedule.toUpperCase().replace(/^SCHEDULE\s+/, '') : null;
    if (schedule && SCHEDULES.indexOf(schedule) < 0) {
      warnings.push('Schedule "' + schedule + '" was not recognised; please confirm it.');
      schedule = null;
    }
    var expiry = aiStr(raw.expiry, 30);
    if (expiry) {
      var norm = normalizeExpiry(expiry);
      if (!/^\d{4}-\d{2}/.test(norm) || isNaN(new Date(norm))) {
        warnings.push('Expiry "' + expiry + '" could not be read as a date; please enter it.');
        expiry = null;
      } else expiry = norm.slice(0, 10);
    }
    var manufactureDate = aiStr(raw.manufactureDate || raw.mfgDate, 30);
    if (manufactureDate) {
      var mnorm = normalizeExpiry(manufactureDate);
      manufactureDate = (/^\d{4}-\d{2}/.test(mnorm) && !isNaN(new Date(mnorm)))
        ? mnorm.slice(0, 10) : null;
    }
    var qty = aiNum(raw.qty);
    if (qty != null) qty = Math.round(qty * 1000) / 1000;
    var conf = aiNum(raw.confidence);
    conf = conf == null ? null : Math.max(0, Math.min(1, conf));
    if (conf != null && conf < 0.6) warnings.push('Low AI confidence — check every field against the photo.');
    if (!aiStr(raw.brand)) warnings.push('Medicine name could not be read.');
    if (qty == null) warnings.push('Quantity could not be read.');
    if (!expiry) warnings.push('Expiry date is missing.');
    if (!aiStr(raw.batch)) warnings.push('Batch number is missing.');
    return {
      brand: aiStr(raw.brand), generic: aiStr(raw.generic),
      strength: aiStr(raw.strength, 60), manufacturer: aiStr(raw.manufacturer),
      pack: aiStr(raw.pack, 80), batch: aiStr(raw.batch, 80),
      expiry: expiry, manufactureDate: manufactureDate, qty: qty,
      mrp: aiNum(raw.mrp), ptr: aiNum(raw.ptr),
      schedule: schedule,
      subcategory: normalizeSubcategory(raw.subcategory || raw.category) || null,
      barcode: aiStr(raw.barcode, 40),
      confidence: conf, warnings: warnings
    };
  }
  function sanitizeAiStockExtraction(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var doc = raw.document && typeof raw.document === 'object' ? raw.document : {};
    var items = (Array.isArray(raw.items) ? raw.items : [])
      .slice(0, AI_STOCK_MAX_ITEMS).map(sanitizeAiStockItem);
    return {
      document: {
        supplier: aiStr(doc.supplier), invoiceNo: aiStr(doc.invoiceNo, 80),
        invoiceDate: aiStr(doc.invoiceDate, 30), total: aiNum(doc.total)
      },
      items: items,
      truncated: Array.isArray(raw.items) && raw.items.length > AI_STOCK_MAX_ITEMS
    };
  }
  function aiKey(v) { return str(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  /* Match extracted rows to existing medicines: barcode first, then
   * brand+strength, then brand alone. Exact batch on the matched
   * medicine is flagged duplicate (same batch already in stock). */
  function matchAiStockItems(items, medicines, batches, opts) {
    var expiryCheck = !!(opts && opts.scanMode === 'expiry_check');
    var meds = medicines || [], bs = batches || [];
    return (items || []).map(function (it) {
      var row = Object.assign({}, it);
      var match = null, matchType = 'new';
      if (row.barcode) {
        match = meds.filter(function (m) { return str(m.barcode) && str(m.barcode) === str(row.barcode); })[0] || null;
        if (match) matchType = 'barcode';
      }
      if (!match && row.brand) {
        match = meds.filter(function (m) {
          return aiKey(m.brand) === aiKey(row.brand) &&
                 aiKey(m.strength) === aiKey(row.strength);
        })[0] || null;
        if (match) matchType = 'brand_strength';
      }
      if (!match && row.brand) {
        var byBrand = meds.filter(function (m) { return aiKey(m.brand) === aiKey(row.brand); });
        if (byBrand.length === 1) { match = byBrand[0]; matchType = 'brand'; }
        else if (byBrand.length > 1) {
          row.warnings = (row.warnings || []).concat(
            ['More than one medicine with this name exists; check strength before applying.']);
        }
      }
      row.matchedMedicineId = match ? match.id : null;
      row.matchType = matchType;
      /* Subcategory: keep review value, else inherit matched medicine's. */
      row.subcategory = normalizeSubcategory(row.subcategory || row.category) ||
        (match ? normalizeSubcategory(match.subcategory || match.category) : '') || null;
      row.existingMrp = match ? num(match.mrp) : null;
      row.existingDpcoPrice = match && num(match.dpcoPrice) > 0 ? num(match.dpcoPrice) : null;
      /* Expiry inheritance: a qty-only photo (shelf / stock count) often
       * has no batch/expiry. If the system already knows the batch, its
       * expiry is the truth — inherit it, never invent a new one. A new
       * medicine or a new batch number gets NO inheritance: batch +
       * expiry stay mandatory in review. */
      var medBatches = match ? bs.filter(function (b) {
        return b.medicineId === match.id;
      }).slice().sort(function (a, b) {
        return new Date(a.expiry || '9999-12-31') - new Date(b.expiry || '9999-12-31');
      }) : [];
      row.batchOptions = medBatches.map(function (b) {
        return { batchId: b.id, batchNo: b.batchNo, expiry: b.expiry, qty: num(b.qty) };
      });
      var dup = null;
      if (match && row.pickedBatchId) {
        dup = medBatches.filter(function (b) { return b.id === row.pickedBatchId; })[0] || null;
        if (dup) { row.batch = dup.batchNo; }
      }
      if (match && !dup && row.batch) {
        dup = medBatches.filter(function (b) {
          return aiKey(b.batchNo) === aiKey(row.batch);
        })[0] || null;
      }
      row.expiryInherited = false;
      row.needsBatchPick = false;
      if (dup) {
        if (!expiryCheck && !row.expiry && dup.expiry) {
          row.expiry = dup.expiry;
          row.expiryInherited = true;
          row.expirySource = 'existing_batch';
        } else if (row.expiry && dup.expiry &&
                   String(row.expiry).slice(0, 7) !== String(dup.expiry).slice(0, 7)) {
          row.warnings = (row.warnings || []).concat(
            ['Photo expiry ' + String(row.expiry).slice(0, 7) +
             ' differs from system expiry ' + String(dup.expiry).slice(0, 7) +
             ' for batch ' + dup.batchNo + '. Check which is correct; use Expiry Check Photo to correct the system date.']);
        }
      } else if (match && !row.batch) {
        if (medBatches.length === 1) {
          dup = medBatches[0];
          row.batch = dup.batchNo;
          row.batchInherited = true;
          if (!expiryCheck && !row.expiry && dup.expiry) {
            row.expiry = dup.expiry;
            row.expiryInherited = true;
            row.expirySource = 'existing_batch';
          }
        } else if (medBatches.length > 1) {
          row.needsBatchPick = true;
          row.warnings = (row.warnings || []).concat(
            ['This medicine has ' + medBatches.length + ' batches in stock and the photo did not show a batch. Pick the batch below — expiry will fill from that batch.']);
        }
      }
      row.duplicateBatch = !!dup;
      row.existingBatchId = dup ? dup.id : null;
      row.existingBatchQty = dup ? num(dup.qty) : 0;
      row.existingBatchExpiry = dup ? dup.expiry : null;
      if (dup) row.warnings = (row.warnings || []).concat(
        ['Batch ' + row.batch + ' already exists with quantity ' + num(dup.qty) +
         '. Adding will increase it; Set quantity will replace it.']);
      row.selected = true;
      return row;
    });
  }
  /* Review validation. applyMode: 'add' (purchase / add to stock) or
   * 'set' (stock count: set this batch quantity). Blocked rows can
   * never be applied until fixed or deselected. */
  function reviewAiStockRows(rows, applyMode, today) {
    var mode = applyMode === 'set' ? 'set'
      : (applyMode === 'expiry' ? 'expiry' : 'add');
    var summary = { total: 0, selected: 0, newCount: 0, updateCount: 0,
                    duplicateCount: 0, blockedCount: 0, lowConfidenceCount: 0,
                    nearExpiryCount: 0, inheritedCount: 0, needsPickCount: 0 };
    var reviewed = (rows || []).map(function (r) {
      var row = Object.assign({}, r);
      var errors = [], warnings = (row.warnings || []).slice();
      var qty = aiNum(row.qty);
      if (!aiStr(row.brand)) errors.push('Medicine name is required.');
      if (mode === 'expiry') {
        /* Expiry Check Photo: correct the expiry date only. Quantity
         * is never touched, so qty/MRP are not required. The batch
         * must already exist in the system. */
        if (!aiStr(row.batch)) errors.push('Batch number is required to match the existing batch.');
        else if (!row.existingBatchId)
          errors.push('Batch not found in your stock. Check the batch number, or add this batch first with Purchase Bill / Medicine Box scan, then run Expiry Check.');
        if (!row.expiry) errors.push('Expiry date is required — it could not be read from the photo.');
        else if (isExpired({ expiry: row.expiry }, today))
          warnings.push('This expiry is already past. Applying will mark the batch expired and block it from sale.');
        if (row.existingBatchExpiry && row.expiry &&
            String(row.expiry).slice(0, 7) === String(row.existingBatchExpiry).slice(0, 7))
          warnings.push('Expiry already matches the system date for this batch. Nothing will change.');
      } else {
        if (qty == null || qty <= 0) errors.push('Quantity must be more than 0.');
        if (row.needsBatchPick && !row.existingBatchId)
          errors.push('Pick which existing batch this quantity belongs to (batch picker below).');
        else if (!aiStr(row.batch)) errors.push('Batch number is required.');
        if (!row.expiry) errors.push(
          row.matchedMedicineId
            ? 'Expiry date is required for a new batch. It is only filled automatically when the batch already exists in your stock.'
            : 'Expiry date is required for a new medicine.');
        else if (isExpired({ expiry: row.expiry }, today))
          errors.push('Batch is expired. Expired stock cannot be added as sellable inventory.');
      }
      /* Near-expiry + sanity flags (all modes). */
      row.nearExpiryDays = null;
      if (row.expiry && !isExpired({ expiry: row.expiry }, today)) {
        var dte = daysToExpiry({ expiry: row.expiry }, today);
        if (dte != null && dte <= 30) {
          row.nearExpiryDays = dte;
          warnings.push('Near expiry — only ' + dte + ' day(s) left. Sell first or return to supplier now.');
        } else if (dte != null && dte <= 90) {
          row.nearExpiryDays = dte;
          warnings.push('Near expiry — ' + dte + ' day(s) left. Sell first / return to supplier.');
        }
        var todayMs = today ? new Date(today).getTime() : Date.now();
        if (new Date(row.expiry).getTime() - todayMs > 10 * 365.25 * 86400000)
          warnings.push('Expiry ' + String(row.expiry).slice(0, 7) + ' is more than 10 years away — AI may have misread the year (for example 2027 read as 2072). Recheck against the pack.');
      }
      if (row.expiry && row.manufactureDate &&
          new Date(row.expiry) < new Date(row.manufactureDate))
        errors.push('Expiry is before the manufacture date — one of them was misread. Correct both against the pack.');
      if (row.expiryInherited)
        warnings.push('Expiry taken from existing batch ' + (row.batch || '') + ' in your stock. The photo did not show expiry.');
      var mrp = aiNum(row.mrp) != null ? aiNum(row.mrp) : row.existingMrp;
      if (mode !== 'expiry' && !row.matchedMedicineId && (mrp == null || mrp <= 0))
        errors.push('MRP is required for a new medicine.');
      var ptr = aiNum(row.ptr);
      if (ptr != null && mrp != null && mrp > 0 && ptr > mrp)
        errors.push('Purchase rate (PTR) cannot be more than MRP.');
      var dpco = row.existingDpcoPrice;
      if (ptr != null && dpco != null && ptr > dpco)
        warnings.push('Purchase rate is above the DPCO ceiling price entered for this medicine.');
      if (mode !== 'expiry' && !row.schedule && !row.matchedMedicineId)
        warnings.push('Schedule was not printed/read. It will be saved as OTC unless you change it — confirm before applying.');
      if (row.confidence != null && row.confidence < 0.6) summary.lowConfidenceCount++;
      row.qty = qty; row.errors = errors; row.reviewWarnings = warnings;
      row.blocked = errors.length > 0;
      summary.total++;
      if (row.selected !== false) {
        summary.selected++;
        if (row.blocked) summary.blockedCount++;
        else if (row.matchedMedicineId) summary.updateCount++;
        else summary.newCount++;
        if (row.duplicateBatch) summary.duplicateCount++;
        if (row.nearExpiryDays != null) summary.nearExpiryCount++;
        if (row.expiryInherited) summary.inheritedCount++;
        if (row.needsBatchPick && !row.existingBatchId) summary.needsPickCount++;
      }
      return row;
    });
    return { rows: reviewed, summary: summary, applyMode: mode,
             canApply: summary.selected > summary.blockedCount && summary.selected > 0 };
  }
  /* Turn reviewed rows into stock operations with signed qty deltas.
   * 'add': delta = qty. 'set': delta = qty - existing batch qty
   * (this batch only; other batches are untouched). */
  function planAiStockApply(rows, applyMode, today) {
    var review = reviewAiStockRows(rows, applyMode, today);
    var ops = review.rows.filter(function (r) {
      return r.selected !== false && !r.blocked;
    }).map(function (r) {
      var delta = review.applyMode === 'expiry' ? 0
        : (review.applyMode === 'set'
          ? num(r.qty) - num(r.existingBatchQty) : num(r.qty));
      return {
        brand: aiStr(r.brand), generic: aiStr(r.generic), strength: aiStr(r.strength, 60),
        manufacturer: aiStr(r.manufacturer), pack: aiStr(r.pack, 80),
        batch: aiStr(r.batch, 80), expiry: r.expiry, qty: num(r.qty),
        mrp: aiNum(r.mrp), ptr: aiNum(r.ptr),
        schedule: r.schedule || null, barcode: aiStr(r.barcode, 40),
        subcategory: normalizeSubcategory(r.subcategory || r.category) || null,
        matchedMedicineId: r.matchedMedicineId || null,
        existingBatchId: r.existingBatchId || null,
        existingBatchQty: num(r.existingBatchQty),
        delta: delta, duplicateBatch: !!r.duplicateBatch,
        expiryOnly: review.applyMode === 'expiry',
        previousExpiry: r.existingBatchExpiry || null,
        expiryInherited: !!r.expiryInherited
      };
    });
    return { ops: ops, summary: review.summary, applyMode: review.applyMode,
             skippedBlocked: review.summary.blockedCount };
  }
  /* Undo: reverse recorded deltas against current batch quantities.
   * Never goes below zero; any shortfall (stock already sold) is
   * reported instead of silently corrupting stock. */
  function undoAiStockPlan(undoPayload, batches) {
    var entries = (undoPayload && undoPayload.entries) || [];
    var byId = {};
    (batches || []).forEach(function (b) { byId[b.id] = b; });
    var updates = [], warnings = [];
    entries.forEach(function (e) {
      var b = byId[e.batchId];
      if (!b) { warnings.push('Batch ' + (e.batch || e.batchId) + ' no longer exists; skipped.'); return; }
      var target = num(b.qty) - num(e.delta);
      if (target < 0) {
        warnings.push('Batch ' + (e.batch || b.batchNo) + ': only ' + num(b.qty) +
          ' left, undo of ' + num(e.delta) + ' would go below zero. Set to 0.');
        target = 0;
      }
      updates.push({ batchId: e.batchId, medicineId: e.medicineId || b.medicineId,
                     batch: e.batch || b.batchNo, fromQty: num(b.qty),
                     toQty: e.expiryOnly ? num(b.qty) : target, delta: num(e.delta),
                     expiryOnly: !!e.expiryOnly,
                     restoreExpiry: e.expiryOnly ? (e.previousExpiry || null) : null });
    });
    return { updates: updates, warnings: warnings };
  }
  function aiStockQuotaDecision(usedToday, limit) {
    var lim = Math.floor(num(limit)) || AI_STOCK_DAILY_LIMIT;
    var used = Math.max(0, Math.floor(num(usedToday)));
    return { allowed: used < lim, used: used, limit: lim,
             remaining: Math.max(0, lim - used) };
  }
  /* Pricing (Vinay 2026-12-30): all pharmacy services including AI
   * Stock Update are in the Rs 499 Business plan, no extra charge.
   * Same normalization as dashboard _sbpPlanInfo: enterprise counts as
   * business, expired paid plan falls back to free. */
  function aiStockPlanGate(shop, now) {
    var plan = str(shop && shop.plan).toLowerCase() || 'free';
    if (plan === 'enterprise') plan = 'business';
    var exp = shop && shop.plan_expires_at;
    var expired = !!(exp && plan !== 'free' &&
      new Date(exp) < (now ? new Date(now) : new Date()));
    if (expired) plan = 'free';
    return {
      allowed: plan === 'business', plan: plan, expired: expired,
      message: plan === 'business'
        ? 'Included in your Rs 499 Business plan. No extra charge.'
        : 'AI Stock Update is included in the Rs 499 Business plan, with no extra charge. Upgrade to Business to scan purchase bills, medicine boxes and shelf photos. CSV and manual import remain available on your current plan.'
    };
  }
  /* Labelled demo extraction — no AI call, no real stock. */
  function demoAiStockExtraction() {
    return sanitizeAiStockExtraction({
      document: { supplier: 'Demo Supplier (sample)', invoiceNo: 'DEMO-001',
                  invoiceDate: null, total: null },
      items: [
        { brand: 'Paracetamol 650', generic: 'Paracetamol', strength: '650 mg',
          manufacturer: 'Cipla', pack: '15 tablets', batch: 'PCM-DEMO-NEW',
          expiry: null, qty: 20, mrp: 32, ptr: 22, schedule: null,
          barcode: null, confidence: 0.92,
          warnings: ['Demo sample only — expiry intentionally blank so you can see review blocking.'] },
        { brand: 'Cetirizine 10', generic: 'Cetirizine', strength: '10 mg',
          manufacturer: 'Dr Reddy', pack: '10 tablets', batch: 'CET-DEMO',
          expiry: '2027-06', qty: 10, mrp: 42, ptr: 28, schedule: null,
          barcode: null, confidence: 0.55, warnings: [] }
      ]
    });
  }

  return {
    SCHEDULES: SCHEDULES, RX_SCHEDULES: RX_SCHEDULES, SUBTYPES: SUBTYPES,
    SUBCATEGORIES: SUBCATEGORIES, normalizeSubcategory: normalizeSubcategory,
    posSubcategory: posSubcategory,
    billTotals: billTotals, availableBatches: availableBatches, formatBillHtml: formatBillHtml,
    esc: esc, num: num, str: str, isHospital: isHospital,
    requiredLicenceForms: requiredLicenceForms, validateGSTIN: validateGSTIN,
    complianceChecklist: complianceChecklist, validateProfile: validateProfile,
    isExpired: isExpired, daysToExpiry: daysToExpiry, fefoAllocate: fefoAllocate,
    sellableQty: sellableQty, posLineGuard: posLineGuard,
    publicSnapshot: publicSnapshot, weeklyStatus: weeklyStatus,
    defaultCategory: defaultCategory, filterStock: filterStock, openStatus: openStatus,
    parseOpeningHours: parseOpeningHours, stockUpdatedLabel: stockUpdatedLabel, SHOP_TZ: SHOP_TZ,
    parseCSV: parseCSV, importStockCSV: importStockCSV, normalizeSchedule: normalizeSchedule, normalizeExpiry: normalizeExpiry,
    stockAlerts: stockAlerts, stockValue: stockValue, retentionDueDate: retentionDueDate,
    licenceAlerts: licenceAlerts, publishGuard: publishGuard, retentionUntil: retentionUntil,
    complianceAlerts: complianceAlerts,
    primaryPharmacist: primaryPharmacist, publicPharmacists: publicPharmacists,
    repeatGuard: repeatGuard, countPriorDispenses: countPriorDispenses,
    reminders: reminders, whatsappReminderUrl: whatsappReminderUrl,
    autoPublishDecision: autoPublishDecision,
    validateInspection: validateInspection, inspectionRows: inspectionRows,
    RX_IMAGE_BUCKET: RX_IMAGE_BUCKET, RX_IMAGE_MAX_BYTES: RX_IMAGE_MAX_BYTES,
    validatePrescriptionImage: validatePrescriptionImage,
    prescriptionImagePath: prescriptionImagePath, isTestShopSlug: isTestShopSlug,
    AI_STOCK_MODES: AI_STOCK_MODES, AI_STOCK_MAX_ITEMS: AI_STOCK_MAX_ITEMS,
    AI_STOCK_DAILY_LIMIT: AI_STOCK_DAILY_LIMIT,
    sanitizeAiStockExtraction: sanitizeAiStockExtraction,
    sanitizeAiStockItem: sanitizeAiStockItem,
    matchAiStockItems: matchAiStockItems,
    reviewAiStockRows: reviewAiStockRows,
    planAiStockApply: planAiStockApply,
    undoAiStockPlan: undoAiStockPlan,
    aiStockQuotaDecision: aiStockQuotaDecision,
    demoAiStockExtraction: demoAiStockExtraction,
    aiStockPlanGate: aiStockPlanGate
  };
});
