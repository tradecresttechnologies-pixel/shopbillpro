/* ShopBill Pro — staff role page guard (2027-01-02 role-matrix audit,
   batch 4 default-deny). Single source for direct-URL access per staff
   role. Include in <head> of sensitive/work-area pages:
   <script src="lib/auth-guard.js"> (pages/ copies use ../lib/...).
   Runs only for staff sessions (sbp_is_staff 1/true); owner/admin/
   superadmin pass all, manager passes all except subscription
   (plan/billing = owner).
   DEFAULT-DENY: a page not listed in PAGE_ROLES and not in
   PUBLIC_PAGES is owner/manager only for staff. Previously an
   unlisted page was allowed for every staff role, so any new
   sensitive page was open until someone remembered to list it.
   UX layer only — server RLS (migration 118/127) is enforcement. */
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
  function norm(role) {
    var r = String(role || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (r === 'housekeeping') r = 'housekeeper';
    return r;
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
  function canAccess(role, page, isStaff) {
    var r = norm(role);
    var p = normPage(page);
    if (!isStaff) return true; /* owner-class session */
    if (r === 'owner' || r === 'admin' || r === 'superadmin') return true;
    if (r === 'manager') return p !== 'subscription.html';
    if (STAFF_ROLES.indexOf(r) === -1) return p === 'dashboard.html';
    if (PUBLIC_PAGES.indexOf(p) !== -1) return true;
    if (!(p in PAGE_ROLES)) return false; /* unlisted = owner/manager only */
    return PAGE_ROLES[p].indexOf(r) !== -1;
  }
  var api = { STAFF_ROLES: STAFF_ROLES, PAGE_ROLES: PAGE_ROLES,
              PUBLIC_PAGES: PUBLIC_PAGES, norm: norm,
              destinationFor: destinationFor, canAccess: canAccess, normPage: normPage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPRoleGuard = api;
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
      if (isStaff && !canAccess(role, page, true)) {
        var shop = {};
        try { shop = JSON.parse(localStorage.getItem('sbp_shop') || '{}'); } catch (e) {}
        var dest = destinationFor(role, shop.shop_type || shop.business_type);
        /* Never loop: if we are already on the destination (clean or
           .html form), render instead of redirecting again. */
        if (normPage(dest) !== page) {
          var inPages = /\/pages\//.test(window.location.pathname);
          window.location.replace((inPages ? '../' : '') + dest + '?blocked=staff-role');
          return;
        }
      }
      /* Visible blocked notice on the landing page, then strip the
         param so refresh/share never re-triggers it. */
      if (/[?&]blocked=staff-role/.test(window.location.search || '')) {
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.hash);
        } catch (e) {}
        var showBlocked = function () {
          if (!document.body || document.getElementById('sbp-blocked-note')) return;
          var n = document.createElement('div');
          n.id = 'sbp-blocked-note';
          n.setAttribute('role', 'alert');
          n.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99998;max-width:92vw;padding:12px 18px;border-radius:999px;background:#1A1200;color:#FFD98A;font:700 13px sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35);text-align:center';
          n.textContent = 'That page is not available for your role. You are on your home screen.';
          document.body.appendChild(n);
          setTimeout(function () { try { n.remove(); } catch (e) {} }, 6000);
        };
        if (document.readyState === 'loading')
          document.addEventListener('DOMContentLoaded', showBlocked);
        else showBlocked();
      }
    }
  } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
