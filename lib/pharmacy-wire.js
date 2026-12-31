/* ShopBillPro pharmacy WIRING layer (2026-12-30).
   Vinay direction: billing + inventory already exist — wire pharmacy into
   them, do not build a parallel POS. This lib is the pure glue:
   medicines -> core POS items, cart -> pharmacy sale (FEFO/Rx/guards),
   stock sync plan, duplicate-invoice guard, core profile single source.
   Browser: window.PharmacyWire. Node: module.exports (tests). */
(function (global) {
  'use strict';
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function round2(n) { return Math.round(num(n) * 100) / 100; }

  var PHARM_PREFIX = 'pharm:';
  function isPharmacyShop(shop) {
    var t = str(shop && (shop.shop_type || shop.business_type || shop.category)).toLowerCase();
    return t === 'pharmacy' || t.indexOf('pharmacy') === 0 ||
           t === 'hospital_pharmacy' || t === 'medical_store';
  }
  function isPharmItemId(id) { return str(id).indexOf(PHARM_PREFIX) === 0; }
  function medicineIdOf(itemId) { return isPharmItemId(itemId) ? str(itemId).slice(PHARM_PREFIX.length) : ''; }

  function batchSellable(b, today) {
    if (!b || num(b.qty) <= 0 || !str(b.expiry)) return false;
    var exp = new Date(str(b.expiry).slice(0, 10));
    if (isNaN(exp)) return false;
    var end = new Date(exp.getFullYear(), exp.getMonth() + 1, 0, 23, 59, 59);
    return end >= (today || new Date());
  }
  function sellableQty(batches, medicineId, today) {
    return (batches || []).filter(function (b) {
      return b.medicineId === medicineId && batchSellable(b, today);
    }).reduce(function (s, b) { return s + num(b.qty); }, 0);
  }
  function fefoAllocations(batches, medicineId, qty, today) {
    var want = num(qty), alloc = [];
    var sorted = (batches || []).filter(function (b) {
      return b.medicineId === medicineId && batchSellable(b, today);
    }).slice().sort(function (a, b) { return new Date(a.expiry) - new Date(b.expiry); });
    for (var i = 0; i < sorted.length && want > 0; i++) {
      var take = Math.min(num(sorted[i].qty), want);
      alloc.push({ batchId: sorted[i].id, batchNo: sorted[i].batchNo,
                   expiry: sorted[i].expiry, qty: take });
      want -= take;
    }
    return { allocations: alloc, fulfilled: num(qty) - want, shortfall: want };
  }

  /* Medicine -> core POS item. Core price is ex-GST (GST added on top by
     bill-calc); medicine MRP/PTC is GST-inclusive, so POS rate is backed
     out: grand total lands back on MRP, never above it. */
  function medicineToPosItem(med, batches, today) {
    var gst = num(med.gstRate);
    var incl = num(med.ptc) > 0 ? num(med.ptc) : num(med.mrp);
    var price = gst > 0 ? round2(incl / (1 + gst / 100)) : incl;
    var name = str(med.brand) + (str(med.strength) ? ' ' + str(med.strength) : '');
    /* POS filter chip = medicine subcategory (category column).
       Uncategorised medicines land under "Other" so owner can find
       and fix them; never one flat "Medicines" chip. */
    var sub = str(med.subcategory || med.category).replace(/\s+/g, ' ') || 'Other';
    return {
      id: PHARM_PREFIX + med.id, name: name, price: price,
      selling_price: price, gst_rate: gst, unit: 'strip',
      category: sub, subcategory: sub,
      schedule: str(med.schedule).toUpperCase() || 'OTC', emoji: '💊',
      stock_qty: sellableQty(batches, med.id, today),
      barcode: str(med.barcode), code: str(med.barcode),
      searchText: [med.brand, med.generic, med.strength, med.manufacturer,
                   med.barcode, med.schedule, sub].map(str).join(' ').toLowerCase(),
      _pharmacy: true, _medicine: med
    };
  }
  function medicinesToPosItems(medicines, batches, today) {
    return (medicines || []).map(function (m) { return medicineToPosItem(m, batches, today); });
  }
  /* Merge into core _posItems: replace old pharm entries, keep core
     products untouched. Retail shops never call this. */
  function mergePosItems(coreItems, pharmItems) {
    return (coreItems || []).filter(function (p) { return !isPharmItemId(p.id); })
      .concat(pharmItems || []);
  }
  function findByBarcode(items, code) {
    var c = str(code).toLowerCase();
    if (!c) return null;
    return (items || []).filter(function (p) {
      return str(p.barcode).toLowerCase() === c || str(p.code).toLowerCase() === c;
    })[0] || null;
  }
  function needsRx(schedule) {
    return ['H', 'H1', 'X', 'C'].indexOf(str(schedule).toUpperCase()) >= 0;
  }
  function cartScheduleItems(cart, posItems) {
    return Object.keys(cart || {}).map(function (id) {
      return (posItems || []).filter(function (p) { return String(p.id) === String(id); })[0];
    }).filter(function (p) { return p && p._pharmacy && needsRx(p._medicine.schedule); });
  }

  /* Validate a core cart (pharmacy lines) before core bill save.
     Returns {ok, errors[], saleItems[]} — saleItems feed recordSale. */
  function buildSaleItems(cart, posItems, batches, rx, today) {
    var errors = [], saleItems = [];
    Object.keys(cart || {}).forEach(function (id) {
      if (!isPharmItemId(id)) return;
      var item = (posItems || []).filter(function (p) { return String(p.id) === String(id); })[0];
      if (!item || !item._medicine) { errors.push('Medicine not found for cart line ' + id); return; }
      var med = item._medicine, qty = num(cart[id]);
      var fefo = fefoAllocations(batches, med.id, qty, today);
      if (fefo.shortfall > 0) {
        errors.push(med.brand + ': only ' + fefo.fulfilled +
          ' sellable in stock (expired batches excluded), bill needs ' + qty + '.');
      }
      var incl = num(med.ptc) > 0 ? num(med.ptc) : num(med.mrp);
      if (num(med.mrp) > 0 && incl > num(med.mrp)) {
        errors.push('Selling price cannot exceed MRP for ' + med.brand + '.');
      }
      if (num(med.dpcoPrice) > 0 && incl > num(med.dpcoPrice)) {
        errors.push(med.brand + ' price exceeds DPCO ceiling ₹' + med.dpcoPrice + '.');
      }
      saleItems.push({
        medicineId: med.id, brand: med.brand, generic: med.generic,
        strength: med.strength, schedule: med.schedule || 'OTC',
        qty: qty, price: incl, mrp: num(med.mrp), gstRate: num(med.gstRate),
        allocations: fefo.allocations,
        prescription: needsRx(med.schedule) ? (rx || {}) : null
      });
    });
    var rxNeeded = saleItems.some(function (i) { return needsRx(i.schedule); });
    if (rxNeeded) {
      if (!rx || !str(rx.patientName)) errors.push('Prescription: patient name is required for Schedule H/H1/X medicines.');
      if (!rx || !str(rx.prescriberName)) errors.push('Prescription: prescriber (doctor) name is required for Schedule H/H1/X medicines.');
      if (saleItems.some(function (i) { return str(i.schedule).toUpperCase() === 'X'; }) &&
          (!rx || !str(rx.patientAddress))) {
        errors.push('Schedule X: patient address is required.');
      }
    }
    return { ok: errors.length === 0, errors: errors, saleItems: saleItems, rxNeeded: rxNeeded };
  }

  /* Core bill facts -> pharmacy sale. Real payment/discount/customer pass
     through; nothing is faked as Cash/full. */
  function saleFromCoreBill(facts, saleItems) {
    facts = facts || {};
    return {
      billNo: str(facts.invoiceNo), date: str(facts.date),
      customerName: str(facts.customerName), customerWa: str(facts.customerWa),
      customerGstin: str(facts.customerGstin),
      paymentMode: str(facts.paymentMode) || 'Cash',
      paidAmount: facts.paidAmount != null ? num(facts.paidAmount) : null,
      discount: num(facts.discount), items: saleItems || []
    };
  }

  /* Stock sync plan: core product stock must equal sellable batch sum.
     Match by barcode first, then exact name. No double counting: the
     batch sum is the single truth, product row is a mirror. */
  function stockSyncPlan(medicines, batches, products, today) {
    var updates = [], missing = [];
    (medicines || []).forEach(function (med) {
      var qty = sellableQty(batches, med.id, today);
      var name = str(med.brand) + (str(med.strength) ? ' ' + str(med.strength) : '');
      var prod = null;
      if (str(med.barcode)) {
        prod = (products || []).filter(function (p) {
          return str(p.barcode) && str(p.barcode) === str(med.barcode);
        })[0] || null;
      }
      if (!prod) {
        prod = (products || []).filter(function (p) {
          return str(p.name).toLowerCase() === name.toLowerCase();
        })[0] || null;
      }
      if (!prod) { missing.push({ medicineId: med.id, name: name, stockQty: qty }); return; }
      if (num(prod.stock_qty) !== qty) {
        updates.push({ productId: prod.id, medicineId: med.id, name: name,
                       from: num(prod.stock_qty), to: qty });
      }
    });
    return { updates: updates, missing: missing };
  }

  function duplicateInvoice(purchases, supplier, invoiceNo) {
    if (!str(invoiceNo)) return false;
    return (purchases || []).some(function (p) {
      return str(p.supplier).toLowerCase() === str(supplier).toLowerCase() &&
             str(p.invoiceNo).toLowerCase() === str(invoiceNo).toLowerCase();
    });
  }

  /* Profile single source: shared identity is synced both ways on save
     (lib/profile-sync.js). On load, pharmacy-saved values are kept and
     core shop only fills blanks — core must never revert the pharmacy
     name/address the owner saved on the licence profile. */
  function profileFromCore(shop, profile) {
    var s = shop || {}, p = Object.assign({}, profile || {});
    if (!str(p.storeName) && str(s.name)) p.storeName = str(s.name);
    if (!str(p.gstin) && str(s.gstin || s.gst_number)) p.gstin = str(s.gstin || s.gst_number);
    if (!str(p.premisesAddress) && str(s.address)) p.premisesAddress = str(s.address);
    if (!str(p.phone) && str(s.phone)) p.phone = str(s.phone);
    if (!str(p.whatsapp) && str(s.wa || s.whatsapp)) p.whatsapp = str(s.wa || s.whatsapp);
    if (!str(p.email) && str(s.email)) p.email = str(s.email);
    if (!str(p.ownerName) && str(s.owner_name)) p.ownerName = str(s.owner_name);
    return p;
  }

  function expiryAlerts(medicines, batches, today) {
    var now = today || new Date(), in90 = new Date(now.getTime() + 90 * 864e5);
    var expiring = 0, expired = 0, low = 0;
    (batches || []).forEach(function (b) {
      if (num(b.qty) <= 0) return;
      var exp = new Date(str(b.expiry).slice(0, 10));
      if (isNaN(exp)) return;
      var end = new Date(exp.getFullYear(), exp.getMonth() + 1, 0, 23, 59, 59);
      if (end < now) expired++;
      else if (exp <= in90) expiring++;
    });
    (medicines || []).forEach(function (m) {
      if (sellableQty(batches, m.id, now) <= (num(m.reorderLevel) || 10)) low++;
    });
    return { expiring90: expiring, expired: expired, lowStock: low };
  }

  /* ---------- multi-user role gates (UI only, 2026-12-31) ----------
     Pharmacy shops only; retail/other shops keep existing behaviour
     (visibleSidebarCodes returns null = no filtering). HONEST LIMIT:
     these are UI gates. Pharmacy RLS is shop-level (owner or any active
     shop_users member has full CRUD), so a determined staff login could
     still call the API directly — real per-role enforcement needs RLS
     policies keyed on shop_users.role (not done here).
     KEEP IN SYNC: lib/sidebar-engine.js carries a small duplicate of
     PHARMACY_ROLE_CODES (it cannot import this lib on every page). */
  var FULL_ROLES = ['owner', 'admin', 'superadmin', 'manager'];
  var PHARMACY_ROLE_CODES = {
    pharmacist: ['dashboard', 'billing', 'bills', 'customers', 'drug_db',
      'stock', 'pharmacy_purchase', 'pharmacy_ai_stock', 'expiry_alerts',
      'prescriptions', 'pharmacy_registers', 'pharmacy_reports', 'reports'],
    cashier: ['dashboard', 'billing', 'bills', 'customers', 'stock',
      'drug_db', 'expiry_alerts', 'prescriptions'],
    viewer: ['dashboard', 'stock', 'reports', 'expiry_alerts']
  };
  /* Missing role = owner-class session (app-wide convention: owner login
     sets sbp_role 'Admin', staff login sets the shop_users role). An
     unknown non-empty staff role (housekeeper, receptionist, ...) gets
     dashboard only in a pharmacy — never full access by accident. */
  function normRole(role) {
    var r = str(role).toLowerCase();
    return r || 'owner';
  }
  function isFullRole(role) { return FULL_ROLES.indexOf(normRole(role)) >= 0; }
  /* null = show everything (full role, or non-pharmacy shop: unchanged).
     Otherwise the exact sidebar codes that role may see. */
  function visibleSidebarCodes(role, isPharmacy) {
    if (!isPharmacy) return null;
    if (isFullRole(role)) return null;
    var codes = PHARMACY_ROLE_CODES[normRole(role)];
    return codes ? codes.slice() : ['dashboard'];
  }
  var ACTION_ALIASES = {
    purchase: 'pharmacy_purchase', ai_stock: 'pharmacy_ai_stock',
    ai_stock_apply: 'pharmacy_ai_stock', profile: 'pharmacy_profile',
    licence: 'pharmacy_profile', public: 'pharmacy_public',
    publish: 'pharmacy_public', registers: 'pharmacy_registers',
    pharmacy_reports: 'pharmacy_reports',
    h1_register: 'pharmacy_registers', expiry: 'expiry_alerts',
    medicines: 'drug_db', authorized: 'authorized_users', pos: 'billing'
  };
  function roleCan(role, action) {
    if (isFullRole(role)) return true;
    var code = ACTION_ALIASES[str(action)] || str(action);
    var codes = PHARMACY_ROLE_CODES[normRole(role)] || ['dashboard'];
    return codes.indexOf(code) >= 0;
  }
  /* pharmacy.html hash sections -> sidebar code that gates them. */
  var SECTION_CODES = {
    dashboard: 'dashboard', pos: 'billing', medicines: 'drug_db',
    expiry: 'expiry_alerts', prescriptions: 'prescriptions',
    purchase: 'pharmacy_purchase', profile: 'pharmacy_profile',
    registers: 'pharmacy_registers', public: 'pharmacy_public'
  };
  function sectionAllowed(role, section) {
    var code = SECTION_CODES[str(section)];
    if (!code) return false;
    return roleCan(role, code);
  }
  function fallbackSection(role) {
    var order = ['dashboard', 'expiry', 'medicines', 'prescriptions'];
    for (var i = 0; i < order.length; i++) {
      if (sectionAllowed(role, order[i])) return order[i];
    }
    return 'dashboard';
  }

  /* ---------- outlet-scoped demo storage ----------
     Demo state must never bleed across outlets on a shared device:
     scope the key by shop id when one is known. No shop id (pure demo
     visitor) keeps the legacy global key. Real pharmacy data is
     shop_id-scoped in the DB; this is demo/localStorage only. */
  var DEMO_KEY_BASE = 'sbp_pharmacy_demo_v1';
  function demoKey(shopId) {
    var id = str(shopId);
    return id ? DEMO_KEY_BASE + '_' + id : DEMO_KEY_BASE;
  }

  /* Void/delete reversal plan (migration 117 mirrors this in SQL):
     given register rows for one bill, which batch quantities come back.
     Already-void rows are skipped, so a repeat void restores 0 — the
     same idempotency the RPC gets from its is_void filter. Rows with no
     batch_id (register-only lines) void without restoring stock. */
  function voidRestorePlan(registerRows) {
    var byBatch = {}, rowsVoided = 0, qtyRestored = 0, rowsWithoutBatch = 0;
    (registerRows || []).forEach(function (r) {
      if (!r || r.is_void === true || r.isVoid === true) return;
      var qty = num(r.quantity != null ? r.quantity : r.qty);
      if (qty <= 0) return;
      rowsVoided++;
      var batchId = str(r.batch_id || r.batchId);
      if (!batchId) { rowsWithoutBatch++; return; }
      byBatch[batchId] = num(byBatch[batchId]) + qty;
      qtyRestored += qty;
    });
    return {
      rowsVoided: rowsVoided, qtyRestored: qtyRestored,
      rowsWithoutBatch: rowsWithoutBatch,
      byBatch: Object.keys(byBatch).sort().map(function (id) {
        return { batchId: id, qty: byBatch[id] };
      })
    };
  }
  /* Reopen plan: the mirror image — only void rows re-deduct. */
  function reopenDeductPlan(registerRows) {
    var voidRows = (registerRows || []).filter(function (r) {
      return r && (r.is_void === true || r.isVoid === true);
    }).map(function (r) {
      var c = Object.assign({}, r); c.is_void = false; c.isVoid = false; return c;
    });
    var plan = voidRestorePlan(voidRows);
    return { rowsUnvoided: plan.rowsVoided, qtyDeducted: plan.qtyRestored,
             rowsWithoutBatch: plan.rowsWithoutBatch, byBatch: plan.byBatch };
  }
  /* Is this bill line a pharmacy line? Pharmacy lines are written with
     product_id NULL (medicine ids are not products rows) and kind
     'product'. Only meaningful inside a pharmacy shop — in retail shops
     a null product_id is just a manual line. Manual free-text lines in
     a pharmacy shop also match; bills.html blocks line void for them
     too rather than guess (void the whole bill instead). */
  function isPharmacyBillItem(item, shop) {
    if (!item || !isPharmacyShop(shop)) return false;
    if (item.product_id || item.productId) return false;
    var kind = str(item.kind || 'product').toLowerCase();
    return kind === 'product';
  }

  var api = {
    PHARM_PREFIX: PHARM_PREFIX, isPharmacyShop: isPharmacyShop,
    FULL_ROLES: FULL_ROLES, PHARMACY_ROLE_CODES: PHARMACY_ROLE_CODES,
    normRole: normRole, isFullRole: isFullRole,
    visibleSidebarCodes: visibleSidebarCodes, roleCan: roleCan,
    SECTION_CODES: SECTION_CODES, sectionAllowed: sectionAllowed,
    fallbackSection: fallbackSection,
    DEMO_KEY_BASE: DEMO_KEY_BASE, demoKey: demoKey,
    isPharmItemId: isPharmItemId, medicineIdOf: medicineIdOf,
    batchSellable: batchSellable, sellableQty: sellableQty,
    fefoAllocations: fefoAllocations, medicineToPosItem: medicineToPosItem,
    medicinesToPosItems: medicinesToPosItems, mergePosItems: mergePosItems,
    findByBarcode: findByBarcode, needsRx: needsRx,
    cartScheduleItems: cartScheduleItems, buildSaleItems: buildSaleItems,
    saleFromCoreBill: saleFromCoreBill, stockSyncPlan: stockSyncPlan,
    duplicateInvoice: duplicateInvoice, profileFromCore: profileFromCore,
    expiryAlerts: expiryAlerts, voidRestorePlan: voidRestorePlan,
    reopenDeductPlan: reopenDeductPlan, isPharmacyBillItem: isPharmacyBillItem
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PharmacyWire = api;
})(typeof window !== 'undefined' ? window : globalThis);
