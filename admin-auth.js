/* ══════════════════════════════════════════════════════════
   ShopBill Pro Admin Control Panel — Authentication
   Secure admin access with master password + role-based checks
══════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════
   ShopBill Pro Admin Control Panel — Authentication
   Secure admin access with master password + role-based checks
══════════════════════════════════════════════════════════ */

// Phase 0 security: there is NO master password or password hash in this
// file, and there must never be one. Anything shipped in public JavaScript
// can be downloaded and attacked offline. The server-side RPC
// admin_verify_token is the only source of truth for admin login, and
// login fails closed when that check cannot be completed.
//
// To set or rotate the master token, run this in the Supabase SQL Editor
// (never commit the token to code or chat):
//   SELECT admin_set_master_token('YOUR_NEW_STRONG_TOKEN');
// Then log in with that token. No code change or redeploy is needed.
const ADMIN_CONFIG = {
  SESSION_TIMEOUT: 60 * 60 * 1000,
  MAX_LOGIN_ATTEMPTS: 5,
  LOCKOUT_TIME: 15 * 60 * 1000,
};

class AdminAuth {
  constructor() {
    this.isAuthenticated = false;
    this.sessionExpiry = null;
    this.adminEmail = null;
    this.adminRole = 'viewer'; // 'viewer', 'editor', 'admin'
    this.initSession();
  }

  initSession() {
    const session = sessionStorage.getItem('sbp_admin_session');
    if (session) {
      try {
        const data = JSON.parse(session);
        if (data.expiry > Date.now() && sessionStorage.getItem('sbp_admin_token')) {
          this.isAuthenticated = true;
          this.sessionExpiry = data.expiry;
          this.adminEmail = data.email;
          this.adminRole = data.role || 'viewer';
          this.startSessionTimer();
          return true;
        } else {
          this.logout();
        }
      } catch (e) {
        sessionStorage.removeItem('sbp_admin_session');
      }
    }
    return false;
  }

  async login(password, email = 'admin@shopbillpro.in') {
    // Check for lockout
    const lockout = localStorage.getItem('sbp_admin_lockout');
    if (lockout && Date.now() < parseInt(lockout)) {
      throw new Error('Too many login attempts. Try again later.');
    }

    // Fail closed: only a successful server-side admin_verify_token check
    // grants a session. There is no local/offline fallback. If verification
    // is unavailable (offline, RPC missing or erroring), no session is
    // created and any stale session is cleared.
    const clearSession = () => {
      this.isAuthenticated = false;
      this.sessionExpiry = null;
      sessionStorage.removeItem('sbp_admin_session');
      sessionStorage.removeItem('sbp_admin_token');
    };

    if (!password) {
      throw new Error('Enter the admin password.');
    }
    if (typeof supabase === 'undefined') {
      clearSession();
      throw new Error('Admin verification unavailable. Check connection and try again.');
    }

    let data, error;
    try {
      const SB_URL = 'https://jfqeirfrkjdkqqixivru.supabase.co';
      const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpmcWVpcmZya2pka3FxaXhpdnJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzNzQ4MzgsImV4cCI6MjA4OTk1MDgzOH0.akd4E0nil8ypLR4WOykkeYIL8g4uuNU6XdSVh_Y1utk';
      const sb = supabase.createClient(SB_URL, SB_KEY);
      ({ data, error } = await sb.rpc('admin_verify_token', { p_token: password }));
    } catch (e) {
      clearSession();
      throw new Error('Admin verification unavailable. Check connection and try again.');
    }
    if (error) {
      clearSession();
      throw new Error('Admin verification unavailable. Check connection and try again.');
    }
    if (data !== true) {
      clearSession();
      // Throws with attempts remaining, or the lockout message.
      this.recordFailedAttempt();
      throw new Error('Invalid password.');
    }

    // TRANSITIONAL: existing admin RPCs expect the master token, read by
    // admin-db.js (_token()) and admin pages from sessionStorage
    // 'sbp_admin_token'. Keep storing it there until admin moves to a
    // Supabase Auth admin user (see db/migrations/107_phase0_rls_admin.sql),
    // then remove this. sessionStorage only: cleared on logout, session
    // timeout and tab close; never localStorage.
    sessionStorage.setItem('sbp_admin_token', password);

    // Clear failed attempts
    localStorage.removeItem('sbp_admin_failed_attempts');
    localStorage.removeItem('sbp_admin_lockout');

    // Create session
    this.sessionExpiry = Date.now() + ADMIN_CONFIG.SESSION_TIMEOUT;
    this.isAuthenticated = true;
    this.adminEmail = email;
    this.adminRole = 'admin';

    sessionStorage.setItem('sbp_admin_session', JSON.stringify({
      email: this.adminEmail,
      role: this.adminRole,
      expiry: this.sessionExpiry,
      loginTime: Date.now(),
    }));

    this.logAction('admin_login', { email });
    this.startSessionTimer();
    return true;
  }

