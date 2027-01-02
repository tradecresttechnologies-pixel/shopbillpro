/* Manual permissions enforcement (2027-01-02): login/resume fetch +
   store, sidebar hide/grant, auth-guard preset-OR-grant with preset
   revocation, access summary, and 10 sectors x 8 roles landing.
   Fake localStorage/DOM/Supabase only — no network, no real shop. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.error('FAIL:', m); } }
function eq(a, b, m) { ok(JSON.stringify(a) === JSON.stringify(b),
  m + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }

const guard = require(path.join(ROOT, 'lib/auth-guard.js'));
const guardSrc = read('lib/auth-guard.js');
const sidebarSrc = read('lib/sidebar-engine.js');
const preset = r => guard.presetFor(r);
const plus = (r, extra) => preset(r).concat(extra);

/* ── 1. Presets: cashier void absent, manager no plans, owner all ── */
ok(!preset('cashier').includes('billing.void'), 'cashier preset: void absent');
ok(preset('cashier').includes('billing.create'), 'cashier preset: billing.create');
ok(!preset('manager').includes('plans.manage'), 'manager preset: no plans');
ok(preset('manager').includes('billing.void'), 'manager preset: void present');
ok(preset('owner').includes('plans.manage'), 'owner preset: plans present');
eq(preset('housekeeping'), ['hotel.housekeeping'], 'housekeeping role normalised');
ok(!preset('viewer').includes('billing.create'), 'viewer preset: no billing.create');

/* ── 2. Guard: preset behaviour unchanged ── */
ok(guard.canAccess('cashier', 'billing.html', true, preset('cashier')), 'cashier billing preset');
ok(guard.canAccess('cashier', '/billing', true, preset('cashier')), 'cashier billing clean URL');
ok(!guard.canAccess('cashier', 'reports.html', true, preset('cashier')), 'cashier reports preset blocked');
ok(!guard.canAccess('cashier', 'settings.html', true, preset('cashier')), 'cashier settings preset blocked');
ok(guard.canAccess('cashier', 'tables.html', true, preset('cashier')), 'cashier tables preset (catalogue does not govern)');
ok(guard.canAccess('cashier', 'enquiries.html', true, preset('cashier')), 'cashier enquiries preset unchanged');
ok(!guard.canAccess('viewer', 'billing.html', true, preset('viewer')), 'viewer billing blocked (read-only)');
ok(guard.canAccess('viewer', 'bills.html', true, preset('viewer')), 'viewer bills read preset');
ok(guard.canAccess('viewer', 'reports.html', true, preset('viewer')), 'viewer reports preset');
ok(!guard.canAccess('viewer', 'customers.html', true, preset('viewer')),
   'viewer customers preset unchanged (customers.view in preset is not a grant)');
ok(!guard.canAccess('manager', 'subscription.html', true, preset('manager')), 'manager plans blocked');
ok(!guard.canAccess('manager', 'subscription.html', true, plus('manager', ['plans.manage'])),
   'manager plans blocked even if plans.manage stored');
ok(guard.canAccess('manager', 'reports.html', true, preset('manager')), 'manager reports preset');
ok(guard.canAccess('kitchen', 'kitchen.html', true, preset('kitchen')), 'kitchen home preset');
ok(guard.canAccess('kitchen', 'menu.html', true, preset('kitchen')), 'kitchen menu preset unchanged');
ok(!guard.canAccess('kitchen', 'dashboard.html', true, preset('kitchen')), 'kitchen dashboard blocked');
ok(guard.canAccess('housekeeper', 'housekeeping.html', true, preset('housekeeper')), 'housekeeper home preset');
ok(!guard.canAccess('housekeeper', 'dashboard.html', true, preset('housekeeper')), 'housekeeper dashboard blocked');
ok(guard.destinationFor('kitchen') === 'kitchen.html', 'kitchen destination home');
ok(guard.destinationFor('housekeeper') === 'housekeeping.html', 'housekeeper destination home');
ok(guard.normPage('/dashboard') === 'dashboard.html', 'normPage clean URL intact');
ok(guard.normPage('/pages/reports?x=1') === 'reports.html', 'normPage pages/ + query');

