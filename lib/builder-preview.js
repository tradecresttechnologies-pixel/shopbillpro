/* ShopBillPro Website Builder — Live Preview planning + AI status line
 * (UMD, no dependencies). Pure logic shared by website-builder.html
 * and tests.
 *
 * Why the preview went grey (2026-12-31): after Generate, the builder
 * pointed the preview iframe at /s/<slug>. That route is served with
 * CSP "frame-ancestors 'none'" (vercel.json), so the browser refused
 * to frame even our own builder page and showed a grey broken box.
 * The pharmacy preview worked because it used srcdoc. Two more traps:
 * a stale srcdoc attribute silently overrides a later src, and an
 * unpublished draft may not resolve on /s/ at all.
 *
 * Fix strategy: srcdoc-first (just-generated HTML, then saved draft
 * HTML), /s/<slug> only as fallback, always clearing the opposite
 * attribute; vercel.json now allows frame-ancestors 'self' so the
 * fallback can render in our own builder (external sites still
 * cannot frame shop pages). If framing is still blocked, the builder
 * shows a plain fallback message + Open in new tab.
 *
 * AI status line is owner-safe: no provider names, no key details —
 * only connected / key problem (contact support) / template mode,
 * with the support code kept for support. */
(function (root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SBPBuilderPreview = factory();
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function str(v) { return String(v == null ? '' : v).trim(); }
  function isHtml(v) { return typeof v === 'string' && v.trim().length > 20 && /</.test(v); }

  /* Decide how to render the preview.
   * state: _websiteState-like { has_ai_draft, ai_published, slug, ai_html }
   * localHtml: HTML just generated in this session (template fallback).
   * Returns { mode:'srcdoc'|'src'|'empty', html, src, slug, linkHref, label } */
  function planPreview(state, localHtml, now) {
    var s = state || {};
    var slug = str(s.slug);
    var linkHref = slug ? '/s/' + slug : '';
    var canPreview = !!(s.has_ai_draft || s.ai_published || isHtml(localHtml));
    if (!canPreview) {
      return { mode: 'empty', html: '', src: '', slug: slug, linkHref: linkHref, label: '' };
    }
    if (isHtml(localHtml)) {
      return { mode: 'srcdoc', html: localHtml, src: '', slug: slug,
               linkHref: linkHref, label: slug ? '/s/' + slug : 'Draft preview' };
    }
    if (isHtml(s.ai_html)) {
      return { mode: 'srcdoc', html: s.ai_html, src: '', slug: slug,
               linkHref: linkHref, label: slug ? '/s/' + slug : 'Draft preview' };
    }
    if (slug) {
      var t = typeof now === 'number' ? now : Date.now();
      return { mode: 'src', html: '', src: '/s/' + slug + '?t=' + t, slug: slug,
               linkHref: linkHref, label: '/s/' + slug };
    }
    return { mode: 'empty', html: '', src: '', slug: '', linkHref: '', label: '' };
  }

  /* Apply a plan to an iframe element. Clears the opposite attribute
   * first: a leftover srcdoc overrides src (and vice versa confusion),
   * which is exactly how a stale/grey preview happens. srcdoc gets a
   * sandbox (generated HTML must not reach the builder's storage);
   * the same-origin /s/ fallback keeps full access so its language
   * toggle/storage keep working. */
  function applyPreview(iframe, plan) {
    if (!iframe || !plan) return false;
    if (plan.mode === 'srcdoc') {
      iframe.removeAttribute('src');
      iframe.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms');
      iframe.srcdoc = plan.html;
      iframe.dataset.previewMode = 'srcdoc';
      iframe.dataset.previewSrc = '';
      return true;
    }
    if (plan.mode === 'src') {
      iframe.removeAttribute('srcdoc');
      iframe.removeAttribute('sandbox');
      iframe.src = plan.src;
      iframe.dataset.previewMode = 'src';
      iframe.dataset.previewSrc = plan.src;
      return true;
    }
    iframe.removeAttribute('srcdoc');
    iframe.removeAttribute('src');
    iframe.dataset.previewMode = 'empty';
    iframe.dataset.previewSrc = '';
    return false;
  }

  /* After a src-mode load, decide whether the browser blocked framing.
   * Blocked frames land on about:blank (or an inaccessible document)
   * even though we asked for /s/<slug>. Pure helper for tests; the
   * builder feeds it what it can read from the iframe. */
  function isFrameBlocked(requestedSrc, loadedHref, readable) {
    if (!requestedSrc) return false;
    if (!readable) return true;
    var href = str(loadedHref);
    if (!href || href === 'about:blank') return true;
    return false;
  }

  /* Owner-safe AI status. Input: { ok:true } after AI success, or an
   * explained error { code } from builder-generate, or null (unknown).
   * Never names a provider or key; support code retained. */
  function aiStatus(input) {
    if (!input) {
      return { state: 'unknown', tone: 'muted', code: '',
        text: 'AI status will appear here after you tap Generate Website. Template mode always works.' };
    }
    if (input.checking) {
      return { state: 'checking', tone: 'muted', code: '',
        text: 'Checking AI and generating your website…' };
    }
    if (input.ok) {
      return { state: 'connected', tone: 'ok', code: '',
        text: 'AI connected — your website was generated with AI.' };
    }
    var code = str(input.code) || 'generation_failed';
    if (code === 'ai_key_invalid' || code === 'ai_key_missing' || code === 'no_active_prompt' || code === 'ai_model_unavailable') {
      return { state: 'key_problem', tone: 'warn', code: code,
        text: 'AI is not available right now — please contact ShopBillPro support. ' +
              'Your website is ready in template mode and can be published. (Support code: ' + code + ')' };
    }
    if (code === 'ai_rate_limited' || code === 'ai_timeout' || code === 'network_error') {
      return { state: 'busy', tone: 'warn', code: code,
        text: 'AI is busy right now — try Generate again in a few minutes. ' +
              'Your website is ready in template mode and can be published. (Support code: ' + code + ')' };
    }
    if (code === 'quota_exhausted') {
      var reset = str(input.resetDate || input.reset_date);
      return { state: 'quota', tone: 'warn', code: code, resetDate: reset,
        text: 'AI generation limit for this period is over' +
              (reset ? ' — it resets on ' + reset : '') + '. ' +
              'Your website is ready in template mode and can be published. (Support code: ' + code + ')' };
    }
    return { state: 'template', tone: 'warn', code: code,
      text: 'Template mode — your website was generated from your details and can be published. ' +
            '(Support code: ' + code + ')' };
  }

  /* A saved status describes the LAST attempt only. Anything older
   * than 24h (or saved by an older build with no timestamp) is stale
   * — e.g. an ai_key_invalid from before support fixed the key must
   * not keep showing "AI is not available". Returns input or null. */
  var STATUS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  function resolveSavedAiStatus(saved, now) {
    if (!saved || typeof saved !== 'object') return null;
    var ts = Number(saved.ts) || 0;
    var t = typeof now === 'number' ? now : Date.now();
    if (!ts || t - ts > STATUS_MAX_AGE_MS || ts - t > 5 * 60 * 1000) return null;
    if (saved.ok) return { ok: true };
    if (str(saved.code)) return { code: str(saved.code), resetDate: str(saved.resetDate) };
    return null;
  }

  return {
    resolveSavedAiStatus: resolveSavedAiStatus,
    planPreview: planPreview,
    applyPreview: applyPreview,
    isFrameBlocked: isFrameBlocked,
    aiStatus: aiStatus
  };
});
