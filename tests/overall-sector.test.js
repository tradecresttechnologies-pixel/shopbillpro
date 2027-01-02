/* Overall-final batch 4: taxonomy/sidebar/recurring/guards/invite-roles/
   placeholders (2027-01-02 audit sections 2-3,7). */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const Tax = require(path.join(root, 'lib/sector-taxonomy.js'));
const guard = require(path.join(root, 'lib/auth-guard.js'));

// ── 1. Canonical taxonomy: every subtype resolves explicitly ──
const allSubtypes = Tax.SECTORS.flatMap(s => s.subtypes);
eq(allSubtypes.length, 105, '105 builder subtypes');
for (const sub of allSubtypes) {
  const macro = Tax.sidebarMacroFor(sub.slug);
  ok(macro, sub.slug + ' resolves to a sidebar macro');
  if (sub.sector !== 'retail')
    ok(macro !== 'retail', sub.slug + ' (' + sub.sector + ') must not fall back to retail, got ' + macro);
  const expected = Tax.SIDEBAR_MACRO_OVERRIDES[sub.slug] ||
    Tax.SIDEBAR_MACRO_BY_SECTOR[sub.sector];
  eq(macro, expected, sub.slug + ' sidebar macro');
}
// The 11 silent retail fallbacks from the audit, by name
const FIXED = { bakery_cafe: 'food', school: 'education', college: 'education',
  hospital: 'healthcare', jan_aushadhi: 'healthcare',
  wholesale_kirana: 'wholesale', wholesale_garments: 'wholesale',
  wholesale_electronics: 'wholesale', wholesale_hardware: 'wholesale',
  exporter: 'wholesale', d2c_brand: 'online' };
for (const [code, macro] of Object.entries(FIXED))
  eq(Tax.sidebarMacroFor(code), macro, 'fixed fallback ' + code);
// Pharmacy family under healthcare/pharmacy sidebar
for (const code of ['pharmacy_chain', 'ayurvedic_medical_store',
  'homeopathic_medical_store', 'veterinary_pharmacy', 'online_pharmacy',
  'wholesale_pharmacy', 'pharmacy_retail', 'pharmacy_jan_aushadhi', 'medical_store']) {
  eq(Tax.sidebarMacroFor(code), 'healthcare', code + ' healthcare sidebar');
  ok(Tax.isPharmacyShopType(code), code + ' is pharmacy shop type');
}
ok(!Tax.isPharmacyShopType('clinic'), 'clinic is not pharmacy');
eq(Tax.sidebarMacroFor('totally_unknown_code'), null, 'unknown code -> null (no silent retail in taxonomy)');

// ── 2. Sidebar copy agrees with canonical taxonomy ──
function loadSidebar(store) {
  const sandbox = { console, setTimeout, clearTimeout,
    localStorage: { getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; } },
    document: { addEventListener() {}, readyState: 'complete',
      getElementById: () => null, querySelector: () => null,
      createElement: () => ({ style: {}, classList: { add() {}, toggle() {} } }),
      head: { appendChild() {} }, body: { appendChild() {} } },
    navigator: { onLine: false } };
  sandbox.window = sandbox; sandbox.window.innerWidth = 1280;
  vm.createContext(sandbox);
  vm.runInContext(read('lib/sidebar-engine.js').replace(/^\uFEFF/, ''), sandbox);
  return sandbox.window.SBPSidebar;
}
const sb = loadSidebar({});
for (const [code, macro] of Object.entries(Tax.SHOP_TYPE_SIDEBAR_MACRO)) {
  eq(sb.MACRO_BY_SHOP_TYPE[code], macro, 'sidebar map agrees for ' + code);
  eq(sb.macroFor(code), macro, 'sidebar macroFor ' + code);
}
for (const code of Tax.PHARMACY_SHOP_TYPES)
  ok(sb.isPharmacy(code), 'sidebar isPharmacy ' + code);
ok(!sb.isPharmacy('clinic') && !sb.isPharmacy('kirana'), 'sidebar isPharmacy negatives');

