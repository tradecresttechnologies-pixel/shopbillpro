/* Staff-role block fix: clean-URL guard loop (2027-01-02).
   Vinay cashier screenshot: URL /dashboard?blocked=staff-role, blank.
   Root: host 308s /dashboard.html -> /dashboard; guard compared
   'dashboard' vs PAGE_ROLES 'dashboard.html', default-denied cashier,
   redirected to dashboard.html?blocked=staff-role, host 308ed back,
   loop forever. These tests simulate the exact session keys login
   writes and the exact clean-URL pathnames the browser sees. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.error('FAIL:', m); } }

const guard = require(path.join(ROOT, 'lib/auth-guard.js'));

/* 1. Page-name normalization: clean URL == .html form */
ok(guard.normPage('/dashboard') === 'dashboard.html', 'clean /dashboard -> dashboard.html');
ok(guard.normPage('/dashboard.html') === 'dashboard.html', '.html stays');
ok(guard.normPage('/pages/dashboard') === 'dashboard.html', 'pages/ clean');
ok(guard.normPage('/') === 'dashboard.html', 'root -> dashboard');
ok(guard.normPage('/website-builder?x=1') === 'website-builder.html', 'query stripped');

/* 2. Exact cashier session as login writes it (role may be 'Cashier'
      from RPC/DB) passes dashboard in BOTH url forms */
for (const role of ['cashier', 'Cashier', ' CASHIER ']) {
  ok(guard.canAccess(role, 'dashboard', true), role + ' clean dashboard allowed');
  ok(guard.canAccess(role, 'dashboard.html', true), role + ' .html dashboard allowed');
  ok(!guard.canAccess(role, 'website-builder', true), role + ' builder blocked');
  ok(!guard.canAccess(role, 'reports', true), role + ' reports blocked');
  ok(guard.canAccess(role, 'billing', true), role + ' billing allowed');
}

/* 3. Every staff role landing passes in clean-URL form */
const landings = {
  manager: 'dashboard', pharmacist: 'dashboard', cashier: 'dashboard',
  viewer: 'dashboard', receptionist: 'dashboard',
  kitchen: 'kitchen', housekeeper: 'housekeeping'
};
for (const [role, page] of Object.entries(landings)) {
  ok(guard.canAccess(role, page, true), role + ' landing /' + page + ' allowed');
  ok(guard.destinationFor(role, 'pharmacy') === page + '.html' ||
     (role === 'receptionist' && guard.destinationFor(role, 'pharmacy') === 'dashboard.html'),
     role + ' destination is its landing');
}
ok(guard.destinationFor('receptionist', 'hotel') === 'front-desk.html', 'receptionist hotel -> front desk');
ok(guard.canAccess('receptionist', 'front-desk', true), 'receptionist clean front-desk allowed');
ok(guard.canAccess('Housekeeping', 'housekeeping', true), 'housekeeping alias allowed');
ok(guard.canAccess('manager', 'team', true), 'manager team allowed');
ok(!guard.canAccess('manager', 'subscription', true), 'manager subscription blocked');
ok(guard.canAccess('Admin', 'anything', false), 'owner passes all');
ok(guard.canAccess('', 'dashboard', true), 'unknown staff role still lands dashboard, never blank loop');

