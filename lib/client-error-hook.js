/* ShopBillPro client error hook.
   Reports real browser JS errors to the client_error_log table via the
   log_client_error RPC (migration 111), so admin-technical.html can show
   a REAL error count instead of an invented one.
   Privacy: page path only (no query string), emails / phone-like digit
   runs scrubbed from message+stack, max 10 reports per page session,
   same message reported once per session. Never throws. */
(function () {
  'use strict';
  if (window.__sbpErrorHook) return;
  window.__sbpErrorHook = true;

  var SB_URL = 'https://jfqeirfrkjdkqqixivru.supabase.co';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpmcWVpcmZya2pka3FxaXhpdnJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzNzQ4MzgsImV4cCI6MjA4OTk1MDgzOH0.akd4E0nil8ypLR4WOykkeYIL8g4uuNU6XdSVh_Y1utk';
  var sent = 0, seen = {};

  function scrub(s) {
    return String(s == null ? '' : s)
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
      .replace(/\+?\d[\d\s-]{8,}\d/g, '[number]')
      .slice(0, 4000);
  }
  function shopId() {
    try {
      var id = localStorage.getItem('sbp_shop_id') || '';
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        var shop = JSON.parse(localStorage.getItem('sbp_shop') || '{}');
        id = shop && shop.id ? String(shop.id) : '';
      }
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
    } catch (_) { return null; }
  }
  function report(message, stack, source, level) {
    try {
      message = scrub(message).slice(0, 1000);
      if (!message || sent >= 10 || seen[message]) return;
      seen[message] = 1; sent++;
      var body = JSON.stringify({
        p_message: message,
        p_stack: stack ? scrub(stack) : null,
        p_page: location.pathname.slice(0, 300),
        p_source: source,
        p_level: level || 'error',
        p_shop_id: shopId(),
        p_user_agent: String(navigator.userAgent || '').slice(0, 300)
      });
      // keepalive so the report survives an immediate navigation/crash.
      fetch(SB_URL + '/rest/v1/rpc/log_client_error', {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json', apikey: SB_KEY,
                   Authorization: 'Bearer ' + SB_KEY },
        body: body
      }).catch(function () { /* logging must never break the app */ });
    } catch (_) { /* never throw from the error hook */ }
  }

  window.addEventListener('error', function (e) {
    // Resource load errors (img/script) have no message — skip noise.
    if (!e || !e.message) return;
    report(e.message, e.error && e.error.stack, 'window.onerror', 'error');
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    report(r && r.message ? r.message : String(r), r && r.stack,
           'unhandledrejection', 'error');
  });
  // Manual reporting for caught-but-serious failures:
  //   window.sbpReportError('checkout failed', err)
  window.sbpReportError = function (message, err) {
    report(message, err && err.stack, 'manual', 'error');
  };
})();
