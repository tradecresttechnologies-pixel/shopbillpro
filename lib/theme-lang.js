/* Shared theme + language controls (2027-01-02).
   Every app page gets: persisted dark/light (sbp_theme, applied
   pre-paint by the inline snippet injected in <head>) and EN/हिंदी
   (sbp_lang via lang.js), with visible toggles in the topbar —
   or a floating pill when a page has no topbar. Pages that already
   have #theme-btn keep it (synced here); language toggle is added
   everywhere it is missing. No layout shell changes. */
(function () {
  'use strict';
  function getTheme() {
    try { return localStorage.getItem('sbp_theme') === 'light' ? 'light' : 'dark'; }
    catch (e) { return 'dark'; }
  }
  function applyTheme(theme) {
    theme = theme === 'light' ? 'light' : 'dark';
    try { localStorage.setItem('sbp_theme', theme); } catch (e) {}
    document.documentElement.setAttribute('data-theme', theme);
    var btn = document.getElementById('theme-btn');
    if (btn) btn.textContent = theme === 'light' ? '🌙' : '☀️';
    var mine = document.querySelector('[data-sbp-theme-toggle]');
    if (mine) mine.textContent = theme === 'light' ? '🌙' : '☀️';
    var chk = document.getElementById('theme-chk');
    if (chk) chk.checked = theme === 'light';
    try { document.dispatchEvent(new CustomEvent('sbp:theme', { detail: { theme: theme } })); } catch (e) {}
    return theme;
  }
  function toggleTheme() { return applyTheme(getTheme() === 'light' ? 'dark' : 'light'); }
  window.sbpApplyTheme = applyTheme;
  window.sbpToggleTheme = toggleTheme;
  window.sbpGetTheme = getTheme;
  // Pages without their own toggleTheme get the shared one.
  if (typeof window.toggleTheme !== 'function') window.toggleTheme = toggleTheme;

  function langNow() {
    return (window.sbpGetLang ? window.sbpGetLang()
      : (localStorage.getItem('sbp_lang') === 'hi' ? 'hi' : 'en'));
  }
  function syncLangBtn() {
    var b = document.querySelector('[data-sbp-lang-toggle]');
    if (b) b.textContent = langNow() === 'hi' ? 'EN' : 'हिंदी';
  }
  function ensureStyle() {
    if (document.getElementById('sbp-theme-lang-style')) return;
    var st = document.createElement('style');
    st.id = 'sbp-theme-lang-style';
    st.textContent =
      '.sbp-tl-btn{background:var(--surf2,#1C1C28);color:var(--text,#F0EFF8);' +
      'border:1px solid var(--bord,#2A2A3A);border-radius:999px;min-width:38px;height:38px;' +
      'padding:0 10px;font-size:13px;font-weight:800;cursor:pointer;flex:none}' +
      '.sbp-tl-wrap{display:flex;gap:8px;align-items:center;margin-left:auto}' +
      '.sbp-tl-float{position:fixed;right:14px;bottom:84px;z-index:120;display:flex;gap:8px}' +
      '@media(min-width:1024px){.sbp-tl-float{bottom:18px}}';
    (document.head || document.documentElement).appendChild(st);
  }
  function injectControls() {
    if (!document.body || document.querySelector('[data-sbp-lang-toggle]')) return;
    ensureStyle();
    var wrap = document.createElement('div');
    wrap.className = 'sbp-tl-wrap';
    wrap.setAttribute('data-no-translate', '');
    var html = '';
    if (!document.getElementById('theme-btn'))
      html += '<button type="button" class="sbp-tl-btn" data-sbp-theme-toggle title="Theme" aria-label="Toggle dark light theme"></button>';
    html += '<button type="button" class="sbp-tl-btn" data-sbp-lang-toggle title="Language" aria-label="Toggle English Hindi"></button>';
    wrap.innerHTML = html;
    var topbar = document.querySelector('.topbar, .tb, header');
    if (topbar) topbar.appendChild(wrap);
    else { wrap.classList.add('sbp-tl-float'); document.body.appendChild(wrap); }
    var tb = wrap.querySelector('[data-sbp-theme-toggle]');
    if (tb) tb.addEventListener('click', toggleTheme);
    var lb = wrap.querySelector('[data-sbp-lang-toggle]');
    if (lb) lb.addEventListener('click', function () {
      var next = langNow() === 'hi' ? 'en' : 'hi';
      if (window.sbpSetLang) window.sbpSetLang(next);
      else { try { localStorage.setItem('sbp_lang', next); } catch (e) {} location.reload(); }
      syncLangBtn();
    });
    applyTheme(getTheme());
    syncLangBtn();
  }
  applyTheme(getTheme());
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', injectControls);
  else injectControls();
  document.addEventListener('sbp:lang', syncLangBtn);
})();
