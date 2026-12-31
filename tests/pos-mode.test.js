'use strict';
/* POS Mode switch (live cross-check 2026-12-31).
   Pharmacy Billing POS opened Manual Bill and POS Mode tab was dead.
   Root cause: save-feedback <script src> was inserted before the
   first </body></html> in billing/bills/bookings — which lives
   inside a bill/print template literal inside the main inline
   script. Its </script> ended the main script early, syntax error,
   switchMode() never defined. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* No src-script tag may sit inside an inline script block.
   Browser scan: inline script content ends at first </script. */
function srcInsideInline(html) {
  let pos = 0;
  const re = /<script\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html))) {
    const isSrc = /src=/.test(m[1]);
    const end = html.toLowerCase().indexOf('</script', m.index);
    if (!isSrc) {
      const inner = html.slice(m.index, end);
      if (/<script\b[^>]*src=/.test(inner.slice(m[0].length))) return true;
      re.lastIndex = end;
    }
  }
  return false;
}
for (const f of ['billing.html', 'bills.html', 'bookings.html']) {
  const html = read(f);
  ok(!srcInsideInline(html), f + ': no script-src inside inline script');
  ok(html.indexOf('lib/save-feedback.js') > html.lastIndexOf('</script>', html.lastIndexOf('</body>') - 200) ||
     html.slice(html.lastIndexOf('</body>') - 120).includes('save-feedback'),
     f + ': save-feedback at real end of body');
}

/* Main billing inline script parses (switchMode defined). */
const billing = read('billing.html');
const start = billing.indexOf('// SHOPBILL PRO — BILLING ENGINE');
const scriptStart = billing.lastIndexOf('<script>', start);
const scriptEnd = billing.toLowerCase().indexOf('</script', start);
const mainJs = billing.slice(scriptStart + '<script>'.length, scriptEnd);
new vm.Script(mainJs); n++; // throws on syntax error
ok(/function switchMode\(mode\)/.test(mainJs), 'switchMode defined in main script');

/* Tabs wired both ways, divs (save-feedback only guards buttons). */
ok(billing.includes(`id="tab-pos"`) && billing.includes(`onclick="switchMode('pos')"`), 'POS tab handler');
ok(billing.includes(`id="tab-manual"`) && billing.includes(`onclick="switchMode('manual')"`), 'Manual tab handler');
ok(!/<button[^>]*id="tab-(pos|manual)"/.test(billing), 'mode tabs are not save buttons');

/* ?mode=pos applies immediately after switchMode, not only in init. */
const early = mainJs.indexOf(`get('mode')==='pos') switchMode('pos')`);
ok(early > mainJs.indexOf('function switchMode'), 'mode=pos applied right after switchMode def');
ok(early < mainJs.indexOf('async function init'), 'mode=pos before async init');

/* UI switch cannot be killed by POS data/render error. */
ok(/try\{\s*_posItems=JSON\.parse/.test(mainJs), 'POS load/render guarded');
ok(mainJs.includes(`document.getElementById('view-pos').style.display=isManual?'none':'flex'`),
   'view-pos toggled before data load');

/* Sidebar pharmacy link + POS grid/search/cart present. */
const sidebar = read('lib/sidebar-engine.js');
ok(sidebar.includes(`href: 'billing.html?mode=pos'`), 'pharmacy Billing POS link mode=pos');
for (const id of ['view-pos', 'pos-grid', 'pos-search-inp']) {
  ok(billing.includes(`id="${id}"`), 'POS element #' + id);
}
ok(/function renderPOS\(/.test(mainJs), 'renderPOS defined');
ok(mainJs.includes('_pharmLoadIntoPOS()'), 'pharmacy medicines load into POS');

console.log(`pos-mode: ${n} assertions passed`);
