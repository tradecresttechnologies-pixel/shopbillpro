/* ShopBillPro Admin PWA: install prompt, mobile bottom nav, SW register.
   Push: structure only — window.AdminPWA.enablePush() reports honestly
   that no VAPID backend is connected yet; it never fakes a subscription. */
(function () {
  'use strict';
  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }).catch(function () {});
  }

  var ICONS = {
    home: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5"/>',
    support: '<path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z"/>',
    revenue: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
  };
  function icon(n) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[n] + '</svg>'; }

  function buildBottomNav() {
    if (document.querySelector('.admin-bottom-nav') || page === 'admin-login.html' || page === 'admin-login') return;
    var items = [
      ['admin-dashboard.html', 'home', 'Home'],
      ['admin-users.html', 'users', 'Users'],
      ['admin-support.html', 'support', 'Support'],
      ['admin-revenue.html', 'revenue', 'Revenue']
    ];
    var nav = document.createElement('nav');
    nav.className = 'admin-bottom-nav';
    nav.setAttribute('aria-label', 'Admin quick navigation');
    nav.innerHTML = items.map(function (i) {
      return '<a href="' + i[0] + '" data-bottom-nav="' + i[0] + '"' + (page === i[0] ? ' class="active" aria-current="page"' : '') + '>' + icon(i[1]) + '<span>' + i[2] + '</span></a>';
    }).join('') + '<button type="button" data-bottom-more>' + icon('more') + '<span>More</span></button>';
    nav.querySelector('[data-bottom-more]').addEventListener('click', function () {
      document.body.classList.toggle('admin-nav-open');
    });
    document.body.appendChild(nav);
    document.body.classList.add('admin-has-bottom-nav');
  }

  // ── Install prompt ──
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; showInstall(); });
  window.addEventListener('appinstalled', function () { deferred = null; hideInstall(); });
  function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
  function dismissed() { try { return Date.now() - (+localStorage.getItem('sbp_admin_install_dismissed') || 0) < 7 * 864e5; } catch (_) { return false; } }
  function hideInstall() { var b = document.querySelector('.admin-install-banner'); if (b) b.remove(); }
  function showInstall() {
    if (standalone || dismissed() || document.querySelector('.admin-install-banner')) return;
    if (!deferred && !isIos()) return;
    var bar = document.createElement('div');
    bar.className = 'admin-install-banner';
    bar.innerHTML = '<img src="/icons/admin-icon-192x192.png" alt="">' +
      '<div><strong>Install Admin App</strong><span>' + (isIos() && !deferred
        ? 'Tap Share, then Add to Home Screen'
        : 'Manage ShopBillPro from your home screen') + '</span></div>' +
      (deferred ? '<button type="button" data-install>Install</button>' : '') +
      '<button type="button" data-dismiss aria-label="Dismiss install banner">×</button>';
    document.body.appendChild(bar);
    var btn = bar.querySelector('[data-install]');
    if (btn) btn.addEventListener('click', function () {
      if (!deferred) return;
      deferred.prompt();
      deferred.userChoice.then(function () { deferred = null; hideInstall(); });
    });
    bar.querySelector('[data-dismiss]').addEventListener('click', function () {
      try { localStorage.setItem('sbp_admin_install_dismissed', String(Date.now())); } catch (_) {}
      hideInstall();
    });
  }

  window.AdminPWA = {
    isStandalone: standalone,
    canInstall: function () { return !!deferred; },
    // Honest push state: no VAPID keys/backend yet.
    pushStatus: function () {
      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
      return 'not-connected';
    },
    enablePush: function () {
      return Promise.resolve({ ok: false, reason: 'Push backend (VAPID) not connected yet. Support unread badge still works in-app.' });
    }
  };

  function init() { buildBottomNav(); showInstall(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