/* 4. Auto-guard simulation with fake window/localStorage/document */
const guardSrc = fs.readFileSync(path.join(ROOT, 'lib/auth-guard.js'), 'utf8');
function runGuard({ pathname, search = '', role = 'Cashier', isStaff = '1', shopType = 'pharmacy' }) {
  const store = {
    sbp_is_staff: isStaff, sbp_role: role,
    sbp_shop: JSON.stringify({ id: 'shop1', shop_type: shopType })
  };
  const replaced = [];
  const notes = [];
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    document: {
      readyState: 'complete',
      body: { appendChild: el => notes.push(el) },
      getElementById: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
      addEventListener() {}
    },
    setTimeout: () => 0
  };
  sandbox.window = {
    location: {
      pathname, search, hash: '',
      replace: u => replaced.push(u)
    },
    history: { replaceState: (a, b, u) => { sandbox.window.location.replacedState = u; } },
    addEventListener() {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(guardSrc, sandbox);
  return { replaced, store, notes, loc: sandbox.window.location };
}

/* Cashier on clean /dashboard: NO redirect (the Vinay bug) */
let r = runGuard({ pathname: '/dashboard' });
ok(r.replaced.length === 0, 'cashier /dashboard no redirect, got ' + r.replaced);
ok(r.store.sbp_role === 'cashier', 'stored role healed to canonical cashier');
r = runGuard({ pathname: '/dashboard', search: '?blocked=staff-role' });
ok(r.replaced.length === 0, 'cashier /dashboard?blocked does not re-block/loop');
ok(r.notes.length === 1, 'blocked notice shown visibly on landing');
ok(r.loc.replacedState === '/dashboard', 'blocked param stripped from URL');

/* Cashier on forbidden clean page -> cashier landing, once */
r = runGuard({ pathname: '/website-builder' });
ok(r.replaced.length === 1 && r.replaced[0] === 'dashboard.html?blocked=staff-role',
   'cashier builder -> dashboard blocked once, got ' + r.replaced);
r = runGuard({ pathname: '/pages/reports' });
ok(r.replaced.length === 1 && r.replaced[0] === '../dashboard.html?blocked=staff-role',
   'pages/ forbidden -> ../dashboard, got ' + r.replaced);

/* Each role on its clean landing: no redirect */
for (const [role, page] of Object.entries(landings)) {
  r = runGuard({ pathname: '/' + page, role });
  ok(r.replaced.length === 0, role + ' /' + page + ' no redirect');
}
r = runGuard({ pathname: '/front-desk', role: 'receptionist', shopType: 'hotel' });
ok(r.replaced.length === 0, 'receptionist hotel front-desk no redirect');
r = runGuard({ pathname: '/dashboard', role: 'kitchen' });
ok(r.replaced[0] === 'kitchen.html?blocked=staff-role', 'kitchen dashboard -> kitchen board');
r = runGuard({ pathname: '/dashboard', role: 'Admin', isStaff: '0' });
ok(r.replaced.length === 0, 'owner dashboard untouched');

/* 5. Canonical role writes at login/data-load sources */
const resolve = require(path.join(ROOT, 'lib/staff-login-resolve.js'));
ok(resolve.normRole('Cashier') === 'cashier', 'resolve normRole Cashier');
ok(resolve.normRole('Housekeeping') === 'housekeeper', 'resolve normRole housekeeping');
ok(resolve.normRole(null) === 'cashier', 'resolve normRole default');
(async () => {
  const store = { m: {}, setItem(k, v) { this.m[k] = v; }, removeItem(k) { delete this.m[k]; } };
  const sb = { rpc: async () => ({ data: { ok: true, role: 'Cashier', shop: { id: 's1' } }, error: null }) };
  const out = await resolve.resolveStaffLogin(sb, { id: 'u1', email: 'c@x.in', user_metadata: {} }, 'c@x.in', store);
  ok(out.role === 'cashier' && store.m.sbp_role === 'cashier' && store.m.sbp_is_staff === '1',
     'RPC Cashier written canonical cashier');
  const dl = require(path.join(ROOT, 'lib/sbp-data-load.js'));
  if (dl.normRole) ok(dl.normRole('Pharmacist') === 'pharmacist', 'data-load normRole');

  /* 6. Cache-bust: every page including auth-guard uses v=138 */
  let pages = 0, stale = 0;
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.html')) {
        const t = fs.readFileSync(f, 'utf8');
        if (t.includes('auth-guard.js')) { pages++; if (!t.includes('auth-guard.js?v=138')) stale++; }
      }
    }
  })(ROOT);
  ok(pages >= 40 && stale === 0, 'auth-guard v138 on all ' + pages + ' pages, stale=' + stale);

  console.log('staff-role-block-fix: ' + (n - fails) + '/' + n + ' assertions passed');
  if (fails) process.exit(1);
})();
