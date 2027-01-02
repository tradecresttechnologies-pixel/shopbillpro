/* ShopBillPro reports / supplier / purchase shared logic (Batch 3, 2027-01-02).
 * Pure functions, no DOM, no network — used by reports.html, supplier.html,
 * purchase.html, stock.html and tests/overall-reports.test.js.
 *
 * Money rules:
 * - All money rounded to paise (2dp) at each step.
 * - CGST = round2(gst/2), SGST = gst - CGST (paise-exact, never gst/2 twice).
 * - Bill grand_total already reflects discounts; discount is reported as
 *   information only and is NEVER subtracted again in P&L.
 * - P&L cost: bill-item cost snapshot first (cost_price_snapshot /
 *   cost_snapshot / cost_price on the item, written at sale time by
 *   migration 129 batch). No snapshot = today's product cost as an
 *   ESTIMATE, labelled, with snapshot-coverage %. No cost at all = the
 *   unit is counted missing; profit is an estimate, never silently exact.
 */
(function (global) {
  'use strict';
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function num(n) { var v = parseFloat(n); return isFinite(v) ? v : 0; }
  function str(v) { return v == null ? '' : String(v).trim(); }

  /* ── bill-item accessors (cloud + local field names) ── */
  function itName(it) { return it.item_name || it.nm || it.name || ''; }
  function itQty(it) { return num(it.qty != null ? it.qty : it.q); }
  function itCloud(it) { return it.gst_rate != null || it.item_name != null; }
  function itPrice(it) { return num(itCloud(it) ? it.rate : (it.r != null ? it.r : it.rate)); }
  function itGstRate(it) { return num(itCloud(it) ? it.gst_rate : (it.rate != null ? it.rate : it.g)); }
  function itGstAmt(it) { return num(it.gst_amount != null ? it.gst_amount : it.lineGST); }
  function itLineTotal(it) { return num(it.line_total != null ? it.line_total : (it.tot != null ? it.tot : it.lineAmt)); }
  function itProductId(it) { return it.product_id || it.productId || ''; }
  function itHsn(it) { return str(it.hsn || it.hsn_code || it.sac || it.hsn_sac || ''); }
  function billItems(b) { return (b && (b.bill_items || b.items)) || []; }
  function isVoid(b) { return str(b && b.status).toLowerCase() === 'voided'; }
  function isInter(b) {
    return str(b && (b.supply_type || b.supplyType)).toLowerCase() === 'inter';
  }
  function billGstin(b) { return str(b && (b.customer_gstin || b.custGSTIN)).toUpperCase(); }

  /* Cost snapshot written at sale time. Presence (not >0) counts: a free /
   * zero-cost item with snapshot 0 is recorded, not missing. */
  function itCostSnapshot(it) {
    var keys = ['cost_price_snapshot', 'cost_snapshot', 'cost_price'];
    for (var i = 0; i < keys.length; i++) {
      if (it[keys[i]] != null && it[keys[i]] !== '') return num(it[keys[i]]);
    }
    return null;
  }

  /* Paise-exact GST split. */
  function splitGst(gst, inter) {
    gst = round2(gst);
    if (inter) return { cgst: 0, sgst: 0, igst: gst };
    var cgst = round2(gst / 2);
    return { cgst: cgst, sgst: round2(gst - cgst), igst: 0 };
  }

  /* Line taxable value: prefer stored line_total - gst (discount already
   * reflected); else qty*price minus line discount. */
  function itTaxable(it) {
    var lt = itLineTotal(it), g = itGstAmt(it);
    if (lt > 0) return round2(Math.max(0, lt - g));
    var gross = round2(itQty(it) * itPrice(it));
    var disc = num(it.item_discount != null ? it.item_discount : it.discount);
    return round2(Math.max(0, gross - disc));
  }

  /* ── P&L ── */
  function computePL(bills, expenses, products) {
    bills = (bills || []).filter(function (b) { return !isVoid(b); });
    var productMap = {};
    (products || []).forEach(function (p) {
      if (p.id != null) productMap[String(p.id)] = p;
      var nm = str(p.name).toLowerCase();
      if (nm) productMap[nm] = p;
    });
    var grossSales = 0, gstCollected = 0, discountInfo = 0, cogs = 0;
    var totalUnits = 0, snapshotUnits = 0, estimateUnits = 0, missingUnits = 0;
    bills.forEach(function (b) {
      grossSales = round2(grossSales + num(b.grand_total != null ? b.grand_total : b.total));
      gstCollected = round2(gstCollected + num(b.gst_amount));
      discountInfo = round2(discountInfo + num(b.discount) + num(b.item_discount));
      billItems(b).forEach(function (it) {
        var qty = itQty(it);
        if (qty <= 0) return;
        totalUnits += qty;
        var snap = itCostSnapshot(it);
        if (snap != null) {
          cogs = round2(cogs + qty * snap);
          snapshotUnits += qty;
          return;
        }
        var prod = productMap[String(itProductId(it))] ||
                   productMap[itName(it).toLowerCase().trim()];
        if (prod && num(prod.cost_price) > 0) {
          cogs = round2(cogs + qty * num(prod.cost_price));
          estimateUnits += qty;
        } else {
          missingUnits += qty;
        }
      });
    });
    /* Net sales = grand total - GST. Discount is already inside the grand
     * total (bill-calc), so it is NOT subtracted again here. */
    var netSales = round2(grossSales - gstCollected);
    var grossProfit = round2(netSales - cogs);
    var totalExpenses = round2((expenses || []).reduce(function (s, e) {
      return s + num(e.amount);
    }, 0));
    var netProfit = round2(grossProfit - totalExpenses);
    var coveragePct = totalUnits > 0 ? Math.round(snapshotUnits / totalUnits * 100) : 100;
    var isEstimate = totalUnits > 0 && snapshotUnits < totalUnits;
    return {
      billCount: bills.length,
      grossSales: grossSales, gstCollected: gstCollected,
      discountInfo: discountInfo, netSales: netSales,
      cogs: cogs, grossProfit: grossProfit,
      grossMarginPct: netSales > 0 ? Math.round(grossProfit / netSales * 100) : 0,
      totalExpenses: totalExpenses, netProfit: netProfit,
      totalUnits: totalUnits, snapshotUnits: snapshotUnits,
      estimateUnits: estimateUnits, missingUnits: missingUnits,
      coveragePct: coveragePct, isEstimate: isEstimate,
      warning: isEstimate
        ? 'Cost not recorded at sale time for ' + (totalUnits - snapshotUnits) +
          ' of ' + totalUnits + ' units (snapshot coverage ' + coveragePct +
          '%). Profit is an estimate' +
          (missingUnits > 0 ? '; ' + missingUnits + ' units have no cost at all, so profit is overstated for those.' : '.')
        : ''
    };
  }

  function plCsvRows(pl, expenses, periodLabel, expensesSource) {
    var rows = [
      ['Profit & Loss Statement — ' + (periodLabel || '')],
      ['CA summary — verify with your CA before filing'],
      ['']
    ];
    if (pl.isEstimate) rows.push(['WARNING', pl.warning], ['']);
    rows.push(
      ['REVENUE'],
      ['Gross Sales (incl. GST, after discount)', pl.grossSales.toFixed(2)],
      ['Less: GST collected (pass-through)', pl.gstCollected.toFixed(2)],
      ['Net Sales', pl.netSales.toFixed(2)],
      ['Discounts given (already reflected in Gross Sales — not subtracted again)', pl.discountInfo.toFixed(2)],
      [''],
      ['COST OF GOODS SOLD'],
      ['Total COGS', pl.cogs.toFixed(2)],
      ['Cost snapshot coverage %', String(pl.coveragePct)],
      ['Units with cost snapshot', String(pl.snapshotUnits)],
      ['Units costed from today\'s product cost (estimate)', String(pl.estimateUnits)],
      ['Units with no cost recorded', String(pl.missingUnits)],
      [''],
      ['Gross Profit' + (pl.isEstimate ? ' (estimate)' : ''), pl.grossProfit.toFixed(2)],
      [''],
      ['OPERATING EXPENSES (' + (expensesSource || 'local') + ')']
    );
    (expenses || []).forEach(function (e) {
      rows.push([e.title || e.category || 'Expense', num(e.amount).toFixed(2)]);
    });
    rows.push(
      ['Total Expenses', pl.totalExpenses.toFixed(2)], [''],
      ['NET PROFIT' + (pl.isEstimate ? ' (estimate — cost not fully recorded)' : ''), pl.netProfit.toFixed(2)]
    );
    return rows;
  }

  /* ── GSTR: per-line rate grouping, paise split, HSN, B2B/B2C ── */
  function gstSummary(bills) {
    bills = (bills || []).filter(function (b) { return !isVoid(b); });
    var byRate = {}, byHsn = {}, blendedBills = 0;
    var totals = { taxable: 0, cgst: 0, sgst: 0, igst: 0, exemptTaxable: 0, total: 0 };
    var b2b = { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
    var b2c = { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
    function add(bucket, taxable, split) {
      bucket.taxable = round2(bucket.taxable + taxable);
      bucket.cgst = round2(bucket.cgst + split.cgst);
      bucket.sgst = round2(bucket.sgst + split.sgst);
      bucket.igst = round2(bucket.igst + split.igst);
    }
    bills.forEach(function (b) {
      var inter = isInter(b);
      var bucket = billGstin(b) ? b2b : b2c;
      bucket.count++;
      bucket.total = round2(bucket.total + num(b.grand_total != null ? b.grand_total : b.total));
      totals.total = round2(totals.total + num(b.grand_total != null ? b.grand_total : b.total));
      var items = billItems(b);
      if (!items.length) {
        /* No line detail: bill-level fallback, flagged blended — a mixed-rate
         * bill cannot be split correctly from the bill total alone. */
        blendedBills++;
        var gst = num(b.gst_amount);
        var taxable = round2(num(b.grand_total != null ? b.grand_total : b.total) - gst - num(b.round_off));
        var rate = taxable > 0 ? Math.round(gst / taxable * 100) : 0;
        var split = splitGst(gst, inter);
        var key = rate + '|' + (inter ? 'inter' : 'intra');
        if (!byRate[key]) byRate[key] = { rate: rate, inter: inter, taxable: 0, cgst: 0, sgst: 0, igst: 0, lines: 0, blended: true };
        add(byRate[key], taxable, split); byRate[key].lines++;
        if (!byHsn['Not recorded']) byHsn['Not recorded'] = { hsn: 'Not recorded', taxable: 0, cgst: 0, sgst: 0, igst: 0, lines: 0 };
        add(byHsn['Not recorded'], taxable, split); byHsn['Not recorded'].lines++;
        add(totals, taxable, split); add(bucket, taxable, split);
        if (rate === 0) totals.exemptTaxable = round2(totals.exemptTaxable + taxable);
        return;
      }
      items.forEach(function (it) {
        var rate = itGstRate(it);
        var taxable = itTaxable(it);
        var gst = itGstAmt(it);
        /* Stored line GST may be missing on local rows; derive from rate. */
        if (!gst && rate > 0) gst = round2(taxable * rate / 100);
        var split = splitGst(gst, inter);
        var key = rate + '|' + (inter ? 'inter' : 'intra');
        if (!byRate[key]) byRate[key] = { rate: rate, inter: inter, taxable: 0, cgst: 0, sgst: 0, igst: 0, lines: 0, blended: false };
        add(byRate[key], taxable, split); byRate[key].lines++;
        var hsn = itHsn(it) || 'Not recorded';
        if (!byHsn[hsn]) byHsn[hsn] = { hsn: hsn, taxable: 0, cgst: 0, sgst: 0, igst: 0, lines: 0 };
        add(byHsn[hsn], taxable, split); byHsn[hsn].lines++;
        add(totals, taxable, split); add(bucket, taxable, split);
        if (rate === 0) totals.exemptTaxable = round2(totals.exemptTaxable + taxable);
      });
    });
    totals.tax = round2(totals.cgst + totals.sgst + totals.igst);
    return {
      billCount: bills.length, totals: totals, b2b: b2b, b2c: b2c,
      byRate: Object.keys(byRate).map(function (k) { return byRate[k]; })
        .sort(function (a, b) { return a.rate - b.rate || (a.inter === b.inter ? 0 : a.inter ? 1 : -1); }),
      byHsn: Object.keys(byHsn).map(function (k) { return byHsn[k]; })
        .sort(function (a, b) { return b.taxable - a.taxable; }),
      blendedBills: blendedBills
    };
  }

  /* ── Purchases / ITC ── */
  function purchaseLineTotals(items, inter) {
    var lines = (items || []).map(function (it) {
      var qty = num(it.qty), cost = num(it.cost_price != null ? it.cost_price : it.cost);
      var rate = num(it.gst_rate != null ? it.gst_rate : it.gstRate);
      var taxable = round2(qty * cost);
      var gst = round2(taxable * rate / 100);
      var split = splitGst(gst, !!inter);
      return {
        item_name: str(it.item_name || it.name), barcode: str(it.barcode),
        hsn: str(it.hsn), qty: qty, unit: str(it.unit) || 'Piece',
        cost_price: cost, mrp: num(it.mrp), selling_price: num(it.selling_price),
        gst_rate: rate, taxable_amount: taxable,
        cgst_amount: split.cgst, sgst_amount: split.sgst, igst_amount: split.igst,
        line_total: round2(taxable + gst)
      };
    });
    var t = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
    lines.forEach(function (l) {
      t.taxable = round2(t.taxable + l.taxable_amount);
      t.cgst = round2(t.cgst + l.cgst_amount);
      t.sgst = round2(t.sgst + l.sgst_amount);
      t.igst = round2(t.igst + l.igst_amount);
      t.total = round2(t.total + l.line_total);
    });
    return { lines: lines, totals: t };
  }

  function itcSummary(purchases) {
    var out = { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, total: 0 };
    (purchases || []).forEach(function (p) {
      var st = str(p.status).toLowerCase();
      if (st === 'cancelled' || st === 'voided' || st === 'void') return;
      out.count++;
      out.taxable = round2(out.taxable + num(p.taxable_amount));
      out.cgst = round2(out.cgst + num(p.cgst_amount));
      out.sgst = round2(out.sgst + num(p.sgst_amount));
      out.igst = round2(out.igst + num(p.igst_amount));
      out.total = round2(out.total + num(p.total_amount));
    });
    out.totalTax = round2(out.cgst + out.sgst + out.igst);
    return out;
  }

  /* ── Suppliers ── */
  function supplierKey(name, phone) {
    return str(name).toLowerCase().replace(/\s+/g, ' ') + '|' +
           str(phone).replace(/\D/g, '').slice(-10);
  }
  function dedupeSuppliers(list) {
    var seen = {}, out = [], dropped = 0;
    (list || []).forEach(function (s) {
      var k = supplierKey(s.name, s.phone || s.wa || s.ph || s.whatsapp);
      if (seen[k]) { dropped++; return; }
      seen[k] = true; out.push(s);
    });
    return { list: out, dropped: dropped };
  }
  /* Local-only rows that are not on the server yet (by name+phone). */
  function localOnlySuppliers(local, server) {
    var keys = {};
    (server || []).forEach(function (s) {
      keys[supplierKey(s.name, s.phone || s.wa || s.ph || s.whatsapp)] = true;
    });
    return dedupeSuppliers((local || []).filter(function (s) {
      return !keys[supplierKey(s.name, s.phone || s.wa || s.ph || s.whatsapp)];
    })).list;
  }

  /* ── Sector reports (pure aggregation over whatever rows exist) ── */
  function restaurantReport(bills) {
    bills = (bills || []).filter(function (b) { return !isVoid(b); });
    var byTable = {}, byDay = {}, total = 0;
    bills.forEach(function (b) {
      var amt = num(b.grand_total != null ? b.grand_total : b.total);
      total = round2(total + amt);
      var table = str(b.table_no || b.table_number || b.table_name || b.table) || 'Counter / takeaway';
      if (!byTable[table]) byTable[table] = { table: table, bills: 0, total: 0 };
      byTable[table].bills++; byTable[table].total = round2(byTable[table].total + amt);
      var day = str(b.invoice_date || b.created_at).slice(0, 10) || 'Unknown date';
      if (!byDay[day]) byDay[day] = { day: day, bills: 0, total: 0 };
      byDay[day].bills++; byDay[day].total = round2(byDay[day].total + amt);
    });
    return {
      billCount: bills.length, total: total,
      avgBill: bills.length ? round2(total / bills.length) : 0,
      byTable: Object.keys(byTable).map(function (k) { return byTable[k]; })
        .sort(function (a, b) { return b.total - a.total; }),
      byDay: Object.keys(byDay).map(function (k) { return byDay[k]; })
        .sort(function (a, b) { return a.day < b.day ? -1 : 1; })
    };
  }

  function hotelReport(bookings, roomCount, days) {
    var rows = (bookings || []).filter(function (b) {
      return str(b.status).toLowerCase() !== 'cancelled';
    });
    var roomRevenue = 0, nights = 0;
    rows.forEach(function (b) {
      roomRevenue = round2(roomRevenue + num(
        b.total_amount != null ? b.total_amount :
        (b.grand_total != null ? b.grand_total : b.amount)));
      var n = num(b.nights);
      if (!n && b.check_in && b.check_out) {
        n = Math.max(0, Math.round(
          (new Date(str(b.check_out).slice(0, 10)) - new Date(str(b.check_in).slice(0, 10))) / 86400000));
      }
      nights += n;
    });
    var capacity = num(roomCount) * num(days);
    return {
      bookings: rows.length, roomRevenue: roomRevenue, roomNights: nights,
      occupancyPct: capacity > 0 ? Math.round(nights / capacity * 100) : null,
      adr: nights > 0 ? round2(roomRevenue / nights) : 0
    };
  }

  function serviceReport(appointments, bills) {
    var byService = {}, total = 0, count = 0;
    (appointments || []).forEach(function (a) {
      var st = str(a.status).toLowerCase();
      if (st === 'cancelled' || st === 'no_show' || st === 'no-show') return;
      var name = str(a.service_name || a.service || a.title) || 'Service';
      var amt = num(a.amount != null ? a.amount : a.price);
      if (!byService[name]) byService[name] = { service: name, count: 0, total: 0 };
      byService[name].count++; byService[name].total = round2(byService[name].total + amt);
      total = round2(total + amt); count++;
    });
    /* Fall back to bill lines when there are no appointment rows. */
    if (!count) {
      (bills || []).filter(function (b) { return !isVoid(b); }).forEach(function (b) {
        billItems(b).forEach(function (it) {
          var name = itName(it) || 'Service';
          var amt = itLineTotal(it) || round2(itQty(it) * itPrice(it));
          if (!byService[name]) byService[name] = { service: name, count: 0, total: 0 };
          byService[name].count += itQty(it) || 1;
          byService[name].total = round2(byService[name].total + amt);
          total = round2(total + amt); count++;
        });
      });
    }
    return {
      count: count, total: total,
      byService: Object.keys(byService).map(function (k) { return byService[k]; })
        .sort(function (a, b) { return b.total - a.total; })
    };
  }

  function retailReport(products, bills) {
    var soldNames = {}, soldIds = {}, byCategory = {};
    (bills || []).filter(function (b) { return !isVoid(b); }).forEach(function (b) {
      billItems(b).forEach(function (it) {
        soldNames[itName(it).toLowerCase().trim()] = true;
        if (itProductId(it)) soldIds[String(itProductId(it))] = true;
      });
    });
    var deadStock = [];
    (products || []).forEach(function (p) {
      var cat = str(p.category) || 'General';
      if (!byCategory[cat]) byCategory[cat] = { category: cat, products: 0, stockValue: 0 };
      byCategory[cat].products++;
      byCategory[cat].stockValue = round2(byCategory[cat].stockValue +
        num(p.price) * num(p.stock_qty));
      var sold = soldIds[String(p.id)] || soldNames[str(p.name).toLowerCase()];
      if (num(p.stock_qty) > 0 && !sold) {
        deadStock.push({
          name: str(p.name), category: cat, stock_qty: num(p.stock_qty),
          stockValue: round2(num(p.price) * num(p.stock_qty))
        });
      }
    });
    deadStock.sort(function (a, b) { return b.stockValue - a.stockValue; });
    return {
      byCategory: Object.keys(byCategory).map(function (k) { return byCategory[k]; })
        .sort(function (a, b) { return b.stockValue - a.stockValue; }),
      deadStock: deadStock,
      deadStockValue: round2(deadStock.reduce(function (s, d) { return s + d.stockValue; }, 0))
    };
  }

  /* ── Barcode labels (Code 39, real bar pattern) ── */
  /* Code 39: each character = 9 elements (5 bars, 4 spaces), 3 wide.
   * Pattern strings below: 1 = wide element, 0 = narrow, alternating
   * bar/space starting and ending with a bar. */
  var CODE39 = {
    '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000',
    '4': '000110001', '5': '100110000', '6': '001110000', '7': '000100101',
    '8': '100100100', '9': '001100100', 'A': '100001001', 'B': '001001001',
    'C': '101001000', 'D': '000011001', 'E': '100011000', 'F': '001011000',
    'G': '000001101', 'H': '100001100', 'I': '001001100', 'J': '000011100',
    'K': '100000011', 'L': '001000011', 'M': '101000010', 'N': '000010011',
    'O': '100010010', 'P': '001010010', 'Q': '000000111', 'R': '100000110',
    'S': '001000110', 'T': '000010110', 'U': '110000001', 'V': '011000001',
    'W': '111000000', 'X': '010010001', 'Y': '110010000', 'Z': '011010000',
    '-': '010000101', '.': '110000100', ' ': '011000100', '*': '010010100',
    '$': '010101000', '/': '010100010', '+': '010001010', '%': '000101010'
  };
  function code39Text(value) {
    var t = str(value).toUpperCase().split('').map(function (c) {
      return CODE39[c] && c !== '*' ? c : '-';
    }).join('');
    return t || '-';
  }
  /* Returns [{bar:boolean, units:number}] including start/stop '*'. */
  function encodeCode39(value) {
    var text = '*' + code39Text(value) + '*';
    var out = [];
    text.split('').forEach(function (c, ci) {
      if (ci > 0) out.push({ bar: false, units: 1 }); /* inter-char gap */
      CODE39[c].split('').forEach(function (bit, i) {
        out.push({ bar: i % 2 === 0, units: bit === '1' ? 3 : 1 });
      });
    });
    return out;
  }
  var LABEL_SIZES = {
    '38x25': { w: 38, h: 25, label: '38 × 25 mm' },
    '50x25': { w: 50, h: 25, label: '50 × 25 mm' }
  };
  function labelData(products, sizeKey) {
    var size = LABEL_SIZES[sizeKey] || LABEL_SIZES['38x25'];
    return (products || []).map(function (p) {
      var code = str(p.barcode || p.code || p.id);
      var mrp = num(p.mrp != null ? p.mrp : (p._medicine && p._medicine.mrp));
      return {
        name: str(p.name) || 'Product',
        price: num(p.price != null ? p.price : p.selling_price),
        mrp: mrp,
        code: code,
        barcodeText: code39Text(code),
        bars: encodeCode39(code),
        size: size
      };
    });
  }

  var api = {
    round2: round2, num: num,
    itName: itName, itQty: itQty, itPrice: itPrice, itGstRate: itGstRate,
    itGstAmt: itGstAmt, itLineTotal: itLineTotal, itHsn: itHsn,
    itCostSnapshot: itCostSnapshot, billItems: billItems,
    splitGst: splitGst, computePL: computePL, plCsvRows: plCsvRows,
    gstSummary: gstSummary, purchaseLineTotals: purchaseLineTotals,
    itcSummary: itcSummary, supplierKey: supplierKey,
    dedupeSuppliers: dedupeSuppliers, localOnlySuppliers: localOnlySuppliers,
    restaurantReport: restaurantReport, hotelReport: hotelReport,
    serviceReport: serviceReport, retailReport: retailReport,
    code39Text: code39Text, encodeCode39: encodeCode39,
    LABEL_SIZES: LABEL_SIZES, labelData: labelData
  };
  global.SbpReports = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
