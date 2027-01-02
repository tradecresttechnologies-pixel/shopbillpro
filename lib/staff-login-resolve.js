/* Staff login resolution (2027-01-02, after 06c5a02 screen test).
   Bug: Team page showed sonu (CASHIER) linked in Sharma Medical Store,
   but cashier login said "Staff account is not linked to a shop".
   Why the two paths disagreed:
   - Team list reads shop_users by shop_id as the OWNER (RLS passes,
     no is_active filter, local cache fallback).
   - Login read shop_users by user_id + is_active=true as the STAFF
     user, then read the shops row as staff. Any of: RLS SELECT not
     covering a staff member's own link/shop row, is_active NULL on a
     legacy row, email-case mismatch, or a row whose user_id points at
     a stale auth id made login fail while Team still showed the row.
   Fix: server RPC sbp_resolve_staff_login (migration 133, SECURITY
   DEFINER) is the primary path — it resolves by auth.uid(), then by
   the AUTHENTICATED user's own email (proven by Supabase Auth, never
   by a typed string), self-heals the link, and returns the shop row.
   Client fallbacks below mirror it for pre-133 databases.
   Safety: email fallback only matches the signed-in account's own
   verified email against a row the shop owner/manager created for
   that email. A typed email is never trusted (emailFmt is only a
   hint and must equal user.email). No row is created from email
   alone; creation still requires invite metadata for that shop.
   MANUAL PERMISSIONS: after the shop/role resolve, effective
   authorities are fetched (RPC sbp_my_permissions when it exists,
   else a permissions field on the resolve RPC, else the role
   preset) and stored as localStorage sbp_permissions JSON array
   beside the canonical sbp_role. This runs on every login and
   session resume (index.html re-resolves staff on resume), so an
   owner's tick/untick takes effect at next login/refresh.
   plans.manage is stripped for staff; owner sessions store all. */
