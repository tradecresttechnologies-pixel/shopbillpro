/* Pharmacy multi-user role gates + outlet isolation (2026-12-31).
   UI gates only: pharmacy RLS is shop-level (owner or any active
   shop_users member = full CRUD), so these tests prove the UI matrix,
   not server enforcement. Retail/non-pharmacy behaviour must be
   byte-for-byte the old behaviour (no filtering). */
const assert = require('assert');
const fs = require('fs');
const W = require('../lib/pharmacy-wire.js');
const D = require('../lib/pharmacy-data.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

/* ---- role matrix: exact codes per task spec ---- */
ok(sameSet(W.visibleSidebarCodes('pharmacist', true),
  ['dashboard','billing','bills','customers','drug_db','stock',
   'pharmacy_purchase','pharmacy_ai_stock','expiry_alerts','prescriptions',
   'pharmacy_registers','pharmacy_reports','reports']), 'pharmacist codes exact');
ok(sameSet(W.visibleSidebarCodes('cashier', true),
  ['dashboard','billing','bills','customers','stock','drug_db',
   'expiry_alerts','prescriptions']), 'cashier codes exact');
ok(sameSet(W.visibleSidebarCodes('viewer', true),
  ['dashboard','stock','reports','expiry_alerts']), 'viewer codes exact');
['owner','admin','Admin','superadmin','manager','',null,undefined].forEach(r =>
  ok(W.visibleSidebarCodes(r, true) === null, 'full/no filtering for role ' + r));
ok(sameSet(W.visibleSidebarCodes('housekeeper', true), ['dashboard']),
  'unknown staff role in pharmacy = dashboard only, never full');

/* ---- retail unchanged: matrix never applies off-pharmacy ---- */
['cashier','viewer','pharmacist','housekeeper'].forEach(r =>
  ok(W.visibleSidebarCodes(r, false) === null,
     'retail unchanged (no filtering) for ' + r));

/* ---- cashier blocked actions ---- */
['pharmacy_purchase','purchase','pharmacy_ai_stock','ai_stock_apply',
 'pharmacy_profile','profile','pharmacy_public','public',
 'pharmacy_registers','registers','pharmacy_reports','reports','settings','team',
 'authorized_users','authorized','supplier','marketing','subscription',
 'audit_log','cash_register','website','wa_center','loyalty','support']
 .forEach(a => ok(!W.roleCan('cashier', a), 'cashier blocked: ' + a));
['dashboard','billing','bills','customers','stock','drug_db',
 'expiry_alerts','prescriptions','pos','medicines','expiry']
 .forEach(a => ok(W.roleCan('cashier', a), 'cashier allowed: ' + a));

/* ---- pharmacist: H1 registers + purchase + AI allowed,
        licence/profile + public publish blocked ---- */
ok(W.roleCan('pharmacist', 'h1_register'), 'pharmacist H1 register allowed');
ok(W.roleCan('pharmacist', 'registers'), 'pharmacist registers allowed');
ok(W.roleCan('pharmacist', 'purchase'), 'pharmacist purchase allowed');
ok(W.roleCan('pharmacist', 'ai_stock_apply'), 'pharmacist AI apply allowed');
ok(W.roleCan('pharmacist', 'reports'), 'pharmacist reports allowed');
['profile','licence','pharmacy_profile','public','publish',
 'pharmacy_public','settings','team','authorized_users','supplier',
 'marketing','subscription'].forEach(a =>
  ok(!W.roleCan('pharmacist', a), 'pharmacist blocked: ' + a));

/* ---- viewer read-only set; full roles can do everything ---- */
['billing','bills','customers','drug_db','purchase','ai_stock_apply',
 'profile','public','registers','settings','team'].forEach(a =>
  ok(!W.roleCan('viewer', a), 'viewer blocked: ' + a));
['dashboard','stock','reports','expiry_alerts'].forEach(a =>
  ok(W.roleCan('viewer', a), 'viewer allowed: ' + a));
['owner','admin','manager'].forEach(r =>
  ['profile','public','registers','purchase','ai_stock_apply','team','settings']
   .forEach(a => ok(W.roleCan(r, a), r + ' full: ' + a)));
ok(!W.roleCan('cashier', 'nonsense_action'), 'unknown action denied for staff');
ok(W.roleCan('Cashier', 'billing') && !W.roleCan('CASHIER', 'purchase'),
   'role matching is case-insensitive (sbp_role may be capitalised)');

/* ---- pharmacy.html hash sections ---- */
['purchase','profile','public','registers'].forEach(s => {
  ok(!W.sectionAllowed('cashier', s), 'cashier section blocked: ' + s);
  ok(!W.sectionAllowed('viewer', s), 'viewer section blocked: ' + s);
});
['dashboard','medicines','expiry','prescriptions','pos'].forEach(s =>
  ok(W.sectionAllowed('cashier', s), 'cashier section allowed: ' + s));
ok(!W.sectionAllowed('viewer', 'medicines'), 'viewer drug database blocked');
ok(!W.sectionAllowed('viewer', 'prescriptions'), 'viewer prescriptions blocked');
ok(W.sectionAllowed('viewer', 'expiry'), 'viewer expiry allowed');
['purchase','registers','medicines','prescriptions','expiry','dashboard']
 .forEach(s => ok(W.sectionAllowed('pharmacist', s), 'pharmacist section: ' + s));
ok(!W.sectionAllowed('pharmacist', 'profile'), 'pharmacist profile section blocked');
ok(!W.sectionAllowed('pharmacist', 'public'), 'pharmacist public section blocked');
ok(!W.sectionAllowed('cashier', 'bogus'), 'unknown section denied');
ok(W.fallbackSection('cashier') === 'dashboard', 'cashier fallback dashboard');
ok(W.sectionAllowed('viewer', W.fallbackSection('viewer')),
   'viewer fallback is an allowed section');

/* ---- outlet demo-key scoping ---- */
ok(W.demoKey('shopA') === 'sbp_pharmacy_demo_v1_shopA', 'demo key scoped by shop');
ok(W.demoKey('shopA') !== W.demoKey('shopB'), 'different outlets, different demo keys');
ok(W.demoKey('') === 'sbp_pharmacy_demo_v1', 'no shop id keeps legacy demo key');
ok(W.demoKey(null) === 'sbp_pharmacy_demo_v1', 'null shop id keeps legacy demo key');
ok(D.demoKey('shopA') === W.demoKey('shopA'), 'pharmacy-data demoKey in sync with wire');
ok(D.DEMO_KEY === 'sbp_pharmacy_demo_v1', 'legacy DEMO_KEY base unchanged');

/* ---- source wiring: sidebar filter + sync + drawer opener ---- */
const sidebar = read('lib/sidebar-engine.js');
ok(sidebar.includes('PHARMACY_ROLE_CODES') && sidebar.includes('KEEP IN SYNC'),
   'sidebar carries synced duplicate matrix');
ok(sidebar.includes("localStorage.getItem('sbp_role')"), 'sidebar reads sbp_role');
ok(/if \(isPharmacy\) \{\s*\n\s*const PHARMACY_ROLE_CODES/.test(sidebar),
   'sidebar role filter runs for pharmacy shops only (retail unchanged)');
ok(sidebar.includes('drawer_only'), 'restricted roles keep mobile More/drawer opener');
ok(sidebar.includes("layout !== 'mobile-bottom'") && sidebar.includes('!i.drawer_only'),
   'drawer_only settings never renders as a desktop/drawer link');
ok(sidebar.includes("localStorage.removeItem('sbp_pharmacy_demo_v1')"),
   'outlet switch drops legacy global pharmacy demo key');
/* sidebar duplicate must match the wire matrix exactly */
const m = sidebar.match(/const PHARMACY_ROLE_CODES = \{([\s\S]*?)\};/);
ok(!!m, 'sidebar matrix extractable');
const sidebarMatrix = eval('({' + m[1] + '})');
['pharmacist','cashier','viewer'].forEach(r =>
  ok(sameSet(sidebarMatrix[r], W.PHARMACY_ROLE_CODES[r]),
     'sidebar matrix in sync for ' + r));

/* ---- source wiring: pharmacy.html guard + AI gate + scoped demo ---- */
const pharm = read('pharmacy.html');
ok(pharm.includes('lib/pharmacy-wire.js'), 'pharmacy.html loads pharmacy-wire');
ok(pharm.includes('W.sectionAllowed(myRole(), section)'),
   'pharmacy.html section guard in render (first load + hashchange)');
ok(pharm.includes('Access blocked: your role'), 'blocked section shows a message');
ok(pharm.includes('W.fallbackSection(myRole())'), 'blocked section redirects to allowed');
ok(pharm.includes("if(!roleCan('ai_stock_apply')) return '';"),
   'AI stock card hidden for cashier/viewer');
ok(/async function aiApply\(\)\{\s*\n\s*if\(!roleCan\('ai_stock_apply'\)\)/.test(pharm),
   'AI stock apply re-checks role (owner/manager/pharmacist only)');
ok(pharm.includes("W.demoKey(localStorage.getItem('sbp_shop_id'))"),
   'pharmacy.html demo LS_KEY scoped by sbp_shop_id');
ok(pharm.includes("localStorage.removeItem('sbp_pharmacy_demo_v1')"),
   'legacy global demo key adopted once then removed');
const pub = read('pharmacy-public.html');
ok(pub.includes("D.demoKey(localStorage.getItem('sbp_shop_id'))"),
   'pharmacy-public demo read is outlet-scoped');

/* ---- source wiring: team role + auth-guard ---- */
const team = read('team.html');
ok(team.includes('<option value="pharmacist">'), 'team.html Pharmacist role option');
ok(team.includes('Pharmacist</th>'), 'team.html permissions matrix pharmacist column');
ok(team.includes('Pharmacy Registers (H1)'), 'team.html matrix pharmacy register row');
ok(team.includes('Pharmacy Licence / Public Page'), 'team.html matrix licence row');
const guard = read('lib/auth-guard.js');
ok(guard.includes("'pharmacist':") && guard.includes('pharmacy.html'),
   'auth-guard pharmacist pharmacy pages');
ok(guard.includes("'cashier':") && guard.includes("'viewer':"),
   'auth-guard cashier/viewer pharmacy pages');
ok(guard.includes('UI gates only'), 'auth-guard honest about UI-only enforcement');

/* ---- no other global pharmacy cache (demo key + lang pref only) ---- */
['lib/pharmacy-core.js','lib/pharmacy-builder.js','lib/pharmacy-data.js',
 'pharmacy.html','pharmacy-public.html'].forEach(f => {
  const src = read(f);
  const keys = [...src.matchAll(/localStorage\.(?:get|set|remove)Item\(\s*'([^']*pharmacy[^']*)'/g)]
    .map(x => x[1]);
  keys.forEach(k => ok(k === 'sbp_pharmacy_demo_v1' || k === 'sbp_pharmacy_lang',
    f + ' global pharmacy key is demo/lang only: ' + k));
});

console.log('pharmacy-auth-outlet: ' + n + ' assertions passed');