/* ── 3. Guard: custom grant opens, revocation closes ── */
ok(guard.canAccess('cashier', 'reports.html', true, plus('cashier', ['reports.sales'])),
   'cashier + reports.sales opens Reports');
ok(!guard.canAccess('cashier', 'settings.html', true, plus('cashier', ['reports.sales'])),
   'cashier + reports.sales does not open Settings');
ok(guard.canAccess('cashier', 'website-builder.html', true, plus('cashier', ['website.manage'])),
   'cashier + website.manage opens Website');
ok(guard.canAccess('cashier', 'team.html', true, plus('cashier', ['team.invite'])),
   'cashier + team.invite opens Team');
ok(!guard.canAccess('cashier', 'subscription.html', true, plus('cashier', ['plans.manage'])),
   'cashier + plans.manage still blocked (owner only)');
ok(guard.canAccess('viewer', 'billing.html', true, plus('viewer', ['billing.create'])),
   'viewer + explicit billing.create grant opens billing');
const cashierNoStock = preset('cashier').filter(k => k !== 'stock.view');
ok(!guard.canAccess('cashier', 'stock.html', true, cashierNoStock),
   'cashier unticked stock.view: Stock blocked');
ok(guard.canAccess('cashier', 'billing.html', true, cashierNoStock),
   'cashier unticked stock.view: billing still works');
const cashierNoBilling = preset('cashier').filter(k => k !== 'billing.create');
ok(!guard.canAccess('cashier', 'billing.html', true, cashierNoBilling),
   'cashier unticked billing.create: billing blocked');
const managerNoReports = preset('manager').filter(k => k !== 'reports.sales' && k !== 'reports.gst');
ok(!guard.canAccess('manager', 'reports.html', true, managerNoReports),
   'manager unticked reports: Reports blocked');
ok(!guard.canAccess('cashier', 'some-future-page.html', true, plus('cashier', ['settings.manage'])),
   'unlisted page stays default-deny even with grant');

/* Guard auto-run in fake DOM: stored custom set, clean URL, notice */
function runGuard(pathname, search, store) {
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
  return { replaced, notes, loc: sandbox.window.location, sandbox };
}
(function () {
  const store = { sbp_is_staff: '1', sbp_role: 'cashier',
    sbp_shop: JSON.stringify({ id: 's1', shop_type: 'pharmacy' }),
    sbp_permissions: JSON.stringify(plus('cashier', ['reports.sales'])) };
  let r = runGuard('/reports', '', store);
  ok(r.replaced.length === 0, 'stored grant: cashier /reports clean URL opens, no redirect');
  r = runGuard('/settings', '', store);
  eq(r.replaced, ['dashboard.html?blocked=staff-role'], 'stored grant: cashier /settings -> role home once');
  r = runGuard('/dashboard', '?blocked=staff-role', store);
  ok(r.replaced.length === 0 && r.notes.length === 1, 'blocked landing: notice visible, no loop');
  ok(r.loc.replacedState === '/dashboard', 'blocked param stripped');
  ok(typeof r.sandbox.window.SBPMyAccessSummary === 'function', 'guard exposes SBPMyAccessSummary');
  const sum = r.sandbox.window.SBPMyAccessSummary();
  ok(sum.role === 'cashier' && sum.count === preset('cashier').length + 1,
     'summary count = preset + grant, got ' + sum.count);
  ok(sum.labels.includes('Sales reports') && sum.labels.includes('Create bills'),
     'summary labels granted: ' + sum.labels.join(','));
  ok(sum.total === guard.ALL_PERMS.length, 'summary total = catalogue size');
})();

