// ShopBill Pro - Role-Based Access Control (RBAC) Guard
(function() {
    // Get the role. If it's missing, treat as 'owner' (the default creator)
    const role = (localStorage.getItem('sbp_role') || 'owner').toLowerCase();
    const path = window.location.pathname.toLowerCase();

    // OWNER / ADMIN BYPASS: They can go anywhere. No restrictions.
    if (role === 'owner' || role === 'admin' || role === 'superadmin' || role === 'manager') {
        return; 
    }

    // Define what pages STAFF roles are allowed to access.
    // Pharmacy roles mirror PHARMACY_ROLE_CODES in lib/pharmacy-wire.js
    // (keep in sync). pharmacy.html itself re-checks the hash section
    // per role, so page-level access here is only the outer gate.
    // NOTE: no page currently includes this guard; sidebar filtering +
    // pharmacy.html section guard are the live UI gates, and RLS is
    // shop-level (UI gates only, not server enforcement).
    const permissions = {
        'pharmacist': ['billing.html', 'bills.html', 'dashboard.html', 'customers.html', 'stock.html', 'pharmacy.html', 'reports.html'],
        'cashier': ['billing.html', 'bills.html', 'dashboard.html', 'customers.html', 'stock.html', 'pharmacy.html'],
        'viewer': ['dashboard.html', 'stock.html', 'reports.html', 'pharmacy.html'],
        'receptionist': ['front-desk.html', 'rooms.html', 'bookings.html', 'dashboard.html', 'folio.html'],
        'kitchen': ['kitchen.html', 'billing.html', 'dashboard.html'],
        'housekeeping': ['housekeeping.html', 'dashboard.html']
    };

    const allowedPages = permissions[role] || [];
    const isAllowed = allowedPages.some(page => path.includes(page));

    if (!isAllowed) {
        alert("🚫 Access Denied: Your role (" + role.toUpperCase() + ") does not have permission to view this page.");
        window.location.href = 'dashboard.html'; 
    }
})();