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
  function hasContent(el) {
    if (!el) return false;
    if (el.querySelector && el.querySelector('[data-sbp-skeleton]')) return false;
    return !isBlankText(el.textContent) || !!(el.children && el.children.length);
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
        done = true;
        if (el) {
          el.innerHTML = errorHtml('This page took too long to load. Your data is safe — tap Retry to try again.');
          var btn = el.querySelector && el.querySelector('[data-sbp-failsafe-retry]');
          if (btn) btn.addEventListener('click', function () {
            if (opts.onRetry) opts.onRetry(); else if (global.location) global.location.reload();
          });
        }
        if (opts.onBlank) opts.onBlank();
        return;
      }
      timer = setTimeout(tick, Math.min(1000, timeout));
    }
    timer = setTimeout(tick, Math.min(1000, timeout));
    return function cancel() { done = true; if (timer) clearTimeout(timer); };
  }
  var api = { isBlankText: isBlankText, hasContent: hasContent, skeletonHtml: skeletonHtml,
    showSkeleton: showSkeleton, errorHtml: errorHtml, load: load,
    blankVerdict: blankVerdict, watchdog: watchdog };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SbpFailsafe = api;
})(typeof window !== 'undefined' ? window : globalThis);
