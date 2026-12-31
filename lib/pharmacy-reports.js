/* ShopBillPro pharmacy reports — pure computation (2026-12-31).
 * No DOM, no network: reports.html maps Supabase rows into the plain
 * shapes below and renders. Node-testable (tests/pharmacy-reports.test.js).
 *
 * Honesty rules baked in:
 *  - Voided bills / void register rows never count.
 *  - HSN, supplier licence/GSTIN, pharmacist names are shown only when
 *    entered; blanks stay blank ("Not entered" in UI), never invented.
 *  - GST output is a GSTR-ready summary, not a filed return.
 *  - Profit excludes schemes, free goods, expenses and expiry loss.
 * Expiry uses month-end semantics (batch expiring 2027-03 is sellable
 * through March), matching lib/pharmacy-core.js isExpired/daysToExpiry.
 */
(function (global) {
  'use strict';

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function round2(n) { return Math.round(num(n) * 100) / 100; }
  function dateStr(v) { return str(v).slice(0, 10); }

  /* ---------- date ranges ---------- */
  function addDays(iso, days) {
    var d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
  }
  /* period: today | 7d | week | 30d | month | quarter | year | all | custom.
     Returns {from,to} inclusive ISO dates; '' means open-ended. */
  function rangeForPeriod(period, today, customFrom, customTo) {
    today = dateStr(today) || new Date().toISOString().slice(0, 10);
    switch (period) {
      case 'today': return { from: today, to: today };
      case '7d': case 'week': return { from: addDays(today, -6), to: today };
      case '30d': return { from: addDays(today, -29), to: today };
      case 'month': return { from: today.slice(0, 8) + '01', to: today };
      case 'quarter': return { from: addDays(today, -89), to: today };
      case 'year': return { from: today.slice(0, 5) + '01-01', to: today };
      case 'custom':
        return { from: dateStr(customFrom), to: dateStr(customTo) };
      default: return { from: '', to: '' }; /* all */
    }
  }
  function inRange(date, range) {
    var d = dateStr(date);
    if (!d) return false;
    if (range && range.from && d < range.from) return false;
    if (range && range.to && d > range.to) return false;
    return true;
  }
  function filterRange(rows, range, dateKey) {
    return (rows || []).filter(function (r) {
      return inRange(r[dateKey || 'date'], range);
    });
  }
  function isVoidBill(b) { return str(b && b.status).toLowerCase() === 'voided'; }
  function liveBills(bills, range) {
    return filterRange(bills, range).filter(function (b) { return !isVoidBill(b); });
  }

  /* ---------- role gate ----------
     Owner/manager/pharmacist may see pharmacy reports (profit, purchase
     and GST figures included). Cashier and viewer may not. Missing role
     is the owner-class session (app-wide convention: owner login sets
     sbp_role 'Admin', staff login sets the shop_users role). UI gate
     only — server RLS stays shop-level (see pharmacy-wire.js note). */
  function canViewPharmacyReports(role) {
    var r = str(role).toLowerCase();
    if (!r) return true;
    return ['owner', 'admin', 'superadmin', 'manager', 'pharmacist']
      .indexOf(r) >= 0;
  }
  function isPharmacyShopType(shopType) {
    var t = str(shopType).toLowerCase();
    return t === 'pharmacy' || t.indexOf('pharmacy') === 0 ||
      t === 'hospital_pharmacy' || t === 'medical_store';
  }

  /* ---------- pharmacist display fallback ----------
     Old register rows may have a blank pharmacist_name (billing POS did
     not pass the name before 2026-12-31). Display falls back to the
     primary pharmacist; history in the DB is NOT rewritten. */
  function primaryPharmacist(pharmacists) {
    var list = (pharmacists || []).filter(function (p) {
      return p && str(p.name || p.full_name);
    });
    return list.filter(function (p) {
      return p.isPrimary === true || p.is_primary === true ||
        p.is_pharmacist_in_charge === true;
    })[0] || list[0] || null;
  }
  function pharmacistDisplay(row, pharmacists) {
    var own = str(row && (row.pharmacistName || row.pharmacist_name));
    if (own) return own;
    var prim = primaryPharmacist(pharmacists);
    return prim ? str(prim.name || prim.full_name) : '';
  }

  /* ---------- 1. Daily sales / day book ---------- */
  function paymentBucket(mode) {
    var m = str(mode).toLowerCase();
    if (m === 'cash') return 'cash';
    if (m.indexOf('upi') >= 0 || m.indexOf('gpay') >= 0 ||
        m.indexOf('phonepe') >= 0 || m.indexOf('paytm') >= 0) return 'upi';
    if (m.indexOf('card') >= 0) return 'card';
    return 'other';
  }
  function dayBook(bills, range) {
    var byDate = {}, order = [];
    liveBills(bills, range).forEach(function (b) {
      var d = dateStr(b.date);
      if (!byDate[d]) {
        byDate[d] = { date: d, billCount: 0, grossSales: 0, discount: 0,
          netSales: 0, gstCollected: 0, cash: 0, upi: 0, card: 0,
          other: 0, netCollected: 0, outstandingAdded: 0 };
        order.push(d);
      }
      var r = byDate[d];
      var grand = num(b.grandTotal), discount = num(b.discount);
      var paid = num(b.paidAmount), balance = num(b.balanceDue);
      r.billCount++;
      r.grossSales += grand + discount;
      r.discount += discount;
      r.netSales += grand;
      r.gstCollected += num(b.gstAmount);
      r[paymentBucket(b.paymentMode)] += paid;
      r.netCollected += paid;
      r.outstandingAdded += balance;
    });
    var rows = order.sort().map(function (d) {
      var r = byDate[d];
      Object.keys(r).forEach(function (k) {
        if (k !== 'date' && k !== 'billCount') r[k] = round2(r[k]);
      });
      return r;
    });
    var totals = { billCount: 0, grossSales: 0, discount: 0, netSales: 0,
      gstCollected: 0, cash: 0, upi: 0, card: 0, other: 0,
      netCollected: 0, outstandingAdded: 0 };
    rows.forEach(function (r) {
      Object.keys(totals).forEach(function (k) { totals[k] += num(r[k]); });
    });
    Object.keys(totals).forEach(function (k) {
      if (k !== 'billCount') totals[k] = round2(totals[k]);
    });
    return { rows: rows, totals: totals };
  }

  /* ---------- 2. GST summary (GSTR-ready, not a filed return) ---------- */
  function gstSummary(bills, range) {
    var byRate = {}, byHsn = {}, billsWithoutItems = 0;
    var b2b = { billCount: 0, taxable: 0, gst: 0, total: 0 };
    var b2c = { billCount: 0, taxable: 0, gst: 0, total: 0 };
    liveBills(bills, range).forEach(function (b) {
      var inter = str(b.supplyType).toLowerCase() === 'inter';
      var bucket = str(b.customerGstin) ? b2b : b2c;
      bucket.billCount++;
      bucket.taxable += num(b.taxableAmount);
      bucket.gst += num(b.gstAmount);
      bucket.total += num(b.grandTotal);
      var items = b.items || [];
      if (!items.length) billsWithoutItems++;
      items.forEach(function (it) {
        var rate = num(it.gstRate), qty = num(it.qty);
        var lineTotal = num(it.lineTotal);
        var taxable = it.rateExGst != null && num(it.rateExGst) > 0
          ? num(it.rateExGst) * qty
          : (rate > 0 ? lineTotal / (1 + rate / 100) : lineTotal);
        var gst = it.gstAmount != null ? num(it.gstAmount)
          : Math.max(0, lineTotal - taxable);
        var key = String(rate);
        if (!byRate[key]) byRate[key] = { rate: rate, taxable: 0,
          cgst: 0, sgst: 0, igst: 0, totalGst: 0 };
        var r = byRate[key];
        r.taxable += taxable; r.totalGst += gst;
        if (inter) r.igst += gst;
        else { r.cgst += gst / 2; r.sgst += gst - gst / 2; }
        var hsn = str(it.hsn);
        if (hsn) {
          if (!byHsn[hsn]) byHsn[hsn] = { hsn: hsn, qty: 0, taxable: 0, gst: 0 };
          byHsn[hsn].qty += qty;
          byHsn[hsn].taxable += taxable;
          byHsn[hsn].gst += gst;
        }
      });
    });
    function finishRows(map, sortKey) {
      return Object.keys(map).map(function (k) {
        var r = map[k];
        Object.keys(r).forEach(function (f) {
          if (f !== 'hsn') r[f] = round2(r[f]);
        });
        return r;
      }).sort(function (a, b) { return a[sortKey] < b[sortKey] ? -1 : 1; });
    }
    [b2b, b2c].forEach(function (x) {
      x.taxable = round2(x.taxable); x.gst = round2(x.gst);
      x.total = round2(x.total);
    });
    var rateRows = finishRows(byRate, 'rate');
    var totals = { taxable: 0, cgst: 0, sgst: 0, igst: 0, totalGst: 0 };
    rateRows.forEach(function (r) {
      Object.keys(totals).forEach(function (k) { totals[k] += num(r[k]); });
    });
    Object.keys(totals).forEach(function (k) { totals[k] = round2(totals[k]); });
    return { rateRows: rateRows, hsnRows: finishRows(byHsn, 'hsn'),
      hasHsn: Object.keys(byHsn).length > 0, b2b: b2b, b2c: b2c,
      totals: totals, billsWithoutItems: billsWithoutItems,
      note: 'GSTR-ready summary — not a filed return. Confirm with your CA.' };
  }

  /* ---------- 3. Purchase register ---------- */
  function purchaseRegister(purchases, range) {
    var rows = filterRange(purchases, range).slice()
      .sort(function (a, b) { return dateStr(a.date) < dateStr(b.date) ? -1 : 1; })
      .map(function (p) {
        var qty = num(p.qty), ptr = num(p.ptr);
        var amount = p.amount != null ? num(p.amount) : qty * ptr;
        var rate = num(p.gstRate);
        /* PTR in this app is the price paid per unit; input GST is an
           estimate treating PTR as GST-inclusive. Labelled as such. */
        var inputGstEst = rate > 0 ? amount - amount / (1 + rate / 100) : 0;
        return { date: dateStr(p.date), supplier: str(p.supplier),
          supplierLicence: str(p.supplierLicence),
          supplierGstin: str(p.supplierGstin),
          invoiceNo: str(p.invoiceNo), medicine: str(p.medicineName),
          batchNo: str(p.batchNo), expiry: dateStr(p.expiry).slice(0, 7),
          qty: qty, ptr: round2(ptr), amount: round2(amount),
          gstRate: rate, inputGstEst: round2(inputGstEst) };
      });
    var totals = { qty: 0, amount: 0, inputGstEst: 0 };
    rows.forEach(function (r) {
      totals.qty += r.qty; totals.amount += r.amount;
      totals.inputGstEst += r.inputGstEst;
    });
    totals.amount = round2(totals.amount);
    totals.inputGstEst = round2(totals.inputGstEst);
    return { rows: rows, totals: totals };
  }

  /* ---------- expiry helpers (month-end semantics) ---------- */
  function daysToExpiry(expiry, today) {
    var e = dateStr(expiry);
    if (!e) return null;
    var exp = new Date(e + 'T00:00:00');
    if (isNaN(exp)) return null;
    var end = new Date(exp.getFullYear(), exp.getMonth() + 1, 0);
    var t = new Date(dateStr(today) + 'T00:00:00');
    return Math.round((end - t) / 86400000);
  }
  function expiryFlag(days) {
    if (days == null) return 'unknown';
    if (days < 0) return 'expired';
    if (days <= 30) return 'near30';
    if (days <= 90) return 'near90';
    return 'ok';
  }
  function medicineMap(medicines) {
    var map = {};
    (medicines || []).forEach(function (m) { if (m && m.id) map[m.id] = m; });
    return map;
  }

  /* ---------- 4. Stock report (batch-wise value) ---------- */
  function stockReport(medicines, batches, today) {
    var meds = medicineMap(medicines);
    var rows = (batches || []).filter(function (b) { return num(b.qty) > 0; })
      .map(function (b) {
        var m = meds[b.medicineId] || {};
        var days = daysToExpiry(b.expiry, today);
        return { medicine: str(m.brand) || 'Unknown medicine',
          schedule: str(m.schedule) || 'OTC',
          subcategory: str(m.subcategory || m.category),
          batchNo: str(b.batchNo), expiry: dateStr(b.expiry).slice(0, 7),
          qty: num(b.qty), mrp: round2(m.mrp), ptr: round2(b.cost),
          mrpValue: round2(num(b.qty) * num(m.mrp)),
          purchaseValue: round2(num(b.qty) * num(b.cost)),
          daysToExpiry: days, flag: expiryFlag(days),
          supplier: str(b.supplier) };
      })
      .sort(function (a, b) {
        var da = a.daysToExpiry == null ? 99999 : a.daysToExpiry;
        var db = b.daysToExpiry == null ? 99999 : b.daysToExpiry;
        return da - db;
      });
    var totals = { batches: rows.length, qty: 0, mrpValue: 0,
      purchaseValue: 0, expiredValue: 0, near90Value: 0 };
    rows.forEach(function (r) {
      totals.qty += r.qty; totals.mrpValue += r.mrpValue;
      totals.purchaseValue += r.purchaseValue;
      if (r.flag === 'expired') totals.expiredValue += r.purchaseValue;
      if (r.flag === 'near30' || r.flag === 'near90')
        totals.near90Value += r.purchaseValue;
    });
    ['mrpValue', 'purchaseValue', 'expiredValue', 'near90Value']
      .forEach(function (k) { totals[k] = round2(totals[k]); });
    return { rows: rows, totals: totals };
  }

  /* ---------- 5. Expiry & supplier returns ---------- */
  function expiryReport(medicines, batches, purchases, today) {
    var stock = stockReport(medicines, batches, today);
    /* Last known supplier per medicine+batch from purchase entries. */
    var supplierByBatch = {};
    (purchases || []).forEach(function (p) {
      if (str(p.supplier)) {
        supplierByBatch[str(p.medicineName) + '|' + str(p.batchNo)] =
          str(p.supplier);
      }
    });
    function withSupplier(r) {
      return Object.assign({}, r, { supplier: r.supplier ||
        supplierByBatch[r.medicine + '|' + r.batchNo] || '' });
    }
    var expired = stock.rows.filter(function (r) { return r.flag === 'expired'; })
      .map(withSupplier);
    var near30 = stock.rows.filter(function (r) { return r.flag === 'near30'; })
      .map(withSupplier);
    var near90 = stock.rows.filter(function (r) { return r.flag === 'near90'; })
      .map(withSupplier);
    function sum(rows, k) {
      return round2(rows.reduce(function (s, r) { return s + num(r[k]); }, 0));
    }
    /* Supplier returns: only when purchase status says returned. */
    var returns = (purchases || []).filter(function (p) {
      return str(p.status).toLowerCase() === 'returned';
    }).map(function (p) {
      return { date: dateStr(p.date), supplier: str(p.supplier),
        invoiceNo: str(p.invoiceNo), medicine: str(p.medicineName),
        batchNo: str(p.batchNo), qty: num(p.qty),
        amount: round2(p.amount != null ? num(p.amount)
          : num(p.qty) * num(p.ptr)) };
    });
    return { expired: expired, near30: near30, near90: near90,
      expiredLoss: sum(expired, 'purchaseValue'),
      near30Value: sum(near30, 'purchaseValue'),
      near90Value: sum(near90, 'purchaseValue'),
      returns: returns,
      returnsNote: returns.length ? '' : 'No supplier returns recorded.' };
  }

  /* ---------- 6. Low stock / reorder ---------- */
  function lowStockReport(medicines, batches, purchases, today, defaultThreshold) {
    var fallback = num(defaultThreshold) > 0 ? num(defaultThreshold) : 10;
    var lastSupplier = {};
    (purchases || []).slice()
      .sort(function (a, b) { return dateStr(a.date) < dateStr(b.date) ? -1 : 1; })
      .forEach(function (p) {
        if (p.medicineId && str(p.supplier)) lastSupplier[p.medicineId] = str(p.supplier);
      });
    var rows = (medicines || []).map(function (m) {
      var mine = (batches || []).filter(function (b) {
        return b.medicineId === m.id;
      });
      var sellable = mine.reduce(function (s, b) {
        var days = daysToExpiry(b.expiry, today);
        return s + (days != null && days < 0 ? 0 : num(b.qty));
      }, 0);
      var threshold = num(m.reorderLevel) > 0 ? num(m.reorderLevel) : fallback;
      var batchSupplier = mine.map(function (b) { return str(b.supplier); })
        .filter(Boolean)[0] || '';
      return { medicine: str(m.brand), schedule: str(m.schedule) || 'OTC',
        subcategory: str(m.subcategory || m.category),
        sellableQty: sellable, threshold: threshold,
        suggestedReorder: Math.max(threshold * 2 - sellable, threshold),
        lastSupplier: lastSupplier[m.id] || batchSupplier };
    }).filter(function (r) { return r.sellableQty <= r.threshold; })
      .sort(function (a, b) { return a.sellableQty - b.sellableQty; });
    return { rows: rows, defaultThreshold: fallback };
  }

  /* ---------- 7. Profit by medicine ----------
     From the sales register (batch-traceable pharmacy sales). Selling
     price is GST-inclusive; sales value is shown ex-GST. Cost is the
     sold batch's purchase price, else the medicine's known PTR.
     Schemes, free goods, discounts beyond bill level, expenses and
     expiry loss are NOT included — stated in the UI. */
  function profitReport(register, medicines, batches, range) {
    var meds = medicineMap(medicines);
    var batchCost = {};
    (batches || []).forEach(function (b) {
      if (b.id) batchCost[b.id] = num(b.cost);
    });
    var byMed = {}, costUnknownRows = 0;
    filterRange(register, range).forEach(function (r) {
      if (r.isVoid) return;
      var m = meds[r.medicineId] || {};
      var name = str(r.medicineName) || str(m.brand) || 'Unknown medicine';
      var key = r.medicineId || name;
      if (!byMed[key]) byMed[key] = { medicine: name,
        schedule: str(r.schedule || m.schedule) || 'OTC',
        qtySold: 0, salesExGst: 0, purchaseCost: 0 };
      var row = byMed[key];
      var qty = num(r.qty);
      var totalIncl = r.total != null ? num(r.total)
        : qty * num(r.unitPrice);
      var rate = num(m.gstRate);
      row.qtySold += qty;
      row.salesExGst += rate > 0 ? totalIncl / (1 + rate / 100) : totalIncl;
      var unitCost = r.batchId && batchCost[r.batchId] != null
        ? batchCost[r.batchId] : num(m.ptr);
      if (!(unitCost > 0)) costUnknownRows++;
      row.purchaseCost += qty * unitCost;
    });
    var rows = Object.keys(byMed).map(function (k) {
      var r = byMed[k];
      r.salesExGst = round2(r.salesExGst);
      r.purchaseCost = round2(r.purchaseCost);
      r.grossProfit = round2(r.salesExGst - r.purchaseCost);
      r.marginPct = r.salesExGst > 0
        ? round2(r.grossProfit / r.salesExGst * 100) : 0;
      return r;
    }).sort(function (a, b) { return b.grossProfit - a.grossProfit; });
    var totals = { qtySold: 0, salesExGst: 0, purchaseCost: 0,
      grossProfit: 0, marginPct: 0 };
    rows.forEach(function (r) {
      totals.qtySold += r.qtySold; totals.salesExGst += r.salesExGst;
      totals.purchaseCost += r.purchaseCost;
      totals.grossProfit += r.grossProfit;
    });
    ['salesExGst', 'purchaseCost', 'grossProfit'].forEach(function (k) {
      totals[k] = round2(totals[k]);
    });
    totals.marginPct = totals.salesExGst > 0
      ? round2(totals.grossProfit / totals.salesExGst * 100) : 0;
    return { rows: rows, totals: totals, costUnknownRows: costUnknownRows,
      note: 'Gross profit before schemes, free goods, expenses and expiry loss.' };
  }

  /* ---------- 8. Registers (date-filtered, pharmacist fallback) ---------- */
  var REGISTER_KINDS = {
    prescription: { label: 'Prescription Register', schedules: ['H', 'H1', 'X', 'C'] },
    h1: { label: 'Schedule H1 Register', schedules: ['H1'] },
    x: { label: 'Schedule X Register', schedules: ['X'] },
    c: { label: 'Schedule C Register', schedules: ['C'] }
  };
  function registerReport(register, kind, range, pharmacists) {
    var def = REGISTER_KINDS[kind] || REGISTER_KINDS.prescription;
    var serial = 0;
    var rows = filterRange(register, range)
      .filter(function (r) {
        return !r.isVoid && def.schedules.indexOf(str(r.schedule)) >= 0;
      })
      .sort(function (a, b) { return dateStr(a.date) < dateStr(b.date) ? -1 : 1; })
      .map(function (r) {
        return { serial: ++serial, date: dateStr(r.date),
          billNo: str(r.billNo), prescriber: str(r.prescriberName),
          prescriberAddress: str(r.prescriberAddress),
          patient: str(r.patientName), patientAddress: str(r.patientAddress),
          medicine: str(r.medicineName), manufacturer: str(r.manufacturer),
          qty: num(r.qty), batchNo: str(r.batchNo),
          expiry: dateStr(r.expiry).slice(0, 7),
          pharmacist: pharmacistDisplay(r, pharmacists) };
      });
    return { kind: kind, label: def.label, rows: rows };
  }

  /* ---------- 9. Outstanding (supplier payable / customer khata) ---------- */
  function outstandingReport(suppliers, customers) {
    function rows(list) {
      return (list || []).filter(function (x) { return num(x.balance) > 0; })
        .map(function (x) {
          return { name: str(x.name), balance: round2(x.balance),
            lastDate: dateStr(x.lastDate) };
        })
        .sort(function (a, b) { return b.balance - a.balance; });
    }
    var sup = rows(suppliers), cust = rows(customers);
    function total(list) {
      return round2(list.reduce(function (s, r) { return s + r.balance; }, 0));
    }
    return { suppliers: sup, supplierTotal: total(sup),
      customers: cust, customerTotal: total(cust) };
  }

  /* ---------- CSV ---------- */
  function csvEscape(v) {
    if (v == null) return '';
    var s = String(v);
    /* Neutralise spreadsheet formula injection from entered names. */
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCsv(headers, rows) {
    return [headers].concat(rows || []).map(function (r) {
      return r.map(csvEscape).join(',');
    }).join('\r\n');
  }

  var api = {
    num: num, str: str, round2: round2,
    rangeForPeriod: rangeForPeriod, inRange: inRange,
    canViewPharmacyReports: canViewPharmacyReports,
    isPharmacyShopType: isPharmacyShopType,
    primaryPharmacist: primaryPharmacist,
    pharmacistDisplay: pharmacistDisplay,
    dayBook: dayBook, gstSummary: gstSummary,
    purchaseRegister: purchaseRegister, stockReport: stockReport,
    expiryReport: expiryReport, lowStockReport: lowStockReport,
    profitReport: profitReport, registerReport: registerReport,
    outstandingReport: outstandingReport,
    daysToExpiry: daysToExpiry, expiryFlag: expiryFlag,
    csvEscape: csvEscape, toCsv: toCsv, REGISTER_KINDS: REGISTER_KINDS
  };
  global.PharmacyReports = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
