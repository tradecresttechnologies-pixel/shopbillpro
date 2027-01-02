/* ShopBillPro global data-load context + diagnostics (2027-01-02).
   Screen bug: "kahi bhi data nahi dikh rha" — data nowhere, all pages,
   refresh loop already stopped. Audit findings (code-proven):
   1. Every page trusts localStorage sbp_shop_id and silently queries
      it (or skips the fetch when missing). Login picked the owner
      shop with .limit(1) and NO order; dashboard sync picked
      shops[0] unordered. An owner with several shops (Sharma +
      restaurant + test shops) can land on an EMPTY shop, and then
      every page correctly queries the wrong shop and shows nothing.
   2. Query errors were swallowed on dashboard/team/stock/reports/
      billing/reminders (data destructured, error ignored;
      fetchAllBills returned null). RLS/session/network failure looked
      exactly like "no data".
   3. No timeout anywhere: a hanging query left skeletons forever and
      dashboard dedupe made Retry return the same hanging promise.
   Fix: one shared context resolver (saved shop wins if still owned/
   staff, else OLDEST owned shop — deterministic, the original shop),
   typed errors with a screenshot-safe support code (query + error
   code only, no secrets/PII), and bounded timeouts.
   MANUAL PERMISSIONS: ensureContext is the session-resume path on
   data pages, so it also quietly re-fetches effective authorities
   (sbp_my_permissions, else resolve-RPC field, else role preset;
   owner = all) into localStorage sbp_permissions. A permission
   change therefore lands at next login/refresh without ever
   blocking or blanking the page when the RPC is absent/slow. */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function errCode(error) {
    if (!error) return 'unknown';
    return String(error.code || error.status || 'error')
      .replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 24) || 'error';
  }
  /* Support code Vinay can screenshot: query name + error code only. */
  function supportCode(query, error) {
    var q = String(query || 'data').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 32);
    return 'SBP-DL-' + q + '-' + errCode(error);
  }
  function classify(error) {
    var m = String((error && error.message) || error || '');
    var c = errCode(error);
    if (/timeout|timed out/i.test(m) || c === 'timeout')
      return 'The server took too long to answer. Check internet and tap Retry.';
    if (/jwt|token|session|not authenticated|401/i.test(m + ' ' + c))
      return 'Your login session has expired. Log out and log in again.';
    if (/row-level security|permission denied|42501|403/i.test(m + ' ' + c))
      return 'This login does not have permission to read this shop data. Log in with the owner account.';
    if (/fetch|network|failed to load|offline/i.test(m))
      return 'Internet connection problem. Check connection and tap Retry.';
    if (/no_shop|not_linked|shop_not_found/i.test(m + ' ' + c))
      return 'No shop is linked to this login. Log out and log in again; if it repeats, contact support with the code below.';
    return 'Data could not load from the server. Tap Retry; if it repeats, contact support with the code below.';
  }
  function typedError(query, error) {
    var e = new Error(classify(error));
    e.query = query; e.code = errCode(error);
    e.supportCode = supportCode(query, error);
    e.cause = error;
    return e;
  }
  /* Throw a typed error when a Supabase result carries an error. */
  function orThrow(res, query) {
    if (res && res.error) throw typedError(query, res.error);
    return res ? res.data : null;
  }
  function withTimeout(promise, ms, query) {
    var limit = ms || 15000;
    return Promise.race([
      Promise.resolve(promise),
      new Promise(function (_, reject) {
        setTimeout(function () {
          reject(typedError(query || 'data',
            { code: 'timeout', message: 'timeout after ' + limit + 'ms' }));
        }, limit);
      })
    ]);
  }
  /* Deterministic shop pick: saved shop if still in the list, else the
     OLDEST shop (created_at asc, id tiebreak) — never unordered [0]. */
  function pickShop(shops, savedId) {
    var list = (shops || []).filter(function (s) { return s && s.id; });
    if (!list.length) return null;
    if (savedId) {
      var saved = list.filter(function (s) {
        return String(s.id) === String(savedId);
      })[0];
      if (saved) return saved;
    }
    return list.slice().sort(function (a, b) {
      var at = String(a.created_at || ''), bt = String(b.created_at || '');
      if (at !== bt) return at < bt ? -1 : 1;
      return String(a.id) < String(b.id) ? -1 : 1;
    })[0];
  }
  function isStaffSession(storage, user) {
    var st = storage && storage.getItem('sbp_is_staff');
    if (st === '1' || st === 'true') return true;
    var m = (user && user.user_metadata) || {};
    return m.is_staff === true || m.is_staff === 'true';
  }
  function normRole(r) {
    var v = String(r || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (v === 'housekeeping') v = 'housekeeper';
    return v;
  }
  function writeContext(storage, shop, role, isStaff) {
    if (!storage || !shop || !shop.id) return;
    storage.setItem('sbp_shop', JSON.stringify(shop));
    storage.setItem('sbp_shop_id', String(shop.id));
    if (role) storage.setItem('sbp_role', isStaff ? (normRole(role) || 'cashier') : role);
    storage.setItem('sbp_is_staff', isStaff ? '1' : '0');
  }
  /* Fallback catalogue/presets identical to lib/permissions.js;
     window.SBPPermissions / SBPStaffLogin win when loaded. */
  var ALL_PERMS = ['billing.create','billing.edit','billing.void',
    'billing.discount','billing.khata_settle','stock.view','stock.edit',
    'stock.purchase','stock.ai','customers.view','customers.edit',
    'reports.sales','reports.gst','reports.profit','pharmacy.registers',
    'pharmacy.prescription','pharmacy.publish_stock','website.manage',
    'marketing.manage','team.invite','team.permissions','settings.manage',
    'plans.manage','hotel.frontdesk','hotel.housekeeping',
    'restaurant.tables','restaurant.menu','appointments.manage',
    'recurring.manage','enquiries.manage','reminders.send'];
  var FALLBACK_PRESETS = {
    owner: ALL_PERMS.slice(),
    manager: ALL_PERMS.filter(function (k) { return k !== 'plans.manage'; }),
    cashier: ['billing.create','billing.discount','customers.view',
      'customers.edit','stock.view','pharmacy.prescription','reminders.send'],
    pharmacist: ['billing.create','stock.view','stock.edit','stock.purchase',
      'stock.ai','pharmacy.registers','pharmacy.prescription',
      'pharmacy.publish_stock','customers.view','customers.edit',
      'reports.sales','reminders.send'],
    viewer: ['stock.view','customers.view','reports.sales'],
    receptionist: ['billing.create','customers.view','customers.edit',
      'hotel.frontdesk','appointments.manage','enquiries.manage','reminders.send'],
    kitchen: ['restaurant.tables'],
    housekeeper: ['hotel.housekeeping']
  };
  function isOwnerRole(role) {
    var r = normRole(role);
    return r === 'owner' || r === 'admin' || r === 'superadmin' || r === 'super_admin';
  }
  function presetFor(role) {
    var r = isOwnerRole(role) ? 'owner' : normRole(role);
    try {
      var P = global.SBPPermissions;
      if (P && typeof P.presetFor === 'function') {
        var p = P.presetFor(r);
        if (Array.isArray(p) && (p.length || !FALLBACK_PRESETS[r])) return p.slice();
      }
    } catch (e) {}
    return (FALLBACK_PRESETS[r] || []).slice();
  }
  function extractPerms(data) {
    if (data == null) return undefined;
    /* Bare [] is a stub/module-style return, not proof every
       authority was unticked; only an explicit wrapper field
       ({permissions: []}) means an empty effective set. */
    if (Array.isArray(data)) return data.length ? data : undefined;
    if (typeof data === 'object') {
      if (data.ok === false) return undefined;
      var fields = ['permissions','effective','effective_permissions',
                    'custom','custom_permissions','grants'];
      for (var i = 0; i < fields.length; i++)
        if (data[fields[i]] != null) return data[fields[i]];
    }
    return undefined;
  }
  function effectivePerms(role, value) {
    if (isOwnerRole(role)) return ALL_PERMS.slice();
    try {
      var L = global.SBPStaffLogin;
      if (L && typeof L.effectivePerms === 'function')
        return L.effectivePerms(role, value);
    } catch (e) {}
    if (value == null) return presetFor(role);
    var v = value;
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { v = v.split(','); }
    }
    var list = Array.isArray(v) ? v
      : (v && typeof v === 'object'
          ? Object.keys(v).filter(function (k) { return !!v[k]; }) : []);
    if (!Array.isArray(v) && v && typeof v === 'object' && !list.length &&
        !Object.keys(v).some(function (k) { return ALL_PERMS.indexOf(k) !== -1; }))
      return presetFor(role); /* empty map = no custom set; all-false map = [] */
    var picked = [];
    list.forEach(function (item) {
      var k = String(typeof item === 'string' ? item
        : (item && (item.key || item.permission || item.perm)) || '').trim();
      if (k && picked.indexOf(k) === -1) picked.push(k);
    });
    return ALL_PERMS.filter(function (k) {
      return k !== 'plans.manage' && picked.indexOf(k) !== -1; });
  }
  function storePermissions(storage, role, permissions) {
    if (!storage) return permissions;
    try { storage.setItem('sbp_permissions', JSON.stringify(permissions)); }
    catch (e) {}
    return permissions;
  }
  /* Quiet permission refresh for session resume. Never throws:
     RPC absent/slow/error -> resolve-field value -> role preset.
     Owner always stores the full catalogue. Returns the stored
     effective array. */
  async function refreshPermissions(sb, storage, role, shopId, resolveData, timeoutMs) {
    var r = normRole(role) || 'cashier';
    if (isOwnerRole(role))
      return storePermissions(storage, role, ALL_PERMS.slice());
    if (sb && typeof sb.rpc === 'function') {
      var attempts = shopId ? [{ p_shop_id: shopId }, undefined] : [undefined];
      for (var i = 0; i < attempts.length; i++) {
        try {
          var rpc = attempts[i] === undefined
            ? await withTimeout(sb.rpc('sbp_my_permissions'),
                Math.min(timeoutMs || 4000, 4000), 'my-permissions')
            : await withTimeout(sb.rpc('sbp_my_permissions', attempts[i]),
                Math.min(timeoutMs || 4000, 4000), 'my-permissions');
          if (rpc && !rpc.error) {
            var got = extractPerms(rpc.data);
            if (got !== undefined)
              return storePermissions(storage, r, effectivePerms(r, got));
            break;
          }
        } catch (e) { /* quiet: fall through to preset */ }
      }
    }
    var fromResolve = extractPerms(resolveData);
    return storePermissions(storage, r,
      fromResolve !== undefined ? effectivePerms(r, fromResolve) : presetFor(r));
  }
  /* Resolve the ONE shop context every page must query.
     Staff: server RPC (133) is authoritative. Owner: owned shops,
     saved-or-oldest pick. No owned shop: staff RPC fallback.
     Throws typedError('shop-context'|'session', ...) on failure —
     callers show the error box instead of silent empty data. */
  async function ensureContext(sb, storage, opts) {
    opts = opts || {};
    storage = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!sb) throw typedError('supabase-client', { code: 'no_client', message: 'no client' });
    var sessRes = await withTimeout(sb.auth.getSession(), opts.timeoutMs, 'session');
    var session = sessRes && sessRes.data ? sessRes.data.session : null;
    if (!session || !session.user)
      throw typedError('session', { code: 'no_session', message: 'not authenticated' });
    var user = session.user;
    var savedId = storage ? storage.getItem('sbp_shop_id') : null;

    async function staffPath() {
      var rpc = await withTimeout(sb.rpc('sbp_resolve_staff_login'),
        opts.timeoutMs, 'staff-login');
      var d = rpc && rpc.data;
      if (rpc && rpc.error) throw typedError('staff-login', rpc.error);
      if (d && d.ok && d.shop && d.shop.id) {
        var staffRole = normRole(d.role) || 'cashier';
        writeContext(storage, d.shop, staffRole, true);
        /* Session resume: quietly refresh manual permissions so a
           tick/untick lands on this refresh, not only next login. */
        var perms = await refreshPermissions(sb, storage, staffRole,
          d.shop.id, d, opts.timeoutMs);
        return { shop: d.shop, shopId: String(d.shop.id),
                 role: staffRole, isStaff: true, user: user,
                 permissions: perms, source: 'staff-rpc' };
      }
      return null;
    }

    if (isStaffSession(storage, user)) {
      var staff = await staffPath();
      if (staff) return staff;
      throw typedError('shop-context', { code: 'not_linked', message: 'not_linked' });
    }
    var owned;
    try {
      var ownedRes = await withTimeout(
        sb.from('shops').select('*').eq('owner_id', user.id)
          .order('created_at', { ascending: true }),
        opts.timeoutMs, 'shops');
      owned = orThrow(ownedRes, 'shops') || [];
    } catch (shopsErr) {
      /* Never silently fall back to an empty "My Business" shop when
         a real saved shop exists: keep it, surface the failure. */
      var savedShop = null;
      try { savedShop = JSON.parse(storage.getItem('sbp_shop') || 'null'); } catch (e) {}
      if (savedShop && savedShop.id) {
        storePermissions(storage, 'Admin', ALL_PERMS.slice()); /* owner = all */
        return { shop: savedShop, shopId: String(savedShop.id),
                 role: (storage.getItem('sbp_role') || 'Admin'),
                 isStaff: false, user: user, permissions: ALL_PERMS.slice(),
                 source: 'saved-fallback', warning: shopsErr };
      }
      throw shopsErr;
    }
    if (owned.length) {
      var shop = pickShop(owned, savedId);
      var role = (storage && storage.getItem('sbp_role')) || 'Admin';
      writeContext(storage, shop, role === 'Admin' ? 'Admin' : role, false);
      storePermissions(storage, 'Admin', ALL_PERMS.slice()); /* owner = all */
      if (storage) storage.setItem('sbp_outlets', JSON.stringify(owned));
      return { shop: shop, shopId: String(shop.id), role: 'Admin',
               isStaff: false, user: user, permissions: ALL_PERMS.slice(),
               source: 'owner',
               changed: String(savedId || '') !== String(shop.id) };
    }
    var linked = await staffPath();
    if (linked) return linked;
    throw typedError('shop-context', { code: 'no_shop', message: 'no_shop' });
  }
  /* Visible error box with support code + manual Retry. Never a
     silent skeleton/empty state. Returns the element. */
  function showError(el, query, error, onRetry) {
    if (!el || typeof document === 'undefined') return null;
    var code = (error && error.supportCode) || supportCode(query, error);
    var msg = (error && error.query) ? error.message : classify(error);
    var box = document.createElement('div');
    box.setAttribute('data-sbp-data-error', code);
    box.setAttribute('role', 'alert');
    box.style.cssText = 'padding:16px;border:1px solid rgba(239,68,68,.5);' +
      'border-radius:14px;margin:12px 0;font-size:13px;line-height:1.6;text-align:left';
    box.innerHTML = '<strong>Data could not load.</strong> ' + esc(msg) +
      '<div style="margin-top:6px;opacity:.75;font-size:12px">Support code: <strong>' +
      esc(code) + '</strong> — screenshot this if it repeats.</div>';
    if (onRetry) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = 'Retry';
      b.style.cssText = 'margin-top:10px;padding:8px 18px;border-radius:999px;border:none;' +
        'font-weight:800;cursor:pointer;background:linear-gradient(135deg,#F5A623,#FF8A00);color:#1A1200';
      b.addEventListener('click', function () { box.remove(); onRetry(); });
      box.appendChild(b);
    }
    el.innerHTML = '';
    el.appendChild(box);
    return box;
  }

  var api = { supportCode: supportCode, classify: classify,
    typedError: typedError, orThrow: orThrow, withTimeout: withTimeout,
    pickShop: pickShop, isStaffSession: isStaffSession,
    writeContext: writeContext, ensureContext: ensureContext, normRole: normRole,
    ALL_PERMS: ALL_PERMS, presetFor: presetFor,
    effectivePerms: effectivePerms, refreshPermissions: refreshPermissions,
    showError: showError };
  global.SbpDataLoad = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
