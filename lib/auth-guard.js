// ShopBill Pro - Role-Based Access Control (RBAC) Guard
(function() {
    // Get the role. If it's missing, treat as 'owner' (the default creator)
    const role = (localStorage.getItem('sbp_role') || 'owner').toLowerCase();
    const path = window.location.pathname.toLowerCase();

    // OWNER / ADMIN BYPASS: They can go anywhere. No restrictions.
    if (role === 'owner' || role === 'admin' || role === 'superadmin' || role === 'manager') {
        return; 
    }

    // Define what pages STAFF roles are allowed to access
    const permissions = {
        'cashier': ['billing.html', 'dashboard.html', 'customers.html'],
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