  recordFailedAttempt() {
    let attempts = parseInt(localStorage.getItem('sbp_admin_failed_attempts') || '0') + 1;
    localStorage.setItem('sbp_admin_failed_attempts', String(attempts));

    if (attempts >= ADMIN_CONFIG.MAX_LOGIN_ATTEMPTS) {
      localStorage.setItem('sbp_admin_lockout', String(Date.now() + ADMIN_CONFIG.LOCKOUT_TIME));
      throw new Error('Too many failed attempts. Locked for 15 minutes.');
    }

    throw new Error(`Invalid password. ${ADMIN_CONFIG.MAX_LOGIN_ATTEMPTS - attempts} attempts remaining.`);
  }

  startSessionTimer() {
    if (this.sessionTimer) clearTimeout(this.sessionTimer);
    
    const timeLeft = this.sessionExpiry - Date.now();
    this.sessionTimer = setTimeout(() => {
      this.logout();
      window.location.href = '/admin-login.html?expired=true';
    }, timeLeft);

    // 5-minute warning before expiry
    if (timeLeft > 5 * 60 * 1000) {
      setTimeout(() => {
        const event = new CustomEvent('sbp_admin_warning', {
          detail: { message: 'Your session expires in 5 minutes' }
        });
        window.dispatchEvent(event);
      }, timeLeft - 5 * 60 * 1000);
    }
  }

  logout() {
    this.isAuthenticated = false;
    this.sessionExpiry = null;
    this.adminEmail = null;
    sessionStorage.removeItem('sbp_admin_session');
    sessionStorage.removeItem('sbp_admin_token');
    if (this.sessionTimer) clearTimeout(this.sessionTimer);
    this.logAction('admin_logout', {});
  }

  hasPermission(action) {
    const permissions = {
      'viewer': ['view_dashboard', 'view_analytics', 'view_users', 'view_revenue', 'view_health'],
      'editor': ['view_dashboard', 'view_analytics', 'view_users', 'view_revenue', 'view_health',
                 'edit_features', 'manage_flags', 'send_notifications'],
      'admin': ['*'], // All permissions
    };

    const allowed = permissions[this.adminRole] || [];
    return allowed.includes('*') || allowed.includes(action);
  }

  logAction(action, details) {
    const log = {
      timestamp: new Date().toISOString(),
      action,
      email: this.adminEmail,
      details,
    };

    const logs = JSON.parse(localStorage.getItem('sbp_admin_logs') || '[]');
    logs.push(log);
    
    // Keep only last 1000 logs
    if (logs.length > 1000) logs.shift();
    localStorage.setItem('sbp_admin_logs', JSON.stringify(logs));
  }

  getAuditLogs(limit = 50) {
    const logs = JSON.parse(localStorage.getItem('sbp_admin_logs') || '[]');
    return logs.slice(-limit).reverse();
  }

  static getInstance() {
    if (!window._adminAuth) {
      window._adminAuth = new AdminAuth();
    }
    return window._adminAuth;
  }
}

// Protect admin pages
function requireAdminAuth() {
  const auth = AdminAuth.getInstance();
  if (!auth.isAuthenticated) {
    window.location.href = '/admin-login.html?redirect=' + encodeURIComponent(window.location.pathname);
    return false;
  }
  return true;
}

// Make globally available
window.AdminAuth = AdminAuth;
window.requireAdminAuth = requireAdminAuth;
