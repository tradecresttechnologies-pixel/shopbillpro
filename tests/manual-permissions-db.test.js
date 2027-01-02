/* Manual per-staff permissions (migration 135) static contracts +
   preset logic mirrored in JS by parsing the SQL, so the SQL and
   the expected permission matrix can never drift silently.
   Live behaviour still needs dummy cashier/viewer/manager logins
   on Supabase (no live DB in this test). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const sql = read('db/migrations/135_manual_permissions.sql');
const rollback = read('db/migrations/135_manual_permissions_rollback.sql');
const code = sql.replace(/--.*$/gm, '');
const rbCode = rollback.replace(/--.*$/gm, '');

/* ── Parse catalogue + presets out of the SQL ─────────────────── */
const quoted = s => [...s.matchAll(/'([a-z][a-z0-9_.]*)'/g)].map(m => m[1]);
const keysBlock = sql.match(
  /sbp_permission_keys\(\)[\s\S]*?SELECT ARRAY\[([\s\S]*?)\];/)[1];
const KEYS = quoted(keysBlock);
const EXPECTED_KEYS = [
  'billing.create','billing.edit','billing.void','billing.discount',
  'billing.khata_settle','stock.view','stock.edit','stock.purchase',
  'stock.ai','customers.view','customers.edit','reports.sales',
  'reports.gst','reports.profit','pharmacy.registers',
  'pharmacy.prescription','pharmacy.publish_stock','website.manage',
  'marketing.manage','team.invite','team.permissions','settings.manage',
  'plans.manage','hotel.frontdesk','hotel.housekeeping',
  'restaurant.tables','restaurant.menu','appointments.manage',
  'recurring.manage','enquiries.manage','reminders.send'];
ok(JSON.stringify(KEYS) === JSON.stringify(EXPECTED_KEYS),
   'permission catalogue is exactly the 31 agreed keys');
ok(new Set(KEYS).size === KEYS.length, 'no duplicate permission keys');

function presetTrue(role) {
  if (role === 'owner' || role === 'admin' || role === 'superadmin')
    return KEYS.slice();
  if (role === 'manager') return KEYS.filter(k => k !== 'plans.manage');
  const m = sql.match(new RegExp(
    "WHEN '" + role + "' THEN ARRAY\\[([\\s\\S]*?)\\]"));
  assert(m, 'preset ARRAY found for ' + role);
  return quoted(m[1]);
}
const PRESETS = {};
for (const r of ['owner','manager','cashier','pharmacist','viewer',
                 'receptionist','kitchen','housekeeper'])
  PRESETS[r] = presetTrue(r);
for (const [r, list] of Object.entries(PRESETS))
  for (const k of list)
    ok(KEYS.includes(k), r + ' preset key is in catalogue: ' + k);

/* JS mirror of sbp_role_preset + sbp_effective_permissions_raw +
   sbp_has_permission (owner / owner-only / custom-override merge). */
const OWNER_ONLY = ['plans.manage','delete_shop','transfer',
                    'shop.delete','shop.transfer'];
function effective(role, custom, isOwner) {
  const out = {};
  const base = isOwner ? PRESETS.owner
    : (PRESETS[role === 'housekeeping' ? 'housekeeper' : role] || []);
  for (const k of KEYS) out[k] = base.includes(k);
  if (!isOwner && custom && typeof custom === 'object')
    for (const [k, v] of Object.entries(custom))
      if (KEYS.includes(k) && typeof v === 'boolean') out[k] = v;
  if (!isOwner) for (const k of OWNER_ONLY) if (k in out) out[k] = false;
  return out;
}
const has = (role, custom, isOwner, perm) =>
  isOwner ? true
    : OWNER_ONLY.includes(perm) ? false
    : !!effective(role, custom, false)[perm];

/* ── Preset matrix ────────────────────────────────────────────── */
const eqSet = (a, b, m) =>
  ok(JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()), m);
eqSet(PRESETS.cashier,
  ['billing.create','billing.discount','customers.view','customers.edit',
   'stock.view','pharmacy.prescription','reminders.send'],
  'cashier preset exact');
