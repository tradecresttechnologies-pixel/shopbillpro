/* ShopBillPro batch-2 shared pure logic (overall-final 2027-01-02).
 * Stock exactly-once, settle honesty, khata-by-customer_id, cost
 * snapshot and hold/park bill. Pure functions only — no DOM, no
 * network — so billing.html / bills.html / customers.html share ONE
 * implementation and tests can prove the money numbers.
 *
 * Stock sign convention: delta = newQty - oldQty (what the bill now
 * claims). Stock on hand changes by -delta. A void is
 * computeDeltas(items, []) i.e. delta = -qty, stock += qty, once.
 */
(function (global) {
  'use strict';
  function num(n) { var v = parseFloat(n); return isFinite(v) ? v : 0; }
  function str(s) { return String(s == null ? '' : s).trim(); }
  function phone10(s) { return str(s).replace(/\D/g, '').slice(-10); }
  function round2(n) { return Math.round(num(n) * 100) / 100; }

  /* ── Item identity ──────────────────────────────────────────────
   * Stable key per bill line across manual ({nm,q,productId}) and
   * stored ({item_name,qty,product_id}) shapes. Pharmacy lines keep
   * their medicine identity ('pharm:<id>') but are NOT core-stock
   * tracked — FEFO batches own that stock. Services/rooms/dishes
   * have no stock_qty to move. */
  function rawId(it) {
    return str(it.productId || it.product_id || it.item_id || it.id || '');
  }
  function isPharm(it) {
    var id = rawId(it);
    return id.indexOf('pharm:') === 0 || !!it.medicine_id || !!it.medicineId;
  }
  function medicineId(it) {
    if (it.medicine_id || it.medicineId) return str(it.medicine_id || it.medicineId);
    var id = rawId(it);
    return id.indexOf('pharm:') === 0 ? id.slice(6) : '';
  }
  function kindOf(it) { return str(it.kind || 'product').toLowerCase() || 'product'; }
  function itemKey(it) {
    if (!it) return 'name:';
    if (isPharm(it)) return 'pharm:' + medicineId(it);
    var id = rawId(it);
    if (id && id.indexOf('temp_') !== 0 && id.indexOf('local_') !== 0)
      return kindOf(it) + ':' + id;
    var sid = str(it.serviceId || it.service_id || '');
    if (sid) return 'service:' + sid;
    return 'name:' + str(it.nm || it.item_name || it.name).toLowerCase();
  }
  function qtyOf(it) { return num(it.q != null ? it.q : (it.qty != null ? it.qty : it.quantity)); }
  function nameOf(it) { return str(it.nm || it.item_name || it.name); }
  function stockTracked(it) {
    if (!it || it.voided) return false;
    if (isPharm(it)) return false;
    var k = kindOf(it);
    return k === 'product';
  }

  /* ── computeDeltas(oldItems, newItems) ──────────────────────────
   * Edit applies ONLY the difference. Same item twice on a bill is
   * aggregated first. Unchanged lines produce no movement. */
  function aggregate(items) {
    var map = {};
    (items || []).forEach(function (it) {
      if (!stockTracked(it)) return;
      var key = itemKey(it);
      if (!map[key]) map[key] = { key: key, name: nameOf(it), qty: 0,
        productId: rawId(it) || null, kind: kindOf(it) };
      map[key].qty = round2(map[key].qty + qtyOf(it));
      if (!map[key].name) map[key].name = nameOf(it);
    });
    return map;
  }
  function computeDeltas(oldItems, newItems) {
    var oldMap = aggregate(oldItems), newMap = aggregate(newItems), out = [];
    var keys = {};
    Object.keys(oldMap).forEach(function (k) { keys[k] = 1; });
    Object.keys(newMap).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).sort().forEach(function (key) {
      var o = oldMap[key], n = newMap[key];
      var oldQty = o ? o.qty : 0, newQty = n ? n.qty : 0;
      var delta = round2(newQty - oldQty);
      if (delta === 0) return;
      out.push({ key: key, name: (n && n.name) || (o && o.name) || key,
        productId: (n && n.productId) || (o && o.productId) || null,
        kind: 'product', oldQty: oldQty, newQty: newQty, delta: delta,
        stockChange: round2(-delta) });
    });
    return out;
  }

  /* ── Exactly-once ───────────────────────────────────────────────
   * Deterministic idempotency key per (shop, bill, item, reason,
   * version). The DB unique index on stock_movements.
   * idempotency_key (migration 129) is the server guard; the local
   * registry is the offline/device guard. applyOnce returns true
   * only the FIRST time a key is seen. */
  function movementKey(opts) {
    opts = opts || {};
    return ['sbp-stock', str(opts.shopId) || 'shop', str(opts.billId) || 'bill',
      str(opts.reason) || 'sale', str(opts.version) || 'v1',
      str(opts.itemKey)].join(':');
  }
  function applyOnce(registry, key) {
    if (!key) return false;
    if (registry && typeof registry.has === 'function') {
      if (registry.has(key)) return false;
      registry.add(key); return true;
    }
    if (Array.isArray(registry)) {
      if (registry.indexOf(key) >= 0) return false;
      registry.push(key); return true;
    }
    return true;
  }
  /* Void restores once: a bill already voided / already restored
   * must never restore again, however often void is tapped. */
  function voidDecision(bill) {
    if (!bill) return { ok: false, reason: 'no_bill' };
    if (str(bill.status).toLowerCase() === 'voided' || bill._stock_restored ||
        bill.stock_void_restored_at)
      return { ok: false, reason: 'already_voided' };
    return { ok: true, reason: 'void' };
  }
  /* Oversell must be SAID, never silently clamped at zero. */
  function oversellWarnings(deltas, stockByKey) {
    var out = [];
    (deltas || []).forEach(function (d) {
      if (d.delta <= 0) return;
      var have = stockByKey ? num(stockByKey[d.key] != null
        ? stockByKey[d.key] : stockByKey[d.productId]) : 0;
      if (d.delta > have) out.push({ key: d.key, name: d.name,
        have: have, need: d.delta, shortfall: round2(d.delta - have) });
    });
    return out;
  }

  /* ── Settle honesty ─────────────────────────────────────────────
   * Server result decides. Any server error => revert local state,
   * show the error, never toast Paid. Offline/local bills are
   * device-only and must be labelled pending, not Paid-on-server. */
  function settleDecision(opts) {
    opts = opts || {};
    if (opts.updateError) return { ok: false, revert: true, pending: false,
      message: 'Payment NOT saved on server: ' + opts.updateError +
        ' — bill unchanged. Check connection and try again.' };
    if (opts.paymentError) return { ok: false, revert: true, pending: false,
      message: 'Payment record failed: ' + opts.paymentError +
        ' — bill reverted, nothing collected. Try again.' };
    if (opts.offline || opts.isLocal) return { ok: true, revert: false,
      pending: true,
      message: 'Saved on this device only (offline) — not yet on server.' };
    return { ok: true, revert: false, pending: false, message: '' };
  }

  /* ── Khata by customer_id ───────────────────────────────────────
   * New bills carry customer_id: that alone decides, so same-name
   * customers never merge and a rename never orphans dues.
   * Legacy bills (customer_id null) fall back ONLY when safe:
   * phone matches, or name matches exactly ONE customer and the
   * bill has no phone. Same-name legacy dues with no phone are
   * 'ambiguous' — labelled, never merged into either person.
   * Walk-in dues are their own labelled bucket. Balance is always
   * DERIVED from bills; customers.balance is a reconciled cache. */
  function isWalkInName(name) {
    var n = str(name).toLowerCase();
    return !n || n === 'walk-in customer' || n === 'walk in customer' ||
      n === 'customer';
  }
  function billCustomerMatch(bill, customer, allCustomers) {
    if (!bill || !customer) return false;
    if (bill.customer_id) return String(bill.customer_id) === String(customer.id);
    if (isWalkInName(bill.customer_name)) return false;
    var bp = phone10(bill.customer_wa || bill.customer_phone || bill.cust_phone);
    var cp = phone10(customer.whatsapp || customer.phone);
    if (bp && cp) return bp === cp; /* phone identity survives a rename */
    if (bp) return false; /* bill has a phone that is not this customer's */
    if (str(bill.customer_name).toLowerCase() !== str(customer.name).toLowerCase())
      return false;
    var sameName = (allCustomers || []).filter(function (c) {
      return str(c.name).toLowerCase() === str(customer.name).toLowerCase();
    });
    return sameName.length <= 1;
  }
  function classifyBill(bill, allCustomers) {
    if (!bill || str(bill.status).toLowerCase() === 'voided') return 'voided';
    if (bill.customer_id) return 'customer:' + bill.customer_id;
    if (isWalkInName(bill.customer_name)) return 'walkin';
    var matches = (allCustomers || []).filter(function (c) {
      return billCustomerMatch(bill, c, allCustomers);
    });
    if (matches.length === 1) return 'customer:' + matches[0].id;
    var sameName = (allCustomers || []).filter(function (c) {
      return str(c.name).toLowerCase() ===
        str(bill.customer_name).toLowerCase();
    });
    return sameName.length > 1 ? 'ambiguous' : 'unassigned';
  }
  function deriveKhata(bills, allCustomers) {
    var out = { byCustomerId: {}, walkIn: { balance: 0, bills: 0 },
      ambiguous: { balance: 0, bills: 0 },
      unassigned: { balance: 0, bills: 0 }, totalDue: 0 };
    (bills || []).forEach(function (b) {
      var due = Math.max(0, num(b.balance_due));
      if (due <= 0 || str(b.status).toLowerCase() === 'voided') return;
      out.totalDue = round2(out.totalDue + due);
      var cls = classifyBill(b, allCustomers);
      if (cls.indexOf('customer:') === 0) {
        var id = cls.slice(9);
        out.byCustomerId[id] = round2((out.byCustomerId[id] || 0) + due);
      } else if (cls === 'walkin') {
        out.walkIn.balance = round2(out.walkIn.balance + due); out.walkIn.bills++;
      } else if (cls === 'ambiguous') {
        out.ambiguous.balance = round2(out.ambiguous.balance + due);
        out.ambiguous.bills++;
      } else {
        out.unassigned.balance = round2(out.unassigned.balance + due);
        out.unassigned.bills++;
      }
    });
    return out;
  }
  function derivedBalance(bills, customer, allCustomers) {
    if (!customer) return 0;
    return (bills || []).filter(function (b) {
      return str(b.status).toLowerCase() !== 'voided' &&
        billCustomerMatch(b, customer, allCustomers);
    }).reduce(function (s, b) {
      return round2(s + Math.max(0, num(b.balance_due)));
    }, 0);
  }
  /* Resolve which customer a new bill belongs to. Phone first;
   * name only when unique. Ambiguous same-name => null (walk-in
   * bucket) rather than guessing a person. */
  function resolveCustomer(customers, name, phone) {
    if (isWalkInName(name)) return null;
    var p = phone10(phone);
    if (p) {
      var byPhone = (customers || []).filter(function (c) {
        return phone10(c.whatsapp || c.phone) === p;
      });
      if (byPhone.length === 1) return byPhone[0];
      if (byPhone.length > 1) {
        var named = byPhone.filter(function (c) {
          return str(c.name).toLowerCase() === str(name).toLowerCase();
        });
        return named.length === 1 ? named[0] : null;
      }
    }
    var byName = (customers || []).filter(function (c) {
      return str(c.name).toLowerCase() === str(name).toLowerCase();
    });
    return byName.length === 1 ? byName[0] : null;
  }

  /* ── Cost + identity snapshot at sale ───────────────────────────
   * Never invent cost: unknown cost is null + cost_estimated=true
   * so P&L must exclude/estimate it openly, never count ₹0 COGS
   * as pure profit. A stored 0 means "not entered", not free. */
  function positiveCost() {
    for (var i = 0; i < arguments.length; i++) {
      var v = num(arguments[i]);
      if (v > 0) return round2(v);
    }
    return null;
  }
  function costSnapshot(item, sources) {
    item = item || {}; sources = sources || {};
    var product = sources.product || {}, dish = sources.dish || {},
      service = sources.service || {}, medicine = sources.medicine || {},
      batch = sources.batch || {};
    var kind = kindOf(item), cost = null, source = 'unknown';
    if (isPharm(item)) {
      cost = positiveCost(item.batch_cost, item.ptr, batch.cost,
        batch.purchase_price, medicine.ptr, item.cost_price);
      source = cost != null ? 'pharmacy_batch_ptr' : 'unknown';
    } else if (kind === 'dish' || kind === 'menu' || dish.id || item.dishId) {
      cost = positiveCost(item.dish_cost, item.cost_price, dish.cost_price,
        dish.dish_cost, dish.cost_per_plate, dish.cost);
      source = cost != null ? 'dish_cost' : 'unknown';
    } else if (kind === 'service') {
      cost = positiveCost(item.cost_price, item.service_cost,
        service.cost_price, service.cost);
      source = cost != null ? 'service_cost' : 'unknown';
    } else {
      cost = positiveCost(item.cost_price, product.cost_price, product.cost);
      source = cost != null ? 'product_cost_price' : 'unknown';
    }
    var medId = medicineId(item);
    return {
      cost_price: cost,
      cost_source: source,
      cost_estimated: cost == null,
      item_name_snapshot: nameOf(item),
      item_id: medId ? 'pharm:' + medId
        : (rawId(item) || str(item.serviceId || item.service_id ||
            item.dishId || '') || null),
      medicine_id: medId || null
    };
  }

  /* ── Free-plan limit decision (client gate; server is mig 128) ── */
  function freeLimitDecision(countThisMonth, limit) {
    var lim = num(limit) > 0 ? num(limit) : 100;
    var count = Math.max(0, Math.floor(num(countThisMonth)));
    return { count: count, limit: lim,
      warn: count >= Math.floor(lim * 0.8) && count < lim,
      block: count >= lim,
      remaining: Math.max(0, lim - count) };
  }

  /* ── Hold / park bill (local, per shop + user) ────────────────── */
  function holdKey(shopId, userId) {
    return 'sbp_held_bills_' + (str(shopId) || 'shop') + '_' +
      (str(userId) || 'device');
  }
  function parkBill(list, entry) {
    var held = Array.isArray(list) ? list.slice() : [];
    var e = Object.assign({}, entry);
    if (!e.id) e.id = 'held_' + Date.now() + '_' +
      Math.random().toString(36).slice(2, 7);
    if (!e.parked_at) e.parked_at = new Date().toISOString();
    held.unshift(e);
    return held.slice(0, 20); /* counter list stays scannable */
  }
  function resumeBill(list, id) {
    var held = Array.isArray(list) ? list : [];
    var entry = null;
    var rest = held.filter(function (h) {
      if (String(h.id) === String(id)) { entry = h; return false; }
      return true;
    });
    return { entry: entry, list: rest };
  }
  function deleteParked(list, id) {
    return (Array.isArray(list) ? list : []).filter(function (h) {
      return String(h.id) !== String(id);
    });
  }

  var api = { itemKey: itemKey, stockTracked: stockTracked,
    computeDeltas: computeDeltas, movementKey: movementKey,
    applyOnce: applyOnce, voidDecision: voidDecision,
    oversellWarnings: oversellWarnings, settleDecision: settleDecision,
    isWalkInName: isWalkInName, billCustomerMatch: billCustomerMatch,
    classifyBill: classifyBill, deriveKhata: deriveKhata,
    derivedBalance: derivedBalance, resolveCustomer: resolveCustomer,
    costSnapshot: costSnapshot, freeLimitDecision: freeLimitDecision,
    holdKey: holdKey, parkBill: parkBill, resumeBill: resumeBill,
    deleteParked: deleteParked };
  global.SbpStock = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
