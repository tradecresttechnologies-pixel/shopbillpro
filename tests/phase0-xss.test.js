/* Phase 0 stored-XSS escaping tests. Run: node tests/phase0-xss.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Esc = require('../lib/sbp-escape.js');
let n = 0;
function eq(actual, expected, msg) { assert.strictEqual(actual, expected, msg + ` (got ${actual}, want ${expected})`); n++; }
function ok(cond, msg) { assert.ok(cond, msg); n++; }

/* Crafted customer / dish names from the Phase 0 brief. */
const SCRIPT = '<script>alert(1)</script>';
const IMG = '"><img src=x onerror=alert(1)>';
const QUOTE = "O'Brien\");alert(1);//";

/* --- html(): inert in text content --- */
eq(Esc.html(SCRIPT), '&lt;script&gt;alert(1)&lt;/script&gt;', 'html script tag');
eq(Esc.html(IMG), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;', 'html img onerror');
eq(Esc.html(QUOTE), 'O&#39;Brien&quot;);alert(1);//', 'html quote breakout');
eq(Esc.html('Paneer & Naan <special>'), 'Paneer &amp; Naan &lt;special&gt;', 'html normal dish name');
eq(Esc.html(null), '', 'html null');
eq(Esc.html(undefined), '', 'html undefined');
eq(Esc.html(0), '0', 'html number');

/* --- attr(): cannot break out of a quoted attribute --- */
eq(Esc.attr(IMG), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;', 'attr img onerror');
ok(!/["<>]/.test(Esc.attr(SCRIPT + IMG + QUOTE)), 'attr leaves no raw quote or angle bracket');

/* --- js(): safe inside onclick="fn('${...}')" ---
 * Simulate the browser: HTML entities in the attribute value are decoded
 * first, then the handler source is parsed as JavaScript. The function
 * must receive the exact original string and nothing may execute. */
function simulateOnclick(name) {
  const attrValue = `capture('${Esc.js(name)}')`;
  const decoded = attrValue
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  let received = null;
  const capture = (v) => { received = v; };
  // eslint-disable-next-line no-eval
  eval(decoded);
  return received;
}
for (const payload of [SCRIPT, IMG, QUOTE, 'back\\slash', 'line1\nline2', "a'b\"c<d>&e", '&quot;already', '₹500 Thali']) {
  eq(simulateOnclick(payload), payload, 'js round-trips exactly: ' + JSON.stringify(payload));
}
ok(!Esc.js(SCRIPT).includes('</script'), 'js never emits </script>');
ok(!Esc.js(IMG).includes('"'), 'js leaves no raw double quote for the attribute');
eq(Esc.js(null), '', 'js null');

/* --- Global alias + fallback snippet shipped in the pages ---
 * Each owned page loads lib/sbp-escape.js, then defines a fallback-safe
 * local escHtml. Extract that inline snippet from dashboard.html and run
 * it with no SbpEscape present (lib failed to load): it must behave the
 * same as the library. */
const dash = fs.readFileSync(path.join(__dirname, '..', 'dashboard.html'), 'utf8');
ok(dash.includes('lib/sbp-escape.js'), 'dashboard loads lib/sbp-escape.js');
const m = dash.match(/<script>(\/\* Phase 0: stored-XSS escaping[\s\S]*?)<\/script>/);
ok(m, 'fallback snippet present in dashboard.html');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(m[1], sandbox);
eq(typeof sandbox.escHtml, 'function', 'fallback defines escHtml');
eq(sandbox.escHtml(SCRIPT), Esc.html(SCRIPT), 'fallback escHtml matches lib html');
eq(sandbox.window.SbpEscape.js(QUOTE), Esc.js(QUOTE), 'fallback js matches lib js');
eq(sandbox.window.SbpEscape.attr(IMG), Esc.attr(IMG), 'fallback attr matches lib attr');

/* Every owned page loads the shared escaper before its main inline script. */
for (const page of ['dashboard.html', 'customers.html', 'reports.html', 'billing.html', 'bills.html', 'menu.html']) {
  const src = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
  ok(src.includes('<script src="lib/sbp-escape.js'), page + ' loads lib/sbp-escape.js');
  ok(src.includes('var escHtml='), page + ' defines fallback-safe escHtml');
}

console.log(`phase0-xss: ${n} assertions passed`);