/* ── 4. Sidebar: preset unchanged, grant opens, revoke hides ── */
function sidebarCodes(role, shopType, permissions) {
  const store = {
    sbp_role: role === 'owner' ? 'Admin' : role,
    sbp_is_staff: role === 'owner' ? '0' : '1',
    sbp_shop: JSON.stringify({ id: 'shop1', shop_type: shopType })
  };
  if (permissions !== undefined) store.sbp_permissions = JSON.stringify(permissions);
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
  vm.runInContext(sidebarSrc, sandbox);
  const sb = sandbox.window.SBPSidebar;
  const mods = Object.keys(sb.MODULE_CATALOG)
    .map(c => ({ module_code: c, status: 'active', display_order: 100 }));
  const items = sb._buildItems(mods, 'dashboard');
  return { codes: items.filter(i => !i.drawer_only).map(i => i.code),
           drawerOnly: items.filter(i => i.drawer_only).map(i => i.code), sb, sandbox };
}
(function () {
  let s = sidebarCodes('cashier', 'pharmacy', preset('cashier'));
  for (const c of ['dashboard', 'billing', 'bills', 'customers', 'stock',
                   'prescriptions', 'drug_db', 'reminders', 'enquiries'])
    ok(s.codes.includes(c), 'cashier preset sidebar has ' + c + ': ' + s.codes);
  for (const c of ['reports', 'website', 'marketing', 'team', 'subscription',
                   'settings', 'purchase', 'supplier', 'pharmacy_registers',
                   'pharmacy_ai_stock', 'kitchen', 'housekeeping', 'pos-admin'])
    ok(!s.codes.includes(c), 'cashier preset sidebar hides ' + c);
  ok(s.drawerOnly.includes('settings'), 'cashier settings stays mobile drawer opener only');

  s = sidebarCodes('cashier', 'restaurant', preset('cashier'));
  for (const c of ['billing', 'tables', 'menu', 'front_desk', 'appointments', 'recurring'])
    ok(s.codes.includes(c), 'restaurant cashier preset sidebar has ' + c);
  ok(!s.codes.includes('kitchen') && !s.codes.includes('reports'),
     'restaurant cashier preset hides kitchen/reports');

  s = sidebarCodes('cashier', 'pharmacy', plus('cashier', ['reports.sales']));
  ok(s.codes.includes('reports'), 'cashier + reports.sales sidebar sees Reports');
  ok(s.codes.includes('billing'), 'cashier + reports.sales billing still works');
  ok(!s.codes.includes('website'), 'cashier + reports.sales website still hidden');

  s = sidebarCodes('cashier', 'general_retail', plus('cashier', ['team.invite', 'settings.manage']));
  ok(s.codes.includes('team'), 'cashier + team.invite sidebar sees Team');
  ok(s.codes.includes('settings') && !s.drawerOnly.includes('settings'),
     'cashier + settings.manage sidebar sees real Settings');

  s = sidebarCodes('cashier', 'pharmacy', cashierNoStock);
  ok(!s.codes.includes('stock') && !s.codes.includes('expiry_alerts'),
     'cashier unticked stock.view sidebar hides Stock/Expiry');
  ok(s.codes.includes('billing'), 'cashier unticked stock.view billing remains');

  s = sidebarCodes('manager', 'pharmacy', preset('manager'));
  ok(!s.codes.includes('subscription'), 'manager sidebar: no Plans');
  for (const c of ['reports', 'team', 'settings', 'website', 'marketing'])
    ok(s.codes.includes(c), 'manager preset sidebar has ' + c);
  s = sidebarCodes('manager', 'pharmacy', plus('manager', ['plans.manage']));
  ok(!s.codes.includes('subscription'), 'manager sidebar: Plans hidden even if stored');
  s = sidebarCodes('manager', 'pharmacy', managerNoReports);
  ok(!s.codes.includes('reports'), 'manager unticked reports sidebar hides Reports');

  s = sidebarCodes('viewer', 'pharmacy', preset('viewer'));
  ok(!s.codes.includes('billing'), 'viewer sidebar: no New Bill');
  for (const c of ['dashboard', 'bills', 'stock', 'reports'])
    ok(s.codes.includes(c), 'viewer preset sidebar has ' + c);
  ok(!s.codes.includes('customers'), 'viewer preset sidebar hides Customers (unchanged)');

  s = sidebarCodes('kitchen', 'restaurant', preset('kitchen'));
  eq(s.codes.slice().sort(), ['kitchen', 'menu'], 'kitchen sidebar only work area');
  s = sidebarCodes('housekeeper', 'hotel', preset('housekeeper'));
  eq(s.codes, ['housekeeping'], 'housekeeper sidebar only board');

  s = sidebarCodes('owner', 'pharmacy', undefined);
  ok(s.codes.includes('subscription') && s.codes.includes('team'),
     'owner sidebar unchanged (Plans + Team)');
  ok(typeof s.sandbox.window.SBPMyAccessSummary === 'function',
     'sidebar exposes SBPMyAccessSummary');
  const sum = s.sb.myAccessSummary({ role: 'cashier', isStaff: true,
    permissions: plus('cashier', ['reports.sales']) });
  ok(sum.count === preset('cashier').length + 1 && sum.labels.length === sum.count,
     'sidebar summary count/labels agree');
})();

