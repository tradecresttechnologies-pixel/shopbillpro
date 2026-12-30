/* ShopBillPro profile single-source sync.
   Core shops row <-> pharmacy_profiles row share identity fields:
   name, owner, phone, whatsapp, email, address, city, pincode, GSTIN.
   Saving either side writes the other; loading either side fills blanks
   from the other. Blank values NEVER overwrite saved values.
   Pharmacy-only fields (licence holder, licences, pharmacist, opening
   hours) are not touched here.
   Browser: window.ProfileSync. Node: module.exports (tests). */
(function (global) {
  'use strict';

  function str(v) { return v == null ? '' : String(v).trim(); }
  function first() {
    for (var i = 0; i < arguments.length; i++) {
      if (str(arguments[i])) return str(arguments[i]);
    }
    return '';
  }

  /* "Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001"
     -> { city: 'Gorakhpur', pincode: '273001' } (best effort, '' if unsure) */
  function parseAddress(address) {
    var a = str(address), out = { city: '', pincode: '' };
    var pin = a.match(/\b([1-9][0-9]{5})\b/);
    if (pin) out.pincode = pin[1];
    var parts = a.replace(/\b[1-9][0-9]{5}\b/g, '').split(',')
      .map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length >= 3) out.city = parts[parts.length - 2];
    else if (parts.length === 2) out.city = parts[1];
    // A trailing state name is not a city; only trust the segment before it
    // when there are enough segments (handled above). Drop obvious non-city.
    if (/^(uttar pradesh|india)$/i.test(out.city)) out.city = '';
    return out;
  }

  /* Normalize a pharmacy profile in UI shape (storeName, premisesAddress…)
     or DB row shape (display_name, address_line, settings.owner_name…)
     into shared identity fields. */
  function normalizePharmacy(input) {
    var p = input || {}, s = p.settings || {};
    return {
      name: first(p.storeName, p.display_name, p.legal_name),
      owner_name: first(p.ownerName, s.owner_name),
      phone: str(p.phone),
      whatsapp: str(p.whatsapp),
      email: str(p.email),
      address: first(p.premisesAddress, p.address_line, p.address),
      city: str(p.city),
      pincode: str(p.pincode),
      gstin: str(p.gstin)
    };
  }

  function normalizeShop(shop) {
    var s = shop || {};
    return {
      name: str(s.name),
      owner_name: first(s.owner_name, s.owner),
      phone: str(s.phone),
      whatsapp: first(s.wa, s.whatsapp),
      email: str(s.email),
      address: first(s.address, s.addr),
      city: str(s.city),
      pincode: first(s.pincode, s.pin),
      gstin: first(s.gstin, s.gst_number)
    };
  }

  /* Shared identity resolved from both sources. Pharmacy values win when
     present (they are the licence-facing name/address the owner last
     confirmed there); core fills every blank. Because saves write both
     sides, the two agree after the first save on either screen. */
  function resolveShared(shop, pharmacy) {
    var core = normalizeShop(shop), pharm = normalizePharmacy(pharmacy);
    var out = {};
    Object.keys(core).forEach(function (k) { out[k] = first(pharm[k], core[k]); });
    if (!out.city || !out.pincode) {
      var parsed = parseAddress(out.address);
      out.city = out.city || parsed.city;
      out.pincode = out.pincode || parsed.pincode;
    }
    if (!out.whatsapp) out.whatsapp = out.phone;
    return out;
  }

  /* Pharmacy profile save -> core shops update (non-blank fields only). */
  function pharmacyProfileToCoreUpdates(profile) {
    var n = normalizePharmacy(profile), updates = {};
    if (n.name) updates.name = n.name;
    if (n.owner_name) updates.owner_name = n.owner_name;
    if (n.phone) updates.phone = n.phone;
    if (n.whatsapp || n.phone) updates.wa = n.whatsapp || n.phone;
    if (n.email) updates.email = n.email;
    if (n.address) updates.address = n.address;
    var parsed = parseAddress(n.address);
    var city = n.city || parsed.city, pincode = n.pincode || parsed.pincode;
    if (city) updates.city = city;
    if (pincode) updates.pincode = pincode;
    if (n.gstin) updates.gstin = n.gstin.toUpperCase();
    return updates;
  }

  /* Settings Shop Details form values (ss-* fields) -> core update.
     Blank fields are omitted, never written over saved data. */
  function settingsFormToCoreUpdates(form) {
    var f = form || {}, updates = {};
    function put(key, value) { if (str(value)) updates[key] = str(value); }
    put('name', f.name);
    put('tag', f.tag);
    put('owner_name', f.owner);
    put('phone', f.phone);
    put('wa', f.wa);
    put('email', f.email);
    put('address', f.addr);
    put('city', f.city);
    put('pincode', f.pin);
    if (str(f.gstin)) updates.gstin = str(f.gstin).toUpperCase();
    put('upi', f.upi);
    put('invoice_prefix', f.prefix);
    var counter = parseInt(f.counter, 10);
    if (counter > 0) updates.invoice_counter = counter;
    return updates;
  }

  /* Core update (from Settings) -> pharmacy_profiles patch.
     existingSettings is merged, never replaced, so licence holder /
     pharmacist meta / theme survive a Settings save. */
  function coreUpdatesToPharmacyPatch(updates, existingSettings) {
    var u = updates || {}, patch = {};
    if (str(u.name)) { patch.display_name = str(u.name); patch.legal_name = str(u.name); }
    if (str(u.phone)) patch.phone = str(u.phone);
    if (str(u.wa)) patch.whatsapp = str(u.wa);
    if (str(u.email)) patch.email = str(u.email);
    if (str(u.address)) patch.address_line = str(u.address);
    if (str(u.city)) patch.city = str(u.city);
    if (str(u.pincode)) patch.pincode = str(u.pincode);
    if (str(u.gstin)) patch.gstin = str(u.gstin).toUpperCase();
    if (str(u.owner_name)) {
      patch.settings = Object.assign({}, existingSettings || {},
        { owner_name: str(u.owner_name) });
    }
    return patch;
  }

  /* Settings form prefill from core shop + pharmacy profile.
     Never blank when either source has the value. */
  function coreShopToSettingsForm(shop, pharmacy) {
    var shared = resolveShared(shop, pharmacy), s = shop || {};
    return {
      name: shared.name,
      tag: str(s.tag),
      owner: shared.owner_name,
      phone: shared.phone,
      wa: shared.whatsapp,
      email: shared.email,
      addr: shared.address,
      city: shared.city,
      pin: shared.pincode,
      gstin: shared.gstin,
      upi: str(s.upi),
      prefix: first(s.invoice_prefix, s.prefix),
      counter: s.invoice_counter || 1
    };
  }

  /* Pharmacy UI profile with shared fields resolved against core shop.
     Non-blank pharmacy values are kept (no revert to old core name);
     blanks fill from core. */
  function mergePharmacyProfile(profile, shop) {
    var p = Object.assign({}, profile || {});
    var shared = resolveShared(shop, p);
    p.storeName = shared.name;
    p.ownerName = shared.owner_name;
    p.phone = shared.phone;
    p.whatsapp = shared.whatsapp;
    p.email = shared.email;
    p.premisesAddress = shared.address;
    p.gstin = shared.gstin;
    return p;
  }

  var api = {
    parseAddress: parseAddress,
    normalizePharmacy: normalizePharmacy,
    normalizeShop: normalizeShop,
    resolveShared: resolveShared,
    pharmacyProfileToCoreUpdates: pharmacyProfileToCoreUpdates,
    settingsFormToCoreUpdates: settingsFormToCoreUpdates,
    coreUpdatesToPharmacyPatch: coreUpdatesToPharmacyPatch,
    coreShopToSettingsForm: coreShopToSettingsForm,
    mergePharmacyProfile: mergePharmacyProfile
  };
  global.ProfileSync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
