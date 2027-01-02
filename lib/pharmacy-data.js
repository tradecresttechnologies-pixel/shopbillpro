/* ShopBillPro pharmacy data layer (v5).
   Real Supabase wiring for migration 108 pharmacy_* tables.
   Pure mapping functions are Node-testable; async methods take a Supabase
   client (window._sb convention) and return {ok, ...} / throw on DB error
   so callers surface errors instead of silently showing fake data.
   Demo data is used ONLY with ?demo=1 or when there is no session/shop. */
(function (global) {
  'use strict';

  var DEMO_KEY = 'sbp_pharmacy_demo_v1';
  /* Outlet-scoped demo key (keep in sync with PharmacyWire.demoKey):
     demo state for one outlet must never surface in another. */
  function demoKey(shopId) {
    var id = shopId == null ? '' : String(shopId).trim();
    return id ? DEMO_KEY + '_' + id : DEMO_KEY;
  }
  var PHOTO_BUCKET = 'pharmacy-photos';
  var PHOTO_FALLBACK_BUCKET = 'shop-gallery';
  // Prescription images: PRIVATE bucket only. Never getPublicUrl here;
  // viewing uses a short-lived signed URL. Bucket + policies: migration 115.
  var RX_IMAGE_BUCKET = 'pharmacy-prescriptions-private';
  // Shared identity sync (core shops <-> pharmacy_profiles).
  var Core = global.SBPPharmacy || null;
  if (!Core && typeof require === 'function') {
    try { Core = require('./pharmacy-core'); } catch (e) { Core = null; }
  }
  var ProfileSync = global.ProfileSync || null;
  if (!ProfileSync && typeof require === 'function') {
    try { ProfileSync = require('./profile-sync'); } catch (e) { ProfileSync = null; }
  }


  /* ---------- photo compression (shared) ----------
     Phone photos are often 3-10 MB; storage buckets reject them
     ("The object exceeded the maximum allowed size"). Always shrink
     client-side first: max dimension, then JPEG quality step-down,
     then dimension step-down, until under the byte target. */
  var PHOTO_MAX_DIMENSION = 800;          // pharmacist / profile photos
  var PHOTO_TARGET_BYTES = 200 * 1024;    // <= 200 KB
  var RX_MAX_DIMENSION = 1600;            // prescription stays readable
  var RX_TARGET_BYTES = 1024 * 1024;      // <= 1 MB
  var PHOTO_QUALITY_STEPS = [0.85, 0.7, 0.55, 0.4, 0.3];

  // Pure plan (Node-testable): scaled size for a max dimension.
  function photoCompressPlan(width, height, maxDimension) {
    var w = Math.max(1, Math.round(num(width))), h = Math.max(1, Math.round(num(height)));
    var max = Math.max(1, Math.round(num(maxDimension)) || PHOTO_MAX_DIMENSION);
    var scale = Math.min(1, max / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * scale)),
             height: Math.max(1, Math.round(h * scale)), scale: scale };
  }

  function compressPhoto(file, opts) {
    opts = opts || {};
    var maxDim = opts.maxDimension || PHOTO_MAX_DIMENSION;
    var target = opts.targetBytes || PHOTO_TARGET_BYTES;
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) {
        reject(new Error('Please choose a JPG or PNG photo.'));
        return;
      }
      if (typeof document === 'undefined' || typeof Image === 'undefined') {
        resolve(file); return; // non-browser: caller uploads as-is
      }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var dims = [maxDim, Math.round(maxDim * 0.75), Math.round(maxDim * 0.5)];
        var di = 0;
        function tryDim() {
          var plan = photoCompressPlan(img.naturalWidth, img.naturalHeight, dims[di]);
          var canvas = document.createElement('canvas');
          canvas.width = plan.width; canvas.height = plan.height;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, plan.width, plan.height);
          ctx.drawImage(img, 0, 0, plan.width, plan.height);
          var qi = 0;
          function tryQuality() {
            canvas.toBlob(function (blob) {
              if (!blob) { reject(new Error('This photo could not be processed. Please try a JPG or PNG photo.')); return; }
              if (blob.size <= target) { resolve(blob); return; }
              qi++;
              if (qi < PHOTO_QUALITY_STEPS.length) { tryQuality(); return; }
              di++;
              if (di < dims.length) { tryDim(); return; }
              resolve(blob); // smallest we can make; bucket check decides
            }, 'image/jpeg', PHOTO_QUALITY_STEPS[qi]);
          }
          tryQuality();
        }
        tryDim();
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('This photo format could not be read. Please use a JPG or PNG photo (HEIC photos from some phones are not supported).'));
      };
      img.src = url;
    });
  }

  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function orNull(v) { var s = str(v); return s ? s : null; }
  function isUuid(v) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str(v));
  }

  /* ---------- mode selection ---------- */
  // demo only when explicitly requested or no session/shop; a logged-in
  // shop always gets live data (errors surface, never fake seed).
  function chooseMode(opts) {
    opts = opts || {};
    if (opts.demoParam) return 'demo';
    if (opts.hasSession && opts.shopId) return 'live';
    return 'demo';
  }
  function parseParams(search) {
    var out = {};
    try {
      var q = new URLSearchParams(search || '');
      q.forEach(function (v, k) { out[k] = v; });
    } catch (e) { /* older browser: no params */ }
    return out;
  }

  /* ---------- subtype / licence / qualification maps ---------- */
  var SUBTYPE_TO_DB = {
    pharmacy_retail: 'retail', retail: 'retail',
    pharmacy_hospital: 'hospital', hospital: 'hospital',
    pharmacy_wholesale: 'wholesale', wholesale: 'wholesale',
    pharmacy_retail_wholesale: 'retail', retail_wholesale: 'retail',
    pharmacy_jan_aushadhi: 'retail', jan_aushadhi: 'retail'
  };
  var DB_TO_SUBTYPE = {
    retail: 'pharmacy_retail', hospital: 'pharmacy_hospital',
    wholesale: 'pharmacy_wholesale', chain: 'pharmacy_retail',
    online: 'pharmacy_retail', ayurvedic: 'pharmacy_retail',
    homeopathic: 'pharmacy_retail', veterinary: 'pharmacy_retail',
    surgical_supplies: 'pharmacy_retail', other: 'pharmacy_retail'
  };
  function formToDb(form) { return 'form_' + str(form).toLowerCase(); }
  function formFromDb(t) { return str(t).replace(/^form_/, '').toUpperCase(); }
  function qualToDb(q) {
    var s = str(q).toLowerCase().replace(/[^a-z]/g, '');
    if (!s) return null;
    if (s.indexOf('dpharm') >= 0) return 'd_pharm';
    if (s.indexOf('bpharm') >= 0) return 'b_pharm';
    if (s.indexOf('mpharm') >= 0) return 'm_pharm';
    if (s.indexOf('pharmd') >= 0) return 'pharm_d';
    return 'other';
  }
  function qualFromDb(q) {
    return { d_pharm: 'D.Pharm', b_pharm: 'B.Pharm', m_pharm: 'M.Pharm', pharm_d: 'Pharm.D', other: 'Other' }[q] || str(q);
  }

  /* ---------- profile mapping ---------- */
  // Fields with no 108 column (licence holder, owner, maps, theme,
  // stocksScheduleX, pharmacist photo/consent) live in profiles.settings.
  function profileToRows(profile, shopId) {
    var p = profile || {};
    var phList = (p.pharmacists || []).filter(function (x) { return str(x.name); });
    var ph = phList.filter(function (x) { return x.isPrimary === true; })[0] || phList[0] || {};
    var settings = {
      licence_holder: str(p.licenceHolder), owner_name: str(p.ownerName),
      maps_url: str(p.mapsUrl), theme: str(p.theme) || 'teal',
      stock_source: str(p.stockSource) || 'snapshot',
      subtype: str(p.subtype) || 'pharmacy_retail',
      stocks_schedule_x: !!p.stocksScheduleX,
      auto_publish_weekly: p.autoPublishWeekly === true,
      pharmacist_photo_url: str(ph.photoUrl),
      pharmacist_consent: !!ph.consent,
      // Per-pharmacist photo/consent/primary live here so they persist
      // even before migration 115 adds columns to pharmacy_pharmacists.
      pharmacists_meta: phList.map(function (x) {
        return { registration_number: str(x.registrationNumber), name: str(x.name),
                 photo_url: str(x.photoUrl), consent: !!x.consent,
                 is_primary: x === ph };
      })
    };
    return {
      profileRow: {
        shop_id: shopId,
        display_name: orNull(p.storeName), legal_name: orNull(p.storeName),
        pharmacy_type: SUBTYPE_TO_DB[p.subtype] || 'retail',
        gstin: orNull(p.gstin), address_line: orNull(p.premisesAddress),
        city: orNull(p.city || (ProfileSync ? ProfileSync.parseAddress(p.premisesAddress).city : '')),
        pincode: orNull(p.pincode || (ProfileSync ? ProfileSync.parseAddress(p.premisesAddress).pincode : '')),
        phone: orNull(p.phone), whatsapp: orNull(p.whatsapp), email: orNull(p.email),
        opening_hours: { text: str(p.openingHours) },
        home_delivery: !!p.homeDelivery,
        public_page_enabled: !!p.publicPublished,
        settings: settings, is_active: true
      },
      licenceRows: (p.licences || []).filter(function (l) { return str(l.number); }).map(function (l) {
        return {
          shop_id: shopId, licence_type: formToDb(l.form),
          licence_number: str(l.number), premises_address: orNull(p.premisesAddress),
          expires_on: orNull(l.validUntil || l.retentionDue), status: 'active'
        };
      }),
      pharmacistRows: phList.map(function (x) {
        var primary = x === ph;
        return {
          id: isUuid(x.id) ? x.id : null,
          shop_id: shopId, full_name: str(x.name),
          qualification: qualToDb(x.qualification),
          registration_number: orNull(x.registrationNumber),
          role: primary ? 'pharmacist_in_charge' : 'pharmacist',
          is_pharmacist_in_charge: primary, is_active: true,
          // Migration 115 columns. These MUST be written: public_consent
          // defaults to false in the DB, so omitting it left consent
          // false forever even though settings meta held true (live bug
          // 2026-12-31: ticked consent reloaded unchecked).
          photo_url: orNull(x.photoUrl), public_consent: x.consent === true,
          is_primary: primary
        };
      })
    };
  }

  function rowsToProfile(profileRow, licenceRows, pharmacistRows, shopFallback) {
    var shop = shopFallback || {};
    if (!profileRow) {
      return {
        subtype: 'pharmacy_retail', storeName: str(shop.name),
        licenceHolder: '', premisesAddress: str(shop.address), ownerName: str(shop.owner_name),
        phone: str(shop.phone), whatsapp: str(shop.wa || shop.whatsapp || shop.phone), email: str(shop.email),
        gstin: str(shop.gstin || shop.gst_number), openingHours: '', mapsUrl: '', homeDelivery: false,
        stocksScheduleX: false, publicPublished: false, autoPublishWeekly: false, licences: [], pharmacists: []
      };
    }
    var s = profileRow.settings || {};
    var hours = profileRow.opening_hours || {};
    return {
      subtype: s.subtype || DB_TO_SUBTYPE[profileRow.pharmacy_type] || 'pharmacy_retail',
      // Pharmacy-saved identity wins; core shop only fills blanks.
      // (Core-first here reverted "Sharma Medical Store" to the old core
      // shop name on reload — saves now write both sides, see saveProfile.)
      storeName: str(profileRow.display_name || profileRow.legal_name || shop.name),
      licenceHolder: str(s.licence_holder),
      premisesAddress: str(profileRow.address_line || shop.address),
      ownerName: str(s.owner_name || shop.owner_name),
      phone: str(profileRow.phone || shop.phone),
      whatsapp: str(profileRow.whatsapp || shop.wa || shop.whatsapp || profileRow.phone || shop.phone),
      email: str(profileRow.email || shop.email),
      gstin: str(profileRow.gstin || shop.gstin || shop.gst_number),
      city: str(profileRow.city || shop.city),
      pincode: str(profileRow.pincode || shop.pincode),
      openingHours: typeof hours === 'string' ? hours : str(hours.text),
      mapsUrl: str(s.maps_url), theme: str(s.theme) || 'teal',
      stockSource: str(s.stock_source) || 'snapshot',
      homeDelivery: !!profileRow.home_delivery,
      autoPublishWeekly: s.auto_publish_weekly === true,
      stocksScheduleX: !!s.stocks_schedule_x,
      publicPublished: !!profileRow.public_page_enabled,
      licences: (licenceRows || []).map(function (l) {
        return { id: l.id, form: formFromDb(l.licence_type), number: str(l.licence_number),
                 validUntil: str(l.expires_on) };
      }),
      pharmacists: (pharmacistRows || [])
        .filter(function (r) { return r.is_active !== false; })
        .map(function (r) {
          var meta = (s.pharmacists_meta || []).filter(function (m) {
            return (str(m.registration_number) &&
                    str(m.registration_number) === str(r.registration_number)) ||
                   str(m.name) === str(r.full_name);
          })[0] || {};
          var primary = r.is_pharmacist_in_charge === true ||
                        r.is_primary === true || meta.is_primary === true;
          return {
            id: r.id, name: str(r.full_name), registrationNumber: str(r.registration_number),
            qualification: qualFromDb(r.qualification),
            photoUrl: str(r.photo_url || meta.photo_url ||
                          (primary ? s.pharmacist_photo_url : '')),
            // Consent true in ANY saved source counts. Pre-fix saves
            // wrote consent only to settings meta while the DB column
            // stayed at its false default, and the column used to win
            // on load. Every save now writes both sources together,
            // so withdrawing consent clears both.
            consent: r.public_consent === true || meta.consent === true ||
                     (primary && s.pharmacist_consent === true),
            isPrimary: primary
          };
        })
        .sort(function (a, b) { return (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0); })
    };
  }

  /* ---------- verified profile save (verify-after-write) ---------- */
  // Pure comparison of the profile the user submitted vs the profile
  // re-read from the DB after saving. Only form-controlled key fields are
  // compared (not publish/theme state, which other flows own), so a
  // mismatch means the write really did not land as entered.
  function verifyProfileSave(expected, actual) {
    var e = expected || {}, a = actual || {}, mismatches = [];
    function cmp(field, ev, av) {
      if (str(ev) !== str(av)) mismatches.push({ field: field, expected: str(ev), actual: str(av) });
    }
    ['subtype', 'storeName', 'licenceHolder', 'ownerName', 'premisesAddress',
     'phone', 'whatsapp', 'email', 'gstin', 'openingHours', 'mapsUrl']
      .forEach(function (f) { cmp(f, e[f], a[f]); });
    ['homeDelivery', 'stocksScheduleX'].forEach(function (f) {
      if (!!e[f] !== !!a[f]) {
        mismatches.push({ field: f, expected: String(!!e[f]), actual: String(!!a[f]) });
      }
    });
    function licenceKey(l) {
      return str(l.form).toUpperCase() + ':' + str(l.number) + ':' +
             str(l.validUntil).slice(0, 10);
    }
    var eLic = (e.licences || []).filter(function (l) { return str(l.number); })
      .map(licenceKey).sort();
    var aLic = (a.licences || []).map(licenceKey).sort();
    if (eLic.join('|') !== aLic.join('|')) {
      mismatches.push({ field: 'licences', expected: eLic.join(', '), actual: aLic.join(', ') });
    }
    var eList = (e.pharmacists || []).filter(function (x) { return str(x.name); });
    // Same primary rule as profileToRows: explicit flag, else first.
    var ePrimary = eList.filter(function (x) { return x.isPrimary === true; })[0] || eList[0];
    var aList = (a.pharmacists || []).filter(function (x) { return str(x.name); });
    var aPrimary = aList.filter(function (x) { return x.isPrimary === true; })[0] || aList[0];
    eList.forEach(function (ePh, eIdx) {
      var prefix = eIdx === 0 ? 'pharmacist' : 'pharmacist.' + str(ePh.name);
      var aPh = (a.pharmacists || []).filter(function (r) {
        return (str(ePh.registrationNumber) &&
                str(r.registrationNumber) === str(ePh.registrationNumber)) ||
               str(r.name) === str(ePh.name);
      })[0] || {};
      cmp(prefix + '.name', ePh.name, aPh.name);
      cmp(prefix + '.registrationNumber',
          ePh.registrationNumber, aPh.registrationNumber);
      cmp(prefix + '.qualification',
          qualFromDb(qualToDb(ePh.qualification)),
          qualFromDb(qualToDb(aPh.qualification)));
      cmp(prefix + '.photoUrl', ePh.photoUrl, aPh.photoUrl);
      if (!!ePh.consent !== !!aPh.consent) {
        mismatches.push({ field: prefix + '.consent',
          expected: String(!!ePh.consent), actual: String(!!aPh.consent) });
      }
      if ((ePh === ePrimary) !== (aPh === aPrimary)) {
        mismatches.push({ field: prefix + '.isPrimary',
          expected: String(ePh === ePrimary), actual: String(aPh === aPrimary) });
      }
    });
    if (eList.length && (a.pharmacists || []).length !== eList.length) {
      mismatches.push({ field: 'pharmacists.count',
        expected: String(eList.length), actual: String((a.pharmacists || []).length) });
    }
    if (!!e.autoPublishWeekly !== !!a.autoPublishWeekly) {
      mismatches.push({ field: 'autoPublishWeekly',
        expected: String(!!e.autoPublishWeekly), actual: String(!!a.autoPublishWeekly) });
    }
    return { ok: mismatches.length === 0, mismatches: mismatches };
  }

  /* ---------- medicine / batch mapping ---------- */
  // 108 has no PTR column on medicines: PTR is the batch purchase_price,
  // PTC is medicines.selling_price. Documented in deploy readme.
  function medicineToRow(m, shopId) {
    var mrp = num(m.mrp), ptc = num(m.ptc);
    return {
      shop_id: shopId, name: str(m.brand), brand: str(m.brand),
      generic_name: orNull(m.generic), strength: orNull(m.strength),
      manufacturer: orNull(m.manufacturer), pack_size: orNull(m.pack),
      schedule: ['OTC', 'H', 'H1', 'X', 'C'].indexOf(m.schedule) >= 0 ? m.schedule : 'OTC',
      category: orNull(m.subcategory || m.category), gst_rate: num(m.gstRate),
      cold_chain: m.coldChain === true,
      storage_requirement: ['room_temperature','refrigerated','frozen','protect_from_light','other']
        .indexOf(m.storageRequirement) >= 0 ? m.storageRequirement
        : (m.coldChain === true ? 'refrigerated' : 'room_temperature'),
      dpco_ceiling_price: num(m.dpcoPrice) > 0 ? num(m.dpcoPrice) : null,
      barcode: orNull(m.barcode),
      photo_url: /^https?:\/\//.test(str(m.photoUrl || m.photo_url)) ? str(m.photoUrl || m.photo_url) : null,
      mrp: mrp || null,
      selling_price: ptc ? Math.min(ptc, mrp || ptc) : null,
      reorder_level: num(m.reorderLevel) || 10, is_active: true
    };
  }
  function rowToMedicine(r, batches) {
    var mine = (batches || []).filter(function (b) { return b.medicineId === r.id; });
    var ptr = mine.length ? num(mine[0].cost) : 0;
    return {
      id: r.id, brand: str(r.brand || r.name), generic: str(r.generic_name),
      strength: str(r.strength), manufacturer: str(r.manufacturer),
      pack: str(r.pack_size), schedule: r.schedule || 'OTC',
      category: str(r.category), subcategory: str(r.category),
      mrp: num(r.mrp), ptr: ptr,
      coldChain: r.cold_chain === true,
      storageRequirement: str(r.storage_requirement) || 'room_temperature',
      dpcoPrice: num(r.dpco_ceiling_price) > 0 ? num(r.dpco_ceiling_price) : null,
      barcode: str(r.barcode), photoUrl: str(r.photo_url),
      ptc: num(r.selling_price) || num(r.mrp), gstRate: num(r.gst_rate),
      reorderLevel: num(r.reorder_level)
    };
  }
  function batchToRow(b, shopId, medicineId) {
    return {
      shop_id: shopId, medicine_id: medicineId,
      batch_number: str(b.batchNo) || '—', expiry_date: str(b.expiry).slice(0, 10),
      quantity_on_hand: num(b.qty), purchase_price: num(b.cost) || null,
      supplier_name: orNull(b.supplier), status: 'available',
      received_at: new Date().toISOString()
    };
  }
  function rowToBatch(r) {
    return {
      id: r.id, medicineId: r.medicine_id, batchNo: str(r.batch_number),
      expiry: str(r.expiry_date).slice(0, 10), qty: num(r.quantity_on_hand),
      cost: num(r.purchase_price)
    };
  }

  /* ---------- purchase mapping ---------- */
  function rowsToPurchases(purchaseRows, itemRows) {
    var byPurchase = {};
    (itemRows || []).forEach(function (i) {
      (byPurchase[i.purchase_id] = byPurchase[i.purchase_id] || []).push(i);
    });
    var out = [];
    (purchaseRows || []).forEach(function (p) {
      (byPurchase[p.id] || []).forEach(function (i) {
        out.push({
          id: p.id, date: str(p.purchase_date).slice(0, 10),
          supplier: str(p.supplier_name), supplierLicence: str(p.supplier_licence_number),
          invoiceNo: str(p.invoice_number), medicineId: i.medicine_id,
          batchNo: str(i.batch_number), expiry: str(i.expiry_date).slice(0, 10),
          qty: num(i.quantity), cost: num(i.unit_cost)
        });
      });
    });
    return out;
  }

  /* ---------- sale / register mapping ---------- */
  function registerTypeFor(schedule) {
    if (schedule === 'H1') return 'H1';
    if (schedule === 'X') return 'X';
    if (schedule === 'H' || schedule === 'C') return 'prescription';
    return 'general';
  }
  // One register row per allocation (batch traceability); qty split by batch.
  function saleToRegisterRows(sale, ctx) {
    ctx = ctx || {};
    var rows = [];
    (sale.items || []).forEach(function (item) {
      var rx = item.prescription || {};
      var allocs = (item.allocations && item.allocations.length)
        ? item.allocations : [{ batchId: null, batchNo: '', expiry: '', qty: item.qty }];
      allocs.forEach(function (a) {
        rows.push({
          shop_id: ctx.shopId, register_type: registerTypeFor(item.schedule),
          schedule: item.schedule, bill_number: sale.billNo,
          prescription_id: isUuid(rx._prescriptionId) ? rx._prescriptionId : null,
          medicine_id: isUuid(item.medicineId) ? item.medicineId : null,
          medicine_name: str(item.brand),
          manufacturer: orNull(item.manufacturer),
          batch_id: isUuid(a.batchId) ? a.batchId : null,
          batch_number: orNull(a.batchNo), expiry_date: orNull(str(a.expiry).slice(0, 10)),
          quantity: num(a.qty), unit_price: num(item.price),
          total_amount: num(a.qty) * num(item.price),
          patient_name: orNull(rx.patientName), patient_address: orNull(rx.patientAddress),
          prescriber_name: orNull(rx.prescriberName), prescriber_address: orNull(rx.prescriberAddress),
          pharmacist_id: isUuid(ctx.pharmacistId) ? ctx.pharmacistId : null,
          pharmacist_name: orNull(rx.pharmacistName),
          repeat_number: Math.max(0, Math.floor(num(rx.repeatUsed))) + 1
        });
      });
    });
    return rows;
  }
  function registerRowsToSales(rows) {
    var byBill = {}, order = [];
    (rows || []).forEach(function (r) {
      var key = r.bill_number || r.id;
      if (!byBill[key]) {
        byBill[key] = { billNo: key, date: str(r.dispensed_at).slice(0, 10),
                        licenceNo: '', items: [], total: 0, _itemByMed: {} };
        order.push(key);
      }
      var sale = byBill[key];
      var medKey = (r.medicine_id || r.medicine_name) + '|' + r.schedule;
      var item = sale._itemByMed[medKey];
      if (!item) {
        item = {
          medicineId: r.medicine_id, brand: str(r.medicine_name), schedule: r.schedule,
          qty: 0, price: num(r.unit_price), allocations: [],
          prescription: {
            prescriberName: str(r.prescriber_name), prescriberAddress: str(r.prescriber_address),
            patientName: str(r.patient_name), patientAddress: str(r.patient_address),
            pharmacistName: str(r.pharmacist_name), duplicateRetained: r.schedule === 'X',
            repeatUsed: Math.max(0, Math.floor(num(r.repeat_number)) - 1),
            prescriptionDate: ''
          }
        };
        sale._itemByMed[medKey] = item; sale.items.push(item);
      }
      item.qty += num(r.quantity);
      item.allocations.push({ batchId: r.batch_id, batchNo: str(r.batch_number),
                              expiry: str(r.expiry_date).slice(0, 10), qty: num(r.quantity) });
      sale.total += num(r.total_amount);
    });
    return order.map(function (k) { var s = byBill[k]; delete s._itemByMed; return s; });
  }
  /* ---------- pharmacy sale -> core bills/bill_items bridge ----------
     Pharmacy POS price is GST-INCLUSIVE (MRP/PTC); core billing stores
     rate ex-GST, line_total incl. GST, gst_amount per line (billing.html,
     lib/bill-calc.js). bills has NO cgst/sgst columns: reports derive the
     split from gst_amount + supply_type='intra', so the bridge computes
     CGST/SGST per line, stores the total, and records the split in notes.
     kind must be 'product' (bill_items_kind_check, migration 020);
     product_id stays null — pharmacy medicine ids are not products rows. */
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function saleToBillRows(sale, shopId) {
    sale = sale || {};
    var lines = (sale.items || []).map(function (item) {
      var qty = num(item.qty), price = num(item.price); // incl. GST
      var rate = num(item.gstRate != null ? item.gstRate : item.gst_rate);
      var lineTotal = round2(qty * price);
      var taxable = rate > 0 ? round2(lineTotal / (1 + rate / 100)) : lineTotal;
      var gst = round2(lineTotal - taxable);
      var cgst = round2(gst / 2);
      return {
        item: item, qty: qty, gstRate: rate, lineTotal: lineTotal,
        taxable: taxable, gst: gst, cgst: cgst, sgst: round2(gst - cgst)
      };
    });
    var taxableAmount = round2(lines.reduce(function (s, l) { return s + l.taxable; }, 0));
    var gstAmount = round2(lines.reduce(function (s, l) { return s + l.gst; }, 0));
    var cgst = round2(lines.reduce(function (s, l) { return s + l.cgst; }, 0));
    var sgst = round2(lines.reduce(function (s, l) { return s + l.sgst; }, 0));
    var grossTotal = round2(lines.reduce(function (s, l) { return s + l.lineTotal; }, 0));
    // Wiring: real core-bill discount/payment/customer pass through.
    var discount = Math.min(round2(num(sale.discount)), grossTotal);
    var grandTotal = round2(grossTotal - discount);
    if (discount > 0 && grossTotal > 0) {
      var f = grandTotal / grossTotal;
      taxableAmount = round2(taxableAmount * f); gstAmount = round2(grandTotal - taxableAmount);
      cgst = round2(gstAmount / 2); sgst = round2(gstAmount - cgst);
    }
    var paid = sale.paidAmount != null ? round2(Math.min(num(sale.paidAmount), grandTotal))
                                       : grandTotal;
    var balance = round2(grandTotal - paid);
    var patient = '';
    (sale.items || []).forEach(function (i) {
      if (!patient && i.prescription) patient = str(i.prescription.patientName);
    });
    var bill = {
      shop_id: shopId, invoice_no: str(sale.billNo),
      invoice_date: str(sale.date).slice(0, 10) || new Date().toISOString().slice(0, 10),
      due_date: null,
      customer_name: str(sale.customerName) || patient || 'Walk-in Customer',
      customer_wa: str(sale.customerWa), customer_gstin: str(sale.customerGstin),
      payment_mode: str(sale.paymentMode) || 'Cash',
      status: balance <= 0 ? 'Paid' : (paid > 0 ? 'Partial' : 'Pending'),
      subtotal: taxableAmount, gst_amount: gstAmount, discount: discount,
      taxable_amount: taxableAmount, item_discount: 0,
      grand_total: grandTotal, paid_amount: paid, balance_due: balance,
      is_gst_invoice: gstAmount > 0, supply_type: 'intra', bill_mode: 'pos',
      place_of_supply: '',
      notes: 'Pharmacy POS · ' + str(sale.billNo) +
             ' · CGST ' + cgst.toFixed(2) + ' + SGST ' + sgst.toFixed(2)
    };
    var items = lines.map(function (l) {
      return {
        item_name: str(l.item.brand), qty: l.qty,
        rate: l.qty > 0 ? Math.round((l.taxable / l.qty) * 10000) / 10000 : 0,
        gst_rate: l.gstRate, discount: 0,
        line_total: l.lineTotal, gst_amount: l.gst, kind: 'product'
      };
    });
    return {
      bill: bill, items: items,
      totals: { discount: discount, taxableAmount: taxableAmount, gstAmount: gstAmount,
                cgst: cgst, sgst: sgst, grandTotal: grandTotal,
                paidAmount: paid, balanceDue: balance }
    };
  }
  function nextBillSeq(sales) {
    var max = 1000;
    (sales || []).forEach(function (s) {
      var m = /(\d+)$/.exec(str(s.billNo));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return max + 1;
  }

  /* ---------- public snapshot payload ---------- */
  // Payload is the ONLY thing anon can read: public-safe profile + rows.
  // Never patient/prescription/purchase data.
  function snapshotPayload(profile, snapshot) {
    var p = profile || {};
    var allPh = (p.pharmacists || []).filter(function (x) { return str(x.name); });
    var primaryPh = allPh.filter(function (x) { return x.isPrimary === true; })[0] || allPh[0];
    // Primary is always listed (photo only with consent); other
    // pharmacists are listed only with their own consent.
    var phList = allPh.filter(function (x) {
      return x === primaryPh || x.consent === true;
    }).sort(function (a, b) { return (b === primaryPh ? 1 : 0) - (a === primaryPh ? 1 : 0); });
    var hospital = !!(snapshot && snapshot.hospital);
    var rows = ((snapshot && snapshot.rows) || []).filter(function (r) { return r && r.inStock; }).map(function (r) {
      var row = {
        brand: str(r.brand), generic: str(r.generic), strength: str(r.strength),
        manufacturer: str(r.manufacturer), pack: str(r.pack),
        schedule: str(r.schedule) || 'OTC', subcategory: str(r.subcategory || r.category),
        category: str(r.subcategory || r.category),
        mrp: num(r.mrp), inStock: !!r.inStock,
        // Owner website photo (optional). This payload is the ONLY
        // public read path — dropping photoUrl here made uploaded
        // photos never reach the public stock cards (2027-01-01).
        photoUrl: /^https?:\/\//.test(str(r.photoUrl || r.photo_url)) ? str(r.photoUrl || r.photo_url) : '',
        coldChain: r.coldChain === true,
        storageRequirement: str(r.storageRequirement) || 'room_temperature',
        dpcoPrice: num(r.dpcoPrice) > 0 ? num(r.dpcoPrice) : null
      };
      if (hospital) { row.ptr = num(r.ptr); row.ptc = num(r.ptc); }
      return row;
    });
    return {
      profile: {
        subtype: str(p.subtype), storeName: str(p.storeName),
        licenceHolder: str(p.licenceHolder), premisesAddress: str(p.premisesAddress),
        ownerName: str(p.ownerName), phone: str(p.phone), whatsapp: str(p.whatsapp),
        email: str(p.email), openingHours: str(p.openingHours), mapsUrl: str(p.mapsUrl),
        homeDelivery: !!p.homeDelivery, publicPublished: true,
        licences: (p.licences || []).map(function (l) {
          return { form: str(l.form), number: str(l.number), validUntil: str(l.validUntil) };
        }),
        // Only consenting pharmacists are published, primary first.
        // No patient, prescription or image-path data ever goes here.
        pharmacists: phList.map(function (ph) {
          return {
            name: str(ph.name), registrationNumber: str(ph.registrationNumber),
            qualification: str(ph.qualification),
            photoUrl: ph.consent ? str(ph.photoUrl) : '',
            consent: !!ph.consent, isPrimary: ph === primaryPh
          };
        })
      },
      snapshot: {
        publishedAt: (snapshot && snapshot.publishedAt) || new Date().toISOString(),
        hospital: hospital, rows: rows
      }
    };
  }
  function payloadToState(payload) {
    if (!payload || !payload.profile || !str(payload.profile.storeName)) return null;
    return { profile: payload.profile, snapshot: payload.snapshot || null };
  }
  function publishVersion(existingRows) {
    var max = 0;
    (existingRows || []).forEach(function (r) { max = Math.max(max, num(r.snapshot_version)); });
    return max + 1;
  }

  function inspectionToRow(e, shopId) {
    e = e || {};
    return {
      shop_id: shopId, inspection_date: orNull(e.inspectionDate),
      inspector_name: str(e.inspectorName),
      inspector_designation: orNull(e.inspectorDesignation),
      remarks: orNull(e.remarks), action_taken: orNull(e.actionTaken),
      next_inspection_date: orNull(e.nextInspectionDate)
    };
  }
  function rowToInspection(r) {
    return {
      id: r.id, inspectionDate: str(r.inspection_date).slice(0, 10),
      inspectorName: str(r.inspector_name),
      inspectorDesignation: str(r.inspector_designation),
      remarks: str(r.remarks), actionTaken: str(r.action_taken),
      nextInspectionDate: str(r.next_inspection_date).slice(0, 10)
    };
  }
  function rowToPrescription(r) {
    return {
      id: r.id, patientName: str(r.patient_name),
      patientAddress: str(r.patient_address),
      prescriberName: str(r.doctor_name),
      prescriptionDate: str(r.prescription_date).slice(0, 10),
      status: str(r.status),
      repeatAllowed: r.repeat_allowed === true,
      repeatLimit: num(r.repeat_limit) || 1,
      repeatNumber: num(r.repeat_number) || 1,
      imagePath: str(r.image_path)
    };
  }

  /* ---------- async Supabase operations ---------- */
  function must(res, what) {
    if (res && res.error) throw new Error(what + ': ' + (res.error.message || res.error));
    return res ? res.data : null;
  }

  function create(sb) {
    if (!sb) throw new Error('Supabase client not initialized');

    async function detectContext(search, storage) {
      var params = parseParams(search);
      if (params.demo === '1') {
        return { mode: 'demo', session: null, user: null, shop: {}, shopId: null, params: params };
      }
      var session = null;
      try {
        var r = await sb.auth.getSession();
        session = r && r.data ? r.data.session : null;
      } catch (e) { session = null; }
      var shop = {}, shopId = null;
      try {
        shop = JSON.parse(storage.getItem('sbp_shop') || '{}') || {};
        shopId = storage.getItem('sbp_shop_id') || shop.id || null;
      } catch (e) { /* storage unavailable */ }
      if (session && !shopId) {
        var owned = await sb.from('shops').select('*').eq('owner_id', session.user.id).order('created_at', { ascending: true }).limit(1);
        if (!owned.error && owned.data && owned.data[0]) {
          shop = owned.data[0]; shopId = shop.id;
        } else {
          var staff = await sb.from('shop_users').select('shop_id')
            .eq('user_id', session.user.id).eq('is_active', true).limit(1);
          if (!staff.error && staff.data && staff.data[0]) shopId = staff.data[0].shop_id;
        }
      }
      return {
        mode: chooseMode({ demoParam: params.demo === '1', hasSession: !!session, shopId: shopId }),
        session: session, user: session ? session.user : null,
        shop: shop, shopId: shopId, params: params
      };
    }

    /* POS-only load: medicines + batches + pharmacists, 3 parallel
       column-limited queries. Billing POS previously ran loadAll
       (13 queries incl. purchases/register/prescriptions) just to
       show medicine cards — the main "loading taking time" cause. */
    async function loadPosData(shopId) {
      var results = await Promise.all([
        sb.from('pharmacy_medicines')
          .select('id,brand,generic_name,strength,manufacturer,pack_size,schedule,category,gst_rate,cold_chain,storage_requirement,dpco_ceiling_price,barcode,mrp,selling_price,reorder_level')
          .eq('shop_id', shopId),
        sb.from('pharmacy_batches')
          .select('id,medicine_id,batch_number,expiry_date,quantity_on_hand,purchase_price')
          .eq('shop_id', shopId),
        sb.from('pharmacy_pharmacists')
          .select('id,name,is_primary,public_consent,photo_url')
          .eq('shop_id', shopId)
      ]);
      must(results[0], 'Load medicines failed');
      must(results[1], 'Load batches failed');
      var batches = (results[1].data || []).map(rowToBatch);
      var medicines = (results[0].data || []).map(function (r) { return rowToMedicine(r, batches); });
      var phs = results[2].error ? [] : (results[2].data || []);
      var prim = phs.filter(function (x) { return x.is_primary; })[0] || phs[0] || null;
      return { medicines: medicines, batches: batches,
               pharmacistId: prim ? prim.id : null };
    }

    async function loadAll(shopId, shopFallback) {
      var q = function (table, order) {
        var b = sb.from(table).select('*').eq('shop_id', shopId);
        return order ? b.order(order.col, { ascending: !!order.asc }) : b;
      };
      /* All 13 queries in ONE parallel round-trip. Before: shop awaited
         alone, then 10 parallel, then prescriptions and inspections
         awaited one-by-one — 4 sequential waits on every page open. */
      var results = await Promise.all([
        Promise.resolve().then(function () {
          return sb.from('shops').select('*').eq('id', shopId).maybeSingle();
        }).then(function (r) { return r; }, function (e) { return { data: null, error: e }; }),
        sb.from('pharmacy_profiles').select('*').eq('shop_id', shopId).maybeSingle(),
        q('pharmacy_licences'), q('pharmacy_pharmacists'),
        q('pharmacy_medicines'), q('pharmacy_batches'),
        q('pharmacy_purchases', { col: 'purchase_date', asc: true }),
        q('pharmacy_purchase_items'),
        q('pharmacy_sales_register', { col: 'dispensed_at', asc: true }),
        sb.from('pharmacy_public_snapshots').select('*').eq('shop_id', shopId)
          .eq('is_published', true).maybeSingle(),
        q('pharmacy_publish_log', { col: 'created_at', asc: true }),
        Promise.resolve().then(function () {
          return sb.from('pharmacy_prescriptions').select('*').eq('shop_id', shopId)
            .order('created_at', { ascending: false }).limit(200);
        }).then(function (r) { return r; }, function (e) { return { data: [], error: e }; }),
        Promise.resolve().then(function () {
          return sb.from('pharmacy_inspections').select('*').eq('shop_id', shopId)
            .order('inspection_date', { ascending: true });
        }).then(function (r) { return r; }, function (e) { return { data: [], error: e }; }),
        /* Website slug for the clean public URL (?slug=… instead of the
           shop uuid). Tolerant: no website row yet = uuid link only. */
        Promise.resolve().then(function () {
          return sb.from('sbp_shop_websites').select('slug').eq('shop_id', shopId).maybeSingle();
        }).then(function (r) { return r; }, function (e) { return { data: null, error: e }; })
      ]);
      var shopRes = results[0];
      var freshShop = (shopRes && !shopRes.error && shopRes.data)
        ? Object.assign({}, shopFallback || {}, shopRes.data) : (shopFallback || {});
      var names = ['profile', 'licences', 'pharmacists', 'medicines', 'batches',
                   'purchases', 'purchase items', 'sales register', 'snapshot', 'publish log'];
      results.slice(1, 11).forEach(function (r, i) { must(r, 'Load ' + names[i] + ' failed'); });
      var batches = (results[5].data || []).map(rowToBatch);
      var medicines = (results[4].data || []).map(function (r) { return rowToMedicine(r, batches); });
      var sales = registerRowsToSales(results[8].data || []);
      var rxRes = results[11], inspRes = results[12];
      var snapRow = results[9].data;
      var snapState = snapRow ? payloadToState(snapRow.payload) : null;
      return {
        profile: rowsToProfile(results[1].data, results[2].data, results[3].data, freshShop),
        shop: freshShop,
        medicines: medicines, batches: batches,
        purchases: rowsToPurchases(results[6].data, results[7].data),
        sales: sales,
        publishLog: (results[10].data || []).map(function (l) {
          return { at: l.created_at, count: num((l.metadata || {}).medicine_count) };
        }),
        snapshot: snapState ? snapState.snapshot : null,
        prescriptions: rxRes.error ? [] : (rxRes.data || []).map(rowToPrescription),
        prescriptionsLoadError: rxRes.error ? rxRes.error.message : null,
        inspections: inspRes.error ? [] : (inspRes.data || []).map(rowToInspection),
        inspectionsLoadError: inspRes.error ? inspRes.error.message : null,
        websiteSlug: (results[13] && !results[13].error && results[13].data)
          ? str(results[13].data.slug) : '',
        billSeq: nextBillSeq(sales)
      };
    }

    // Verify-after-write: re-read profile/licences/pharmacist and compare
    // key fields with what was submitted. Throws (code
    // PROFILE_VERIFY_MISMATCH, .mismatches attached) instead of letting
    // the UI report a blind success when the DB holds something else.
    async function verifyProfileInDb(shopId, profile) {
      var results = await Promise.all([
        sb.from('pharmacy_profiles').select('*').eq('shop_id', shopId).maybeSingle(),
        sb.from('pharmacy_licences').select('*').eq('shop_id', shopId),
        sb.from('pharmacy_pharmacists').select('*').eq('shop_id', shopId)
      ]);
      var names = ['profile', 'licences', 'pharmacist'];
      results.forEach(function (r, i) {
        must(r, 'Verify saved ' + names[i] + ' failed');
      });
      var actual = rowsToProfile(results[0].data, results[1].data, results[2].data, {});
      var check = verifyProfileSave(profile, actual);
      if (!check.ok) {
        var err = new Error('Profile save could not be verified in the database. ' +
          'Mismatched field(s): ' +
          check.mismatches.map(function (m) { return m.field; }).join(', ') +
          '. The values now in the database may differ from what you entered — ' +
          'reload the page and check before saving again.');
        err.code = 'PROFILE_VERIFY_MISMATCH';
        err.mismatches = check.mismatches;
        throw err;
      }
      return { ok: true, verified: true, profile: actual };
    }

    async function saveProfile(shopId, profile) {
      var rows = profileToRows(profile, shopId);
      must(await sb.from('pharmacy_profiles')
        .upsert(rows.profileRow, { onConflict: 'shop_id' }), 'Save profile failed');
      // Replace licences/pharmacist with the form state (single-pharmacist UI).
      must(await sb.from('pharmacy_licences').delete().eq('shop_id', shopId),
           'Update licences failed');
      if (rows.licenceRows.length) {
        must(await sb.from('pharmacy_licences').insert(rows.licenceRows),
             'Save licences failed');
      }
      var existing = must(await sb.from('pharmacy_pharmacists').select('id')
        .eq('shop_id', shopId), 'Load pharmacist failed') || [];
      // Clear in-charge first so the one-primary unique index never trips.
      must(await sb.from('pharmacy_pharmacists')
        .update({ is_pharmacist_in_charge: false }).eq('shop_id', shopId),
        'Save pharmacist failed');
      var keptIds = [];
      for (var pi = 0; pi < rows.pharmacistRows.length; pi++) {
        var prow = Object.assign({}, rows.pharmacistRows[pi]);
        var pid = prow.id; delete prow.id;
        var isExisting = isUuid(pid) &&
          existing.some(function (x) { return x.id === pid; });
        var writePharmacist = function (payload) {
          return isExisting
            ? sb.from('pharmacy_pharmacists').update(payload)
                .eq('id', pid).eq('shop_id', shopId)
            : sb.from('pharmacy_pharmacists').insert(payload)
                .select('id').single();
        };
        var wres = await writePharmacist(prow);
        if (wres && wres.error &&
            /photo_url|public_consent|is_primary/.test(
              String(wres.error.message || ''))) {
          // Migration 115 not run yet: consent/photo still persist in
          // profiles.settings meta; save without the 115 columns.
          var stripped = Object.assign({}, prow);
          delete stripped.photo_url; delete stripped.public_consent;
          delete stripped.is_primary;
          wres = await writePharmacist(stripped);
        }
        var written = must(wres, 'Save pharmacist failed');
        keptIds.push(isExisting ? pid : written.id);
      }
      // Removed pharmacists are deactivated, never deleted: sales
      // register rows may reference them.
      var removed = existing.filter(function (x) { return keptIds.indexOf(x.id) < 0; });
      for (var ri = 0; ri < removed.length; ri++) {
        must(await sb.from('pharmacy_pharmacists')
          .update({ is_active: false, is_pharmacist_in_charge: false })
          .eq('id', removed[ri].id).eq('shop_id', shopId), 'Remove pharmacist failed');
      }
      // Single-source sync: pharmacy identity also updates the core
      // shops row, so Settings > Shop Details shows the same data and
      // the pharmacy name never reverts to the old core name.
      if (ProfileSync) {
        var coreUpdates = ProfileSync.pharmacyProfileToCoreUpdates(profile);
        if (Object.keys(coreUpdates).length) {
          must(await sb.from('shops').update(coreUpdates).eq('id', shopId),
               'Sync shop details failed');
        }
      }
      return verifyProfileInDb(shopId, profile);
    }

    async function addMedicineWithBatch(shopId, medicine, batch) {
      var medRow = medicineToRow(medicine, shopId);
      var insRes = await sb.from('pharmacy_medicines')
        .insert(medRow).select('id').single();
      if (insRes.error && /dpco_ceiling_price|barcode|photo_url/.test(String(insRes.error.message || ''))) {
        // Migration 115/116 not run yet: save without optional columns.
        var stripped = Object.assign({}, medRow);
        delete stripped.dpco_ceiling_price; delete stripped.barcode; delete stripped.photo_url;
        insRes = await sb.from('pharmacy_medicines')
          .insert(stripped).select('id').single();
        if (!insRes.error) insRes.data.dpcoDropped = true;
      }
      var inserted = must(insRes, 'Add medicine failed');
      var requestedQty = batch ? num(batch.qty) : 0;
      var savedBatch = null;
      if (batch && requestedQty > 0) {
        // Return the inserted batch row so the UI reports the quantity
        // actually stored in the DB, not the quantity typed in the form.
        var batchRow = must(await sb.from('pharmacy_batches')
          .insert(batchToRow(batch, shopId, inserted.id)).select('*').single(),
          'Add batch failed');
        savedBatch = rowToBatch(batchRow);
      }
      return {
        ok: true, medicineId: inserted.id, batch: savedBatch,
        requestedQty: requestedQty,
        savedQty: savedBatch ? savedBatch.qty : 0
      };
    }

    /* Correct a medicine's schedule after import (e.g. CSV had no
       Schedule column and an H1 medicine landed as OTC). */
    async function updateMedicineSchedule(shopId, medicineId, schedule) {
      var sched = str(schedule).toUpperCase();
      if (['OTC', 'H', 'H1', 'X', 'C'].indexOf(sched) < 0)
        throw new Error('Schedule must be OTC, H, H1, X or C.');
      var row = must(await sb.from('pharmacy_medicines')
        .update({ schedule: sched })
        .eq('id', medicineId).eq('shop_id', shopId)
        .select('id,schedule').single(), 'Update schedule failed');
      if (!row || row.schedule !== sched)
        throw new Error('Schedule update could not be verified in database.');
      return { ok: true, medicineId: medicineId, schedule: sched };
    }

    /* Set/clear a medicine's POS subcategory (stored in the existing
       category column, migration 108). Blank = uncategorised (Other). */
    async function updateMedicineSubcategory(shopId, medicineId, subcategory) {
      var sub = str(subcategory).replace(/\s+/g, ' ').slice(0, 60);
      var row = must(await sb.from('pharmacy_medicines')
        .update({ category: sub || null })
        .eq('id', medicineId).eq('shop_id', shopId)
        .select('id,category').single(), 'Update subcategory failed');
      if (!row || str(row.category) !== sub)
        throw new Error('Subcategory update could not be verified in database.');
      return { ok: true, medicineId: medicineId, subcategory: sub };
    }

    /* Optional medicine photo for the public website card. Owner/
     * pharmacist only (RLS 118 already restricts medicine writes).
     * Empty url removes the photo; card falls back to initials tile. */
    async function updateMedicinePhoto(shopId, medicineId, photoUrl) {
      var url = str(photoUrl);
      if (url && !/^https?:\/\//.test(url)) throw new Error('Photo must be an uploaded image or a valid https link.');
      var row = must(await sb.from('pharmacy_medicines')
        .update({ photo_url: url || null })
        .eq('id', medicineId).eq('shop_id', shopId)
        .select('id,photo_url').single(),
        'Update medicine photo failed (run migration 123 if this keeps failing)');
      if (!row || str(row.photo_url) !== url)
        throw new Error('Medicine photo update could not be verified in database.');
      return { ok: true, medicineId: medicineId, photoUrl: url };
    }
    async function uploadMedicinePhoto(shopId, medicineId, file) {
      var toUpload;
      try {
        toUpload = await compressPhoto(file, {
          maxDimension: 900, targetBytes: 220 * 1024 });
      } catch (e) { return { ok: false, error: e.message }; }
      var path = shopId + '/medicine-' + str(medicineId).replace(/[^a-zA-Z0-9-]/g, '') + '-' + Date.now() + '.jpg';
      var buckets = [PHOTO_BUCKET, PHOTO_FALLBACK_BUCKET];
      for (var i = 0; i < buckets.length; i++) {
        var up = await sb.storage.from(buckets[i]).upload(path, toUpload, {
          cacheControl: '31536000', upsert: true, contentType: 'image/jpeg' });
        if (!up.error) {
          var pub = sb.storage.from(buckets[i]).getPublicUrl(path);
          return { ok: true, bucket: buckets[i], path: path,
                   url: pub && pub.data ? pub.data.publicUrl : '' };
        }
      }
      return { ok: false, error: 'Photo could not be uploaded. Please try a smaller JPG or PNG photo.' };
    }

    async function importMedicines(shopId, items) {
      var count = 0;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        await addMedicineWithBatch(shopId, {
          brand: it.brand, generic: it.generic, strength: it.strength || '',
          manufacturer: it.manufacturer,
          pack: it.pack, schedule: it.schedule, mrp: it.mrp, ptr: it.ptr, ptc: it.ptc,
          category: it.subcategory || it.category || '',
          barcode: it.barcode || '', dpcoPrice: it.dpcoPrice || null,
          coldChain: it.coldChain === true,
          storageRequirement: it.storageRequirement,
          gstRate: num(it.gstRate) || 5, reorderLevel: 10
        }, it.qty > 0 ? { batchNo: it.batchNo, expiry: it.expiry, qty: it.qty, cost: it.ptr } : null);
        count++;
      }
      return { ok: true, count: count };
    }

    async function addPurchase(shopId, purchase, medicine) {
      var expEnd = new Date(str(purchase.expiry).slice(0, 10));
      expEnd = new Date(expEnd.getFullYear(), expEnd.getMonth() + 1, 0, 23, 59, 59);
      if (!str(purchase.expiry) || isNaN(expEnd) || expEnd < new Date()) {
        throw new Error('Purchase batch expiry is missing or already expired. Expired stock cannot be added as sellable inventory.');
      }
      var total = num(purchase.qty) * num(purchase.cost);
      if (str(purchase.invoiceNo)) {
        var dup = must(await sb.from('pharmacy_purchases').select('id')
          .eq('shop_id', shopId).eq('invoice_number', str(purchase.invoiceNo))
          .ilike('supplier_name', str(purchase.supplier)).limit(1),
          'Check duplicate invoice failed') || [];
        if (dup.length) throw new Error('Purchase invoice ' + str(purchase.invoiceNo) +
          ' from ' + str(purchase.supplier) + ' is already entered. Stock was not added again.');
      }
      // Check batch before writing anything, so a mismatch leaves no orphan purchase.
      var existing = must(await sb.from('pharmacy_batches').select('*')
        .eq('shop_id', shopId).eq('medicine_id', purchase.medicineId)
        .eq('batch_number', str(purchase.batchNo)).maybeSingle(), 'Check batch failed');
      if (existing && str(existing.expiry_date).slice(0, 7) !== str(purchase.expiry).slice(0, 7)) {
        throw new Error('Batch ' + str(purchase.batchNo) + ' already exists with a different expiry. Use the correct batch number.');
      }
      var pur = must(await sb.from('pharmacy_purchases').insert({
        shop_id: shopId, supplier_name: str(purchase.supplier),
        supplier_licence_number: orNull(purchase.supplierLicence),
        invoice_number: orNull(purchase.invoiceNo),
        purchase_date: str(purchase.date) || new Date().toISOString().slice(0, 10),
        subtotal: total, total_amount: total, status: 'received'
      }).select('id').single(), 'Save purchase failed');
      var batchId;
      if (existing) {
        batchId = existing.id;
        must(await sb.from('pharmacy_batches').update({
          quantity_on_hand: num(existing.quantity_on_hand) + num(purchase.qty),
          expiry_date: str(purchase.expiry).slice(0, 10),
          purchase_price: num(purchase.cost) || existing.purchase_price,
          supplier_name: str(purchase.supplier), status: 'available'
        }).eq('id', batchId).eq('shop_id', shopId), 'Update batch stock failed');
      } else {
        var b = must(await sb.from('pharmacy_batches').insert(batchToRow(
          { batchNo: purchase.batchNo, expiry: purchase.expiry, qty: purchase.qty,
            cost: purchase.cost, supplier: purchase.supplier },
          shopId, purchase.medicineId)).select('id').single(), 'Add batch failed');
        batchId = b.id;
      }
      must(await sb.from('pharmacy_purchase_items').insert({
        shop_id: shopId, purchase_id: pur.id, medicine_id: purchase.medicineId,
        batch_id: batchId, batch_number: str(purchase.batchNo),
        expiry_date: str(purchase.expiry).slice(0, 10), quantity: num(purchase.qty),
        unit_cost: num(purchase.cost), mrp: medicine ? num(medicine.mrp) || null : null,
        gst_rate: medicine ? num(medicine.gstRate) : 0, line_total: total
      }), 'Save purchase item failed');
      // Wire into core supplier ledger when the supplier exists there:
      // payable balance grows by purchase total. Best-effort, never blocks.
      var supplierLinked = false;
      try {
        var sup = await sb.from('suppliers').select('id,balance')
          .eq('shop_id', shopId).ilike('name', str(purchase.supplier)).limit(1);
        if (!sup.error && sup.data && sup.data[0]) {
          var upd = await sb.from('suppliers')
            .update({ balance: num(sup.data[0].balance) + total })
            .eq('id', sup.data[0].id).eq('shop_id', shopId);
          supplierLinked = !upd.error;
        }
      } catch (e) { /* supplier ledger link is additive */ }
      var autoStock = await maybeAutoRefreshStock(shopId, null);
      return { ok: true, purchaseId: pur.id, batchId: batchId, supplierLinked: supplierLinked,
               stockWarning: autoStock.ok ? null : autoStock.warning };
    }

    /* Additive bridge into core bills/bill_items so dashboard, bills list,
       reports and GST see pharmacy sales. NEVER throws: the sales register
       is the legal record and must survive a bridge failure; the caller
       surfaces result.warning instead. Idempotent on (shop_id, invoice_no):
       an existing bill with items is a duplicate (no-op); an existing bill
       WITHOUT items (earlier partial failure) gets its items completed. */
    async function bridgeSaleToBill(shopId, sale) {
      var mapped;
      try {
        if (!shopId || !sale || !str(sale.billNo) || !(sale.items || []).length) {
          return { ok: false, warning: 'Pharmacy bill not added to main bills: missing shop, bill number or items.' };
        }
        mapped = saleToBillRows(sale, shopId);
        var warn = function (msg) {
          return { ok: false, totals: mapped.totals,
                   warning: 'Sale saved in pharmacy register, but main bill ' +
                            mapped.bill.invoice_no + ' was not added: ' + msg };
        };
        var existing = null;
        var chk = await sb.from('bills').select('id')
          .eq('shop_id', shopId).eq('invoice_no', mapped.bill.invoice_no).maybeSingle();
        if (!chk.error && chk.data) existing = chk.data;
        var billId = existing ? existing.id : null;
        if (billId) {
          var have = await sb.from('bill_items').select('id').eq('bill_id', billId).limit(1);
          if (!have.error && (have.data || []).length) {
            return { ok: true, duplicate: true, billId: billId, totals: mapped.totals };
          }
          // fall through: complete the missing items for the existing bill
        } else {
          var ins = await sb.from('bills').insert(mapped.bill).select('id').single();
          if (ins.error && /taxable_amount|item_discount/.test(String(ins.error.message || ''))) {
            // Pre-migration-106 DB: strip-and-retry, same as SbpCache.insertBill.
            var stripped = Object.assign({}, mapped.bill);
            delete stripped.taxable_amount; delete stripped.item_discount;
            ins = await sb.from('bills').insert(stripped).select('id').single();
          }
          if (ins.error) {
            if (/duplicate|unique/i.test(String(ins.error.message || '')) ||
                String(ins.error.code || '') === '23505') {
              var again = await sb.from('bills').select('id')
                .eq('shop_id', shopId).eq('invoice_no', mapped.bill.invoice_no).maybeSingle();
              if (!again.error && again.data) {
                return { ok: true, duplicate: true, billId: again.data.id, totals: mapped.totals };
              }
            }
            return warn(ins.error.message || 'bills insert failed');
          }
          billId = ins.data.id;
        }
        var itemRows = mapped.items.map(function (it) {
          return Object.assign({ bill_id: billId }, it);
        });
        var itemRes = await sb.from('bill_items').insert(itemRows);
        if (itemRes.error && /column .* does not exist|kind/i.test(String(itemRes.error.message || ''))) {
          var legacy = itemRows.map(function (it) {
            return { bill_id: it.bill_id, item_name: it.item_name, qty: it.qty,
                     rate: it.rate, gst_rate: it.gst_rate, discount: it.discount,
                     line_total: it.line_total, gst_amount: it.gst_amount };
          });
          itemRes = await sb.from('bill_items').insert(legacy);
        }
        if (itemRes.error) {
          // Roll back a bill we just created so dashboard never counts a
          // bill with no items; a pre-existing bill is left for retry-completion.
          if (!existing) {
            try { await sb.from('bills').delete().eq('id', billId); } catch (e) { /* keep warning */ }
          }
          return warn('bill items failed (' + (itemRes.error.message || 'unknown') + ')');
        }
        return { ok: true, duplicate: false, completed: !!existing,
                 billId: billId, totals: mapped.totals };
      } catch (e) {
        return { ok: false, totals: mapped ? mapped.totals : null,
                 warning: 'Sale saved in pharmacy register, but main bill was not added: ' +
                          (e && e.message ? e.message : 'unknown error') };
      }
    }

    async function recordSale(shopId, sale, ctx) {
      ctx = ctx || {};
      var needsPharmacist = (sale.items || []).some(function (i) {
        return i.schedule === 'H1' || i.schedule === 'X';
      });
      if (needsPharmacist && !isUuid(ctx.pharmacistId)) {
        throw new Error('Schedule H1/X sale needs a saved registered pharmacist profile first (Profile and Compliance).');
      }
      // Preflight before writing anything: MRP, expiry and real batch stock.
      var wantByBatch = {};
      (sale.items || []).forEach(function (item) {
        if (num(item.mrp) > 0 && num(item.price) > num(item.mrp)) {
          throw new Error('Selling price cannot exceed MRP for ' + str(item.brand) + '.');
        }
        (item.allocations || []).forEach(function (a) {
          var exp = new Date(str(a.expiry).slice(0, 10));
          var end = new Date(exp.getFullYear(), exp.getMonth() + 1, 0, 23, 59, 59);
          if (!str(a.expiry) || isNaN(end) || end < new Date()) {
            throw new Error('Batch ' + str(a.batchNo) + ' is expired or has no expiry and cannot be sold.');
          }
          if (isUuid(a.batchId)) wantByBatch[a.batchId] = num(wantByBatch[a.batchId]) + num(a.qty);
        });
      });
      for (var bid in wantByBatch) {
        var curB = must(await sb.from('pharmacy_batches').select('quantity_on_hand,expiry_date,batch_number')
          .eq('id', bid).eq('shop_id', shopId).single(), 'Read batch failed');
        var dbExp = new Date(str(curB.expiry_date).slice(0, 10));
        var dbEnd = new Date(dbExp.getFullYear(), dbExp.getMonth() + 1, 0, 23, 59, 59);
        if (!str(curB.expiry_date) || dbEnd < new Date()) {
          throw new Error('Batch ' + str(curB.batch_number) + ' is expired in stock and cannot be sold.');
        }
        if (num(curB.quantity_on_hand) < wantByBatch[bid]) {
          throw new Error('Not enough stock in batch ' + str(curB.batch_number) +
            ': have ' + num(curB.quantity_on_hand) + ', bill needs ' + wantByBatch[bid] + '. Refresh and try again.');
        }
      }
      // Prescription rows for Rx items, linked into the register.
      for (var i = 0; i < sale.items.length; i++) {
        var item = sale.items[i], rx = item.prescription || {};
        if (['H', 'H1', 'X', 'C'].indexOf(item.schedule) >= 0 && str(rx.patientName)) {
          var presRow = {
            shop_id: shopId, patient_name: str(rx.patientName), patient_address: orNull(rx.patientAddress),
            doctor_name: orNull(rx.prescriberName), prescription_date: orNull(rx.prescriptionDate),
            status: 'dispensed',
            repeat_allowed: rx.repeatAllowed === true,
            repeat_limit: Math.max(1, Math.floor(num(rx.repeatLimit)) || 1),
            repeat_number: Math.max(0, Math.floor(num(rx.repeatUsed))) + 1,
            image_path: orNull(rx.imagePath),
            verified_by_pharmacist_id: isUuid(ctx.pharmacistId) ? ctx.pharmacistId : null,
            verified_at: new Date().toISOString()
          };
          var presRes = await sb.from('pharmacy_prescriptions')
            .insert(presRow).select('id').single();
          if (presRes.error && /repeat_allowed|repeat_limit|repeat_number|image_path/
              .test(String(presRes.error.message || ''))) {
            var legacy = Object.assign({}, presRow);
            delete legacy.repeat_allowed; delete legacy.repeat_limit;
            delete legacy.repeat_number; delete legacy.image_path;
            presRes = await sb.from('pharmacy_prescriptions')
              .insert(legacy).select('id').single();
          }
          var pres = must(presRes, 'Save prescription failed');
          rx._prescriptionId = pres.id;
        }
      }
      var rows = saleToRegisterRows(sale, { shopId: shopId, pharmacistId: ctx.pharmacistId });
      var regRes = await sb.from('pharmacy_sales_register').insert(rows);
      if (regRes.error && /repeat_number/.test(String(regRes.error.message || ''))) {
        regRes = await sb.from('pharmacy_sales_register').insert(rows.map(function (r) {
          var c = Object.assign({}, r); delete c.repeat_number; return c;
        }));
      }
      must(regRes, 'Save sales register failed');
      // Deduct FEFO batches (quantities re-read to avoid stale decrements).
      for (var j = 0; j < sale.items.length; j++) {
        var allocs = sale.items[j].allocations || [];
        for (var k = 0; k < allocs.length; k++) {
          if (!isUuid(allocs[k].batchId)) continue;
          var cur = must(await sb.from('pharmacy_batches').select('quantity_on_hand')
            .eq('id', allocs[k].batchId).eq('shop_id', shopId).single(), 'Read batch failed');
          var left = Math.max(0, num(cur.quantity_on_hand) - num(allocs[k].qty));
          must(await sb.from('pharmacy_batches').update({
            quantity_on_hand: left, status: left > 0 ? 'available' : 'depleted'
          }).eq('id', allocs[k].batchId).eq('shop_id', shopId), 'Update batch stock failed');
        }
      }
      // Register + stock are saved; now bridge into core bills (additive,
      // idempotent, never fails the sale — warning rides back to the UI).
      var bridge = ctx.skipBridge
        ? { ok: true, skipped: true, note: 'Core billing already wrote this bill.' }
        : await bridgeSaleToBill(shopId, sale);
      var autoStock = await maybeAutoRefreshStock(shopId, ctx.userId || null);
      return { ok: true, billNo: sale.billNo, billBridge: bridge,
               warning: bridge.ok ? (autoStock.ok ? null : autoStock.warning) : bridge.warning };
    }

    async function publish(shopId, profile, snapshot, userId) {
      var payload = snapshotPayload(profile, snapshot);
      var existing = must(await sb.from('pharmacy_public_snapshots')
        .select('id,snapshot_version,is_published').eq('shop_id', shopId),
        'Load snapshots failed') || [];
      must(await sb.from('pharmacy_public_snapshots')
        .update({ is_published: false }).eq('shop_id', shopId).eq('is_published', true),
        'Unpublish previous snapshot failed');
      var inserted = must(await sb.from('pharmacy_public_snapshots').insert({
        shop_id: shopId, snapshot_version: publishVersion(existing), payload: payload,
        is_published: true, generated_at: payload.snapshot.publishedAt,
        published_at: payload.snapshot.publishedAt
      }).select('id').single(), 'Publish snapshot failed');
      must(await sb.from('pharmacy_publish_log').insert({
        shop_id: shopId, snapshot_id: inserted.id, action: 'publish', status: 'success',
        channel: 'website', published_by: isUuid(userId) ? userId : null,
        metadata: { medicine_count: payload.snapshot.rows.length }
      }), 'Save publish log failed');
      must(await sb.from('pharmacy_profiles').update({ public_page_enabled: true })
        .eq('shop_id', shopId), 'Enable public page failed');
      return { ok: true, snapshotId: inserted.id, count: payload.snapshot.rows.length };
    }

    /* Auto-publish toggle from the Public Website screen: update only
       settings.auto_publish_weekly (merge, never wipe other settings),
       then verify-after-write. Full saveProfile would rewrite licences
       and pharmacists for a one-flag change. */
    async function setAutoPublish(shopId, on) {
      var cur = must(await sb.from('pharmacy_profiles').select('settings')
        .eq('shop_id', shopId).maybeSingle(), 'Load pharmacy profile failed');
      if (!cur) throw new Error('Pharmacy profile not found. Complete Pharmacy Profile first.');
      var settings = Object.assign({}, cur.settings || {},
        { auto_publish_weekly: on === true });
      must(await sb.from('pharmacy_profiles').update({ settings: settings })
        .eq('shop_id', shopId), 'Save auto-publish setting failed');
      var back = must(await sb.from('pharmacy_profiles').select('settings')
        .eq('shop_id', shopId).maybeSingle(), 'Verify auto-publish setting failed');
      if (!back || ((back.settings || {}).auto_publish_weekly === true) !== (on === true))
        throw new Error('Auto-publish setting could not be verified in database.');
      return { ok: true, autoPublishWeekly: on === true };
    }

    async function resolveShopIdBySlug(slug) {
      var r = await sb.from('sbp_shop_websites').select('shop_id,slug')
        .eq('slug', slug).maybeSingle();
      if (r.error || !r.data) return null;
      return r.data.shop_id;
    }

    async function loadPublic(params) {
      params = params || {};
      var shopId = isUuid(params.shop) ? params.shop : null;
      if (!shopId && params.slug) shopId = await resolveShopIdBySlug(params.slug);
      if (!shopId) return { ok: false, reason: 'no_shop' };
      var r = await sb.from('pharmacy_public_snapshots').select('payload,published_at')
        .eq('shop_id', shopId).eq('is_published', true).maybeSingle();
      if (r.error) throw new Error('Load public page failed: ' + r.error.message);
      if (!r.data) return { ok: false, reason: 'not_published', shopId: shopId };
      var state = payloadToState(r.data.payload);
      if (!state) return { ok: false, reason: 'not_published', shopId: shopId };
      return { ok: true, shopId: shopId, state: state };
    }

    async function loadLiveSnapshot(shopId, profile) {
      var results = await Promise.all([
        sb.from('pharmacy_medicines').select('*').eq('shop_id', shopId),
        sb.from('pharmacy_batches').select('*').eq('shop_id', shopId)
      ]);
      must(results[0], 'Load medicines failed');
      must(results[1], 'Load batches failed');
      var batches = (results[1].data || []).map(rowToBatch);
      var medicines = (results[0].data || []).map(function (r) { return rowToMedicine(r, batches); });
      if (!Core) return null;
      return Core.publicSnapshot(profile, medicines, batches, new Date(), { onlyInStock: true });
    }
    /* Publish current sellable billing stock (expired/out excluded) as
       the public snapshot. Used by Website Builder Push Live and by
       auto-refresh after a bill/purchase when the owner toggle is on. */
    async function publishLiveStock(shopId, userId) {
      var results = await Promise.all([
        sb.from('pharmacy_profiles').select('*').eq('shop_id', shopId).maybeSingle(),
        sb.from('pharmacy_licences').select('*').eq('shop_id', shopId),
        sb.from('pharmacy_pharmacists').select('*').eq('shop_id', shopId)
      ]);
      must(results[0], 'Load pharmacy profile failed');
      if (!results[0].data) throw new Error('Pharmacy profile not found. Complete Pharmacy Profile first.');
      var profile = rowsToProfile(results[0].data, results[1].data, results[2].data, {});
      if (Core) {
        var errors = Core.publishGuard(profile);
        if (errors.length) throw new Error(errors[0]);
      }
      var snapshot = await loadLiveSnapshot(shopId, profile);
      var res = await publish(shopId, profile, snapshot, userId);
      return { ok: true, count: res.count, snapshot: snapshot, profile: profile };
    }
    /* Best-effort: never fails the bill/purchase that triggered it. */
    async function maybeAutoRefreshStock(shopId, userId) {
      try {
        var r = await sb.from('pharmacy_profiles').select('settings')
          .eq('shop_id', shopId).maybeSingle();
        if (r.error || !r.data) return { ok: true, skipped: true };
        if (!(r.data.settings || {}).auto_publish_weekly)
          return { ok: true, skipped: true };
        var res = await publishLiveStock(shopId, userId);
        return { ok: true, refreshed: true, count: res.count };
      } catch (e) {
        if (/maybeSingle|not a function/.test(e && e.message || '')) return { ok: true, skipped: true };
        return { ok: false, warning: 'Public stock list could not auto-refresh: ' +
          (e && e.message ? e.message : String(e)) };
      }
    }
    async function loadProfileForBuilder(shopId) {
      var results = await Promise.all([
        sb.from('pharmacy_profiles').select('*').eq('shop_id', shopId).maybeSingle(),
        sb.from('pharmacy_licences').select('*').eq('shop_id', shopId),
        sb.from('pharmacy_pharmacists').select('*').eq('shop_id', shopId),
        sb.from('pharmacy_public_snapshots').select('payload').eq('shop_id', shopId)
          .eq('is_published', true).maybeSingle()
      ]);
      if (results[0].error || !results[0].data) return null;
      var profile = rowsToProfile(results[0].data, results[1].data, results[2].data, {});
      var snapState = results[3].data ? payloadToState(results[3].data.payload) : null;
      var published = snapState ? snapState.snapshot : null;
      /* Builder stock source is billing stock: build a FRESH snapshot
         from live medicines/batches so Generate/Push Live never ship
         an empty list just because Publish Stock was never tapped. */
      var live = null;
      try { live = await loadLiveSnapshot(shopId, profile); } catch (e) { live = null; }
      return { profile: profile,
               snapshot: live && live.rows.length ? live : published,
               liveSnapshot: live, publishedSnapshot: published };
    }

    async function uploadPharmacistPhoto(shopId, file) {
      var toUpload;
      try {
        toUpload = await compressPhoto(file, {
          maxDimension: PHOTO_MAX_DIMENSION, targetBytes: PHOTO_TARGET_BYTES });
      } catch (e) {
        return { ok: false, fallback: 'url', error: e.message };
      }
      var path = shopId + '/pharmacist-' + Date.now() + '.jpg';
      var buckets = [PHOTO_BUCKET, PHOTO_FALLBACK_BUCKET];
      var lastError = null;
      for (var i = 0; i < buckets.length; i++) {
        var up = await sb.storage.from(buckets[i]).upload(path, toUpload, {
          cacheControl: '31536000', upsert: true,
          contentType: 'image/jpeg'
        });
        if (!up.error) {
          var pub = sb.storage.from(buckets[i]).getPublicUrl(path);
          return { ok: true, bucket: buckets[i], path: path,
                   url: pub && pub.data ? pub.data.publicUrl : '' };
        }
        lastError = up.error;
      }
      return { ok: false, fallback: 'url',
               error: 'Photo could not be uploaded. Please try a smaller JPG or PNG photo, or paste a photo URL instead.' };
    }

    async function uploadPrescriptionImage(shopId, file) {
      var toUpload = file;
      if (file && /^image\//.test(file.type || '')) {
        try {
          toUpload = await compressPhoto(file, {
            maxDimension: RX_MAX_DIMENSION, targetBytes: RX_TARGET_BYTES });
        } catch (e) { return { ok: false, error: e.message }; }
      }
      var ext = toUpload === file
        ? ((str(file && file.name).split('.').pop() || 'jpg').toLowerCase()
            .replace(/[^a-z0-9]/g, '') || 'jpg')
        : 'jpg';
      var d = new Date();
      var path = shopId + '/' + d.getFullYear() + '/' +
        ('0' + (d.getMonth() + 1)).slice(-2) + '/rx-' + d.getTime() + '.' + ext;
      var up = await sb.storage.from(RX_IMAGE_BUCKET).upload(path, toUpload, {
        cacheControl: '3600', upsert: false,
        contentType: toUpload === file ? ((file && file.type) || 'image/jpeg') : 'image/jpeg'
      });
      if (up.error) {
        return { ok: false, error: 'Prescription image upload failed (' +
          (up.error.message || 'unknown') + '). The private bucket ' +
          RX_IMAGE_BUCKET + ' may not be created yet — run migration 115 ' +
          '(see deploy readme), or remove the image and save the bill without it.' };
      }
      // Path only. No public URL is ever created for prescription images.
      return { ok: true, bucket: RX_IMAGE_BUCKET, path: path };
    }
    async function prescriptionImageSignedUrl(path) {
      var r = await sb.storage.from(RX_IMAGE_BUCKET)
        .createSignedUrl(path, 300); // 5 minutes
      if (r.error || !r.data) {
        return { ok: false, error: 'Could not open prescription image (' +
          (r.error ? r.error.message : 'unknown') + ').' };
      }
      return { ok: true, url: r.data.signedUrl };
    }
    async function addInspection(shopId, entry) {
      var inserted = must(await sb.from('pharmacy_inspections')
        .insert(inspectionToRow(entry, shopId)).select('*').single(),
        'Save inspection failed (migration 115 may not be run yet)');
      return { ok: true, inspection: rowToInspection(inserted) };
    }
    async function sendPharmacyReminder(shopId, title, body) {
      var r = await sb.functions.invoke('push-send', { body: {
        action: 'pharmacy_reminder', shop_id: shopId,
        title: str(title).slice(0, 120), body: str(body).slice(0, 500),
        url: '/pharmacy.html#dashboard'
      } });
      if (r.error) return { ok: false, error: r.error.message || 'Push send failed.' };
      return r.data || { ok: false, error: 'No response from push sender.' };
    }


    /* ---------- AI Stock Update ----------
     * Extraction happens in the pharmacy-ai-stock edge function
     * (process-and-discard: photos are never stored). Stock changes
     * only from planAiStockApply ops after owner review. Every apply
     * writes an import log with an undo payload (migration 116). */
    async function scanAiStock(shopId, mode, images) {
      var r = await sb.functions.invoke('pharmacy-ai-stock', { body: {
        shop_id: shopId, mode: mode, images: images
      } });
      if (r.error) {
        var msg = r.error.message || 'AI scan failed.';
        try {
          if (r.error.context && r.error.context.json) {
            var j = await r.error.context.json();
            if (j && (j.message || j.error)) msg = j.message || j.error;
          }
        } catch (e) { /* keep original message */ }
        return { ok: false, error: msg };
      }
      return r.data || { ok: false, error: 'No response from AI scan. CSV and manual import still work.' };
    }

    async function applyAiStockImport(shopId, plan, meta) {
      meta = meta || {};
      var ops = (plan && plan.ops) || [];
      if (!ops.length) throw new Error('No valid rows to apply. Fix or deselect blocked rows first.');
      var entries = [], purchaseId = null, warnings = [];
      var isPurchase = plan.applyMode !== 'set' && meta.mode === 'purchase_bill';
      if (isPurchase) {
        var doc = meta.document || {};
        var total = ops.reduce(function (a, o) {
          return a + Math.max(0, num(o.delta)) * num(o.ptr);
        }, 0);
        var pur = must(await sb.from('pharmacy_purchases').insert({
          shop_id: shopId,
          supplier_name: str(doc.supplier) || 'Unknown supplier (AI import)',
          supplier_licence_number: orNull(doc.supplierLicence),
          invoice_number: orNull(doc.invoiceNo),
          purchase_date: /^\d{4}-\d{2}-\d{2}/.test(str(doc.invoiceDate))
            ? str(doc.invoiceDate).slice(0, 10)
            : new Date().toISOString().slice(0, 10),
          subtotal: total, total_amount: num(doc.total) || total,
          status: 'received'
        }).select('id').single(), 'Save AI purchase failed');
        purchaseId = pur.id;
        if (!str(doc.supplierLicence))
          warnings.push('Supplier drug licence number was not on the bill photo. Add it from Purchase Entry records for the purchase register.');
      }
      for (var i = 0; i < ops.length; i++) {
        var op = ops[i], medicineId = op.matchedMedicineId;
        if (!medicineId) {
          var added = await addMedicineWithBatch(shopId, {
            brand: op.brand, generic: op.generic || '', strength: op.strength || '',
            manufacturer: op.manufacturer || '', pack: op.pack || '',
            schedule: op.schedule || 'OTC', mrp: num(op.mrp), ptr: num(op.ptr),
            category: op.subcategory || '',
            ptc: num(op.mrp), barcode: op.barcode || '',
            gstRate: 5, reorderLevel: 10
          }, null);
          medicineId = added.medicineId;
        } else if (op.subcategory) {
          /* Owner confirmed subcategory in review — save it on the
             existing medicine too (POS chip follows). */
          try {
            await sb.from('pharmacy_medicines').update({ category: op.subcategory })
              .eq('id', medicineId).eq('shop_id', shopId);
          } catch (e) { /* subcategory save is best-effort on stock apply */ }
          if (op.barcode) {
            try {
              await sb.from('pharmacy_medicines').update({ barcode: op.barcode })
                .eq('id', medicineId).eq('shop_id', shopId).is('barcode', null);
            } catch (e) { /* barcode learning is best-effort */ }
          }
        } else if (op.barcode) {
          // Learn the barcode for next scan; ignore unique conflicts.
          try {
            await sb.from('pharmacy_medicines').update({ barcode: op.barcode })
              .eq('id', medicineId).eq('shop_id', shopId).is('barcode', null);
          } catch (e) { /* barcode learning is best-effort */ }
        }
        if (plan.applyMode === 'expiry' || op.expiryOnly) {
          /* Expiry Check Photo: update expiry date only, qty untouched. */
          var cur = must(await sb.from('pharmacy_batches').select('*')
            .eq('shop_id', shopId).eq('id', op.existingBatchId)
            .maybeSingle(), 'Load batch for expiry update failed');
          if (!cur) throw new Error('Batch ' + str(op.batch) + ' for ' +
            str(op.brand) + ' was not found. Nothing was changed for this row.');
          must(await sb.from('pharmacy_batches').update({
            expiry_date: str(op.expiry).slice(0, 10)
          }).eq('id', cur.id).eq('shop_id', shopId), 'Update batch expiry failed');
          entries.push({ medicineId: cur.medicine_id, batchId: cur.id,
                         batch: op.batch, brand: op.brand, delta: 0,
                         qtyAfter: num(cur.quantity_on_hand),
                         expiryOnly: true,
                         previousExpiry: str(cur.expiry_date).slice(0, 10),
                         newExpiry: str(op.expiry).slice(0, 10) });
          continue;
        }
        var existing = must(await sb.from('pharmacy_batches').select('*')
          .eq('shop_id', shopId).eq('medicine_id', medicineId)
          .eq('batch_number', str(op.batch)).maybeSingle(), 'Check batch failed');
        if (existing && str(existing.expiry_date).slice(0, 7) !== str(op.expiry).slice(0, 7)) {
          throw new Error('Batch ' + str(op.batch) + ' for ' + str(op.brand) +
            ' already exists with a different expiry. Fix the row and apply again. Rows before it may already be applied — use Undo last AI import if needed.');
        }
        var batchId, newQty;
        if (existing) {
          batchId = existing.id;
          newQty = Math.max(0, num(existing.quantity_on_hand) + num(op.delta));
          must(await sb.from('pharmacy_batches').update({
            quantity_on_hand: newQty,
            purchase_price: num(op.ptr) || existing.purchase_price,
            status: 'available'
          }).eq('id', batchId).eq('shop_id', shopId), 'Update batch stock failed');
        } else {
          newQty = Math.max(0, plan.applyMode === 'set' ? num(op.qty) : num(op.delta));
          var b = must(await sb.from('pharmacy_batches').insert(batchToRow(
            { batchNo: op.batch, expiry: op.expiry, qty: newQty, cost: op.ptr,
              supplier: (meta.document || {}).supplier },
            shopId, medicineId)).select('id').single(), 'Add batch failed');
          batchId = b.id;
        }
        entries.push({ medicineId: medicineId, batchId: batchId,
                       batch: op.batch, brand: op.brand,
                       delta: num(op.delta), qtyAfter: newQty });
        if (purchaseId && num(op.delta) > 0) {
          must(await sb.from('pharmacy_purchase_items').insert({
            shop_id: shopId, purchase_id: purchaseId, medicine_id: medicineId,
            batch_id: batchId, batch_number: str(op.batch),
            expiry_date: str(op.expiry).slice(0, 10), quantity: num(op.delta),
            unit_cost: num(op.ptr), mrp: num(op.mrp) || null,
            gst_rate: 5, line_total: num(op.delta) * num(op.ptr)
          }), 'Save AI purchase item failed');
        }
      }
      var logId = null;
      var logRes = await sb.from('pharmacy_ai_stock_imports').insert({
        shop_id: shopId, mode: str(meta.mode) || 'purchase_bill',
        apply_mode: plan.applyMode, status: 'applied',
        model: orNull(meta.model), photo_count: num(meta.photoCount),
        item_count: ops.length,
        new_count: ops.filter(function (o) { return !o.matchedMedicineId; }).length,
        update_count: ops.filter(function (o) { return !!o.matchedMedicineId; }).length,
        duplicate_count: ops.filter(function (o) { return o.duplicateBatch; }).length,
        blocked_count: num(plan.skippedBlocked),
        document: meta.document || {},
        undo_payload: { entries: entries, purchaseId: purchaseId }
      }).select('id').single();
      if (logRes.error) {
        warnings.push('Stock applied, but the AI import log could not be saved (' +
          logRes.error.message + '). Run migration 116 to enable Undo.');
      } else logId = logRes.data.id;
      return { ok: true, applied: ops.length, entries: entries,
               purchaseId: purchaseId, logId: logId, warnings: warnings };
    }

    async function undoLastAiStockImport(shopId, core) {
      var last = must(await sb.from('pharmacy_ai_stock_imports').select('*')
        .eq('shop_id', shopId).eq('status', 'applied')
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
        'Load last AI import failed (migration 116 may not be run yet)');
      if (!last) return { ok: false, error: 'No applied AI stock import found to undo.' };
      var entries = ((last.undo_payload || {}).entries) || [];
      var batchIds = entries.map(function (e) { return e.batchId; }).filter(Boolean);
      var rows = batchIds.length ? (must(await sb.from('pharmacy_batches')
        .select('*').eq('shop_id', shopId).in('id', batchIds),
        'Load batches for undo failed') || []) : [];
      var batches = rows.map(rowToBatch);
      var plan = core && core.undoAiStockPlan
        ? core.undoAiStockPlan(last.undo_payload, batches)
        : { updates: [], warnings: ['Undo planner unavailable.'] };
      for (var i = 0; i < plan.updates.length; i++) {
        var u = plan.updates[i];
        var patch = { quantity_on_hand: u.toQty };
        if (u.expiryOnly && u.restoreExpiry)
          patch = { expiry_date: str(u.restoreExpiry).slice(0, 10) };
        must(await sb.from('pharmacy_batches')
          .update(patch)
          .eq('id', u.batchId).eq('shop_id', shopId), 'Undo batch stock failed');
      }
      must(await sb.from('pharmacy_ai_stock_imports')
        .update({ status: 'undone', undone_at: new Date().toISOString() })
        .eq('id', last.id).eq('shop_id', shopId), 'Mark AI import undone failed');
      return { ok: true, logId: last.id, updates: plan.updates,
               warnings: plan.warnings.concat(
                 ['Purchase register entry (if any) is kept for audit; only stock quantity was reversed.']) };
    }

    return {
      detectContext: detectContext, loadAll: loadAll, loadPosData: loadPosData, saveProfile: saveProfile,
      verifyProfileInDb: verifyProfileInDb,
      addMedicineWithBatch: addMedicineWithBatch, importMedicines: importMedicines,
      updateMedicineSchedule: updateMedicineSchedule,
      updateMedicineSubcategory: updateMedicineSubcategory,
      updateMedicinePhoto: updateMedicinePhoto, uploadMedicinePhoto: uploadMedicinePhoto,
      addPurchase: addPurchase, recordSale: recordSale, bridgeSaleToBill: bridgeSaleToBill, publish: publish,
      publishLiveStock: publishLiveStock, loadLiveSnapshot: loadLiveSnapshot,
      maybeAutoRefreshStock: maybeAutoRefreshStock,
      loadPublic: loadPublic, resolveShopIdBySlug: resolveShopIdBySlug,
      setAutoPublish: setAutoPublish,
      loadProfileForBuilder: loadProfileForBuilder,
      uploadPharmacistPhoto: uploadPharmacistPhoto,
      uploadPrescriptionImage: uploadPrescriptionImage,
      prescriptionImageSignedUrl: prescriptionImageSignedUrl,
      addInspection: addInspection, sendPharmacyReminder: sendPharmacyReminder,
      scanAiStock: scanAiStock, applyAiStockImport: applyAiStockImport,
      undoLastAiStockImport: undoLastAiStockImport
    };
  }

  var api = {
    DEMO_KEY: DEMO_KEY, demoKey: demoKey, PHOTO_BUCKET: PHOTO_BUCKET, RX_IMAGE_BUCKET: RX_IMAGE_BUCKET,
    chooseMode: chooseMode, parseParams: parseParams, isUuid: isUuid,
    compressPhoto: compressPhoto, photoCompressPlan: photoCompressPlan,
    PHOTO_MAX_DIMENSION: PHOTO_MAX_DIMENSION, PHOTO_TARGET_BYTES: PHOTO_TARGET_BYTES,
    RX_MAX_DIMENSION: RX_MAX_DIMENSION, RX_TARGET_BYTES: RX_TARGET_BYTES,
    formToDb: formToDb, formFromDb: formFromDb, qualToDb: qualToDb, qualFromDb: qualFromDb,
    profileToRows: profileToRows, rowsToProfile: rowsToProfile,
    verifyProfileSave: verifyProfileSave,
    medicineToRow: medicineToRow, rowToMedicine: rowToMedicine,
    batchToRow: batchToRow, rowToBatch: rowToBatch,
    rowsToPurchases: rowsToPurchases, registerTypeFor: registerTypeFor,
    saleToRegisterRows: saleToRegisterRows, registerRowsToSales: registerRowsToSales,
    saleToBillRows: saleToBillRows,
    nextBillSeq: nextBillSeq, snapshotPayload: snapshotPayload,
    inspectionToRow: inspectionToRow, rowToInspection: rowToInspection,
    rowToPrescription: rowToPrescription,
    payloadToState: payloadToState, publishVersion: publishVersion,
    create: create
  };
  global.SBPPharmacyData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
