/* ShopBillPro stale-while-revalidate loading (2026-12-31, Vinay:
 * "loading data taking time... till fresh data not reach at least keep
 * old data, loading need to make professionally").
 *
 * Rule: old data stays on screen, fresh data replaces it in place.
 * First-ever load (no cache) shows skeleton cards, never a blank page
 * or plain "Loading..." text. A small top progress bar + "Updating…"
 * pill shows background refresh; an error keeps old data and offers
 * retry, it never wipes the screen.
 *
 * Cache: per-shop keys (base_<shopId>) with {t, data} envelope, so an
 * outlet switch can never leak another shop's stale data.
 * In-flight dedupe: same key requested twice = one network fetch.
 */
(function (global) {
  'use strict';
  var inflight = {};

  function keyFor(base, shopId) { return shopId ? base + '_' + shopId : base; }

  function read(storage, base, shopId) {
    try {
      var raw = storage.getItem(keyFor(base, shopId));
      if (!raw) return null;
      var env = JSON.parse(raw);
      if (!env || typeof env !== 'object' || !('data' in env)) return null;
      return { data: env.data, t: env.t || 0,
               ageMs: Date.now() - (env.t || 0) };
    } catch (e) { return null; }
  }
  function write(storage, base, shopId, data) {
    try {
      storage.setItem(keyFor(base, shopId),
        JSON.stringify({ t: Date.now(), data: data }));
      return true;
    } catch (e) { return false; } /* quota: cloud stays source */
  }
  function invalidate(storage, base, shopId) {
    try { storage.removeItem(keyFor(base, shopId)); } catch (e) {}
  }
  function isFresh(entry, ttlMs) {
    return !!entry && ttlMs > 0 && entry.ageMs < ttlMs;
  }

  /* One network fetch per key at a time; later callers share it. */
  function dedupe(key, fn) {
    if (inflight[key]) return inflight[key];
    var p = Promise.resolve().then(fn);
    inflight[key] = p;
    var clear = function () { if (inflight[key] === p) delete inflight[key]; };
    p.then(clear, clear);
    return p;
  }

  /* SWR flow. opts: {storage, base, shopId, ttlMs, fetcher,
   * onData(data,{stale}), onSkeleton(), onError(err,{hasCache})}
   * Cached data renders synchronously before any await. Fresh fetch
   * runs in background (skipped while cache is within TTL unless
   * force). Returns promise of fresh data (or cached on error). */
  function swr(opts) {
    var cached = read(opts.storage, opts.base, opts.shopId);
    var hasCache = !!cached && cached.data != null &&
      !(Array.isArray(cached.data) && cached.data.length === 0 && opts.emptyIsMiss);
    if (hasCache && opts.onData) opts.onData(cached.data, { stale: true, ageMs: cached.ageMs });
    if (!hasCache && opts.onSkeleton) opts.onSkeleton();
    if (hasCache && !opts.force && isFresh(cached, opts.ttlMs || 0)) {
      return Promise.resolve(cached.data);
    }
    showUpdating();
    return dedupe(keyFor(opts.base, opts.shopId), opts.fetcher)
      .then(function (fresh) {
        hideUpdating();
        if (fresh != null) {
          write(opts.storage, opts.base, opts.shopId, fresh);
          if (opts.onData) opts.onData(fresh, { stale: false, ageMs: 0 });
          return fresh;
        }
        return hasCache ? cached.data : fresh;
      })
      .catch(function (err) {
        hideUpdating();
        /* Old data stays. Only a cache-less failure is a hard error. */
        if (hasCache) showRetry(opts.retryLabel, function () { return swr(Object.assign({}, opts, { force: true })); });
        if (opts.onError) opts.onError(err, { hasCache: hasCache });
        if (hasCache) return cached.data;
        throw err;
      });
  }

  /* ---------- professional loading UI ---------- */
  var CSS = ''
    + '.sbp-upd-bar{position:fixed;top:0;left:0;height:3px;width:0;z-index:99990;'
    + 'background:linear-gradient(90deg,#F5A623,#FFD27A);transition:width .3s ease;'
    + 'box-shadow:0 1px 6px rgba(245,166,35,.55);pointer-events:none}'
    + '.sbp-upd-pill{position:fixed;top:12px;right:14px;z-index:99991;display:flex;'
    + 'align-items:center;gap:7px;background:rgba(20,20,28,.88);color:#fff;'
    + 'font:600 12px/1 system-ui,sans-serif;padding:8px 13px;border-radius:999px;'
    + 'box-shadow:0 4px 16px rgba(0,0,0,.28);backdrop-filter:blur(4px)}'
    + '.sbp-upd-pill .dot{width:8px;height:8px;border-radius:50%;background:#F5A623;'
    + 'animation:sbpPulse 1s ease-in-out infinite}'
    + '@keyframes sbpPulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}'
    + '.sbp-upd-pill button{background:#F5A623;border:0;color:#1a1200;font:700 12px system-ui;'
    + 'padding:4px 10px;border-radius:999px;cursor:pointer}'
    + '.sbp-skel{border-radius:14px;background:linear-gradient(100deg,rgba(140,140,160,.16) 40%,'
    + 'rgba(140,140,160,.32) 50%,rgba(140,140,160,.16) 60%);background-size:200% 100%;'
    + 'animation:sbpShimmer 1.25s linear infinite}'
    + '@keyframes sbpShimmer{to{background-position:-200% 0}}'
    + '.sbp-skel-card{min-height:118px;padding:14px;display:flex;flex-direction:column;gap:10px}'
    + '.sbp-skel-line{height:12px;border-radius:6px}'
    + '.sbp-skel-row{min-height:52px;margin-bottom:10px}';
  var barEl = null, pillEl = null, barTimer = null, active = 0;
  function doc() { return typeof document !== 'undefined' ? document : null; }
  function ensureCss() {
    var d = doc(); if (!d || d.getElementById('sbp-swr-css')) return;
    var s = d.createElement('style'); s.id = 'sbp-swr-css'; s.textContent = CSS;
    (d.head || d.documentElement).appendChild(s);
  }
  function showUpdating() {
    var d = doc(); if (!d || !d.body) return;
    ensureCss(); active++;
    if (!barEl) { barEl = d.createElement('div'); barEl.className = 'sbp-upd-bar'; d.body.appendChild(barEl); }
    if (!pillEl) {
      pillEl = d.createElement('div'); pillEl.className = 'sbp-upd-pill';
      pillEl.setAttribute('role', 'status');
      pillEl.innerHTML = '<span class="dot"></span><span>Updating…</span>';
      d.body.appendChild(pillEl);
    }
    pillEl.style.display = 'flex'; barEl.style.opacity = '1';
    barEl.style.width = '18%';
    clearTimeout(barTimer);
    barTimer = setTimeout(function () { if (barEl) barEl.style.width = '72%'; }, 350);
  }
  function hideUpdating() {
    active = Math.max(0, active - 1);
    if (active > 0) return;
    clearTimeout(barTimer);
    if (barEl) { barEl.style.width = '100%';
      setTimeout(function () { if (barEl) { barEl.style.opacity = '0'; barEl.style.width = '0'; } }, 220); }
    if (pillEl) pillEl.style.display = 'none';
  }
  function showRetry(label, retryFn) {
    var d = doc(); if (!d || !d.body) return;
    ensureCss();
    if (!pillEl) { pillEl = d.createElement('div'); pillEl.className = 'sbp-upd-pill'; d.body.appendChild(pillEl); }
    pillEl.style.display = 'flex';
    pillEl.innerHTML = '<span>' + (label || 'Could not update — showing saved data') + '</span>';
    var b = d.createElement('button'); b.type = 'button'; b.textContent = 'Retry';
    b.onclick = function () { pillEl.style.display = 'none'; retryFn(); };
    pillEl.appendChild(b);
    setTimeout(function () { if (pillEl) pillEl.style.display = 'none'; }, 12000);
  }
  /* Skeleton placeholders matching card / list layouts. */
  function skeletonCards(n) {
    ensureCss(); var h = '';
    for (var i = 0; i < (n || 6); i++)
      h += '<div class="sbp-skel sbp-skel-card" aria-hidden="true">'
        + '<div class="sbp-skel sbp-skel-line" style="width:38%;height:34px;border-radius:50%"></div>'
        + '<div class="sbp-skel sbp-skel-line" style="width:82%"></div>'
        + '<div class="sbp-skel sbp-skel-line" style="width:55%"></div></div>';
    return h;
  }
  function skeletonRows(n) {
    ensureCss(); var h = '';
    for (var i = 0; i < (n || 5); i++)
      h += '<div class="sbp-skel sbp-skel-row" aria-hidden="true"></div>';
    return h;
  }

  var api = { keyFor: keyFor, read: read, write: write, invalidate: invalidate,
    isFresh: isFresh, dedupe: dedupe, swr: swr,
    showUpdating: showUpdating, hideUpdating: hideUpdating, showRetry: showRetry,
    skeletonCards: skeletonCards, skeletonRows: skeletonRows,
    _inflight: inflight };
  global.SbpSwr = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
