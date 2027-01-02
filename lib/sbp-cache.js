/* ShopBillPro shared cache + bill status (SBP-02, SBP-04).
 *
 * Metric definitions (single source of truth):
 * - Outstanding = sum of balance_due over non-voided bills of the CURRENT
 *   outlet where balance_due > 0. All customers including walk-in.
 *   Dashboard, Customers and Reports must all use outstanding() over the
 *   same full bill set (no per-page fetch-limit truncation).
 * - Bill status from amounts: due <= 0 -> 'Paid'; paid > 0 and due > 0 ->
 *   'Partial'; paid == 0 and due > 0 -> 'Credit' (credit sale) or
 *   'Pending' (unpaid). 'Voided' is preserved. Display must derive status
 *   with effectiveStatus(), never trust a stored 'Paid' with due > 0.
 *
 * Cache isolation: data keys are namespaced per shop
 * (sbp_bills_<shopId>). The legacy global key is written only with the
 * current outlet's rows (for pages not yet migrated) and read only as a
 * migration fallback, filtered by shop_id. Rows belonging to another
 * outlet can never merge into the current outlet.
 */
(function (global) {
  'use strict';
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function num(n) { var v = parseFloat(n); return isFinite(v) ? v : 0; }
  function isVoided(b) { return ((b && b.status) || '').toLowerCase() === 'voided'; }

  function statusFromAmounts(total, paid, opts) {
    opts = opts || {};
    total = round2(num(total)); paid = round2(num(paid));
    var due = round2(total - paid);
    if (due <= 0) return 'Paid';
    if (paid > 0) return 'Partial';
    return opts.credit ? 'Credit' : 'Pending';
  }

  function effectiveStatus(bill) {
    if (!bill) return 'Pending';
    if (isVoided(bill)) return 'Voided';
    var total = num(bill.grand_total != null ? bill.grand_total : bill.total);
    var paid = num(bill.paid_amount);
    var due = bill.balance_due != null ? num(bill.balance_due) : round2(total - paid);
    if (due <= 0) return 'Paid';
    if (paid > 0) return 'Partial';
    var stored = bill.status || '';
    if (stored === 'Credit' || stored === 'Overdue') return stored;
    return 'Pending';
  }

  function outstanding(bills) {
    return round2((bills || []).reduce(function (s, b) {
      if (isVoided(b)) return s;
      var due = num(b.balance_due);
      return s + (due > 0 ? due : 0);
    }, 0));
  }

  function keyFor(base, shopId) { return shopId ? base + '_' + shopId : base; }

  function belongsTo(row, shopId) {
    if (!shopId) return true;
    if (!row) return false;
    if (row.shop_id) return String(row.shop_id) === String(shopId);
    // Rows without shop_id: only unsynced local rows are kept, and only
    // in the per-shop cache they were written to (caller filters legacy).
    return String(row.id || '').indexOf('local_') === 0;
  }

  function readCache(storage, base, shopId) {
    try {
      var raw = storage.getItem(keyFor(base, shopId));
      if (raw) {
        var arr = JSON.parse(raw) || [];
        return arr.filter(function (r) { return belongsTo(r, shopId); });
      }
      // Migration fallback: legacy global key, strictly filtered.
      var legacy = JSON.parse(storage.getItem(base) || '[]') || [];
      return legacy.filter(function (r) {
        return r && r.shop_id && String(r.shop_id) === String(shopId);
      });
    } catch (e) { return []; }
  }

  function writeCache(storage, base, shopId, rows) {
    var mine = (rows || []).filter(function (r) { return belongsTo(r, shopId); });
    try {
      storage.setItem(keyFor(base, shopId), JSON.stringify(mine));
      // Legacy key holds ONLY current outlet rows so unmigrated pages
      // cannot show another outlet's data.
      if (shopId) storage.setItem(base, JSON.stringify(mine));
    } catch (e) { /* storage full/unavailable: cloud remains source */ }
    return mine;
  }

  /* Merge cloud rows (authoritative) with local cache for one outlet.
   * Local rows survive only if unsynced (local_ id) or absent from cloud
   * AND belonging to this outlet. Cloud voided/status always wins. */
  function mergeBills(cloud, local, shopId) {
    var byId = {};
    (local || []).forEach(function (b) {
      // Only unsynced local rows survive a full cloud fetch; synced rows
      // absent from cloud were deleted/voided server-side.
      if (b && belongsTo(b, shopId) && String(b.id).indexOf('local_') === 0)
        byId[String(b.id)] = b;
    });
    (cloud || []).forEach(function (b) {
      if (b && belongsTo(b, shopId)) byId[String(b.id)] = b;
    });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }

  /* Fetch ALL bills for one outlet (paginated, no truncation) so every
   * screen totals the same dataset. Returns null on error. */
  async function fetchAllBills(sb, shopId) {
    var all = [], page = 1000, from = 0;
    while (true) {
      var r = await sb.from('bills').select('*, bill_items(*)')
        .eq('shop_id', shopId).order('created_at', { ascending: false })
        .range(from, from + page - 1);
      if (r.error) return null;
      var rows = r.data || [];
      all = all.concat(rows);
      if (rows.length < page) break;
      from += page;
    }
    return all;
  }

  /* Strict variant: throws a typed error (support code attached when
     lib/sbp-data-load.js is loaded) instead of returning null, so a
     failed bills query can never masquerade as "no bills". */
  async function fetchAllBillsStrict(sb, shopId) {
    var all = [], page = 1000, from = 0;
    while (true) {
      var r = await sb.from('bills').select('*, bill_items(*)')
        .eq('shop_id', shopId).order('created_at', { ascending: false })
        .range(from, from + page - 1);
      if (r.error) {
        if (global.SbpDataLoad) throw global.SbpDataLoad.typedError('bills', r.error);
        var e = new Error('bills: ' + (r.error.message || r.error.code || 'load failed'));
        e.code = r.error.code; throw e;
      }
      var rows = r.data || [];
      all = all.concat(rows);
      if (rows.length < page) break;
      from += page;
    }
    return all;
  }

  /* Insert/update a bill, tolerating columns the live DB does not have
   * yet (pre-migration DBs: taxable_amount/item_discount 106,
   * cash_tendered/change_returned had NO migration at all — POS bill
   * insert failed live 2026-12-31 and the error was swallowed into a
   * local-only bill). PostgREST names the unknown column; strip ONLY
   * that column and retry, so one missing optional column can never
   * lose the whole bill. Core columns are never stripped. */
  var CORE_BILL_COLS = ['shop_id','invoice_no','invoice_date',
    'customer_name','payment_mode','status','subtotal','gst_amount',
    'discount','grand_total','paid_amount','balance_due'];
  function missingColumn(err) {
    var msg = String((err && err.message) || err || '');
    var m = /Could not find the '([a-zA-Z0-9_]+)' column/.exec(msg) ||
            /column "?(?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)"? (?:of relation "?[a-zA-Z0-9_]+"? )?does not exist/.exec(msg) ||
            /'([a-zA-Z0-9_]+)' column of/.exec(msg);
    if (m) return m[1];
    if (/taxable_amount/.test(msg)) return 'taxable_amount';
    if (/item_discount/.test(msg)) return 'item_discount';
    return null;
  }
  function isMissingCol(err) { return !!missingColumn(err); }
  async function insertBill(sb, billData) {
    var row = Object.assign({}, billData), stripped = [];
    for (var i = 0; i < 8; i++) {
      var r = await sb.from('bills').insert(row).select().single();
      if (!r.error) { r.strippedColumns = stripped; return r; }
      var col = missingColumn(r.error);
      if (!col || CORE_BILL_COLS.indexOf(col) >= 0 || !(col in row)) {
        r.strippedColumns = stripped; return r;
      }
      delete row[col]; stripped.push(col);
    }
    return { data: null, strippedColumns: stripped,
             error: { message: 'Bill could not be saved: too many unknown columns.' } };
  }
  async function updateBill(sb, id, payload) {
    var row = Object.assign({}, payload), stripped = [];
    for (var i = 0; i < 8; i++) {
      var r = await sb.from('bills').update(row).eq('id', id);
      if (!r.error) { r.strippedColumns = stripped; return r; }
      var col = missingColumn(r.error);
      if (!col || CORE_BILL_COLS.indexOf(col) >= 0 || !(col in row)) {
        r.strippedColumns = stripped; return r;
      }
      delete row[col]; stripped.push(col);
    }
    return { data: null, strippedColumns: stripped,
             error: { message: 'Bill could not be updated: too many unknown columns.' } };
  }
  /* Plain-English reason for a failed bill save. Raw code/message stays
   * in console for support; the shopkeeper sees what to do. */
  function friendlyBillError(err) {
    var msg = String((err && err.message) || err || '');
    var code = String((err && err.code) || '');
    if (/row-level security|permission denied|42501/i.test(msg + ' ' + code))
      return 'Your login does not have permission to save bills for this shop. ' +
             'Log in again with the owner/manager account, then tap Confirm again. Cart is safe.';
    if (/duplicate|unique|23505/i.test(msg + ' ' + code))
      return 'A bill with this invoice number already exists. Refresh the page to get a new bill number, then try again. Cart is safe.';
    if (/jwt|token|session|not authenticated|401/i.test(msg + ' ' + code))
      return 'Your login session has expired. Log in again, then make the bill. Cart is safe.';
    if (/fetch|network|failed to load|timeout/i.test(msg))
      return 'Internet connection problem — bill was NOT saved on the server. Check connection and tap Confirm again. Cart is safe.';
    if (missingColumn(err))
      return 'Bill could not be saved because the database is missing a field (' +
             missingColumn(err) + '). Bill was NOT saved. Please contact support. Cart is safe.';
    return 'Bill was NOT saved on the server' + (msg ? ': ' + msg : '') +
           '. Cart is safe — tap Confirm to try again.';
  }
  /* Pending-sync bills: local_ rows or rows flagged pending. These are
   * NOT on the server (or pharmacy register not written) until retry. */
  function pendingBills(rows) {
    return (rows || []).filter(function (b) {
      return b && (b.pending_sync === true ||
                   b.pending_pharmacy_sync === true ||
                   String(b.id || '').indexOf('local_') === 0);
    });
  }

  function upsertBill(storage, shopId, bill) {
    if (!bill || !belongsTo(bill, shopId)) return null;
    var rows = readCache(storage, 'sbp_bills', shopId)
      .filter(function (b) { return String(b.id) !== String(bill.id); });
    rows.unshift(bill);
    return writeCache(storage, 'sbp_bills', shopId, rows);
  }

  var api = {
    insertBill: insertBill, updateBill: updateBill, fetchAllBills: fetchAllBills,
    fetchAllBillsStrict: fetchAllBillsStrict,
    missingColumn: missingColumn, friendlyBillError: friendlyBillError,
    pendingBills: pendingBills,
    statusFromAmounts: statusFromAmounts,
    effectiveStatus: effectiveStatus,
    outstanding: outstanding,
    keyFor: keyFor, belongsTo: belongsTo,
    readCache: readCache, writeCache: writeCache, mergeBills: mergeBills, upsertBill: upsertBill,
    round2: round2
  };
  global.SbpCache = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