for (const k of ['billing.void','billing.edit','billing.khata_settle',
                 'reports.sales','reports.gst','reports.profit',
                 'stock.edit','stock.purchase','plans.manage'])
  ok(!has('cashier', null, false, k), 'cashier preset lacks ' + k);
ok(has('cashier', null, false, 'billing.create'),
   'cashier can save bills (billing.create)');
eqSet(PRESETS.manager, KEYS.filter(k => k !== 'plans.manage'),
  'manager = all except plans.manage');
eqSet(PRESETS.owner, KEYS, 'owner = all');
eqSet(PRESETS.pharmacist,
  ['billing.create','stock.view','stock.edit','stock.purchase','stock.ai',
   'pharmacy.registers','pharmacy.prescription','pharmacy.publish_stock',
   'customers.view','customers.edit','reports.sales','reminders.send'],
  'pharmacist preset exact (pharmacy.* + stock + billing.create)');
eqSet(PRESETS.viewer, ['stock.view','customers.view','reports.sales'],
  'viewer preset = read-only trio');
eqSet(PRESETS.receptionist,
  ['billing.create','customers.view','customers.edit','hotel.frontdesk',
   'appointments.manage','enquiries.manage','reminders.send'],
  'receptionist preset exact');
eqSet(PRESETS.kitchen, ['restaurant.tables'], 'kitchen = tables only');
eqSet(PRESETS.housekeeper, ['hotel.housekeeping'],
  'housekeeper = housekeeping only');
const WRITE_PERMS = KEYS.filter(k =>
  !['stock.view','customers.view','reports.sales'].includes(k));
for (const k of WRITE_PERMS)
  ok(!has('viewer', null, false, k), 'viewer cannot write: ' + k);

/* ── Effective / custom / owner-only logic (JS mirror) ────────── */
ok(has('cashier', { 'billing.void': true }, false, 'billing.void'),
   'custom true grants beyond preset');
ok(has('cashier', { 'billing.void': true }, false, 'billing.create'),
   'custom override keeps preset billing.create');
ok(!has('cashier', { 'billing.create': false }, false, 'billing.create'),
   'custom explicit false removes preset permission');
ok(!has('manager', { 'plans.manage': true }, false, 'plans.manage'),
   'manager custom plans.manage still false (owner-only)');
ok(!has('cashier', { 'delete_shop': true }, false, 'delete_shop'),
   'staff delete_shop never true');
ok(!has('cashier', { 'transfer': true }, false, 'transfer'),
   'staff transfer never true');
ok(has('cashier', { 'billing.create': false }, true, 'billing.create'),
   'owner always true, custom never reduces owner');
ok(has('viewer', null, true, 'plans.manage'), 'owner plans.manage true');
ok(!has('nonsense-role', null, false, 'billing.create'),
   'unknown role = all false');
ok(!has('cashier', { 'billing.create': 'yes' }, false, 'billing.create') ===
   false, 'non-boolean custom value ignored, preset kept');
ok(effective('housekeeping', null, false)['hotel.housekeeping'],
   'housekeeping alias = housekeeper');

/* Manager-escalation mirror of sbp_set_staff_permissions rules. */
function managerCanGrant(managerCustom, payload, isSelf, targetEff) {
  const mgr = effective('manager', managerCustom, false);
  for (const [k, v] of Object.entries(payload || {})) {
    if (OWNER_ONLY.includes(k)) return 'owner_only';
    if (!KEYS.includes(k)) return 'unknown_permission';
    if (typeof v !== 'boolean') return 'bad_permissions';
    if (v && !mgr[k]) return 'manager_escalation';
    if (v && isSelf && !targetEff[k]) return 'self_escalation';
  }
  return 'ok';
}
ok(managerCanGrant(null, { 'billing.void': true }, false, {}) === 'ok',
   'manager may grant a permission manager holds');
ok(managerCanGrant({ 'billing.void': false }, { 'billing.void': true },
                   false, {}) === 'manager_escalation',
   'reduced manager cannot grant what manager lacks');
ok(managerCanGrant(null, { 'plans.manage': true }, false, {}) ===
   'owner_only', 'manager can never grant plans.manage');
ok(managerCanGrant(null, { 'bogus.perm': true }, false, {}) ===
   'unknown_permission', 'unknown key rejected');
