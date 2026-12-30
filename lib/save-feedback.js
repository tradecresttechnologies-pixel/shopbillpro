/* ShopBillPro save-feedback helper.
   Fixes the "website feels dead after Save" problem: every save gets
   1) button loading state (disabled + spinner + "Saving..."),
   2) a visible success/error toast (fixed position, seen from any
      scroll position), and
   3) double-submit protection while a save is in flight.
   Pages with their own toast() keep it; this helper adds the loading
   state and guard around their existing save buttons/forms, and
   pharmacy uses SBPSaveFeedback.toast() directly for specific
   messages ("Profile saved", "Medicine saved", ...).
   After-save data refresh stays with each page (re-fetch/re-render);
   the toast is what makes that refresh visible to the user. */
(function (root) {
  'use strict';

  var SAVE_TEXT = /^(save|add|update|publish|apply|submit|create|send|confirm|record|collect|checkout|pay|book|check[ -]?in|complete|approve|upload|import|generate)\b/i;
  var EXCLUDE_TEXT = /\b(print|export|download|open|view|edit|delete|remove|clear|search|filter|login|logout|cancel|close|back|next|previous|undo|refresh|scan|photo|image|file|choose|browse)\b/i;

  function isSaveButtonText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 60) return false;
    if (EXCLUDE_TEXT.test(t)) return false;
    return SAVE_TEXT.test(t);
  }
  function loadingLabel(text) {
    var t = String(text || '').toLowerCase();
    if (/publish/.test(t)) return 'Publishing...';
    if (/apply/.test(t)) return 'Applying...';
    if (/send/.test(t)) return 'Sending...';
    if (/upload|import/.test(t)) return 'Uploading...';
    if (/add/.test(t)) return 'Adding...';
    if (/update/.test(t)) return 'Updating...';
    if (/create|book/.test(t)) return 'Creating...';
    return 'Saving...';
  }

  var api = { isSaveButtonText: isSaveButtonText, loadingLabel: loadingLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root || !root.document) return;

  var doc = root.document;

  function ensureStyles() {
    if (doc.getElementById('sbp-save-feedback-css')) return;
    var st = doc.createElement('style');
    st.id = 'sbp-save-feedback-css';
    st.textContent =
      '#sbp-save-toasts{position:fixed;bottom:calc(84px + env(safe-area-inset-bottom,0px));' +
      'left:50%;transform:translateX(-50%);z-index:100000;display:flex;flex-direction:column;' +
      'align-items:center;gap:8px;pointer-events:none;width:max-content;max-width:calc(100vw - 32px)}' +
      '.sbp-save-toast{background:#14532d;color:#fff;padding:12px 20px;border-radius:14px;' +
      'font-size:14px;font-weight:700;line-height:1.35;text-align:center;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.4);animation:sbpToastIn .22s ease;max-width:100%}' +
      '.sbp-save-toast.error{background:#991b1b}.sbp-save-toast.warn{background:#92400e}' +
      '.sbp-save-toast.info{background:#1e3a5f}' +
      '@keyframes sbpToastIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}' +
      '.sbp-spinner{display:inline-block;width:14px;height:14px;margin-right:8px;' +
      'border:2px solid rgba(255,255,255,.45);border-top-color:#fff;border-radius:50%;' +
      'vertical-align:-2px;animation:sbpSpin .7s linear infinite}' +
      '@keyframes sbpSpin{to{transform:rotate(360deg)}}' +
      'button.sbp-loading{opacity:.75;cursor:wait!important;pointer-events:none}';
    (doc.head || doc.documentElement).appendChild(st);
  }

  function toast(msg, type, dur) {
    ensureStyles();
    var box = doc.getElementById('sbp-save-toasts');
    if (!box) {
      box = doc.createElement('div');
      box.id = 'sbp-save-toasts';
      box.setAttribute('aria-live', 'polite');
      doc.body.appendChild(box);
    }
    var t = doc.createElement('div');
    t.className = 'sbp-save-toast' + (type && type !== 'success' ? ' ' + type : '');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(function () {
      t.style.transition = 'opacity .25s';
      t.style.opacity = '0';
      setTimeout(function () { t.remove(); }, 260);
    }, dur || 3600);
    return t;
  }

  function isLoading(btn) {
    return !!(btn && btn.dataset && btn.dataset.sbpLoading === '1');
  }

  function setLoading(btn, on, label) {
    if (!btn || !btn.dataset) return;
    ensureStyles();
    if (on) {
      if (isLoading(btn)) return;
      btn.dataset.sbpLoading = '1';
      btn.dataset.sbpOrigHtml = btn.innerHTML;
      btn.dataset.sbpOrigDisabled = btn.disabled ? '1' : '';
      btn.disabled = true;
      btn.classList.add('sbp-loading');
      btn.setAttribute('aria-busy', 'true');
      btn.innerHTML = '<span class="sbp-spinner"></span>' +
        (label || loadingLabel(btn.textContent));
    } else {
      if (!isLoading(btn)) return;
      btn.innerHTML = btn.dataset.sbpOrigHtml || btn.innerHTML;
      btn.disabled = btn.dataset.sbpOrigDisabled === '1';
      btn.classList.remove('sbp-loading');
      btn.removeAttribute('aria-busy');
      delete btn.dataset.sbpLoading;
      delete btn.dataset.sbpOrigHtml;
      delete btn.dataset.sbpOrigDisabled;
    }
  }

  /* Run an async save with loading + toast. Returns the result, or
     null on error (error toast shown, form data untouched). */
  function run(btn, fn, opts) {
    opts = opts || {};
    if (isLoading(btn)) return Promise.resolve(null);
    setLoading(btn, true, opts.label);
    return Promise.resolve()
      .then(fn)
      .then(function (result) {
        var msg = typeof opts.success === 'function' ? opts.success(result) : opts.success;
        if (msg) toast(msg, 'success');
        return result;
      })
      .catch(function (err) {
        var msg = typeof opts.error === 'function' ? opts.error(err) : opts.error;
        toast(msg || ('Could not save. ' + ((err && err.message) || 'Please try again.')), 'error', 5200);
        if (opts.rethrow) throw err;
        return null;
      })
      .then(function (result) {
        setLoading(btn, false);
        return result;
      }, function (err) {
        setLoading(btn, false);
        throw err;
      });
  }

  /* Auto-enhance existing pages: save-like buttons and form submits
     get loading + double-submit guard. Completion is detected from
     the page's own reaction (list re-render, message banner, modal
     close, existing toast) via DOM mutations; a safety timeout
     always restores the button so nothing can stay stuck. */
  function watchCompletion(btn) {
    var done = false, quietTimer = null;
    function finish() {
      if (done) return;
      done = true;
      if (observer) observer.disconnect();
      clearTimeout(hardTimer);
      clearTimeout(quietTimer);
      setLoading(btn, false);
    }
    var observer = null;
    if (root.MutationObserver && doc.body) {
      observer = new root.MutationObserver(function (mutations) {
        var relevant = mutations.some(function (m) {
          var el = m.target;
          if (!el || el === btn || (btn.contains && btn.contains(el))) return false;
          if (el.id === 'sbp-save-toasts') return false;
          if (el.closest && el.closest('#sbp-save-toasts')) return false;
          return true;
        });
        if (!relevant) return;
        clearTimeout(quietTimer);
        quietTimer = setTimeout(finish, 450);
      });
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
    }
    var hardTimer = setTimeout(finish, 20000);
    return finish;
  }

  function enhance() {
    ensureStyles();
    doc.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form || form.tagName !== 'FORM') return;
      var btn = e.submitter ||
        form.querySelector('button[type="submit"],input[type="submit"],button:not([type])');
      if (!btn) return;
      if (isLoading(btn)) { e.preventDefault(); e.stopPropagation(); return; }
      /* Only guard forms whose submit button looks like a save, or
         that carry no button text to judge (icon-only submit). */
      var label = btn.textContent || btn.value || '';
      if (label && !isSaveButtonText(label)) return;
      setLoading(btn, true);
      watchCompletion(btn);
    }, true);

    doc.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest
        ? e.target.closest('button,input[type="button"],input[type="submit"]') : null;
      if (!btn || btn.disabled && !isLoading(btn)) return;
      if (btn.dataset && btn.dataset.noSaveFeedback !== undefined) return;
      var label = btn.textContent || btn.value || '';
      if (!isSaveButtonText(label)) return;
      if (isLoading(btn)) { e.preventDefault(); e.stopPropagation(); return; }
      /* Submit buttons are handled by the submit listener above. */
      if ((btn.type || '').toLowerCase() === 'submit' && btn.form) return;
      setLoading(btn, true);
      watchCompletion(btn);
    }, true);
  }

  api.toast = toast;
  api.setLoading = setLoading;
  api.isLoading = isLoading;
  api.run = run;
  root.SBPSaveFeedback = api;

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', enhance);
  } else {
    enhance();
  }
})(typeof window !== 'undefined' ? window : null);
