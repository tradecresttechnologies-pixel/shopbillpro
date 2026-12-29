/* ShopBillPro Admin — shared shell (Phase A).
   One guard, one escape helper, one canonical sidebar for every admin page.
   Loaded after admin-auth.js on all admin pages except admin-login. */
(function () {
  'use strict';

  // Escape-by-default: use esc() for every user/shop-supplied value rendered
  // into innerHTML, text or attribute context.
  function esc(s) {
    return (s == null ? '' : String(s)).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  window.esc = window.esc || esc;
  window.adminEsc = esc;
  if (!window.escapeHtml) window.escapeHtml = esc;

  // Visible error state — never silent empty.
  window.adminError = function (el, msg) {
    var text = 'Could not load: ' + (msg && msg.message ? msg.message : msg || 'unknown error');
    if (el) { el.innerHTML = '<div class="admin-error-state" role="alert">' + esc(text) + '</div>'; }
    if (window.AdminDB) { try { AdminDB.getInstance()._flagBackendError(text); } catch (_) {} }
  };

  // ── Guard: same check on every admin page, fail closed ──
  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  if (page !== 'admin-login.html' && page !== 'admin-login') {
    var ok = false;
    try {
      var s = JSON.parse(sessionStorage.getItem('sbp_admin_session') || 'null');
      ok = !!(s && s.expiry > Date.now() && sessionStorage.getItem('sbp_admin_token'));
    } catch (_) { ok = false; }
    if (!ok) {
      location.replace('/admin-login.html?redirect=' + encodeURIComponent(location.pathname));
      return;
    }
  }

  // ── Canonical sidebar ──
  var NAV = [
    ['Main', [
      ['admin-dashboard.html', '📊', 'Dashboard'],
      ['admin-subscriptions.html', '💳', 'Subscriptions'],
      ['admin-users.html', '👥', 'Users'],
      ['admin-websites.html', '🌐', 'Websites'],
      ['admin-revenue.html', '💰', 'Revenue'],
      ['admin-analytics.html', '📈', 'Analytics']
    ]],
    ['Configuration', [
      ['admin-settings.html', '⚙️', 'Settings'],
      ['admin-company-details.html', '🏢', 'Company Details'],
      ['admin-features.html', '🚀', 'Features'],
      ['admin-categories.html', '🏷️', 'Business Types'],
      ['admin-technical.html', '🛠️', 'Tech Health']
    ]],
    ['Content & SEO', [
      ['admin-blog.html', '✍️', 'Blog Posts'],
      ['admin-seo-global.html', '🌐', 'SEO Global'],
      ['admin-seo-pages.html', '📄', 'SEO Pages'],
      ['admin-notifications.html', '🔔', 'Notifications'],
      ['admin-audit.html', '🧾', 'Audit Log']
    ]]
  ];

  function buildShell() {
    var sidebar = document.querySelector('.sidebar');
    if (sidebar && !sidebar.dataset.adminShell) {
      sidebar.dataset.adminShell = '1';
      var logo = sidebar.querySelector('.logo');
      var html = logo ? logo.outerHTML : '<div class="logo"><div class="logo-icon">🛡️</div><div class="logo-text">Admin</div></div>';
      NAV.forEach(function (section) {
        html += '<div class="nav-section"><div class="nav-label">' + esc(section[0]) + '</div>';
        section[1].forEach(function (item) {
          var active = page === item[0] ? ' active' : '';
          html += '<div class="nav-item' + active + '" role="link" tabindex="0" data-admin-nav="' + item[0] + '"><span>' + item[1] + '</span><span>' + esc(item[2]) + '</span></div>';
        });
        html += '</div>';
      });
      html += '<div class="nav-section"><div class="nav-item" role="button" tabindex="0" data-admin-logout="1"><span>🚪</span><span>Logout</span></div></div>';
      sidebar.innerHTML = html;
      sidebar.querySelectorAll('[data-admin-nav]').forEach(function (el) {
        function go() { location.href = el.getAttribute('data-admin-nav'); }
        el.addEventListener('click', go);
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
      });
      var lo = sidebar.querySelector('[data-admin-logout]');
      if (lo) lo.addEventListener('click', function () {
        try { if (window.AdminAuth) AdminAuth.getInstance().logout(); } catch (_) {}
        sessionStorage.removeItem('sbp_admin_session');
        sessionStorage.removeItem('sbp_admin_token');
        location.href = '/admin-login.html';
      });
    }
    // Mobile toggle
    if (sidebar && !document.querySelector('.admin-menu-btn')) {
      var btn = document.createElement('button');
      btn.className = 'admin-menu-btn';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Open admin menu');
      btn.textContent = '☰';
      btn.addEventListener('click', function () { document.body.classList.toggle('admin-nav-open'); });
      document.body.appendChild(btn);
      var scrim = document.createElement('div');
      scrim.className = 'admin-nav-scrim';
      scrim.addEventListener('click', function () { document.body.classList.remove('admin-nav-open'); });
      document.body.appendChild(scrim);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildShell);
  else buildShell();
})();
