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
    var r = String(role || '').toLowerCase().trim();
    if (r === 'housekeeping') r = 'housekeeper';
    return r;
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
    var p = String(page || '').toLowerCase().split('/').pop().split('?')[0].split('#')[0];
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
              destinationFor: destinationFor, canAccess: canAccess };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPRoleGuard = api;
  /* Auto-guard in browser only */
  try {
    if (typeof window !== 'undefined' && window.location && typeof localStorage !== 'undefined') {
      var st = localStorage.getItem('sbp_is_staff');
      var isStaff = st === '1' || st === 'true';
      var role = norm(localStorage.getItem('sbp_role') || '');
      var page = window.location.pathname.split('/').pop() || 'dashboard.html';
      if (isStaff && !canAccess(role, page, true)) {
        var shop = {};
        try { shop = JSON.parse(localStorage.getItem('sbp_shop') || '{}'); } catch (e) {}
        var dest = destinationFor(role, shop.shop_type || shop.business_type);
        if (dest !== page) window.location.replace(dest + '?blocked=staff-role');
      }
    }
  } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
