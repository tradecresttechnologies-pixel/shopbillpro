/* ShopBill Pro — staff role page guard (2027-01-02 role-matrix audit,
   batch 4 default-deny; manual permissions enforcement added same day).
   Single source for direct-URL access per staff role. Include in
   <head> of sensitive/work-area pages:
   <script src="lib/auth-guard.js"> (pages/ copies use ../lib/...).
   Runs only for staff sessions (sbp_is_staff 1/true); owner/admin/
   superadmin pass all, manager passes all except subscription
   (plan/billing = owner, plans.manage is never grantable to staff).
   MANUAL PERMISSIONS: effective authorities are stored at login in
   localStorage sbp_permissions (JSON array; see
   lib/staff-login-resolve.js). A page opens when the role preset
   allows it OR a granted authority beyond the preset covers it
   (cashier + reports.sales opens Reports). Unticking an authority
   that IS in the role preset revokes its pages (cashier without
   stock.view loses Stock). Areas the catalogue preset does not
   govern (cashier tables/enquiries, kitchen menu, viewer bills)
   stay on the role preset, so existing staff see no change.
   DEFAULT-DENY: a page not listed in PAGE_ROLES and not in
   PUBLIC_PAGES is owner/manager only for staff. Previously an
   unlisted page was allowed for every staff role, so any new
   sensitive page was open until someone remembered to list it.
   UX layer only — server RLS (migration 118/127/135) is enforcement. */
