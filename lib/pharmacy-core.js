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
  function complianceChecklist(p) {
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
    var pharm = pharmacists[0] || {};
    add('pharmacist_name', 'Registered pharmacist name', !!str(pharm.name));
    add('pharmacist_reg', 'Pharmacist registration number', !!str(pharm.registrationNumber));
    add('pharmacist_qual', 'Pharmacist qualification', !!str(pharm.qualification));
    add('pharmacist_photo', 'Pharmacist photograph', !!str(pharm.photoUrl));
    add('pharmacist_consent', 'Pharmacist consent for public display', pharm.consent === true);
    add('owner', 'Owner name', !!str(p.ownerName));
    add('phone', 'Store phone number', /^[6-9][0-9]{9}$/.test(str(p.phone).replace(/\D/g, '').slice(-10)));
    add('timings', 'Opening hours', !!str(p.openingHours));
    if (str(p.gstin)) add('gstin', 'GSTIN format', validateGSTIN(p.gstin));
    add('public_page', 'Public compliance page published', p.publicPublished === true);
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
    var ph = (p.pharmacists || [])[0] || {};
    if (!str(ph.name)) errors.push('Registered pharmacist name is required.');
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
    if (RX_SCHEDULES.indexOf(schedule) >= 0) {
      var rx = prescription || {};
      if (!str(rx.prescriberName)) errors.push('Schedule ' + schedule + ': prescriber name is required.');
      if (!str(rx.patientName)) errors.push('Schedule ' + schedule + ': patient name is required.');
      if (!str(rx.pharmacistName)) errors.push('Schedule ' + schedule + ': dispensing pharmacist is required.');
      if (schedule === 'X' && rx.duplicateRetained !== true) warnings.push('Schedule X: retain duplicate prescription copy for 2 years.');
      warnings.push('Do not substitute the prescribed Schedule ' + schedule + ' medicine.');
    }
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }
  /* Public stock snapshot: retail hides PTR/purchase price; hospital shows PTR/PTC.
   * Never includes patient or prescription data. */
  function publicSnapshot(profile, medicines, batches, now) {
    var hospital = isHospital(profile);
    var byMed = {};
    (batches || []).forEach(function (b) { (byMed[b.medicineId] = byMed[b.medicineId] || []).push(b); });
    var rows = (medicines || []).map(function (m) {
      var qty = sellableQty(byMed[m.id] || [], now);
      var schedule = str(m.schedule).toUpperCase() || 'OTC';
      var row = {
        brand: str(m.brand), generic: str(m.generic), strength: str(m.strength),
        manufacturer: str(m.manufacturer), pack: str(m.pack),
        schedule: schedule, category: str(m.category) || defaultCategory(schedule),
        mrp: num(m.mrp), inStock: qty > 0
      };
      if (hospital) { row.ptr = num(m.ptr); row.ptc = num(m.ptc) || num(m.mrp); }
      return row;
    }).sort(function (a, b) { return a.brand.localeCompare(b.brand); });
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
      if (SCHEDULES.indexOf(chip.toUpperCase()) >= 0) return str(r.schedule).toUpperCase() === chip.toUpperCase();
      return str(r.category) === chip;
    });
  }
  /* Parse "8:00 AM - 10:00 PM" style hours -> open now or not. Returns
   * {known, open, label}; unknown format stays honest (known:false). */
  function openStatus(openingHours, now) {
    var m = str(openingHours).match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[-–—to]+\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (!m) return { known: false, open: false, label: str(openingHours) };
    function mins(h, mi, ap) {
      h = parseInt(h, 10) % 12;
      if (ap && ap.toUpperCase() === 'PM') h += 12;
      return h * 60 + parseInt(mi || '0', 10);
    }
    var from = mins(m[1], m[2], m[3] || m[6]), to = mins(m[4], m[5], m[6]);
    if (to <= from) to += 1440; // overnight, e.g. 8 AM - 2 AM
    var t = now ? new Date(now) : new Date();
    var cur = t.getHours() * 60 + t.getMinutes();
    var open = (cur >= from && cur < to) || (cur + 1440 >= from && cur + 1440 < to);
    return { known: true, open: open, label: open ? 'Open Now' : 'Closed Now' };
  }
  function weeklyStatus(snapshot, now) {
    if (!snapshot || !snapshot.publishedAt) return { published: false, stale: true, ageDays: null, label: 'Not published yet' };
    var age = Math.floor(((now ? new Date(now) : new Date()) - new Date(snapshot.publishedAt)) / 86400000);
    return { published: true, stale: age >= 7, ageDays: age,
             label: age >= 7 ? 'Stock update overdue (' + age + ' days old)' : 'Stock updated ' + age + ' day(s) ago' };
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
    schedule: ['schedule', 'drug schedule', 'category']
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
  function importStockCSV(text) {
    var rows = parseCSV(text);
    if (rows.length < 2) return { items: [], errors: ['CSV has no data rows.'] };
    var header = rows[0].map(function (h) { return str(h).toLowerCase(); });
    var colFor = {};
    Object.keys(COLUMN_ALIASES).forEach(function (field) {
      for (var i = 0; i < header.length; i++) {
        if (COLUMN_ALIASES[field].indexOf(header[i]) >= 0) { colFor[field] = i; break; }
      }
    });
    var errors = [];
    if (colFor.brand == null) errors.push('Could not find medicine name column (Item Name / Product / Medicine).');
    var items = [];
    for (var r = 1; r < rows.length; r++) {
      var get = function (f) { return colFor[f] != null ? str(rows[r][colFor[f]]) : ''; };
      var brand = get('brand');
      if (!brand) { errors.push('Row ' + (r + 1) + ': medicine name missing, skipped.'); continue; }
      var schedule = get('schedule').toUpperCase().replace('SCHEDULE ', '');
      if (SCHEDULES.indexOf(schedule) < 0) schedule = 'OTC';
      items.push({
        brand: brand, generic: get('generic'), manufacturer: get('manufacturer'), pack: get('pack'),
        batchNo: get('batchNo'), expiry: normalizeExpiry(get('expiry')), qty: num(get('qty')),
        mrp: num(get('mrp')), ptr: num(get('ptr')), ptc: num(get('ptc')), schedule: schedule
      });
    }
    return { items: items, errors: errors, columns: colFor };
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
    return { low: low, expiring: expiring, expired: expired };
  }
  function stockValue(medicines, batches, today) {
    var med = {};
    (medicines || []).forEach(function (m) { med[m.id] = m; });
    return (batches || []).reduce(function (s, b) {
      if (isExpired(b, today) || !med[b.medicineId]) return s;
      return s + num(b.qty) * (num(b.cost) || num(med[b.medicineId].ptr));
    }, 0);
  }
  return {
    SCHEDULES: SCHEDULES, RX_SCHEDULES: RX_SCHEDULES, SUBTYPES: SUBTYPES,
    esc: esc, num: num, str: str, isHospital: isHospital,
    requiredLicenceForms: requiredLicenceForms, validateGSTIN: validateGSTIN,
    complianceChecklist: complianceChecklist, validateProfile: validateProfile,
    isExpired: isExpired, daysToExpiry: daysToExpiry, fefoAllocate: fefoAllocate,
    sellableQty: sellableQty, posLineGuard: posLineGuard,
    publicSnapshot: publicSnapshot, weeklyStatus: weeklyStatus,
    defaultCategory: defaultCategory, filterStock: filterStock, openStatus: openStatus,
    parseCSV: parseCSV, importStockCSV: importStockCSV, normalizeExpiry: normalizeExpiry,
    stockAlerts: stockAlerts, stockValue: stockValue
  };
});
