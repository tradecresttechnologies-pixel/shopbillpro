/* ShopBillPro shared output escaping (Phase 0, stored-XSS hardening).
 *
 * Customer, product, dish, supplier, staff and shop names are user-entered
 * text. Interpolating them raw into innerHTML or inline onclick handlers
 * lets a crafted name run script in the owner's session (stored XSS).
 * Every such interpolation must go through one of these helpers:
 *
 * - html(s): value placed in HTML text content.
 *     <div>${SbpEscape.html(customer.name)}</div>
 * - attr(s): value placed inside a quoted HTML attribute.
 *     <div title="${SbpEscape.attr(customer.name)}">
 * - js(s): value placed inside a single-quoted JavaScript string literal
 *   that itself sits inside a double-quoted inline handler attribute.
 *     <button onclick="sendReminder('${SbpEscape.js(customer.name)}')">
 *   js() escapes backslash and the single quote for the JS literal, and
 *   &, <, > and the double quote as HTML entities so the value cannot
 *   break out of the attribute (the browser decodes the entities before
 *   the handler code is parsed, so the function receives the exact
 *   original string). Newlines become \n escapes, and because < is an
 *   entity the sequence </script> can never appear.
 *
 * All three accept null/undefined (rendered as empty) and non-strings
 * (coerced with String()). Numbers, currency formatting, dates and
 * code-generated status badges do not need escaping; user-entered text
 * always does.
 */
(function (global) {
  'use strict';

  var HTML_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function html(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return HTML_MAP[c]; });
  }

  /* Attribute values need the same set: quoting alone is not enough when
   * the value itself can contain the quote character. */
  function attr(s) {
    return html(s);
  }

  function js(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var api = { html: html, attr: attr, js: js };
  global.SbpEscape = api;
  /* Pages written against qr-menu/running-order style helpers expect a
   * global escHtml; provide it unless the page already defines its own. */
  if (typeof global.escHtml !== 'function') global.escHtml = html;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
