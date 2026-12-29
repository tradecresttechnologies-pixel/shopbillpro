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
        mrp: num(m.mrp), inStock: qty > 0,
        coldChain: m.coldChain === true,
        storageRequirement: str(m.storageRequirement) || 'room_temperature',
        // DPCO ceiling is shown only when the owner entered it; never invented.
        dpcoPrice: num(m.dpcoPrice) > 0 ? num(m.dpcoPrice) : null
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
      if (chip === 'cold') return r.coldChain === true;
      if (chip === 'dpco') return num(r.dpcoPrice) > 0;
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
  function autoPublishDecision(p, snapshot, now) {
    p = p || {};
    if (p.autoPublishWeekly !== true)
      return { shouldPublish: false, reason: 'auto_publish_off', errors: [] };
    var errors = publishGuard(p);
    if (errors.length)
      return { shouldPublish: false, reason: 'publish_blocked', errors: errors };
    var w = weeklyStatus(snapshot, now);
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
  return {
    SCHEDULES: SCHEDULES, RX_SCHEDULES: RX_SCHEDULES, SUBTYPES: SUBTYPES,
    billTotals: billTotals, availableBatches: availableBatches, formatBillHtml: formatBillHtml,
    esc: esc, num: num, str: str, isHospital: isHospital,
    requiredLicenceForms: requiredLicenceForms, validateGSTIN: validateGSTIN,
    complianceChecklist: complianceChecklist, validateProfile: validateProfile,
    isExpired: isExpired, daysToExpiry: daysToExpiry, fefoAllocate: fefoAllocate,
    sellableQty: sellableQty, posLineGuard: posLineGuard,
    publicSnapshot: publicSnapshot, weeklyStatus: weeklyStatus,
    defaultCategory: defaultCategory, filterStock: filterStock, openStatus: openStatus,
    parseCSV: parseCSV, importStockCSV: importStockCSV, normalizeExpiry: normalizeExpiry,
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
    prescriptionImagePath: prescriptionImagePath, isTestShopSlug: isTestShopSlug
  };
});