(function (global) {
  'use strict';

  function normEmail(e) { return String(e || '').trim().toLowerCase(); }
  /* One canonical role value everywhere: lowercase, housekeeping ->
     housekeeper. RPC/DB may return 'Cashier'; guard/sidebar compare
     lowercase, so write canonical at the source. */
  function normRole(r) {
    var v = String(r || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (v === 'housekeeping') v = 'housekeeper';
    return v || 'cashier';
  }
  function isInviteStaff(user) {
    var m = (user && user.user_metadata) || {};
    return m.is_staff === true || m.is_staff === 'true';
  }
  function activeRow(r) { return r && r.is_active !== false; } // NULL = legacy active

  /* Fallback catalogue/presets identical to lib/permissions.js;
     window.SBPPermissions wins when loaded (index.html loads it
     before this file). */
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
  /* null = no custom set (use preset); explicit [] = all unticked.
     Same convention as lib/permissions.js normalizeCustom. */
  function normalizePerms(value) {
    if (value == null) return null;
    var v = value;
    if (typeof v === 'string') {
      var s = v.trim();
      if (!s) return null;
      try { v = JSON.parse(s); }
      catch (e) { v = s.split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      var inner = v.permissions != null ? v.permissions
        : v.effective != null ? v.effective
        : v.effective_permissions != null ? v.effective_permissions
        : v.custom != null ? v.custom
        : v.custom_permissions != null ? v.custom_permissions
        : v.grants != null ? v.grants : null;
      if (inner != null) return normalizePerms(inner);
      var keys = Object.keys(v).filter(function (k) { return !!v[k]; });
      /* Full true/false map (sbp_my_permissions) with known keys
         but none true = every authority unticked, not preset. */
      var known = Object.keys(v).some(function (k) {
        return ALL_PERMS.indexOf(k) !== -1; });
      return (keys.length || known) ? keys : null;
    }
    if (Array.isArray(v)) {
      var out = [];
      v.forEach(function (item) {
        var k = typeof item === 'string' ? item
          : item && (item.key || item.permission || item.perm);
        k = String(k || '').trim();
        if (k && out.indexOf(k) === -1) out.push(k);
      });
      return out;
    }
    return null;
  }
  function effectivePerms(role, value) {
    if (isOwnerRole(role)) return ALL_PERMS.slice();
    var custom = normalizePerms(value);
    var base = custom === null ? presetFor(role) : custom;
    return ALL_PERMS.filter(function (k) {
      return k !== 'plans.manage' && base.indexOf(k) !== -1; });
  }
  function withTimeout(promise, ms) {
    return Promise.race([
      Promise.resolve(promise),
      new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('permissions timeout')); }, ms || 4000);
      })
    ]);
  }
  /* Extract an explicit permissions value from an RPC payload, or
     undefined when the payload carries none (pre-135 databases and
     ok-only stubs must fall through to the preset, never to []). */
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
  /* Effective authorities for this staff session. Never throws and
     never blocks login: any failure lands on the role preset. */
  async function fetchPermissions(sb, role, shopId, resolveData) {
    if (isOwnerRole(role)) return ALL_PERMS.slice();
    if (sb && typeof sb.rpc === 'function') {
      var attempts = shopId ? [{ p_shop_id: shopId }, undefined] : [undefined];
      for (var i = 0; i < attempts.length; i++) {
        try {
          var rpc = attempts[i] === undefined
            ? await withTimeout(sb.rpc('sbp_my_permissions'), 4000)
            : await withTimeout(sb.rpc('sbp_my_permissions', attempts[i]), 4000);
          if (rpc && !rpc.error) {
            var got = extractPerms(rpc.data);
            if (got !== undefined) return effectivePerms(role, got);
            break; /* RPC exists but returned no set: preset/resolve field */
          }
        } catch (e) { /* pre-135 or slow: try next, then preset */ }
      }
    }
    var fromResolve = extractPerms(resolveData);
    if (fromResolve !== undefined) return effectivePerms(role, fromResolve);
    return presetFor(role);
  }

  async function resolveStaffLogin(sb, user, emailHint, store) {
    store = store || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!sb || !user || !user.id) return null;
    var meta = user.user_metadata || {};
    var ownEmail = normEmail(user.email);
    // Typed hint is trusted only when it IS the authenticated email.
    var email = ownEmail || (normEmail(emailHint) === ownEmail ? ownEmail : '');
    var shop = null, role = normRole(meta.role), shopId = null;
    var resolveData = null;

    /* 1. Server RPC (migration 133): RLS-proof, self-healing. */
    try {
      var rpc = await sb.rpc('sbp_resolve_staff_login');
      var d = rpc && rpc.data;
      if (!rpc.error && d && d.ok && d.shop && d.shop.id) {
        shop = d.shop; role = normRole(d.role || role); shopId = shop.id;
        resolveData = d; /* may carry a permissions field (135+) */
      }
    } catch (e) { /* pre-133 database: fall through */ }

    /* 2. Claim invite link (124), then direct reads (relaxed). */
    if (!shop) {
      try { await sb.rpc('sbp_claim_staff_link'); } catch (e) {}
      var rows = null;
      try {
        var q = await sb.from('shop_users').select('shop_id,role,is_active')
          .eq('user_id', user.id).limit(5);
        rows = (q.data || []).filter(activeRow);
      } catch (e) {}
      if ((!rows || !rows.length) && email) {
        try {
          var q2 = await sb.from('shop_users').select('shop_id,role,is_active,email')
            .ilike('email', email).limit(5);
          rows = (q2.data || []).filter(function (r) {
            return activeRow(r) && normEmail(r.email) === email;
          });
        } catch (e) {}
      }
      if (rows && rows.length) { shopId = rows[0].shop_id; role = normRole(rows[0].role || role); }
      if (!shopId && isInviteStaff(user) && meta.shop_id) shopId = meta.shop_id;
      if (!shopId) return null;
      try {
        var s = await sb.from('shops').select('*').eq('id', shopId).limit(1);
        if (s.data && s.data.length) shop = s.data[0];
      } catch (e) {}
      if (!shop) return null;
    }

    /* Effective manual permissions for this login/resume. Fetched
       after shop+role are known; failure = role preset, never a
       blocked login. Stored beside the canonical role. */
    var permissions = await fetchPermissions(sb, role, shopId || shop.id, resolveData);
    if (store) {
      store.setItem('sbp_shop', JSON.stringify(shop));
      store.setItem('sbp_shop_id', shop.id);
      store.setItem('sbp_role', role);
      store.setItem('sbp_permissions', JSON.stringify(permissions));
      store.setItem('sbp_is_staff', '1');
      store.removeItem('sbp_pending_shop');
    }
    return { shop: shop, role: role, permissions: permissions };
  }

  var api = { resolveStaffLogin: resolveStaffLogin, isInviteStaff: isInviteStaff,
              normEmail: normEmail, normRole: normRole,
              ALL_PERMS: ALL_PERMS, presetFor: presetFor,
              normalizePerms: normalizePerms, effectivePerms: effectivePerms,
              fetchPermissions: fetchPermissions };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPStaffLogin = api;
})(typeof window !== 'undefined' ? window : globalThis);
