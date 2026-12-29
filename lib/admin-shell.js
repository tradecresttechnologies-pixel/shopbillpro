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
  // Real client-error reporting (migration 111) on every admin page.
  try {
    var hook = document.createElement('script');
    hook.src = 'lib/client-error-hook.js';
    var pwa = document.createElement('script'); pwa.src = 'lib/admin-pwa.js'; (document.head || document.documentElement).appendChild(pwa);
    (document.head || document.documentElement).appendChild(hook);
  } catch (_) {}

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

  var ICONS = {
    'admin-dashboard.html': '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    'admin-subscriptions.html': '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20"/>',
    'admin-users.html': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 15.4c1.6.7 2.7 2.2 3.1 4.6"/>',
    'admin-websites.html': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z"/>',
    'admin-revenue.html': '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    'admin-analytics.html': '<path d="M3 17l5-6 4 3 6-8 3 4"/><path d="M3 21h18"/>',
    'admin-settings.html': '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
    'admin-company-details.html': '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M2 21h20M8 7h2m-2 4h2m-2 4h2m4-8h0m0 4h0m0 4h0"/>',
    'admin-features.html': '<path d="M5 21c0-6 2-11 7-14l7-3-2 7c-1 5-5 8-9 9l-3 1Z"/><circle cx="14" cy="9" r="2"/>',
    'admin-categories.html': '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z"/><circle cx="8" cy="8" r="1.6"/>',
    'admin-technical.html': '<path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18v3h3l5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7Z"/>',
    'admin-blog.html': '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z"/>',
    'admin-seo-global.html': '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    'admin-seo-pages.html': '<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5M9 13h6M9 17h6"/>',
    'admin-operations.html': '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
    'admin-support.html': '<path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>',
    'admin-notifications.html': '<path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9ZM10 20a2.2 2.2 0 0 0 4 0"/>',
    'admin-audit.html': '<path d="M5 3h14v18l-2.3-1.6L14.4 21l-2.4-1.6L9.6 21l-2.3-1.6L5 21z"/><path d="M9 8h6M9 12h6"/>',
    'logout': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    'shield': '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/>',
    'search': '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    'menu': '<path d="M4 6h16M4 12h16M4 18h16"/>'
  };
  function icon(name){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(ICONS[name]||ICONS.shield)+'</svg>';}
  // ── Canonical sidebar ──
  var NAV = [
    ['Main', [
      ['admin-dashboard.html', '', 'Dashboard'],
      ['admin-subscriptions.html', '', 'Subscriptions'],
      ['admin-users.html', '', 'Users'],
      ['admin-websites.html', '', 'Websites'],
      ['admin-revenue.html', '', 'Revenue'],
      ['admin-analytics.html', '', 'Analytics'],
      ['admin-operations.html', '', 'Operations']
    ]],
    ['Configuration', [
      ['admin-settings.html', '', 'Settings'],
      ['admin-company-details.html', '', 'Company Details'],
      ['admin-features.html', '', 'Features'],
      ['admin-categories.html', '', 'Business Types'],
      ['admin-technical.html', '', 'Tech Health']
    ]],
    ['Content & SEO', [
      ['admin-blog.html', '', 'Blog Posts'],
      ['admin-seo-global.html', '', 'SEO Global'],
      ['admin-seo-pages.html', '', 'SEO Pages'],
      ['admin-support.html', '', 'Support Inbox'],
      ['admin-notifications.html', '', 'Notifications'],
      ['admin-audit.html', '', 'Audit Log']
    ]]
  ];

  function buildShell() {
    var sidebar = document.querySelector('.sidebar');
    if (sidebar && !sidebar.dataset.adminShell) {
      sidebar.dataset.adminShell = '1';
      var logo = sidebar.querySelector('.logo');
      var html = logo ? logo.outerHTML : '<div class="logo"><div class="logo-icon">'+icon('shield')+'</div><div class="logo-text">Admin</div></div>';
      NAV.forEach(function (section) {
        html += '<div class="nav-section"><div class="nav-label">' + esc(section[0]) + '</div>';
        section[1].forEach(function (item) {
          var active = page === item[0] ? ' active' : '';
          html += '<div class="nav-item' + active + '" role="link" tabindex="0" data-admin-nav="' + item[0] + '"><span class="nav-icon">' + icon(item[0]) + '</span><span>' + esc(item[2]) + '</span></div>';
        });
        html += '</div>';
      });
      html += '<div class="nav-section"><div class="nav-item" role="button" tabindex="0" data-admin-logout="1"><span class="nav-icon">'+icon('logout')+'</span><span>Logout</span></div></div>';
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
      btn.innerHTML = icon('menu');
      btn.addEventListener('click', function () { document.body.classList.toggle('admin-nav-open'); });
      document.body.appendChild(btn);
      var scrim = document.createElement('div');
      scrim.className = 'admin-nav-scrim';
      scrim.addEventListener('click', function () { document.body.classList.remove('admin-nav-open'); });
      document.body.appendChild(scrim);
    }

    // Premium: replace any emoji logo with SVG shield, strip emoji headings
    var li = sidebar && sidebar.querySelector('.logo-icon');
    if (li && !li.querySelector('svg')) li.innerHTML = icon('shield');
    document.querySelectorAll('h1,h2').forEach(function (h) {
      if (h.children.length === 0) h.textContent = h.textContent.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, '');
    });
    buildTopbar();
    try{var cd=document.createElement('script');cd.src='lib/admin-cd.js';document.body.appendChild(cd);}catch(_){}
    pollSupportBadge();
    setInterval(pollSupportBadge,30000);
    enhanceTables();
  }


  function pollSupportBadge(){
    var link=document.querySelector('[data-admin-nav="admin-support.html"]'); var blink=document.querySelector('[data-bottom-nav="admin-support.html"]');
    if(!link||typeof supabase==='undefined')return;
    var tok='';try{tok=sessionStorage.getItem('sbp_admin_token')||'';}catch(_){}
    if(!tok)return;
    try{
      var sb=supabase.createClient('https://jfqeirfrkjdkqqixivru.supabase.co','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpmcWVpcmZya2pka3FxaXhpdnJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzNzQ4MzgsImV4cCI6MjA4OTk1MDgzOH0.akd4E0nil8ypLR4WOykkeYIL8g4uuNU6XdSVh_Y1utk');
      sb.rpc('admin_support_unread',{p_token:tok}).then(function(r){
        var n=(r&&r.data)||0,b=link.querySelector('.admin-nav-badge');
        if(n>0){if(!b){b=document.createElement('span');b.className='admin-nav-badge';link.appendChild(b);}b.textContent=n>9?'9+':n;}
        else if(b)b.remove(); if(blink){var bb=blink.querySelector('.admin-nav-badge'); if(n>0){if(!bb){bb=document.createElement('span');bb.className='admin-nav-badge';blink.appendChild(bb);}bb.textContent=n>9?'9+':n;}else if(bb)bb.remove();}
      });
    }catch(_){}
  }
  function buildTopbar() {
    var main = document.querySelector('.main-content');
    if (!main || main.querySelector('.admin-topbar')) return;
    var bar = document.createElement('div');
    bar.className = 'admin-topbar';
    bar.innerHTML = '<label class="admin-search">' + icon('search') +
      '<input type="search" id="admin-global-search" placeholder="Search shops, users, pages on this screen…" aria-label="Global admin search"></label>' +
      '<span class="admin-asof">Data as of ' + new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) + '</span>';
    main.insertBefore(bar, main.firstChild);
    var results = document.createElement('div');
    results.className = 'admin-search-results';
    results.setAttribute('role', 'listbox');
    bar.after(results);
    var input = bar.querySelector('input');
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      filterPage(q);
      if (!q) { results.className = 'admin-search-results'; results.innerHTML = ''; return; }
      var hits = [];
      NAV.forEach(function (s) { s[1].forEach(function (i) { if (i[2].toLowerCase().includes(q)) hits.push(i); }); });
      results.innerHTML = hits.length ? hits.map(function (i) {
        return '<button type="button" data-go="' + i[0] + '"><span>' + esc(i[2]) + '</span><small>Open page</small></button>';
      }).join('') : '<button type="button" disabled><span>No page match</span><small>Table rows filtered below</small></button>';
      results.className = 'admin-search-results open';
      results.querySelectorAll('[data-go]').forEach(function (b) {
        b.addEventListener('click', function () { location.href = b.getAttribute('data-go'); });
      });
    });
  }

  function filterPage(q) {
    document.querySelectorAll('table tbody tr').forEach(function (tr) {
      tr.dataset.adminHidden = q && !tr.textContent.toLowerCase().includes(q) ? '1' : '';
      tr.style.display = tr.dataset.adminHidden ? 'none' : '';
    });
  }

  // No decorative KPI sparklines: a trend line with invented points
  // looks like real data. Add one only when a real series is wired.

  // Standard table: mobile card labels, pagination, CSV export, empty state
  window.adminSkeleton = function (el, rows) {
    if (!el) return;
    el.innerHTML = Array.from({length: rows || 4}, function () {
      return '<div class="admin-skeleton" style="height:22px;margin:10px 0"></div>';
    }).join('');
  };
  window.adminEmpty = function (el, title, msg) {
    if (el) el.innerHTML = '<div class="admin-empty"><strong>' + esc(title || 'Nothing here yet') + '</strong>' + esc(msg || 'New records will appear here.') + '</div>';
  };

  function enhanceTables() {
    document.querySelectorAll('table').forEach(function (table) {
      if (table.dataset.adminEnhanced) { labelRows(table); return; }
      table.dataset.adminEnhanced = '1';
      if (!table.parentElement.classList.contains('admin-table-wrap')) {
        var wrap = document.createElement('div'); wrap.className = 'admin-table-wrap';
        table.parentElement.insertBefore(wrap, table); wrap.appendChild(table);
      }
      labelRows(table);
      var toolbar = document.createElement('div');
      toolbar.className = 'admin-table-toolbar';
      toolbar.innerHTML = '<button type="button" class="admin-btn" data-export>Export CSV</button><span class="spacer"></span>' +
        '<button type="button" class="admin-btn" data-prev>Previous</button><span class="admin-page-info"></span>' +
        '<button type="button" class="admin-btn" data-next>Next</button>';
      table.closest('.admin-table-wrap').after(toolbar);
      var state = { page: 1, size: 10 };
      function rows() { return Array.from(table.querySelectorAll('tbody tr')).filter(function (r) { return !r.dataset.adminHidden; }); }
      function render() {
        labelRows(table);
        var all = Array.from(table.querySelectorAll('tbody tr'));
        var vis = rows();
        var pages = Math.max(1, Math.ceil(vis.length / state.size));
        state.page = Math.min(state.page, pages);
        all.forEach(function (r) { r.style.display = 'none'; });
        vis.slice((state.page - 1) * state.size, state.page * state.size).forEach(function (r) { r.style.display = ''; });
        toolbar.querySelector('.admin-page-info').textContent = vis.length ? ('Page ' + state.page + ' of ' + pages + ' · ' + vis.length + ' rows') : 'No rows';
        toolbar.querySelector('[data-prev]').disabled = state.page <= 1;
        toolbar.querySelector('[data-next]').disabled = state.page >= pages;
        toolbar.style.display = all.length > state.size ? '' : 'none';
      }
      toolbar.querySelector('[data-prev]').addEventListener('click', function () { state.page--; render(); });
      toolbar.querySelector('[data-next]').addEventListener('click', function () { state.page++; render(); });
      toolbar.querySelector('[data-export]').addEventListener('click', function () { exportCsv(table); });
      table._adminRender = render;
      render();
      new MutationObserver(function () { render(); }).observe(table.querySelector('tbody') || table, { childList: true });
    });
  }
  function labelRows(table) {
    var heads = Array.from(table.querySelectorAll('thead th')).map(function (th) { return th.textContent.trim(); });
    table.querySelectorAll('tbody tr').forEach(function (tr) {
      Array.from(tr.children).forEach(function (td, i) { if (heads[i]) td.setAttribute('data-label', heads[i]); });
    });
  }
  function exportCsv(table) {
    var lines = Array.from(table.querySelectorAll('tr')).filter(function (r) { return r.style.display !== 'none'; }).map(function (r) {
      return Array.from(r.children).map(function (c) { return '"' + c.textContent.trim().replace(/"/g, '""') + '"'; }).join(',');
    });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = page.replace('.html', '') + '-export.csv';
    a.click(); URL.revokeObjectURL(a.href);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildShell);
  else buildShell();
})();