// ── 3. Placeholder modules hidden, real pages stay ──
const PLACEHOLDERS = ['stylists','batches','attendance','service_tickets',
  'salesman_app','credit_limits','wa_catalog','home_delivery','courier',
  'online_orders','members','listings','leads','patients','imei_tracking',
  'warranty','variants','gold_rate','repair_tickets','alterations',
  'hallmarking','vehicle_tracking','service_history'];
for (const code of PLACEHOLDERS) {
  eq(sb.FEATURE_FLAGS[code], false, code + ' feature-flagged off');
  ok(!sb.MODULE_CATALOG[code].href, code + ' has no real page (why it is hidden)');
}
(function () {
  const store = { sbp_shop: JSON.stringify({ shop_type: 'coaching' }) };
  const s2 = loadSidebar(store);
  const mods = PLACEHOLDERS.concat(['appointments','services','recurring','loyalty','customer_history','website'])
    .map(c => ({ module_code: c, status: 'soon', display_order: 100 }));
  const codes = s2._buildItems(mods, 'dashboard').map(i => i.code);
  for (const code of PLACEHOLDERS)
    ok(!codes.includes(code), 'placeholder hidden from sidebar: ' + code);
  for (const code of ['appointments','services','recurring','loyalty','customer_history','website'])
    ok(codes.includes(code), 'real module still shown: ' + code);
})();

// ── 4. Invite roles filtered per sector ──
eq(Tax.inviteRolesForShopType('pharmacy').join(','), 'manager,pharmacist,cashier,viewer', 'pharmacy invite roles');
eq(Tax.inviteRolesForShopType('pharmacy_chain').join(','), 'manager,pharmacist,cashier,viewer', 'pharmacy_chain invite roles');
eq(Tax.inviteRolesForShopType('restaurant').join(','), 'manager,cashier,kitchen,viewer', 'restaurant invite roles');
eq(Tax.inviteRolesForShopType('hotel').join(','), 'manager,receptionist,housekeeper,cashier,viewer', 'hotel invite roles');
eq(Tax.inviteRolesForShopType('salon').join(','), 'manager,cashier,viewer,receptionist', 'salon invite roles');
eq(Tax.inviteRolesForShopType('clinic').join(','), 'manager,cashier,viewer,receptionist', 'clinic invite roles');
for (const t of ['coaching','school','handyman','kirana','distributor','wholesale_kirana','d2c_brand'])
  eq(Tax.inviteRolesForShopType(t).join(','), 'manager,cashier,viewer', t + ' invite roles');
eq(Tax.inviteRolesForShopType('pharmacy', true).length, 7, 'show-all reveals 7 roles');
eq(Tax.inviteRolesForShopType('unknown_type').join(','), 'manager,cashier,viewer', 'unknown type safe invite set');
// Fitting roles parked: never offered (127 RPC + 118 RLS exclude them)
for (const t of ['salon','clinic','coaching','pharmacy','hotel'])
  for (const r of ['stylist','doctor','teacher'])
    ok(!Tax.inviteRolesForShopType(t, true).includes(r), r + ' not offered for ' + t + ' (parked)');
for (const rel of ['team.html', 'pages/team.html']) {
  const h = read(rel);
  ok(h.includes('sector-taxonomy.js?v=131'), rel + ' loads canonical taxonomy');
  ok(h.includes('id="inv-show-all-roles"'), rel + ' show-all toggle');
  ok(h.includes('applyInviteRoleFilter'), rel + ' invite filter wired');
  ok(h.includes('inviteRolesForShopType'), rel + ' uses taxonomy invite roles');
  for (const r of Tax.ALL_INVITE_ROLES)
    ok(h.includes('<option value="' + r + '"'), rel + ' keeps option ' + r + ' (hidden, not removed)');
}