(function (global) {
  'use strict';
  var STAFF_ROLES = ['manager','pharmacist','cashier','viewer','receptionist','kitchen','housekeeper'];
  /* Fitting roles stylist/doctor/teacher are NOT staff roles yet:
     sbp_link_staff (127) rejects them and 118 RLS write lists exclude
     them, so such a login could not do daily work. Parked (batch 4). */
  /* page -> staff roles allowed (manager handled separately) */
  var PAGE_ROLES = {
    'website-builder.html': [],
    'marketing.html': [],
    'settings.html': [],
    'team.html': [],
    'authorized-users.html': [],
    'audit-log.html': [],
    'pos-admin.html': [],
    'subscription.html': [], /* owner only, manager blocked too */
    'bill-templates.html': [],
    'compliance.html': [], /* hospitality compliance docs: owner/manager */
    'reports.html': ['pharmacist','viewer'],
    'restaurant-reports.html': ['pharmacist','viewer'],
    'reports-engine.html': ['pharmacist','viewer'],
    'supplier.html': ['pharmacist'],
    'cash-register.html': ['cashier','receptionist'],
    'wa-center.html': ['receptionist'],
    'pharmacy.html': ['pharmacist','cashier','viewer'],
    'kitchen.html': ['kitchen'],
    'running-order.html': ['cashier','receptionist','kitchen'],
    'front-desk.html': ['receptionist','cashier'],
    'walk-in.html': ['receptionist','cashier'],
    'rooms.html': ['receptionist','cashier'],
    'bookings.html': ['receptionist','cashier'],
    'folio.html': ['receptionist','cashier'],
    'housekeeping.html': ['housekeeper'],
    'tables.html': ['cashier','receptionist'],
    'reservations.html': ['cashier','receptionist'],
    'menu.html': ['cashier','receptionist','kitchen'],
    'billing.html': ['pharmacist','cashier','receptionist'],
    'bills.html': ['pharmacist','cashier','viewer','receptionist'],
    'customers.html': ['pharmacist','cashier','receptionist'],
    'stock.html': ['pharmacist','cashier','viewer'],
    'dashboard.html': ['pharmacist','cashier','viewer','receptionist'],
    /* batch 4: previously unguarded work pages */
    'appointments.html': ['cashier','receptionist'],
    'services.html': ['cashier','receptionist'],
    'recurring.html': ['cashier','receptionist'],
    'loyalty.html': ['cashier','receptionist'],
    'customer-history.html': ['pharmacist','cashier','receptionist','viewer'],
    /* overall-final new pages */
    'reminders.html': ['pharmacist','cashier','receptionist'],
    'enquiries.html': ['pharmacist','cashier','receptionist','viewer'],
    'purchase.html': ['pharmacist']
  };
  /* Public / no-staff-data pages every staff role may open. Anything
     else unlisted (admin-*, backups, future sensitive pages) is
     owner/manager only — default-deny. */
  var PUBLIC_PAGES = ['index.html','support.html','bill.html',
    'qr-menu.html','guest-portal.html','pharmacy-public.html',
    's.html','domain-router.html','shopbillpro_website.html'];
  /* Page -> manual authorities (any-of) that can open it beyond the
     role preset, and whose preset revocation closes it. Pages with
     no entry (dashboard, support, unlisted) stay role-only. */
  var PAGE_PERMS = {
    'website-builder.html': ['website.manage'],
    'marketing.html': ['marketing.manage'],
    'settings.html': ['settings.manage'],
    'team.html': ['team.invite','team.permissions'],
    'authorized-users.html': ['team.permissions'],
    'audit-log.html': ['settings.manage'],
    'pos-admin.html': ['settings.manage'],
    'subscription.html': ['plans.manage'], /* owner only regardless */
    'bill-templates.html': ['settings.manage'],
    'compliance.html': ['settings.manage'],
    'reports.html': ['reports.sales','reports.gst'],
    'restaurant-reports.html': ['reports.sales'],
    'reports-engine.html': ['reports.sales','reports.gst'],
    'supplier.html': ['stock.purchase'],
    'cash-register.html': ['settings.manage'],
    'wa-center.html': ['marketing.manage'],
    'pharmacy.html': ['pharmacy.prescription','pharmacy.registers','stock.ai'],
    'kitchen.html': ['restaurant.tables'],
    'running-order.html': ['restaurant.tables'],
    'front-desk.html': ['hotel.frontdesk'],
    'walk-in.html': ['hotel.frontdesk'],
    'rooms.html': ['hotel.frontdesk'],
    'bookings.html': ['hotel.frontdesk'],
    'folio.html': ['hotel.frontdesk'],
    'housekeeping.html': ['hotel.housekeeping'],
    'tables.html': ['restaurant.tables'],
    'reservations.html': ['restaurant.tables'],
    'menu.html': ['restaurant.menu'],
    'billing.html': ['billing.create'],
    'bills.html': ['billing.create'],
    'customers.html': ['customers.view'],
    'stock.html': ['stock.view'],
    'appointments.html': ['appointments.manage'],
    'services.html': ['appointments.manage'],
    'recurring.html': ['recurring.manage'],
    'loyalty.html': ['marketing.manage'],
    'customer-history.html': ['customers.view'],
    'reminders.html': ['reminders.send'],
    'enquiries.html': ['enquiries.manage'],
    'purchase.html': ['stock.purchase']
  };
  /* Fallback catalogue/presets, identical to lib/permissions.js
     (sibling-owned). Most pages load this guard in <head> before
     permissions.js, so enforcement must not depend on it; when
     window.SBPPermissions is present it wins. */
  var ALL_PERMS = ['billing.create','billing.edit','billing.void',
    'billing.discount','billing.khata_settle','stock.view','stock.edit',
    'stock.purchase','stock.ai','customers.view','customers.edit',
    'reports.sales','reports.gst','reports.profit','pharmacy.registers',
    'pharmacy.prescription','pharmacy.publish_stock','website.manage',
    'marketing.manage','team.invite','team.permissions','settings.manage',
    'plans.manage','hotel.frontdesk','hotel.housekeeping',
    'restaurant.tables','restaurant.menu','appointments.manage',
    'recurring.manage','enquiries.manage','reminders.send'];
  var PERM_LABELS = {
    'billing.create':'Create bills','billing.edit':'Edit bills',
    'billing.void':'Void / cancel bills','billing.discount':'Give discount',
    'billing.khata_settle':'Settle khata (udhaar)','stock.view':'View stock',
    'stock.edit':'Add / edit items','stock.purchase':'Purchase entry',
    'stock.ai':'AI stock update (photo/scan)','customers.view':'View customers',
    'customers.edit':'Add / edit customers','reports.sales':'Sales reports',
    'reports.gst':'GST reports','reports.profit':'Profit reports',
    'pharmacy.registers':'Registers (H1 / prescription)',
    'pharmacy.prescription':'Prescription billing',
    'pharmacy.publish_stock':'Publish stock on website',
    'website.manage':'Manage shop website','marketing.manage':'Marketing & offers',
    'team.invite':'Invite staff','team.permissions':'Edit staff access',
    'settings.manage':'Shop settings',
    'plans.manage':'Plan & subscription (owner only)',
    'hotel.frontdesk':'Front desk / rooms','hotel.housekeeping':'Housekeeping',
    'restaurant.tables':'Tables & KOT','restaurant.menu':'Edit menu',
    'appointments.manage':'Manage appointments',
    'recurring.manage':'Recurring fees','enquiries.manage':'Manage enquiries',
    'reminders.send':'Send reminders'
  };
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
  function norm(role) {
    var r = String(role || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (r === 'housekeeping') r = 'housekeeper';
    return r;
  }
  function isOwnerRole(role) {
    var r = norm(role);
    return r === 'owner' || r === 'admin' || r === 'superadmin' || r === 'super_admin';
  }
  function presetFor(role) {
    var r = norm(role);
    if (isOwnerRole(r)) r = 'owner';
    try {
      var P = global.SBPPermissions;
      if (P && typeof P.presetFor === 'function') {
        var p = P.presetFor(r);
        if (Array.isArray(p) && (p.length || !FALLBACK_PRESETS[r])) return p.slice();
      }
    } catch (e) {}
    return (FALLBACK_PRESETS[r] || []).slice();
  }
  /* Normalize a permissions value to an array, or null for "no
     custom set — use the role preset" (absent / empty object, the
     lib/permissions.js convention). An explicit empty array means
     every authority was unticked. Accepts array, JSON string,
     comma string, {key:true} map, {permissions|effective|custom|
     grants:[...]} wrapper, and [{permission:key}] rows. */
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
        : v.custom != null ? v.custom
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
  /* Effective authorities: owner = all; explicit stored set wins
     (plans.manage stripped for staff); otherwise the role preset. */
  function effectivePerms(role, value) {
    if (isOwnerRole(role)) return ALL_PERMS.slice();
    var custom = normalizePerms(value);
    var base = custom === null ? presetFor(role) : custom;
    return ALL_PERMS.filter(function (k) {
      return k !== 'plans.manage' && base.indexOf(k) !== -1; });
  }
  function storedPerms() {
    try {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem('sbp_permissions');
    } catch (e) { return null; }
  }
  function hasPerm(role, perm, value) {
    if (perm === 'plans.manage') return isOwnerRole(role);
    return effectivePerms(role, value === undefined ? storedPerms() : value)
      .indexOf(perm) !== -1;
  }
  /* Granted-access summary for dashboard/settings (they render it;
     this guard only supplies the data). No-arg reads the stored
     session; opts {role, permissions, isStaff, lang} overrides for
     tests/preview. Returns labels + count, never throws. */
  function myAccessSummary(opts) {
    opts = opts || {};
    var role = norm(opts.role), isStaff = opts.isStaff, value = opts.permissions;
    try {
      if (typeof localStorage !== 'undefined') {
        if (!role) role = norm(localStorage.getItem('sbp_role') || '');
        if (isStaff === undefined) {
          var st = localStorage.getItem('sbp_is_staff');
          isStaff = st === '1' || st === 'true';
        }
        if (value === undefined) value = localStorage.getItem('sbp_permissions');
      }
    } catch (e) {}
    var owner = isOwnerRole(role) || (!role && !isStaff);
    var perms = owner ? ALL_PERMS.slice()
      : effectivePerms(role, value).filter(function (k) {
          return ALL_PERMS.indexOf(k) !== -1;
        });
    var lang = opts.lang;
    if (!lang) {
      try { lang = (typeof localStorage !== 'undefined' &&
        localStorage.getItem('sbp_lang') === 'hi') ? 'hi' : 'en'; }
      catch (e) { lang = 'en'; }
    }
    var labels = perms.map(function (k) {
      try {
        var P = global.SBPPermissions;
        if (P && typeof P.label === 'function') return P.label(k, lang);
      } catch (e) {}
      return PERM_LABELS[k] || k;
    });
    var roleLabel = owner ? 'Owner'
      : role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Staff';
    return {
      role: owner ? 'owner' : role, isStaff: !!isStaff && !owner,
      permissions: perms, labels: labels,
      count: perms.length, total: ALL_PERMS.length,
      summary: roleLabel + ' • ' + perms.length + ' of ' + ALL_PERMS.length +
        ' access authorities'
    };
  }
  /* Clean URLs: the host 308-redirects /dashboard.html -> /dashboard,
     so pathname has NO .html. The guard previously compared 'dashboard'
     against PAGE_ROLES keys ('dashboard.html'), default-denied every
     staff role on every clean-URL page, and redirected to
     dashboard.html?blocked=staff-role — which 308s back to
     /dashboard?blocked=staff-role and re-blocked forever (blank page,
     Vinay cashier screenshot 2027-01-02). Normalize page names to the
     .html form at read AND compare. */
  function normPage(page) {
    var p = String(page || '').toLowerCase().split('?')[0].split('#')[0].split('/').pop();
    if (!p) return 'dashboard.html';
    if (p.indexOf('.') === -1) p += '.html';
    return p;
  }
  function destinationFor(role, shopType) {
    var r = norm(role);
    if (r === 'housekeeper') return 'housekeeping.html';
    if (r === 'kitchen') return 'kitchen.html';
    if (r === 'receptionist') {
      var t = String(shopType || '').toLowerCase();
      if (['hotel','homestay','pg_hostel','banquet','hospitality','day_room','resort','lodge'].indexOf(t) !== -1)
        return 'front-desk.html';
    }
    return 'dashboard.html';
  }
  /* permissions: optional effective set (array/JSON/map). Omitted =
     read stored sbp_permissions; absent stored set = role preset,
     which reproduces the pre-manual-permissions behaviour exactly. */
  function canAccess(role, page, isStaff, permissions) {
    var r = norm(role);
    var p = normPage(page);
    if (!isStaff) return true; /* owner-class session */
    if (isOwnerRole(r)) return true;
    if (p === 'subscription.html') return false; /* plans = owner only */
    if (PUBLIC_PAGES.indexOf(p) !== -1) return true;
    if (STAFF_ROLES.indexOf(r) === -1) return p === 'dashboard.html';
    var roleAllowed = r === 'manager' ? true
      : (p in PAGE_ROLES) && PAGE_ROLES[p].indexOf(r) !== -1;
    var pagePerms = PAGE_PERMS[p];
    if (!pagePerms) return roleAllowed; /* dashboard/unlisted: role only */
    var preset = presetFor(r);
    var effective = effectivePerms(r,
      permissions === undefined ? storedPerms() : permissions);
    /* Custom grant beyond the preset opens the page. */
    var granted = pagePerms.some(function (k) {
      return effective.indexOf(k) !== -1 && preset.indexOf(k) === -1;
    });
    if (granted) return true;
    if (!roleAllowed) return false;
    /* Unticking every preset authority governing this page closes
       it; pages the preset does not govern stay on the role. */
    var governing = pagePerms.filter(function (k) {
      return preset.indexOf(k) !== -1;
    });
    if (governing.length && governing.every(function (k) {
      return effective.indexOf(k) === -1;
    })) return false;
    return true;
  }
  var api = { STAFF_ROLES: STAFF_ROLES, PAGE_ROLES: PAGE_ROLES,
              PAGE_PERMS: PAGE_PERMS, PUBLIC_PAGES: PUBLIC_PAGES,
              ALL_PERMS: ALL_PERMS, norm: norm, isOwnerRole: isOwnerRole,
              presetFor: presetFor, normalizePerms: normalizePerms,
              effectivePerms: effectivePerms, hasPerm: hasPerm,
              myAccessSummary: myAccessSummary,
              destinationFor: destinationFor, canAccess: canAccess, normPage: normPage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPRoleGuard = api;
  global.SBPMyAccessSummary = myAccessSummary;
  /* Auto-guard in browser only */
  try {
    if (typeof window !== 'undefined' && window.location && typeof localStorage !== 'undefined') {
      var st = localStorage.getItem('sbp_is_staff');
      var isStaff = st === '1' || st === 'true';
      var role = norm(localStorage.getItem('sbp_role') || '');
      var page = normPage(window.location.pathname);
      /* Heal a non-canonical stored role ('Cashier', 'Housekeeping')
         so every other reader sees the one canonical value. */
      if (isStaff && role && localStorage.getItem('sbp_role') !== role) {
        try { localStorage.setItem('sbp_role', role); } catch (e) {}
      }
      var showBlocked = function () {
        if (typeof document === 'undefined' || !document.body ||
            document.getElementById('sbp-blocked-note')) return;
        var n = document.createElement('div');
        n.id = 'sbp-blocked-note';
        n.setAttribute('role', 'alert');
        n.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99998;max-width:92vw;padding:12px 18px;border-radius:999px;background:#1A1200;color:#FFD98A;font:700 13px sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35);text-align:center';
        n.textContent = 'That page is not available for your role. You are on your home screen.';
        document.body.appendChild(n);
        setTimeout(function () { try { n.remove(); } catch (e) {} }, 6000);
      };
      var queueBlocked = function () {
        if (typeof document !== 'undefined' && document.readyState === 'loading')
          document.addEventListener('DOMContentLoaded', showBlocked);
        else showBlocked();
      };
      if (isStaff && !canAccess(role, page, true)) {
        var shop = {};
        try { shop = JSON.parse(localStorage.getItem('sbp_shop') || '{}'); } catch (e) {}
        var dest = destinationFor(role, shop.shop_type || shop.business_type);
        /* Never loop: if we are already on the destination (clean or
           .html form), render instead of redirecting again — but
           still show the notice, never a silent blank/confusing page. */
        if (normPage(dest) !== page) {
          var inPages = /\/pages\//.test(window.location.pathname);
          window.location.replace((inPages ? '../' : '') + dest + '?blocked=staff-role');
          return;
        }
        queueBlocked();
      }
      /* Visible blocked notice on the landing page, then strip the
         param so refresh/share never re-triggers it. */
      if (/[?&]blocked=staff-role/.test(window.location.search || '')) {
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.hash);
        } catch (e) {}
        queueBlocked();
      }
    }
  } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