ok(managerCanGrant({ 'reports.profit': false },
                   { 'reports.profit': true }, true,
                   effective('manager', { 'reports.profit': false },
                             false)) === 'manager_escalation',
   'manager cannot re-grant self a removed permission');

/* ── Column + helpers: security definer, search_path ──────────── */
ok(/ADD COLUMN IF NOT EXISTS permissions jsonb/.test(code),
   'shop_users.permissions jsonb added if missing');
for (const fn of ['sbp_role_preset','sbp_effective_permissions_raw',
                  'sbp_effective_permissions','sbp_has_permission',
                  'sbp_bill_shop_id','sbp_my_permissions',
                  'sbp_set_staff_permissions','sbp_resolve_staff_login',
                  'sbp_shop_role','sbp_can_access_shop'])
  ok(new RegExp('FUNCTION public\\.' + fn + '\\b').test(code),
     'function defined: ' + fn);
const definerCount = (code.match(/SECURITY DEFINER/g) || []).length;
ok(definerCount >= 12, 'helpers/RPCs are SECURITY DEFINER (' +
   definerCount + ')');
const searchPathCount = (code.match(/SET search_path = public/g) || []).length;
ok(searchPathCount >= 12, 'fixed search_path on helpers (' +
   searchPathCount + ')');
ok(/REVOKE ALL ON FUNCTION public\.sbp_has_permission\(uuid, text\)\s*\n?\s*FROM PUBLIC, anon/.test(code),
   'has_permission revoked from anon');
ok(/sbp_effective_permissions_raw\(uuid, uuid\)\s*\n?\s*FROM PUBLIC, anon, authenticated/.test(code),
   'raw effective helper not directly callable by clients');
ok(!/GRANT EXECUTE[^;]*TO anon/.test(code), 'nothing granted to anon');

/* NULL is_active = active everywhere in 135 (root-cause fix). */
ok(!/(AND|WHERE) (su\.)?is_active = true/.test(code),
   'no strict is_active = true filter left in 135 (SET assignments ok)');
ok((code.match(/coalesce\(su\.is_active, true\)/g) || []).length >= 5,
   'coalesce(is_active,true) in membership checks');
ok(/is_active, true\)/.test(code) &&
   /sbp_shop_role[\s\S]*?coalesce\(su\.is_active, true\)/.test(code),
   'sbp_shop_role fixed for NULL is_active');
ok(/sbp_can_access_shop[\s\S]*?coalesce\(is_active, true\)/.test(code),
   'sbp_can_access_shop fixed for NULL is_active');

/* Owner-only + escalation guards present in SQL. */
ok(/sbp_owner_only_permissions\(\)/.test(code) &&
   /'plans\.manage','delete_shop','transfer'/.test(code),
   'owner-only list in SQL');
ok(/IF v_perm = ANY \(public\.sbp_owner_only_permissions\(\)\) THEN\s*\n\s*RETURN false/.test(code),
   'has_permission: staff owner-only = false');
ok(/'manager_escalation'/.test(code) &&
   /A manager can grant only permissions the manager holds/.test(code),
   'manager escalation guard');
ok(/'self_escalation'/.test(code), 'self-escalation guard');
ok(/'owner_row'/.test(code), 'owner-row edit guard');
ok(/'unknown_permission'/.test(code) && /'owner_only'/.test(code),
   'key validation codes');
ok(/team\.permissions/.test(code) &&
   /v_caller_role IS DISTINCT FROM 'manager'/.test(code),
   'set RPC: owner or manager+team.permissions only');
ok(/UPDATE public\.shop_users\s*\n\s*SET permissions = p_permissions/.test(code),
   'set RPC writes shop_users.permissions (NULL resets)');
ok(/to_regclass\('public\.sbp_audit_log'\) IS NOT NULL/.test(code) &&
   /EXCEPTION WHEN others THEN/.test(code) &&
   /'team\.permissions\.set'/.test(code),
   'audit insert guarded, never blocks the change');