// ── 5. Guard default-deny + newly guarded pages ──
for (const page of ['appointments.html','services.html','recurring.html','loyalty.html']) {
  ok(guard.canAccess('cashier', page, true), 'cashier ' + page);
  ok(guard.canAccess('receptionist', page, true), 'receptionist ' + page);
  ok(guard.canAccess('manager', page, true), 'manager ' + page);
  ok(!guard.canAccess('viewer', page, true), 'viewer blocked ' + page);
  ok(!guard.canAccess('kitchen', page, true), 'kitchen blocked ' + page);
  ok(!guard.canAccess('housekeeper', page, true), 'housekeeper blocked ' + page);
}
ok(guard.canAccess('viewer', 'customer-history.html', true), 'viewer customer-history read');
ok(guard.canAccess('pharmacist', 'customer-history.html', true), 'pharmacist customer-history');
ok(!guard.canAccess('kitchen', 'customer-history.html', true), 'kitchen no customer-history');
for (const r of ['pharmacist','cashier','viewer','receptionist','kitchen','housekeeper'])
  ok(!guard.canAccess(r, 'compliance.html', true), r + ' blocked compliance (owner/manager)');
ok(guard.canAccess('manager', 'compliance.html', true), 'manager compliance');
// Unlisted sensitive page = owner/manager only (default-deny)
for (const page of ['admin-users.html','some-future-sensitive.html','dashboard-backup.html']) {
  ok(!guard.canAccess('cashier', page, true), 'cashier default-denied ' + page);
  ok(!guard.canAccess('viewer', page, true), 'viewer default-denied ' + page);
  ok(guard.canAccess('manager', page, true), 'manager opens ' + page);
  ok(guard.canAccess('owner', page, false), 'owner opens ' + page);
}
ok(guard.canAccess('cashier', 'support.html', true), 'cashier support (public list)');
ok(!guard.canAccess('stylist', 'appointments.html', true), 'parked stylist role gets no work page');
ok(!guard.canAccess('doctor', 'billing.html', true), 'parked doctor role gets no billing');
for (const rel of ['appointments.html','services.html','recurring.html',
                   'loyalty.html','customer-history.html','compliance.html'])
  ok(read(rel).includes('auth-guard.js?v=131'), rel + ' includes role guard');
// Sidebar role codes align with guard for new pages
ok(sb.roleVisibleCodes('cashier', true).includes('recurring'), 'cashier sidebar recurring');
ok(sb.roleVisibleCodes('receptionist', true).includes('loyalty'), 'receptionist sidebar loyalty');
ok(sb.roleVisibleCodes('pharmacist', true).includes('customer_history'), 'pharmacist sidebar history');

// ── 6. Migration 131 matches canonical seed + recurring schema ──
const mig = read('db/migrations/131_sector_taxonomy_recurring.sql');
for (const [code, macro, , profile] of Tax.DB_CATEGORY_SEED) {
  ok(mig.includes("('" + code + "',"), '131 seeds ' + code);
  const row = mig.split('\n').find(l => l.includes("('" + code + "',"));
  ok(row && row.includes("'" + macro + "'"), '131 macro for ' + code + ': ' + row);
  ok(row && row.includes("'" + profile + "'"), '131 profile for ' + code);
}
for (const needle of ['CREATE TABLE IF NOT EXISTS public.recurring_plans',
  'CREATE TABLE IF NOT EXISTS public.recurring_payments',
  'shop_id       uuid NOT NULL', 'customer_name', 'customer_phone',
  'next_due', 'ENABLE ROW LEVEL SECURITY', 'client_key',
  "RAISE NOTICE '131:", 'ON CONFLICT (code) DO UPDATE'])
  ok(mig.includes(needle), '131 contains: ' + needle);
ok(!/'stylist'|'doctor'|'teacher'/.test(mig.replace(/--.*$/gm, '')),
   '131 adds no fitting-role allowlist (parked)');
const rollback = read('db/migrations/131_sector_taxonomy_recurring_rollback.sql');
ok(rollback.includes('DROP TABLE IF EXISTS public.recurring_payments'), 'rollback drops payments');
ok(rollback.includes('DROP TABLE IF EXISTS public.recurring_plans'), 'rollback drops plans');

