/* ShopBillPro page fail-safe (Batch 5, 2027-01-02).
   Reusable keep-old-data + skeleton + error/retry + blank watchdog.
   One-line include for any app page (place in <head>, before page script):
     <script src="lib/page-failsafe.js?v=1"></script>
   Then: SbpFailsafe.watchdog(document.getElementById('content'));
         SbpFailsafe.load(el, fetchFn, renderFn); // old data stays on error
   Rule (Vinay 2026-12-31): never blank the screen while fresh data loads;
   an error keeps old data visible and offers Retry. No fake data, ever. */
(function (global) {
  'use strict';
  function isBlankText(t) { return !String(t == null ? '' : t).trim(); }
  /* Visibility-aware: an element full of text but display:none (the
     cashier blank-screen pattern — body hidden by a stray .lang-hi
     class + bare CSS rule) is BLANK to the user, not "ok". */
  function isVisible(el) {
    if (!el) return false;
    try {
      if (typeof getComputedStyle === 'function') {
        var cs = getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' ||
                   cs.opacity === '0')) return false;
      }
    } catch (e) {}
    if (el.style && (el.style.display === 'none' ||
        el.style.visibility === 'hidden')) return false;
    return true;
  }
  function hasContent(el) {
    if (!el) return false;
    if (!isVisible(el)) return false;
    if (el.querySelector && el.querySelector('[data-sbp-skeleton]')) return false;
    return !isBlankText(el.textContent) || !!(el.children && el.children.length);
  }
  /* Self-heal the known blank causes before showing recovery UI:
     strip .lang-hi from html/body, force shell visible. */
  function healBlank() {
    try {
      if (typeof document === 'undefined') return;
      if (document.documentElement && document.documentElement.classList)
        document.documentElement.classList.remove('lang-hi');
      if (document.body) {
        if (document.body.classList) document.body.classList.remove('lang-hi');
        if (document.body.style) {
          document.body.style.display = '';
          document.body.style.visibility = 'visible';
        }
        var app = document.getElementById && document.getElementById('app');
        if (app && app.style) {
          app.style.display = '';
          app.style.visibility = 'visible';
        }
      }
    } catch (e) {}
  }
  function blankSupportCode() {
    var role = 'unknown', page = 'page';
    try {
      role = String((typeof localStorage !== 'undefined' &&
        localStorage.getItem('sbp_role')) || 'unknown').toLowerCase()
        .replace(/[^a-z0-9-]/g, '') || 'unknown';
    } catch (e) {}
    try {
      page = String((global.location && global.location.pathname) || '')
        .split('/').pop().replace('.html', '')
        .replace(/[^a-z0-9-]/gi, '') || 'page';
    } catch (e) {}
    return 'SBP-DL-blank-' + page + '-' + role;
  }
  /* Full-screen recovery overlay: never a silent blank page.
     Retry reloads once (manual tap only — no auto-reload loop),
     Back to login escapes a broken session. */
  function showRecovery(el, opts) {
    opts = opts || {};
    var code = opts.supportCode || blankSupportCode();
    if (typeof document === 'undefined' || !document.body) return null;
    if (document.getElementById &&
        document.getElementById('sbp-blank-recovery')) return null;
    var o = document.createElement('div');
    o.id = 'sbp-blank-recovery';
    o.setAttribute('role', 'alert');
    o.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;' +
      'align-items:center;justify-content:center;padding:20px;' +
      'background:var(--bg,#F0EEFF);color:var(--text,#0F0E18);font-family:sans-serif';
    o.innerHTML = '<div style="max-width:380px;text-align:center;' +
      'background:var(--surf,#fff);border:1px solid var(--bord,#DDD8F5);' +
      'border-radius:18px;padding:26px 22px">' +
      '<div style="font-size:34px">⚠️</div>' +
      '<h2 style="margin:10px 0 6px;font-size:18px">Page did not load</h2>' +
      '<p style="font-size:13px;line-height:1.6;opacity:.8">Your data is safe. ' +
      'Tap Retry, or go back to login and sign in again.</p>' +
      '<p style="font-size:12px;opacity:.65">Support code: <strong>' +
      code + '</strong> — screenshot this if it repeats.</p>' +
      '<button type="button" data-sbp-recovery-retry style="margin:12px 6px 0;' +
      'padding:11px 22px;border-radius:999px;border:none;font-weight:800;' +
      'cursor:pointer;background:linear-gradient(135deg,#F5A623,#FF8A00);' +
      'color:#1A1200">Retry</button>' +
      '<button type="button" data-sbp-recovery-login style="margin:12px 6px 0;' +
      'padding:11px 22px;border-radius:999px;border:1.5px solid var(--bord,#DDD8F5);' +
      'font-weight:800;cursor:pointer;background:transparent;color:inherit">' +
      'Back to login</button></div>';
    document.body.appendChild(o);
    var rb = o.querySelector && o.querySelector('[data-sbp-recovery-retry]');
    if (rb) rb.addEventListener('click', function () {
      if (opts.onRetry) { o.remove(); opts.onRetry(); }
      else if (global.location) global.location.reload();
    });
    var lb = o.querySelector && o.querySelector('[data-sbp-recovery-login]');
    if (lb) lb.addEventListener('click', function () {
      if (global.location) global.location.href = 'index.html';
    });
    return o;
  }
  function skeletonHtml(rows) {
    var n = Math.max(1, Math.min(12, rows || 4)), out = '';
    for (var i = 0; i < n; i++)
      out += '<div data-sbp-skeleton style="height:16px;border-radius:8px;margin:10px 0;' +
        'background:linear-gradient(90deg,rgba(148,163,184,.14),rgba(148,163,184,.30),rgba(148,163,184,.14));' +
        'background-size:200% 100%;animation:sbpFsPulse 1.2s infinite"></div>';
    return '<style>@keyframes sbpFsPulse{0%{background-position:200% 0}100%{background-position:-200% 0}}</style>' +
      '<div role="status" aria-label="Loading">' + out + '</div>';
  }
  function showSkeleton(el, rows) { if (el && !hasContent(el)) el.innerHTML = skeletonHtml(rows); }
  function errorHtml(message) {
    var m = String(message || 'Could not load. Check your connection and try again.')
      .replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
    return '<div data-sbp-failsafe-error role="alert" style="padding:14px;border:1px solid rgba(239,68,68,.45);' +
      'border-radius:12px;margin:12px 0;font-size:13px;line-height:1.5">' +
      '<strong>Something did not load.</strong> ' + m +
      ' <button type="button" data-sbp-failsafe-retry style="margin-left:8px;padding:6px 14px;border-radius:8px;' +
      'border:none;font-weight:800;cursor:pointer">Retry</button></div>';
  }
  /* load(el, fetchFn, renderFn): skeleton only when empty; on error keep
     old content (banner prepended) or show error+retry when empty. */
  /* Bounded silent retries with backoff, then STOP and show the error
     UI with a manual Retry. Never an auto-reload loop (2027-01-02:
     "data not loading that is why it again and again refreshing").
     opts: {retries (default 2), backoffMs (default 800), delayFn} */
  function load(el, fetchFn, renderFn, opts) {
    opts = opts || {};
    showSkeleton(el, opts.rows);
    var maxRetries = opts.retries == null ? 2 : Math.max(0, opts.retries);
    var delayFn = opts.delayFn || function (ms) {
      return new Promise(function (res) { setTimeout(res, ms); });
    };
    var attempt = function (n) {
      return Promise.resolve().then(fetchFn).then(function (data) {
        if (el) { var b = el.querySelector && el.querySelector('[data-sbp-failsafe-error]'); if (b) b.remove(); }
        return renderFn(data);
      }).catch(function (err) {
        if (n < maxRetries)
          return delayFn((opts.backoffMs || 800) * Math.pow(2, n))
            .then(function () { return attempt(n + 1); });
        if (!el) throw err;
        var old = hasContent(el) ? el.innerHTML : '';
        el.innerHTML = errorHtml(err && err.message) + old;
        var btn = el.querySelector && el.querySelector('[data-sbp-failsafe-retry]');
        if (btn) btn.addEventListener('click', function () { attempt(0).catch(function () {}); });
        if (opts.rethrow) throw err;
        return null;
      });
    };
    return attempt(0);
  }
  /* watchdog(el, {timeoutMs, onBlank}): if el is still blank after the
     timeout, show an honest error+reload instead of a dead white page.
     Returns a cancel function. Pure check exported for tests. */
  function blankVerdict(el, elapsedMs, timeoutMs) {
    if (hasContent(el)) return 'ok';
    return elapsedMs >= (timeoutMs || 8000) ? 'blank' : 'waiting';
  }
  function watchdog(el, opts) {
    opts = opts || {};
    var timeout = opts.timeoutMs || 8000, start = Date.now(), timer = null, done = false;
    function tick() {
      if (done) return;
      var v = blankVerdict(el, Date.now() - start, timeout);
      if (v === 'ok') { done = true; return; }
      if (v === 'blank') {
        /* Self-heal first (stray .lang-hi on body etc.), recheck once,
           only then recovery overlay — never a silent blank page. */
        healBlank();
        timer = setTimeout(function () {
          if (done) return;
          if (hasContent(el)) { done = true; return; }
          done = true;
          showRecovery(el, opts);
          if (opts.onBlank) opts.onBlank();
        }, 400);
        return;
      }
      timer = setTimeout(tick, Math.min(1000, timeout));
    }
    timer = setTimeout(tick, Math.min(1000, timeout));
    return function cancel() { done = true; if (timer) clearTimeout(timer); };
  }
  /* Auto-arm on app pages that include this lib: 6s after DOM ready,
     if the body is blank/hidden, heal + recovery overlay. Pages with
     their own watchdog still benefit (overlay dedupes by id). */
  function armEarlyWatchdog(opts) {
    opts = opts || {};
    if (typeof document === 'undefined') return function () {};
    var start = function () {
      return watchdog(document.body, {
        timeoutMs: opts.timeoutMs || 6000,
        onRetry: opts.onRetry, onBlank: opts.onBlank
      });
    };
    if (document.readyState === 'loading') {
      var cancel = null;
      document.addEventListener('DOMContentLoaded', function () {
        cancel = start();
      });
      return function () { if (cancel) cancel(); };
    }
    return start();
  }
  var api = { isBlankText: isBlankText, hasContent: hasContent, skeletonHtml: skeletonHtml,
    showSkeleton: showSkeleton, errorHtml: errorHtml, load: load,
    blankVerdict: blankVerdict, watchdog: watchdog, isVisible: isVisible,
    healBlank: healBlank, blankSupportCode: blankSupportCode,
    showRecovery: showRecovery, armEarlyWatchdog: armEarlyWatchdog };
  try {
    if (typeof document !== 'undefined' &&
        !(global && global.SBP_NO_BLANK_WATCHDOG)) armEarlyWatchdog();
  } catch (e) {}
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SbpFailsafe = api;
})(typeof window !== 'undefined' ? window : globalThis);
