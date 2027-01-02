/* ShopBillPro app language — proper software English only (Vinay rule,
   2026-12-26; Batch 5, 2027-01-02).
   This file is loaded ONLY by app pages. Public shop websites keep
   Hindi + English via lib/public-i18n.js — untouched by this change.
   Behaviour: force English, hide leftover Hindi spans (.lang-hi) in the
   app, and neutralise any stored/toggled 'hi' preference. The Hindi
   toggle UI itself lives in settings.html (another batch's file); even
   if tapped there, the next page load returns to English. Physical
   removal of the remaining lang-hi spans across app files is parked
   (count reported in Batch 5 report) — they are never displayed. */
(function () {
  'use strict';
  try { localStorage.setItem('sbp_lang', 'en'); } catch (e) {}
  document.documentElement.lang = 'en';
  document.documentElement.classList.remove('lang-hi');
  if (document.body) document.body.classList.remove('lang-hi');
  var style = document.createElement('style');
  style.id = 'sbp-english-only';
  style.textContent =
    '.lang-hi{display:none!important}' +
    'html[lang="hi"] .lang-hi{display:none!important}' +
    '.lang-en{display:inline!important}' +
    '[data-lang-toggle],[data-sbp-lang-toggle]{display:none!important}';
  (document.head || document.documentElement).appendChild(style);
  function sbpApplyLang() {
    try { localStorage.setItem('sbp_lang', 'en'); } catch (e) {}
    document.documentElement.lang = 'en';
    if (document.body) document.body.classList.remove('lang-hi');
  }
  window.sbpApplyLang = sbpApplyLang;
  window.sbpSetLang = function () { sbpApplyLang(); }; /* English only in app */
  window.SBP_TRANSLATIONS = { en: {}, hi: {} };
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', sbpApplyLang);
})();