// ── 7. Recurring page: server-first + dedupe logic ──
const rec = read('recurring.html');
ok(rec.includes("from('recurring_plans')"), 'recurring reads/writes server plans');
ok(rec.includes("from('recurring_payments')"), 'recurring records payments server-side');
ok(rec.includes('sbp_recurring_migrated:'), 'one-time migration flag');
ok(rec.includes('sbp_recurring_cache:'), 'per-shop cache key');
ok(!rec.includes("localStorage.setItem('sbp_recurring',"), 'no localStorage-only money write');
ok(rec.includes('Not saved on server'), 'honest save error');
ok(rec.includes('id="fee-due-list"') && rec.includes('markFeePaid'), 'fee-due list + mark paid');
// Extract pure helpers and test dedupe/migration planning
function extractFn(html, name) {
  let start = html.indexOf('function ' + name + '(');
  ok(start !== -1, 'extract ' + name);
  let depth = 0; const i = html.indexOf('{', start);
  for (let j = i; j < html.length; j++) {
    if (html[j] === '{') depth++;
    if (html[j] === '}' && --depth === 0) return html.slice(start, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
const ctx = { console, TODAY: '2027-01-02' };
vm.createContext(ctx);
vm.runInContext(['calcTotal','recDedupeKey','recPlanToRow','recRowToPlan','recMigrationPlan']
  .map(f => extractFn(rec, f)).join('\n') +
  '\nthis.fns={calcTotal,recDedupeKey,recPlanToRow,recRowToPlan,recMigrationPlan};', ctx);
const F = ctx.fns;
const local = [
  { name: 'Monthly Fees', custName: 'Asha', custWA: '9000000001', freq: 'monthly',
    nextDate: '2027-01-05', items: [{ nm: 'Tuition', q: 1, r: 1000 }] },
  { name: ' monthly fees ', custName: 'Asha', custWA: '9000000001', freq: 'monthly',
    nextDate: '2027-01-05', items: [{ nm: 'Tuition', q: 1, r: 1000 }] }, // dup in local list
  { name: 'Gym', custName: 'Ravi', custWA: '9000000002', freq: 'monthly',
    nextDate: '2027-01-10', items: [{ nm: 'Membership', q: 1, r: 500 }] },
];
let plan = F.recMigrationPlan(local, []);
eq(plan.toInsert.length, 2, 'migration dedupes within local list');
eq(plan.skipped, 1, 'migration counts skipped dup');
const serverRows = plan.toInsert.map(r => Object.assign(F.recPlanToRow(r, 'shop-1'), { id: 'x' }));
plan = F.recMigrationPlan(local, serverRows);
eq(plan.toInsert.length, 0, 're-running migration inserts nothing (idempotent)');
eq(plan.skipped, 3, 're-run skips all');
const row = F.recPlanToRow(local[2], 'shop-1');
eq(row.amount, 500, 'plan row amount from items');
eq(row.customer_phone, '9000000002', 'plan row phone');
eq(row.cycle, 'monthly', 'plan row cycle');
eq(row.next_due, '2027-01-10', 'plan row next_due');
const back = F.recRowToPlan(Object.assign(row, { id: 'p1' }));
eq(back.custName, 'Ravi', 'row->plan name roundtrip');
eq(F.recDedupeKey(back), F.recDedupeKey(local[2]), 'dedupe key stable roundtrip');

// ── 8. Inline scripts parse on touched pages ──
for (const rel of ['recurring.html','team.html','pages/team.html','appointments.html',
                   'services.html','loyalty.html','customer-history.html','compliance.html']) {
  const blocks = [...read(rel).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  blocks.forEach((b, i) => { let e = null; try { new vm.Script(b); } catch (x) { e = x; }
    ok(!e, rel + ' inline ' + i + ' parses' + (e ? ' (' + e.message + ')' : '')); });
}
new vm.Script(read('lib/sector-taxonomy.js'));
new vm.Script(read('lib/auth-guard.js'));
new vm.Script(read('lib/sidebar-engine.js').replace(/^\uFEFF/, ''));
ok(true, 'lib files parse');

console.log('overall-sector: ' + n + ' assertions passed');