/* ── 5. Staff login resolve: fetch + store, resume re-fetch ── */
const staffLogin = require(path.join(ROOT, 'lib/staff-login-resolve.js'));
function fakeStore() {
  const store = {};
  return { store, getItem: k => (k in store ? store[k] : null),
           setItem: (k, v) => { store[k] = String(v); },
           removeItem: k => { delete store[k]; } };
}
(async () => {
  const shop = { id: 'shop-1', name: 'Dummy Medical', shop_type: 'pharmacy' };
  const user = { id: 'u1', email: 'cashier@dummy.test',
                 user_metadata: { is_staff: true, shop_id: 'shop-1', role: 'cashier' } };

  /* a) sbp_my_permissions effective wins; canonical role stored */
  let st = fakeStore();
  let sb = { rpc: async name => {
    if (name === 'sbp_resolve_staff_login')
      return { data: { ok: true, role: 'Cashier', shop,
                       permissions: ['billing.create'] }, error: null };
    if (name === 'sbp_my_permissions')
      return { data: { ok: true, role: 'cashier',
                       permissions: plus('cashier', ['reports.sales']) }, error: null };
    return { data: { ok: true }, error: null };
  } };
  let res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  ok(res.role === 'cashier' && st.store.sbp_role === 'cashier', 'login stores canonical sbp_role');
  eq(JSON.parse(st.store.sbp_permissions).slice().sort(),
     plus('cashier', ['reports.sales']).slice().sort(),
     'login stores sbp_my_permissions effective set');
  ok(res.permissions.includes('reports.sales'), 'login returns permissions');

  /* b) resume: changed authorities replace the stored set */
  sb = { rpc: async name => name === 'sbp_resolve_staff_login'
    ? { data: { ok: true, role: 'cashier', shop }, error: null }
    : { data: { ok: true, permissions: cashierNoStock }, error: null } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(JSON.parse(st.store.sbp_permissions), cashierNoStock,
     'session resume re-fetch replaces stored permissions');

  /* c) my-permissions absent (pre-135) -> resolve field */
  st = fakeStore();
  sb = { rpc: async name => name === 'sbp_resolve_staff_login'
    ? { data: { ok: true, role: 'manager', shop,
                permissions: plus('manager', ['plans.manage']) }, error: null }
    : { data: null, error: { code: 'PGRST202', message: 'function not found' } } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  ok(res.role === 'manager' && !JSON.parse(st.store.sbp_permissions).includes('plans.manage'),
     'resolve-field fallback strips plans for manager');
  ok(JSON.parse(st.store.sbp_permissions).includes('billing.void'),
     'manager stored set includes void');

  /* d) both absent -> role preset; cashier void absent */
  st = fakeStore();
  sb = { rpc: async name => name === 'sbp_resolve_staff_login'
    ? { data: { ok: true, role: 'cashier', shop }, error: null }
    : { data: null, error: { code: 'PGRST202', message: 'function not found' } } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(JSON.parse(st.store.sbp_permissions), preset('cashier'),
     'preset fallback stored when no RPC set');
  ok(!res.permissions.includes('billing.void'), 'cashier stored preset: void absent');

  /* e) ok-only stub RPC (no permissions field) must not store [] */
  st = fakeStore();
  sb = { rpc: async name => name === 'sbp_resolve_staff_login'
    ? { data: { ok: true, role: 'viewer', shop }, error: null }
    : { data: { ok: true }, error: null } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(JSON.parse(st.store.sbp_permissions), preset('viewer'),
     'ok-only my-permissions stub falls back to preset, not empty');

  /* f) bare [] RPC return = stub, not all-unticked; explicit
        {permissions: []} wrapper = every authority unticked */
  st = fakeStore();
  sb = { rpc: async name => name === 'sbp_resolve_staff_login'
    ? { data: { ok: true, role: 'cashier', shop }, error: null }
    : { data: [], error: null } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(JSON.parse(st.store.sbp_permissions), preset('cashier'),
     'bare [] my-permissions return falls back to preset');
  st = fakeStore();
  sb = { rpc: async name => name === 'sbp_resolve_staff_login'
    ? { data: { ok: true, role: 'cashier', shop }, error: null }
    : { data: { ok: true, permissions: [] }, error: null } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(JSON.parse(st.store.sbp_permissions), [],
     'explicit {permissions: []} stores empty effective set');

  /* g) migration 135 shape: sbp_my_permissions(p_shop_id) returns
        {ok, role, custom, permissions:{key:true/false full map}} */
  st = fakeStore();
  const seenArgs = [];
  sb = { rpc: async (name, args) => {
    if (name === 'sbp_resolve_staff_login')
      return { data: { ok: true, role: 'cashier', shop }, error: null };
    seenArgs.push(args);
    const map = {};
    guard.ALL_PERMS.forEach(k => { map[k] = false; });
    map['billing.create'] = true; map['reports.sales'] = true;
    map['plans.manage'] = true; /* must be stripped for staff */
    return { data: { ok: true, shop_id: 'shop-1', role: 'cashier',
                     is_owner: false, custom: true, permissions: map },
             error: null };
  } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(seenArgs[0], { p_shop_id: 'shop-1' }, 'my-permissions called with p_shop_id first');
  eq(JSON.parse(st.store.sbp_permissions), ['billing.create', 'reports.sales'],
     'true/false map stored as effective array, plans stripped');
  st = fakeStore();
  sb = { rpc: async name => {
    if (name === 'sbp_resolve_staff_login')
      return { data: { ok: true, role: 'cashier', shop }, error: null };
    const map = {};
    guard.ALL_PERMS.forEach(k => { map[k] = false; });
    return { data: { ok: true, role: 'cashier', custom: true,
                     permissions: map }, error: null };
  } };
  res = await staffLogin.resolveStaffLogin(sb, user, user.email, st);
  eq(JSON.parse(st.store.sbp_permissions), [],
     'all-false map stores empty set, not preset');

  /* ── 6. sbp-data-load ensureContext: resume refresh + owner all ── */
  const dl = require(path.join(ROOT, 'lib/sbp-data-load.js'));
  st = fakeStore();
  st.setItem('sbp_is_staff', '1'); st.setItem('sbp_role', 'cashier');
  st.setItem('sbp_permissions', JSON.stringify(preset('cashier')));
  sb = {
    auth: { getSession: async () => ({ data: { session: { user } } }) },
    rpc: async name => name === 'sbp_resolve_staff_login'
      ? { data: { ok: true, role: 'cashier', shop }, error: null }
      : { data: { ok: true, permissions: plus('cashier', ['reports.sales']) }, error: null },
    from: () => { throw new Error('staff path must not query shops'); }
  };
  let ctx = await dl.ensureContext(sb, st);
  ok(ctx.isStaff && ctx.shopId === 'shop-1' && ctx.role === 'cashier',
     'ensureContext staff shop context preserved');
  eq(JSON.parse(st.store.sbp_permissions).slice().sort(),
     plus('cashier', ['reports.sales']).slice().sort(),
     'ensureContext resume refresh stores new permissions');
  ok(ctx.permissions.includes('reports.sales'), 'ensureContext returns permissions');

  st = fakeStore();
  const ownerUser = { id: 'owner1', email: 'owner@dummy.test', user_metadata: {} };
  sb = {
    auth: { getSession: async () => ({ data: { session: { user: ownerUser } } }) },
    rpc: async () => ({ data: { ok: true }, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ order: async () =>
      ({ data: [{ id: 'shop-9', shop_type: 'general_retail',
                  created_at: '2026-01-01' }], error: null }) }) }) })
  };
  ctx = await dl.ensureContext(sb, st);
  ok(!ctx.isStaff && ctx.role === 'Admin', 'ensureContext owner context unchanged');
  ok(JSON.parse(st.store.sbp_permissions).includes('plans.manage') &&
     JSON.parse(st.store.sbp_permissions).length === guard.ALL_PERMS.length,
     'owner stores all authorities incl. plans');

  /* ── 7. Index login-resolve wiring (static, fake-data safe) ── */
  const index = read('index.html');
  ok(index.includes('lib/permissions.js?v=135'), 'index loads permissions catalogue');
  ok(index.includes('sbpStoreOwnerPermissions'), 'index owner login stores all authorities');
  ok(index.includes("localStorage.setItem('sbp_permissions'"),
     'index inline fallback stores staff permissions');
  const inline = [...index.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]);
  inline.forEach((b, i) => { let e = null;
    try { new vm.Script(b); } catch (x) { e = x; }
    ok(!e, 'index inline ' + i + ' parses' + (e ? ' (' + e.message + ')' : '')); });

  /* ── 8. 10 sectors x 8 roles landing, preset (no stored set) ── */
  const SECTORS = [['pharmacy', 'pharmacy'], ['retail', 'general_retail'],
    ['restaurant', 'restaurant'], ['hotel', 'hotel'], ['salon', 'salon'],
    ['clinic', 'clinic'], ['education', 'coaching'], ['services', 'handyman'],
    ['wholesale', 'distributor'], ['online', 'd2c_brand']];
  const ROLES = ['owner', 'manager', 'pharmacist', 'cashier', 'viewer',
                 'receptionist', 'kitchen', 'housekeeper'];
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
      ok(guard.canAccess(role === 'owner' ? 'admin' : role, cleanDest, isStaff),
         tag + ' landing ' + cleanDest + ' opens (preset)');
      const store = { sbp_is_staff: isStaff ? '1' : '0',
        sbp_role: role === 'owner' ? 'Admin' : role,
        sbp_shop: JSON.stringify({ id: 'shop1', shop_type: shopType }) };
      const r = runGuard(cleanDest, '', store);
      ok(r.replaced.length === 0, tag + ' landing no redirect/loop');
      const codes = sidebarCodes(role, shopType, undefined).codes;
      ok(codes.length >= 1, tag + ' sidebar non-empty preset');
      if (isStaff && role !== 'manager')
        for (const bad of FORBIDDEN)
          ok(!codes.includes(bad), tag + ' sidebar hides ' + bad + ' preset');
      if (role === 'manager')
        ok(!codes.includes('subscription'), tag + ' sidebar hides subscription preset');
    }
  }
  ok(combos === 80, 'matrix covers 10 sectors x 8 roles = 80, got ' + combos);

  console.log('manual-permissions-enforce: ' + (n - fails) + '/' + n +
    ' assertions passed (10 sectors x 8 roles = ' + combos + ' combos)');
  if (fails) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
