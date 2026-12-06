// ShopBill Pro - Role-Based Access Control (RBAC) Guard
(function() {
    const role = (localStorage.getItem('sbp_role') || 'owner').toLowerCase();
    const path = window.location.pathname.toLowerCase();

    // Allow owners, managers, admins, and superadmins unrestricted access
    if (role === 'owner' || role === 'manager' || role === 'admin' || role === 'superadmin') return;

    // Define what pages each role is allowed to access
    const permissions = {
        'cashier': ['billing.html', 'dashboard.html', 'customers.html'],
        'receptionist': ['front-desk.html', 'rooms.html', 'bookings.html', 'dashboard.html', 'folio.html'],
        'kitchen': ['kitchen.html', 'billing.html', 'dashboard.html'],
        'housekeeping': ['housekeeping.html', 'dashboard.html']
    };

    const allowedPages = permissions[role] || [];
    
    // Check if the current page is allowed
    const isAllowed = allowedPages.some(page => path.includes(page));

    if (!isAllowed) {
        // If we are on an admin page, don't redirect, just let it load (failsafe)
        if (path.includes('admin')) return;

        alert("🚫 Access Denied: Your role (" + role.toUpperCase() + ") does not have permission to view this page.");
        window.location.href = 'dashboard.html'; 
    }
})();