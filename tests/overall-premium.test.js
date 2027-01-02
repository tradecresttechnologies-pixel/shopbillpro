/* Overall premium design layer (Batch 6, 2027-01-02):
   lib/premium.css tokens/classes/safety + dashboard proof wiring.
   CSS-only batch: no role, billing or save logic may change. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('lib/premium.css');
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, ''); // comments name forbidden things
const dash = read('dashboard.html');
const pages = read('PREMIUM_PAGES.md');

// ── 1. Tokens derived from existing page variables (dark + light) ──
for (const t of ['--prem-acc:var(--acc', '--prem-grad:linear-gradient(135deg,var(--acc',
                 '--prem-surf:var(--surf', '--prem-bord:var(--bord',
                 '--prem-text:var(--text', '--prem-t2:var(--t2',
                 '--prem-radius:16px', '--prem-radius-lg:18px',
                 '--prem-shadow:', '--prem-shadow-hover:', '--prem-ring:']) {
  ok(css.includes(t), 'token ' + t);
}
ok(css.includes('[data-theme="light"]'), 'light theme token block');
ok(css.includes('#FF8A00'), 'pharmacy orange gradient end-stop kept');
ok(css.includes("var(--font-h,'Outfit'"), 'Outfit heading font from page token');

// ── 2. Real app classes covered (grep evidence, 69 pages) ──
const CLASSES = ['.card', '.scard', '.ph-card', '.fsec', '.sum-card', '.chart-card',
  '.stat-card', '.kpi', '.kpi-card', '.gst-card', '.prem-card',
  '.sc-lbl', '.sc-val', '.sc-sub', '.stat-label', '.stat-val', '.kpi-l', '.kpi-v',
  '.sec-t', '.section-title', '.fsec-t', '.sec-link',
  '.qa-btn', '.qa-ic', '.qa-lb', '.greet-wrap', '.date-chip', '.alert-strip',
  '.bill-card', '.cust-mini', '.cust-card', '.menu-it',
  '.tbl', 'table.ph', '.tbl-wrap',
  '.btn-pri', '.btn-primary', '.ph-btn', '.btn-sec', '.btn-secondary',
  '.btn-ghost', '.btn-danger', '.btn-success', '.ic-btn', '.back-btn', '.avatar',
  '.ff input', '.inp', '.search-inp', '.ph-field input', '.ph-search',
  '.badge', '.status-badge', '.ph-tag', '.pill', '.chip', '.chip.on',
  '.sheet', '.modal-card', '.toast',
  '.empty', '.empty-state', '.empty-title', '.loader', '.spinner', '.skeleton',
  '.ph-alert', '.topbar', '.tb-title', '.prem-kpi', '.prem-icon-tile',
  '.prem-empty', '.prem-list', '.prem-dash'];
for (const c of CLASSES) ok(css.includes(c), 'selector covered ' + c);
ok(/text-transform:uppercase/.test(css), 'KPI label uppercase');
ok(/font-variant-numeric:tabular-nums/.test(css), 'KPI value tabular numbers');
ok(/border-radius:var\(--prem-radius\)/.test(css), 'unified card radius');
ok(/box-shadow:var\(--prem-inset\),var\(--prem-shadow\)/.test(css), 'layered card shadow');

// ── 3. Safety contract: shell / POS / nav layout untouched ──
ok(!/#app\s*\{/.test(cssCode), 'no #app shell rule (fix.css owns sidebar margin)');
ok(!/\.bnav[^{]*\{/.test(cssCode), 'no bottom-nav rule');
ok(!cssCode.includes('.pos-grid') && !cssCode.includes('.pos-item'), 'POS grid/tiles not styled');
ok(!/margin-left\s*:/.test(cssCode), 'no margin-left anywhere');
ok(!/\.sb\s*\{[^}]*padding/.test(cssCode), 'no .sb padding override');
const noReduced = cssCode.replace(/@media \(prefers-reduced-motion:reduce\)\{[\s\S]*?\n\}/, '');
ok(!noReduced.includes('!important'), '!important only inside reduced-motion');
ok(!/@import/.test(cssCode), 'no @import');
ok(!/url\s*\(/.test(cssCode), 'no external url() assets');
ok(!/https?:\/\//.test(cssCode), 'no external hosts');
ok(!/\.section[,\s{]/.test(cssCode), 'admin-only .section not targeted');
// Buttons/inputs: premium must not resize tap targets or form layout
const btnBlock = css.match(/\.btn-pri,\.btn-primary,\.ph-btn\{([^}]*)\}/)[1];
ok(!/width|padding|font-size/.test(btnBlock), 'primary button size untouched');
const inpFocus = css.match(/\.ff input:focus[^{]*\{([^}]*)\}/)[1];
ok(inpFocus.includes('box-shadow:var(--prem-ring)'), 'input focus ring');
ok(!/padding|font-size|height/.test(inpFocus), 'input focus does not shift layout');

// ── 4. Motion + responsive ──
ok(css.includes('@media (prefers-reduced-motion:reduce)'), 'reduced-motion block');
ok(css.includes('@media (hover:hover)'), 'hover lift pointer-only');
ok(css.includes('@media (max-width:480px)'), 'phone breakpoint');
ok(css.includes('@media (min-width:1024px)'), 'laptop breakpoint');
ok(/\.prem-dash\{max-width:1180px/.test(css), 'desktop dashboard column = pharmacy 1180');
ok(/\.prem-dash \.stats-grid\{grid-template-columns:repeat\(4,1fr\)\}/.test(css), 'desktop 4-up KPI');
ok(css.includes('scrollbar-width:thin'), 'subtle scrollbar');
ok(css.includes('@media print'), 'print flattening');
ok((css.match(/\{/g) || []).length === (css.match(/\}/g) || []).length, 'CSS braces balanced');

// ── 5. Dashboard proof integration ──
const link = '<link rel="stylesheet" href="lib/premium.css">';
ok(dash.split(link).length === 2, 'dashboard links premium.css exactly once');
ok(dash.indexOf(link) > dash.indexOf('<link rel="stylesheet" href="fix.css">'),
   'premium loads after fix.css');
ok(dash.indexOf(link) > dash.indexOf('href="/styles.css"'), 'premium loads after styles.css');
ok(dash.indexOf(link) < dash.indexOf('</head>'), 'premium link inside head');
for (const hook of ['class="prem-dash"', 'prem-kpi', 'class="qa-scroll prem-qa" id="qa-grid"',
                    'prem-card" id="gst-card"', 'class="prem-list" id="recent-bills-list"',
                    'class="prem-list" id="outstanding-custs-list"']) {
  ok(dash.includes(hook), 'dashboard hook ' + hook);
}
ok((dash.match(/prem-kpi/g) || []).length === 4, 'all 4 KPI cards hooked');
// Role quick-action logic untouched by the CSS batch
for (const s of ['function renderQuickActions(macro)', '_qaBlockedByRole',
                 "cashier: ['reports.html'", "viewer: ['tab=gst', 'billing.html'",
                 "const grid = document.getElementById('qa-grid')"]) {
  ok(dash.includes(s), 'role QA logic intact: ' + s);
}
// Inline scripts still parse (syntax only, nothing executed)
const scripts = [...dash.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
ok(scripts.length >= 5, 'dashboard inline scripts found: ' + scripts.length);
scripts.forEach((code, i) => {
  try { new vm.Script(code); } catch (e) { ok(false, 'inline script ' + i + ' parses: ' + e.message); }
});
ok(true, 'all dashboard inline scripts parse');

// ── 6. Injection list for coordinator ──
ok(pages.includes(link), 'PREMIUM_PAGES carries the injection snippet');
for (const p of ['dashboard.html', 'billing.html', 'bills.html', 'customers.html',
                 'stock.html', 'reports.html', 'settings.html', 'pharmacy.html',
                 'appointments.html', 'front-desk.html', 'kitchen.html']) {
  ok(pages.includes(p), 'page listed ' + p);
}
ok(/Do NOT inject[\s\S]*admin-\*\.html/.test(pages), 'admin pages excluded with reason');
ok(/last stylesheet/i.test(pages), 'load-order instruction present');

console.log('overall-premium: ' + n + ' checks passed');