/* ── Policy specs: parse VALUES rows ──────────────────────────── */
const specRows = [...code.matchAll(
  /\('([a-z_]+)','(insert|update|delete)',\s*\n?\s*'([^']*(?:''[^']*)*)'\)/g)]
  .map(m => ({ tbl: m[1], cmd: m[2], expr: m[3].replace(/''/g, "'") }));
ok(specRows.length >= 90,
   'policy spec rows parsed: ' + specRows.length);
const specFor = (tbl, cmd) =>
  specRows.find(s => s.tbl === tbl && s.cmd === cmd);

/* Recursion-free: no policy expr subqueries any table. */
for (const s of specRows) {
  ok(!/\bSELECT\b|\bFROM\b|shop_users|public\.shops\b/.test(s.expr),
     'no table subquery in policy expr ' + s.tbl + '.' + s.cmd);
  ok(/sbp_has_permission\(/.test(s.expr),
     'policy expr uses sbp_has_permission ' + s.tbl + '.' + s.cmd);
}
ok(!/CREATE POLICY[^;]*EXISTS \(SELECT/.test(code),
   'no CREATE POLICY with EXISTS subquery (133 recursion pattern)');
ok(/sbp_bill_shop_id\(bill_id\)/.test(code),
   'bill_items via SECURITY DEFINER parent lookup, not bills subquery');

/* Permissive grant + restrictive cap pair templates. */
ok(/'_perm_'/.test(code) && /'_cap_'/.test(code), 'perm/cap naming');
ok(/CREATE POLICY %I ON public\.%I '\s*\n?\s*\|\| 'FOR INSERT TO authenticated WITH CHECK/.test(code),
   'permissive INSERT grant template');
ok(/AS RESTRICTIVE '\s*\n?\s*\|\| 'FOR INSERT TO authenticated WITH CHECK/.test(code),
   'restrictive INSERT cap template');
ok((code.match(/AS RESTRICTIVE/g) || []).length >= 3,
   'restrictive caps for insert/update/delete');
ok(/DROP POLICY IF EXISTS %I ON public\.%I/.test(code),
   'drop policy if exists before create (idempotent)');
ok(code.indexOf('DROP POLICY IF EXISTS %I') <
   code.indexOf('CREATE POLICY %I'),
   'drop happens before create in the loop');

/* Table guards + NOTICEs. */
ok(/to_regclass\('public\.' \|\| spec\.tbl\) IS NULL/.test(code),
   'to_regclass guard per table');
ok(/column_name = 'shop_id'/.test(code), 'shop_id column guard');
ok(/135: skip %\.% - table not found/.test(code), 'skip NOTICE');
ok((code.match(/RAISE NOTICE '135:/g) || []).length >= 6,
   "NOTICEs prefixed '135: '");
ok(/relrowsecurity/.test(code) && /RLS disabled/.test(code),
   'warns if target table has RLS disabled (policies inert)');
ok(/GRANT SELECT, INSERT, UPDATE, DELETE ON public\.%I TO authenticated/
   .test(code), 'table grants re-asserted for authenticated');
ok(!/ENABLE ROW LEVEL SECURITY/.test(code),
   'does not enable RLS (would risk blanking SELECT)');
ok(!/FOR SELECT TO authenticated/.test(code),
   'SELECT policies untouched');
ok(!/TO anon/.test(code.replace(/FROM PUBLIC, anon/g, '')),
   'no policy granted to anon');

/* Bill-save path coverage (the cashier failure). */
const billPath = [
  ['bills','insert','billing.create'],
  ['bill_items','insert','billing.create'],
  ['customers','insert','customers.edit'],
  ['customers','update','customers.edit'],
  ['products','update','billing.create'],
  ['shops','update','billing.create'],
  ['stock_movements','insert','billing.create'],
  ['pharmacy_prescriptions','insert','pharmacy.prescription'],
  ['pharmacy_sales_register','insert','billing.create'],
  ['pharmacy_batches','update','billing.create'],
  ['payments','insert','billing.create']];
for (const [t, c, p] of billPath) {
  const s = specFor(t, c);
  ok(s && s.expr.includes("'" + p + "'"),
     'bill-save path ' + t + ' ' + c + ' via ' + p);
  ok(has('cashier', null, false, p),
     'cashier preset holds ' + p + ' for ' + t);
}
ok(specFor('bills','update').expr.includes('billing.void') &&
   specFor('bills','update').expr.includes('billing.edit'),
   'bills update = edit/void/khata_settle, not cashier preset');
ok(!has('cashier', null, false, 'billing.void'),
   'cashier still cannot void by preset');

/* Each role's core writes. */
const coreWrites = [
  ['pharmacy_purchases','insert','stock.purchase','pharmacist'],
  ['pharmacy_batches','insert','stock.purchase','pharmacist'],
  ['pharmacy_sales_register','update','pharmacy.registers','pharmacist'],
  ['pharmacy_public_snapshots','insert','pharmacy.publish_stock','pharmacist'],
  ['purchases','insert','stock.purchase','pharmacist'],
  ['sbp_bookings','insert','hotel.frontdesk','receptionist'],
  ['sbp_folio_payments','insert','hotel.frontdesk','receptionist'],
  ['sbp_appointments','insert','appointments.manage','receptionist'],
  ['website_enquiries','update','enquiries.manage','receptionist'],
  ['sbp_restaurant_orders','update','restaurant.tables','kitchen'],
  ['sbp_running_orders','update','restaurant.tables','kitchen'],
  ['sbp_rooms','update','hotel.housekeeping','housekeeper'],
  ['recurring_plans','insert','recurring.manage','manager'],
  ['sbp_shop_websites','update','website.manage','manager'],
  ['subscriptions','update','plans.manage','owner']];
for (const [t, c, p, role] of coreWrites) {
  const s = specFor(t, c);
  ok(s && s.expr.includes("'" + p + "'"),
     role + ' core write ' + t + ' ' + c + ' via ' + p);
  ok(has(role, null, role === 'owner', p),
     role + ' preset holds ' + p);
  if (role !== 'owner' && role !== 'manager')
    ok(!has('viewer', null, false, p),
       'viewer blocked from ' + t + ' ' + c);
}
ok(!specRows.some(s => s.tbl === 'shop_users'),
   'no direct shop_users write policy (RPC only, no self-promotion)');
ok(specFor('subscriptions','update').expr.includes('plans.manage') &&
   !has('manager', null, false, 'plans.manage'),
   'subscriptions capped to owner-only plans.manage');

/* Trigger guards permission-aware. */
for (const fn of ['sbp_pharmacy_batch_update_guard',
                  'sbp_products_update_guard','sbp_shops_update_guard'])
  ok(new RegExp(fn + '[\\s\\S]*?sbp_has_permission').test(code),
     fn + ' permission-aware');

/* Resolve-login + my-permissions contracts. */
ok(/'ok', true, 'role', v_row\.role/.test(code) &&
   /'shop', to_jsonb\(v_shop\)/.test(code),
   'resolve keeps ok/role/shop keys (backward compatible)');
ok(/'permissions',\s*\n?\s*public\.sbp_effective_permissions_raw\(/.test(code),
   'resolve also returns effective permissions');
ok(/sbp_my_permissions\(p_shop_id uuid\)/.test(code) &&
   /'not_member'/.test(code), 'sbp_my_permissions with not_member code');
ok(/sbp_set_staff_permissions\(\s*\n?\s*p_shop_id uuid, p_staff_user_id uuid, p_permissions jsonb\)/.test(code),
   'set RPC signature');
ok(/^BEGIN;/m.test(sql) && /^COMMIT;/m.test(sql), 'one transaction');
ok(/NOTIFY pgrst, 'reload schema'/.test(code), 'postgrest reload');

/* Rollback contracts. */
ok(/policyname LIKE 'r135_%'/.test(rbCode), 'rollback drops r135 policies');
for (const fn of ['sbp_set_staff_permissions','sbp_my_permissions',
                  'sbp_has_permission','sbp_role_preset'])
  ok(new RegExp('DROP FUNCTION IF EXISTS public\\.' + fn).test(rbCode),
     'rollback drops ' + fn);
ok(/su\.is_active = true/.test(rbCode),
   'rollback restores 118 strict is_active helper');
ok(!/DROP COLUMN/.test(rbCode),
   'rollback keeps permissions column (custom data preserved)');
ok(/sbp_resolve_staff_login/.test(rbCode) &&
   !/'permissions',/.test(rbCode),
   'rollback restores 133 resolve without permissions key');

console.log('manual-permissions-db: ' + n + ' assertions passed');
