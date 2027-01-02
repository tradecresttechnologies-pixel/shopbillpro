/* Role matrix end-to-end (2027-01-02): every staff role invite ->
   login landing -> sidebar -> URL guard -> dashboard QA, fake data. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const ROLES = ['manager','pharmacist','cashier','viewer','receptionist','kitchen','housekeeper'];

// ── 1. Invite: UI options + RPC allowlist for every role ──
for (const rel of ['team.html', 'pages/team.html']) {
  const h = read(rel);
  for (const r of ROLES) ok(h.includes(`<option value="${r}"`), rel + ' invite option ' + r);
}
for (const rel of ['db/migrations/124_staff_invite_link.sql',
                   'db/migrations/125_staff_password_set.sql',
                   'db/migrations/127_role_matrix_manager.sql']) {
  const sql = read(rel);
  for (const r of ROLES) ok(sql.includes(`'${r}'`), rel + ' allowlist ' + r);
}
// Manager invite without escalation + subscriptions owner-only (127)
const m127 = read('db/migrations/127_role_matrix_manager.sql');
ok(m127.includes('manager_cannot_create_manager'), '127 manager cannot create manager');
ok(m127.includes('manager_cannot_modify_manager'), '127 manager cannot modify manager');
ok(m127.includes('r127_subscriptions_owner_upd'), '127 subscriptions owner-only');
ok(m127.includes('AS RESTRICTIVE'), '127 restrictive (ANDs with 118)');
ok(read('db/migrations/127_role_matrix_manager_rollback.sql')
     .includes('DROP POLICY IF EXISTS r127_subscriptions_owner_ins'), '127 rollback drops policies');
// RLS 118 covers every role somewhere (no silent lockout/over-access)
const r118 = read('db/migrations/118_part1_helpers_policies.sql');
for (const r of ROLES.filter(x => x !== 'viewer'))
  ok(r118.includes(`'${r}'`), '118 RLS mentions ' + r);
ok(!/ARRAY\[[^\]]*'viewer'/.test(r118), '118 viewer in no write array (read-only by omission)');
ok(r118.includes('Viewer = no writes'), '118 viewer read-only documented');

// ── 2. URL guard matrix (lib/auth-guard.js logic) ──
const guard = require(path.join(root, 'lib/auth-guard.js'));
const SENSITIVE = ['website-builder.html','marketing.html','settings.html','team.html',
  'subscription.html','pos-admin.html','authorized-users.html','audit-log.html'];
for (const page of SENSITIVE) {
  ok(guard.canAccess('owner', page, false), 'owner opens ' + page);
  ok(guard.canAccess('admin', page, true), 'admin opens ' + page);
  if (page === 'subscription.html') ok(!guard.canAccess('manager', page, true), 'manager blocked subscription');
  else ok(guard.canAccess('manager', page, true), 'manager opens ' + page);
  for (const r of ['pharmacist','cashier','viewer','receptionist','kitchen','housekeeper'])
    ok(!guard.canAccess(r, page, true), r + ' blocked ' + page);
}
ok(guard.canAccess('pharmacist','reports.html',true), 'pharmacist reports');
ok(guard.canAccess('viewer','reports.html',true), 'viewer reports read');
ok(!guard.canAccess('cashier','reports.html',true), 'cashier no reports');
ok(guard.canAccess('pharmacist','supplier.html',true), 'pharmacist supplier');
ok(!guard.canAccess('cashier','supplier.html',true), 'cashier no supplier');
ok(guard.canAccess('cashier','billing.html',true), 'cashier billing');
ok(!guard.canAccess('viewer','billing.html',true), 'viewer read-only, no billing');
ok(guard.canAccess('viewer','bills.html',true), 'viewer bills read');
ok(guard.canAccess('receptionist','front-desk.html',true), 'receptionist front desk');
ok(guard.canAccess('receptionist','bookings.html',true), 'receptionist bookings');
ok(!guard.canAccess('receptionist','pharmacy.html',true), 'receptionist no pharmacy');
ok(guard.canAccess('kitchen','kitchen.html',true), 'kitchen board');
ok(!guard.canAccess('kitchen','dashboard.html',true), 'kitchen redirected off dashboard');
ok(!guard.canAccess('kitchen','billing.html',true), 'kitchen no billing');
ok(guard.canAccess('housekeeper','housekeeping.html',true), 'housekeeper board');
ok(guard.canAccess('housekeeping','housekeeping.html',true), 'legacy housekeeping role normalised');
ok(!guard.canAccess('housekeeper','dashboard.html',true), 'housekeeper redirected off dashboard');
ok(guard.canAccess('manager','housekeeping.html',true), 'manager views housekeeping');
ok(!guard.canAccess('unknownrole','settings.html',true), 'unknown staff role blocked sensitive');
ok(guard.destinationFor('housekeeper') === 'housekeeping.html', 'dest housekeeper');
ok(guard.destinationFor('kitchen') === 'kitchen.html', 'dest kitchen');
ok(guard.destinationFor('receptionist','hotel') === 'front-desk.html', 'dest receptionist hotel');
ok(guard.destinationFor('receptionist','pharmacy') === 'dashboard.html', 'dest receptionist pharmacy');
ok(guard.destinationFor('cashier') === 'dashboard.html', 'dest cashier');
// Guard script actually included on sensitive/work pages
for (const rel of ['settings.html','team.html','subscription.html','pos-admin.html',
                   'authorized-users.html','audit-log.html','supplier.html',
                   'cash-register.html','wa-center.html','kitchen.html',
                   'front-desk.html','rooms.html','bookings.html','folio.html',
                   'walk-in.html','housekeeping.html','tables.html',
                   'reservations.html','menu.html','dashboard.html',
                   'billing.html','pharmacy.html','restaurant-reports.html',
                   'pages/settings.html','pages/team.html','pages/subscription.html',
                   'pages/pos-admin.html','pages/dashboard.html']) {
  ok(read(rel).includes('auth-guard.js?v=138'), rel + ' includes role guard');
}

// ── 3. Sidebar codes per role (all shop types) ──
function loadSidebar() {
  const store = {};
  const sandbox = {
    console, setTimeout, clearTimeout,
    localStorage: { getItem: k => (k in store ? store[k] : null),
                    setItem: (k,v) => { store[k] = String(v); },
                    removeItem: k => { delete store[k]; } },
    document: { addEventListener(){}, readyState: 'complete',
                getElementById: () => null, querySelector: () => null,
                createElement: () => ({ style:{}, classList:{add(){},toggle(){}} }),
                head: { appendChild(){} }, body: { appendChild(){} } },
    navigator: { onLine: false },
  };
  sandbox.window = sandbox;
  sandbox.window.innerWidth = 1280;
  vm.createContext(sandbox);
  vm.runInContext(read('lib/sidebar-engine.js'), sandbox);
  return sandbox.window.SBPSidebar;
}
const sb = loadSidebar();
ok(sb && typeof sb.roleVisibleCodes === 'function', 'sidebar exports roleVisibleCodes');
ok(sb.roleVisibleCodes('owner', false) === null, 'owner sidebar everything');
ok(sb.roleVisibleCodes('manager', true) === null, 'manager sidebar everything (minus subscription in build)');
for (const r of ['pharmacist','cashier','viewer','receptionist','kitchen','housekeeper']) {
  const codes = sb.roleVisibleCodes(r, true);
  ok(Array.isArray(codes) && codes.length >= 1, r + ' sidebar allowlist');
  for (const bad of ['website','marketing','team','subscription','authorized_users','pos-admin','settings'])
    ok(!codes.includes(bad), r + ' sidebar hides ' + bad);
}
ok(sb.roleVisibleCodes('cashier',true).includes('billing'), 'cashier sidebar billing');
ok(!sb.roleVisibleCodes('cashier',true).includes('reports'), 'cashier sidebar no reports');
ok(sb.roleVisibleCodes('pharmacist',true).includes('pharmacy_purchase'), 'pharmacist sidebar purchase');
ok(!sb.roleVisibleCodes('pharmacist',true).includes('pharmacy_profile'), 'pharmacist sidebar no licence profile');
ok(!sb.roleVisibleCodes('pharmacist',true).includes('pharmacy_public'), 'pharmacist sidebar no publish');
ok(sb.roleVisibleCodes('viewer',true).includes('reports'), 'viewer sidebar reports');
ok(!sb.roleVisibleCodes('viewer',true).includes('billing'), 'viewer sidebar no new bill');
ok(sb.roleVisibleCodes('receptionist',true).includes('front_desk'), 'receptionist sidebar front desk');
ok(sb.roleVisibleCodes('kitchen',true).join(',') === 'kitchen,menu', 'kitchen sidebar only work area');
ok(sb.roleVisibleCodes('housekeeper',true).join(',') === 'housekeeping', 'housekeeper sidebar only board');
ok(sb.MODULE_CATALOG.housekeeping.href === 'housekeeping.html', 'housekeeping catalog entry');
// _buildItems integration: restaurant cashier must not see website/reports
(function () {
  const store = { sbp_role:'cashier', sbp_is_staff:'1',
                  sbp_shop: JSON.stringify({ shop_type:'restaurant' }) };
  const sandbox = { console, setTimeout, clearTimeout,
    localStorage:{ getItem:k=>store[k]??null, setItem:(k,v)=>{store[k]=String(v);}, removeItem:k=>{delete store[k];} },
    document:{ addEventListener(){}, readyState:'complete', getElementById:()=>null,
               querySelector:()=>null, createElement:()=>({style:{},classList:{add(){},toggle(){}}}),
               head:{appendChild(){}}, body:{appendChild(){}} },
    navigator:{ onLine:false } };
  sandbox.window = sandbox; sandbox.window.innerWidth = 1280;
  vm.createContext(sandbox);
  vm.runInContext(read('lib/sidebar-engine.js'), sandbox);
  const mods = ['website','marketing','team','subscription','kitchen','tables','menu']
    .map(c => ({ module_code:c, status:'active', display_order:100 }));
  const codes = sandbox.window.SBPSidebar._buildItems(mods, 'dashboard')
    .filter(i => !i.drawer_only).map(i => i.code);
  ok(codes.includes('tables') && codes.includes('menu'), 'restaurant cashier sees tables/menu: ' + codes);
  for (const bad of ['website','marketing','team','subscription','reports','kitchen','settings'])
    ok(!codes.includes(bad), 'restaurant cashier sidebar hides ' + bad);
})();

// ── 4. Login resolver + destination per role (fake Supabase) ──
const index = read('index.html');
function extractFn(html, name) {
  let start = html.indexOf('function ' + name + '(');
  if (html.slice(start - 6, start) === 'async ') start -= 6;
  ok(start !== -1, 'extract ' + name);
  let depth = 0, i = html.indexOf('{', start);
  for (let j = i; j < html.length; j++) {
    if (html[j] === '{') depth++;
    if (html[j] === '}' && --depth === 0) return html.slice(start, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
(async () => {
  for (const role of ROLES) {
    const store = {};
    const shop = { id:'shop-1', name:'Dummy Shop', shop_type: role==='receptionist' ? 'hotel' : 'pharmacy' };
    const fakeSb = {
      rpc: async (name) => name==='sbp_resolve_staff_login' ? { data:{ok:true,role,shop}, error:null } : { data:{ ok:true }, error:null },
      from: table => ({ select: () => ({ eq: () => ({ eq: () => ({ limit: async () =>
        table === 'shop_users'
          ? { data:[{ shop_id:'shop-1', role }], error:null }
          : { data:[shop], error:null } }),
        limit: async () => ({ data:[shop], error:null }) }) }) })
    };
    const ctx = { console, window:{}, localStorage:{ getItem:k=>store[k]??null,
                    setItem:(k,v)=>{store[k]=String(v);}, removeItem:k=>{delete store[k];} },
                  _sb: fakeSb };
    vm.createContext(ctx);
    vm.runInContext(read('lib/staff-login-resolve.js'), ctx); vm.runInContext(extractFn(index,'sbpDestinationFor') + '\n' +
                    extractFn(index,'sbpIsInviteStaff') + '\n' +
                    extractFn(index,'sbpResolveStaffLogin') +
                    '\nthis._resolve = sbpResolveStaffLogin; this._dest = sbpDestinationFor;', ctx);
    const user = { id:'u-'+role, email: role+'@dummy.test',
                   user_metadata:{ is_staff:true, shop_id:'shop-1', role, name:'Dummy '+role } };
    const res = await ctx._resolve(user, user.email);
    ok(res && res.shop.id === 'shop-1' && res.role === role, role + ' login lands inviting shop');
    ok(store.sbp_role === role && store.sbp_is_staff === '1' && store.sbp_shop_id === 'shop-1',
       role + ' session keys correct');
    const dest = ctx._dest(role);
    const want = role==='housekeeper' ? 'housekeeping.html'
               : role==='kitchen' ? 'kitchen.html'
               : role==='receptionist' ? 'front-desk.html' : 'dashboard.html';
    ok(dest === want, role + ' destination ' + dest);
  }
  // Dashboard QA blocked map covers every staff role
  const dash = read('dashboard.html');
  for (const r of ROLES) ok(dash.includes(r + ':') || dash.includes("'" + r + "'"), 'dashboard QA role ' + r);
  ok(dash.includes("_qaRole === 'manager' ? ['subscription.html']"), 'manager QA no subscription');
  // Inline-script parse regression for touched pages
  for (const rel of ['index.html','dashboard.html','team.html','pages/team.html',
                     'settings.html','subscription.html','housekeeping.html',
                     'kitchen.html','front-desk.html','pharmacy.html']) {
    const blocks = [...read(rel).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    blocks.forEach((b,i) => { let e=null; try { new vm.Script(b); } catch(x){ e=x; }
      ok(!e, rel + ' inline ' + i + ' parses' + (e ? ' ('+e.message+')' : '')); });
  }
  console.log('role-matrix: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
