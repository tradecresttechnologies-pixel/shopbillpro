/* Sector x role matrix (Vinay direction 2027-01-02): the clean-URL
   guard fix must hold for the COMPLETE app — every sector x every
   role: landing page opens (clean URL, no redirect/loop), sidebar
   builds non-empty with no forbidden codes, and a blocked page
   redirects once to the correct role home where the notice shows
   and the blocked param does not re-block. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.error('FAIL:', m); } }

const SECTORS = [
  ['pharmacy', 'pharmacy'], ['retail', 'general_retail'],
  ['restaurant', 'restaurant'], ['hotel', 'hotel'],
  ['salon', 'salon'], ['clinic', 'clinic'],
  ['education', 'coaching'], ['services', 'handyman'],
  ['wholesale', 'distributor'], ['online', 'd2c_brand']
];
const ROLES = ['owner', 'manager', 'pharmacist', 'cashier', 'viewer',
               'receptionist', 'kitchen', 'housekeeper'];
const guard = require(path.join(ROOT, 'lib/auth-guard.js'));
const guardSrc = read('lib/auth-guard.js');

function runGuard(pathname, search, role, shopType) {
  const isStaff = role !== 'owner';
  const store = {
    sbp_is_staff: isStaff ? '1' : '0',
    sbp_role: role === 'owner' ? 'Admin' : role,
    sbp_shop: JSON.stringify({ id: 'shop1', shop_type: shopType })
  };
  const replaced = [], notes = [];
  const sandbox = {
    console, setTimeout: () => 0,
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
    }
  };
  sandbox.window = {
    location: { pathname, search: search || '', hash: '', replace: u => replaced.push(u) },
    history: { replaceState: (a, b, u) => { sandbox.window.location.replacedState = u; } },
    addEventListener() {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(guardSrc, sandbox);
  return { replaced, notes, loc: sandbox.window.location };
}

function sidebarCodes(role, shopType) {
  const store = {
    sbp_role: role === 'owner' ? 'Admin' : role,
    sbp_is_staff: role === 'owner' ? '0' : '1',
    sbp_shop: JSON.stringify({ id: 'shop1', shop_type: shopType })
  };
  const sandbox = {
    console, setTimeout, clearTimeout,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    document: {
      addEventListener() {}, readyState: 'complete',
      getElementById: () => null, querySelector: () => null,
      createElement: () => ({ style: {}, classList: { add() {}, toggle() {} } }),
      head: { appendChild() {} }, body: { appendChild() {} }
    },
    navigator: { onLine: false }
  };
  sandbox.window = sandbox;
  sandbox.window.innerWidth = 1280;
  vm.createContext(sandbox);
  vm.runInContext(read('lib/sidebar-engine.js'), sandbox);
  const sb = sandbox.window.SBPSidebar;
  const mods = Object.keys(sb.MODULE_CATALOG)
    .map(c => ({ module_code: c, status: 'active', display_order: 100 }));
  return sb._buildItems(mods, 'dashboard')
    .filter(i => !i.drawer_only).map(i => i.code);
}

const FORBIDDEN = ['website', 'marketing', 'team', 'subscription',
                   'authorized_users', 'pos-admin', 'settings'];
let combos = 0;
for (const [sector, shopType] of SECTORS) {
  for (const role of ROLES) {
    combos++;
    const tag = sector + '/' + role;
    const isStaff = role !== 'owner';
    const dest = guard.destinationFor(role === 'owner' ? 'admin' : role, shopType);
    const cleanDest = '/' + dest.replace('.html', '');

    /* Landing opens in clean-URL form, no redirect, no loop */
    ok(guard.canAccess(role === 'owner' ? 'admin' : role, cleanDest, isStaff),
       tag + ' guard allows landing ' + cleanDest);
    let r = runGuard(cleanDest, '', role, shopType);
    ok(r.replaced.length === 0, tag + ' landing no redirect ' + r.replaced);

    /* Sidebar builds, non-empty, staff see no forbidden codes */
    const codes = sidebarCodes(role, shopType);
    ok(codes.length >= 1, tag + ' sidebar non-empty (' + codes.length + ')');
    if (isStaff && role !== 'manager')
      for (const bad of FORBIDDEN)
        ok(!codes.includes(bad), tag + ' sidebar hides ' + bad);
    if (role === 'manager')
      ok(!codes.includes('subscription'), tag + ' sidebar hides subscription');

    /* Blocked page -> correct role home, once, visibly, no re-block.
       Owner has no blocked page; manager blocked = subscription;
       other staff blocked = website-builder. */
    if (role !== 'owner') {
      const blockedPage = role === 'manager' ? '/subscription' : '/website-builder';
      r = runGuard(blockedPage, '', role, shopType);
      ok(r.replaced.length === 1 && r.replaced[0] === dest + '?blocked=staff-role',
         tag + ' blocked -> ' + dest + ' got ' + r.replaced);
      const land = runGuard(cleanDest, '?blocked=staff-role', role, shopType);
      ok(land.replaced.length === 0, tag + ' blocked landing does not loop');
      ok(land.notes.length === 1, tag + ' blocked notice visible');
      ok(land.loc.replacedState === cleanDest, tag + ' blocked param stripped');
    }
  }
}
ok(combos === 80, 'matrix covers 10 sectors x 8 roles = 80 combos, got ' + combos);
console.log('sector-role-matrix: ' + (n - fails) + '/' + n +
            ' assertions passed (10 sectors x 8 roles = ' + combos + ' combos)');
if (fails) process.exit(1);
