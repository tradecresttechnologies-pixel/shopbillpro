/* Shared premium theme + language controls (2027-01-02 stability fix).
   One component on every app page, modelled on the premium segmented
   EN/हिंदी pill already on the login page (index.html .lang-btn/.auth-tab):
   segmented pill, gradient active state, smooth transition.
   Rules learned from the live bugs:
   - NEVER reload the page on theme/lang change (apply in place).
   - NEVER rewrite button text with the same value: textContent writes
     are DOM mutations that fed lang.js's MutationObserver loop
     (pages auto-refreshing / never stable). Sync only on real change.
   - Cross-tab storage sync applies without writing back (no loop). */
(function () {
  'use strict';
  var lastTheme = null, lastLang = null;
  function getTheme() {
    try { return localStorage.getItem('sbp_theme') === 'light' ? 'light' : 'dark'; }
    catch (e) { return 'dark'; }
  }
  function setText(el, txt) { if (el && el.textContent !== txt) el.textContent = txt; }
  function applyTheme(theme, opts) {
    opts = opts || {};
    theme = theme === 'light' ? 'light' : 'dark';
    var changed = theme !== lastTheme;
    if (changed && opts.persist !== false) {
      try { localStorage.setItem('sbp_theme', theme); } catch (e) {}
    }
    if (document.documentElement.getAttribute('data-theme') !== theme)
      document.documentElement.setAttribute('data-theme', theme);
    setText(document.getElementById('theme-btn'), theme === 'light' ? '🌙' : '☀️');
    setText(document.querySelector('[data-sbp-theme-toggle]'), theme === 'light' ? '🌙' : '☀️');
    var chk = document.getElementById('theme-chk');
    if (chk && chk.checked !== (theme === 'light')) chk.checked = theme === 'light';
    lastTheme = theme;
    if (changed) {
      try { document.dispatchEvent(new CustomEvent('sbp:theme', { detail: { theme: theme } })); } catch (e) {}
    }
    return theme;
  }
  function toggleTheme() { return applyTheme(getTheme() === 'light' ? 'dark' : 'light'); }
  window.sbpApplyTheme = applyTheme;
  window.sbpToggleTheme = toggleTheme;
  window.sbpGetTheme = getTheme;
  if (typeof window.toggleTheme !== 'function') window.toggleTheme = toggleTheme;

  function langNow() {
    return (window.sbpGetLang ? window.sbpGetLang()
      : (localStorage.getItem('sbp_lang') === 'hi' ? 'hi' : 'en'));
  }
  function syncLangBtn() {
    var lang = langNow();
    if (lang === lastLang && document.querySelector('[data-sbp-lang-opt].on')) return;
    lastLang = lang;
    document.querySelectorAll('[data-sbp-lang-opt]').forEach(function (b) {
      var on = b.getAttribute('data-sbp-lang-opt') === lang;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
    });
    /* Settings language cards stay in sync too. */
    [['lang-en-card', 'en'], ['lang-hi-card', 'hi']].forEach(function (pair) {
      var c = document.getElementById(pair[0]);
      if (c && c.classList.contains('on') !== (lang === pair[1]))
        c.classList.toggle('on', lang === pair[1]);
    });
  }
  function setLang(lang) {
    lang = lang === 'hi' ? 'hi' : 'en';
    if (lang === langNow() && lastLang === lang) return;
    if (window.sbpSetLang) window.sbpSetLang(lang);
    else {
      /* lang.js missing: persist + set attribute in place, NO reload. */
      try { localStorage.setItem('sbp_lang', lang); } catch (e) {}
      document.documentElement.lang = lang;
      try { document.dispatchEvent(new CustomEvent('sbp:lang', { detail: { lang: lang } })); } catch (e) {}
    }
    syncLangBtn();
  }
  window.sbpSetLangPremium = setLang;

  function ensureStyle() {
    if (document.getElementById('sbp-theme-lang-style')) return;
    var st = document.createElement('style');
    st.id = 'sbp-theme-lang-style';
    st.textContent =
      '.sbp-tl-wrap{display:flex;gap:8px;align-items:center;margin-left:auto;flex:none}' +
      /* Premium segmented language pill (login-page design, app-wide) */
      '.sbp-lang-pill{display:flex;background:var(--surf2,#1C1C28);border:1.5px solid var(--bord,#2A2A3A);' +
      'border-radius:999px;padding:3px;gap:2px;box-shadow:inset 0 1px 3px rgba(0,0,0,.18),0 2px 10px rgba(0,0,0,.14)}' +
      '.sbp-lang-opt{border:none;background:transparent;color:var(--t2,#9A97B5);font:inherit;font-size:12.5px;' +
      'font-weight:800;padding:7px 13px;min-height:34px;border-radius:999px;cursor:pointer;' +
      'transition:background .22s ease,color .22s ease,box-shadow .22s ease;white-space:nowrap;line-height:1}' +
      '.sbp-lang-opt:hover{color:var(--text,#F0EFF8)}' +
      '.sbp-lang-opt.on{background:linear-gradient(135deg,var(--acc,#F5A623),#FF8A00);color:#1A1200;' +
      'box-shadow:0 2px 12px rgba(245,166,35,.45)}' +
      '.sbp-lang-opt:focus-visible,.sbp-theme-btn:focus-visible{outline:2px solid var(--acc,#F5A623);outline-offset:2px}' +
      '.sbp-theme-btn{background:var(--surf2,#1C1C28);color:var(--text,#F0EFF8);border:1.5px solid var(--bord,#2A2A3A);' +
      'border-radius:999px;width:40px;height:40px;min-width:40px;font-size:16px;cursor:pointer;flex:none;' +
      'display:flex;align-items:center;justify-content:center;box-shadow:0 2px 10px rgba(0,0,0,.14);' +
      'transition:transform .18s ease,border-color .18s ease}' +
      '.sbp-theme-btn:hover{border-color:var(--acc,#F5A623)}' +
      '.sbp-theme-btn:active,.sbp-lang-opt:active{transform:scale(.95)}' +
      '[data-theme="light"] .sbp-lang-pill,[data-theme="light"] .sbp-theme-btn{' +
      'background:var(--surf2,#F1EFFA);border-color:var(--bord,#E2DEF2);box-shadow:0 2px 10px rgba(80,60,160,.10)}' +
      '.sbp-tl-float{position:fixed;right:14px;bottom:84px;z-index:120;background:var(--surf,#15151F);' +
      'border:1px solid var(--bord,#2A2A3A);border-radius:999px;padding:5px;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.35)}' +
      '@media(min-width:1024px){.sbp-tl-float{bottom:18px}}' +
      '@media(max-width:480px){.sbp-lang-opt{padding:7px 10px;font-size:12px}}' +
      '@media(prefers-reduced-motion:reduce){.sbp-lang-opt,.sbp-theme-btn{transition:none}}';
    (document.head || document.documentElement).appendChild(st);
  }
  function injectControls() {
    if (!document.body) return;
    if (document.querySelector('[data-sbp-lang-toggle]')) { syncLangBtn(); return; }
    ensureStyle();
    /* One shared component: hide the old per-page theme button so the
       topbar never shows two theme toggles. Its page handler stays
       harmless; sbpApplyTheme keeps its icon synced if re-shown. */
    var oldBtn = document.getElementById('theme-btn');
    if (oldBtn) oldBtn.style.display = 'none';
    var wrap = document.createElement('div');
    wrap.className = 'sbp-tl-wrap';
    wrap.setAttribute('data-no-translate', '');
    wrap.innerHTML =
      '<div class="sbp-lang-pill" data-sbp-lang-toggle role="group" aria-label="Language / भाषा">' +
      '<button type="button" class="sbp-lang-opt" data-sbp-lang-opt="en" aria-pressed="false">EN</button>' +
      '<button type="button" class="sbp-lang-opt" data-sbp-lang-opt="hi" aria-pressed="false">हिंदी</button>' +
      '</div>' +
      '<button type="button" class="sbp-theme-btn" data-sbp-theme-toggle title="Theme" aria-label="Toggle dark light theme"></button>';
    var topbar = document.querySelector('.topbar, .tb, header');
    if (topbar) topbar.appendChild(wrap);
    else { wrap.classList.add('sbp-tl-float'); document.body.appendChild(wrap); }
    wrap.querySelector('[data-sbp-theme-toggle]').addEventListener('click', toggleTheme);
    wrap.querySelectorAll('[data-sbp-lang-opt]').forEach(function (b) {
      b.addEventListener('click', function () { setLang(b.getAttribute('data-sbp-lang-opt')); });
    });
    applyTheme(getTheme());
    lastLang = null; syncLangBtn();
  }
  applyTheme(getTheme());
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', injectControls);
  else injectControls();
  document.addEventListener('sbp:lang', syncLangBtn);
  /* Cross-tab sync without writing back (no storage-event loop). */
  if (window.addEventListener) window.addEventListener('storage', function (e) {
    if (!e) return;
    if (e.key === 'sbp_theme') applyTheme(e.newValue === 'light' ? 'light' : 'dark', { persist: false });
    if (e.key === 'sbp_lang') { lastLang = null; syncLangBtn(); }
  });
})();
