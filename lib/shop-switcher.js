/* ShopBillPro multi-shop / multi-outlet staff switcher (Batch 5).
   Lists shops the signed-in user OWNS (shops.owner_id = uid, role Admin)
   plus shops they are STAFF in (shop_users active rows, role per shop).
   Switching sets sbp_shop / sbp_shop_id / sbp_role / sbp_is_staff for the
   TARGET shop only and swaps legacy global caches to that shop's scoped
   caches, so numbers never mix across shops (skill rule + SBP-04).
   The sidebar outlet switcher (lib/sidebar-engine.js, not owned here)
   covers owned outlets only and does not set role/is_staff — this module
   is the staff-aware path; dashboard.html wires it. */
(function (global) {
  'use strict';
  var LEGACY_KEYS = ['sbp_bills', 'sbp_customers', 'sbp_expenses', 'sbp_products'];
  function normRole(r) {
    var s = String(r || '').toLowerCase().trim();
    if (s === 'housekeeping') s = 'housekeeper';
    return s;
  }
  /* Merge owned shops + staff links into one switchable list.
     Owned wins over a staff row for the same shop (owner is Admin). */
  function mergeShops(ownedShops, staffRows, shopsById) {
    var byId = {};
    (staffRows || []).forEach(function (r) {
      if (!r || !r.shop_id || r.is_active === false) return;
      var shop = (shopsById || {})[r.shop_id] || r.shop || { id: r.shop_id };
      byId[r.shop_id] = { shop: shop, role: normRole(r.role) || 'viewer', isStaff: true };
    });
    (ownedShops || []).forEach(function (s) {
      if (!s || !s.id) return;
      byId[s.id] = { shop: s, role: 'Admin', isStaff: false };
    });
    return Object.keys(byId).map(function (k) { return byId[k]; })
      .sort(function (a, b) {
        return String(a.shop.name || '').localeCompare(String(b.shop.name || ''));
      });
  }
  /* Swap legacy global caches to the target shop's scoped caches.
     Scoped keys (sbp_bills_<id> etc.) are kept for every shop. */
  function purgeLegacyCaches(storage, targetId) {
    LEGACY_KEYS.forEach(function (k) {
      try { storage.setItem(k, storage.getItem(k + '_' + targetId) || '[]'); } catch (e) {}
    });
    try { storage.removeItem('sbp_pharmacy_demo_v1'); } catch (e) {}
  }
  /* Apply a switch. entry = {shop, role, isStaff} from mergeShops.
     Returns the session values written (for tests / caller logging). */
  function applySwitch(storage, entry) {
    if (!entry || !entry.shop || !entry.shop.id) throw new Error('shop_required');
    var role = entry.isStaff ? (normRole(entry.role) || 'viewer') : 'Admin';
    storage.setItem('sbp_shop', JSON.stringify(entry.shop));
    storage.setItem('sbp_shop_id', String(entry.shop.id));
    storage.setItem('sbp_role', role);
    storage.setItem('sbp_is_staff', entry.isStaff ? '1' : '0');
    purgeLegacyCaches(storage, entry.shop.id);
    return { shopId: String(entry.shop.id), role: role, isStaff: !!entry.isStaff };
  }
  /* Browser: fetch owned + staff shops for the signed-in user. */
  function listMyShops(sb) {
    return sb.auth.getUser().then(function (u) {
      var user = u && u.data && u.data.user;
      if (!user) return [];
      return Promise.all([
        sb.from('shops').select('*').eq('owner_id', user.id),
        sb.from('shop_users').select('shop_id,role,is_active')
          .eq('user_id', user.id).eq('is_active', true)
      ]).then(function (res) {
        var owned = (res[0] && res[0].data) || [];
        var staff = (res[1] && res[1].data) || [];
        var need = staff.map(function (r) { return r.shop_id; })
          .filter(function (id) { return !owned.some(function (s) { return s.id === id; }); });
        if (!need.length) return mergeShops(owned, staff, {});
        return sb.from('shops').select('*').in('id', need).then(function (r2) {
          var byId = {};
          ((r2 && r2.data) || []).forEach(function (s) { byId[s.id] = s; });
          return mergeShops(owned, staff, byId);
        });
      });
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* Browser: render a switcher into el (only when >1 shop), reload on switch. */
  function mount(el, sb, opts) {
    opts = opts || {};
    if (!el || !sb) return Promise.resolve([]);
    return listMyShops(sb).then(function (entries) {
      if (entries.length < 2) { el.innerHTML = ''; return entries; }
      var curId = null;
      try { curId = global.localStorage.getItem('sbp_shop_id'); } catch (e) {}
      el.innerHTML = '<label style="font-size:11px;font-weight:700;opacity:.75">Switch shop</label>' +
        '<select data-sbp-shop-switcher style="width:100%;padding:9px;border-radius:10px;margin-top:4px">' +
        entries.map(function (e, i) {
          return '<option value="' + i + '"' + (String(e.shop.id) === String(curId) ? ' selected' : '') + '>' +
            esc(e.shop.name || 'Shop') + ' — ' + esc(e.isStaff ? e.role : 'Owner') + '</option>';
        }).join('') + '</select>';
      var sel = el.querySelector('[data-sbp-shop-switcher]');
      if (sel) sel.addEventListener('change', function () {
        applySwitch(global.localStorage, entries[Number(sel.value)]);
        if (opts.onSwitch) opts.onSwitch(entries[Number(sel.value)]);
        else global.location.href = opts.dest || 'dashboard.html';
      });
      return entries;
    }).catch(function () { el.innerHTML = ''; return []; });
  }
  var api = { LEGACY_KEYS: LEGACY_KEYS, normRole: normRole, mergeShops: mergeShops,
    purgeLegacyCaches: purgeLegacyCaches, applySwitch: applySwitch,
    listMyShops: listMyShops, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SbpShopSwitcher = api;
})(typeof window !== 'undefined' ? window : globalThis);
