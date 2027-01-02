/* Manual staff access authorities UI (2027-01-02).
   Catalogue/preset/has/manager-limit logic via Node require of
   lib/permissions.js (export guard) + static wiring checks on
   both team.html copies. No server: RPC name/shape only. */
const fs = require('fs');
const path = require('path');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
function eqSet(a, b, msg) {
  ok(JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()),
    msg + ' got=' + JSON.stringify(a));
}

const root = path.join(__dirname, '..');
const P = require(path.join(root, 'lib', 'permissions.js'));

/* ── Catalogue: exact 31 keys, grouped, EN+Hindi labels ── */
const EXPECTED = ('billing.create,billing.edit,billing.void,billing.discount,billing.khata_settle,' +
  'stock.view,stock.edit,stock.purchase,stock.ai,customers.view,customers.edit,' +
  'reports.sales,reports.gst,reports.profit,pharmacy.registers,pharmacy.prescription,' +
  'pharmacy.publish_stock,website.manage,marketing.manage,team.invite,team.permissions,' +
  'settings.manage,plans.manage,hotel.frontdesk,hotel.housekeeping,restaurant.tables,' +
  'restaurant.menu,appointments.manage,recurring.manage,enquiries.manage,reminders.send').split(',');
eqSet(P.ALL, EXPECTED, 'catalogue keys exact');
ok(P.ALL.length === 31 && new Set(P.ALL).size === 31, '31 unique keys');
eqSet(P.OWNER_ONLY, ['plans.manage'], 'plans.manage is the only owner-only key');
for (const g of P.GROUPS) {
  ok(g.en && g.hi && /[\u0900-\u097F]/.test(g.hi), 'group bilingual: ' + g.id);
  for (const p of g.perms) {
    ok(p.en && p.hi && /[\u0900-\u097F]/.test(p.hi), 'perm bilingual: ' + p.key);
    ok(P.label(p.key, 'en') === p.en && P.label(p.key, 'hi') === p.hi, 'label(): ' + p.key);
  }
}
for (const id of ['billing','stock','customers','reports','pharmacy','website','team',
  'settings','plans','hotel','restaurant','appointments','recurring','enquiries'])
  ok(P.GROUPS.some(g => g.id === id), 'group present: ' + id);

/* ── Presets identical to server ── */
eqSet(P.presetFor('cashier'),
  ['billing.create','billing.discount','customers.view','customers.edit','stock.view',
   'pharmacy.prescription','reminders.send'], 'cashier preset');
eqSet(P.presetFor('manager'), EXPECTED.filter(k => k !== 'plans.manage'), 'manager = all except plans');
eqSet(P.presetFor('pharmacist'),
  ['billing.create','stock.view','stock.edit','stock.purchase','stock.ai',
   'pharmacy.registers','pharmacy.prescription','pharmacy.publish_stock',
   'customers.view','customers.edit','reports.sales','reminders.send'], 'pharmacist preset');
eqSet(P.presetFor('viewer'), ['stock.view','customers.view','reports.sales'], 'viewer preset');
eqSet(P.presetFor('receptionist'),
  ['billing.create','customers.view','customers.edit','hotel.frontdesk',
   'appointments.manage','enquiries.manage','reminders.send'], 'receptionist preset');
eqSet(P.presetFor('kitchen'), ['restaurant.tables'], 'kitchen preset');
eqSet(P.presetFor('housekeeper'), ['hotel.housekeeping'], 'housekeeper preset');
eqSet(P.presetFor('owner'), EXPECTED, 'owner preset = all');
eqSet(P.presetFor('Owner'), EXPECTED, 'role case-insensitive');
eqSet(P.presetFor('nope'), [], 'unknown role = no preset');

/* ── effective(): custom overrides preset, plans stripped ── */
eqSet(P.effective('cashier', null), P.presetFor('cashier'), 'null custom = preset');
eqSet(P.effective('cashier', undefined), P.presetFor('cashier'), 'undefined custom = preset');
eqSet(P.effective('cashier', {}), P.presetFor('cashier'), 'empty object (DB default) = preset');
eqSet(P.effective('cashier', ['billing.create','billing.void']),
  ['billing.create','billing.void'], 'array custom wins over preset');
eqSet(P.effective('cashier', []), [], 'empty array = explicitly no access');
eqSet(P.effective('cashier', { 'billing.create': true, 'billing.void': false }),
  ['billing.create'], 'object map custom');
eqSet(P.effective('cashier', '["stock.view"]'), ['stock.view'], 'JSON string custom');
eqSet(P.effective('manager', ['plans.manage','billing.create']),
  ['billing.create'], 'plans.manage stripped for staff');
eqSet(P.effective('cashier', ['bogus.key','stock.view']), ['stock.view'], 'unknown keys dropped');
eqSet(P.effective('owner', []), EXPECTED, 'owner always full');

/* ── has(): sbp_permissions + sbp_role ── */
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
function setUser(role, perms, isStaff) {
  for (const k of Object.keys(store)) delete store[k];
  if (role != null) store.sbp_role = role;
  if (perms != null) store.sbp_permissions = typeof perms === 'string' ? perms : JSON.stringify(perms);
  if (isStaff != null) store.sbp_is_staff = isStaff;
}
setUser('owner', []);
ok(P.has('plans.manage') && P.has('billing.void'), 'owner has everything incl. plans');
setUser(null, null, null);
ok(P.has('plans.manage'), 'no role + not staff = owner-class');
setUser('manager', null, '1');
ok(P.has('billing.void') && P.has('team.permissions'), 'manager preset fallback when no stored perms');
ok(!P.has('plans.manage'), 'manager never plans.manage');
setUser('manager', ['billing.create'], '1');
ok(P.has('billing.create') && !P.has('billing.void'), 'stored custom perms win over preset');
setUser('cashier', null, '1');
ok(P.has('billing.create') && !P.has('billing.void') && !P.has('reports.profit'), 'cashier preset has()');
setUser('cashier', [], '1');
ok(!P.has('billing.create'), 'explicit empty perms = nothing');
setUser('', null, '1');
ok(!P.has('billing.create') && !P.has('plans.manage'), 'staff with no role = nothing');
ok(!P.has('bogus.key'), 'unknown perm = false');

/* ── Manager limits ── */
ok(P.canGrant('owner', null, 'billing.void'), 'owner can grant void');
ok(!P.canGrant('owner', null, 'plans.manage'), 'even owner cannot grant plans to staff');
ok(P.canGrant('manager', null, 'billing.void'), 'manager preset can grant void');
ok(!P.canGrant('manager', null, 'plans.manage'), 'manager cannot grant plans');
const weakManager = P.presetFor('manager').filter(k => k !== 'reports.profit' && k !== 'billing.void');
ok(!P.canGrant('manager', weakManager, 'reports.profit'), 'manager cannot grant perm they lack (profit)');
ok(!P.canGrant('manager', weakManager, 'billing.void'), 'manager cannot grant perm they lack (void)');
ok(P.canGrant('manager', weakManager, 'billing.create'), 'manager can grant perm they hold');
ok(!P.canGrant('cashier', null, 'billing.void'), 'cashier cannot grant void');
ok(P.canEditAccess('owner', null), 'owner can edit access');
ok(P.canEditAccess('manager', null), 'manager preset can edit access');
ok(!P.canEditAccess('manager', ['billing.create']), 'manager without team.permissions cannot edit');
ok(!P.canEditAccess('cashier', null), 'cashier cannot edit access');
eqSet(P.sanitizeForActor(['billing.create','reports.profit','plans.manage','bogus'], 'manager', weakManager),
  ['billing.create'], 'sanitize strips ungrantable + owner-only + unknown');

/* ── renderPicker against a minimal fake DOM ── */
let cssInjected = null;
global.document = {
  getElementById: () => cssInjected,
  createElement: () => ({}),
  head: { appendChild: el => { cssInjected = el; } }
};
function fakeContainer() {
  return { innerHTML: '', _click: null,
    addEventListener(ev, fn) { if (ev === 'click') this._click = fn; },
    contains() { return true; } };
}
setUser('owner', null, null); store.sbp_lang = 'en';
let box = fakeContainer(), changed = null;
let picker = P.renderPicker(box, { role: 'cashier', custom: null, actorRole: 'owner',
  onChange: s => { changed = s; } });
eqSet(picker.getSelected(), P.presetFor('cashier'), 'picker pre-ticks cashier preset');
ok(box.innerHTML.includes('data-perm="billing.create"'), 'picker renders toggle cards');
ok(box.innerHTML.includes('Owner only'), 'plans shown locked with reason');
ok(/data-perm="plans\.manage"[^>]*disabled/.test(box.innerHTML), 'plans toggle disabled');
ok(box.innerHTML.includes('role="switch"'), 'switch semantics');
picker.setRole('viewer');
eqSet(picker.getSelected(), P.presetFor('viewer'), 'role change re-ticks preset');
ok(changed && changed.length === 3, 'onChange fired on role change');
/* click toggles */
box._click({ target: { closest: () => ({ disabled: false,
  getAttribute: () => 'billing.create' }) } });
ok(picker.getSelected().includes('billing.create'), 'click ticks a perm on');
/* manager actor: unheld perm disabled + not pre-ticked on invite */
box = fakeContainer();
picker = P.renderPicker(box, { role: 'manager', custom: null, actorRole: 'manager',
  actorPerms: weakManager });
ok(!picker.getSelected().includes('reports.profit'), 'invite: ungrantable preset tick stripped');
ok(/data-perm="reports\.profit"[^>]*disabled/.test(box.innerHTML), 'unheld perm disabled for manager');
ok(box.innerHTML.includes('You do not have this access'), 'disabled reason shown');
/* editing existing staff: existing unheld tick preserved but locked */
box = fakeContainer();
picker = P.renderPicker(box, { role: 'cashier', custom: ['billing.create','reports.profit'],
  actorRole: 'manager', actorPerms: weakManager, preserveLocked: true });
ok(picker.getSelected().includes('reports.profit'), 'edit: existing tick preserved');
ok(/data-perm="reports\.profit"[^>]*disabled/.test(box.innerHTML), 'edit: preserved tick locked');
/* Hindi labels via sbp_lang */
store.sbp_lang = 'hi';
box = fakeContainer();
P.renderPicker(box, { role: 'cashier', custom: null, actorRole: 'owner' });
ok(/[\u0900-\u097F]/.test(box.innerHTML) && box.innerHTML.includes('बिल बनाना'), 'Hindi picker labels');
store.sbp_lang = 'en';

/* ── Team pages wiring (both copies) ── */
for (const [rel, src] of [['team.html', 'lib/permissions.js?v=135'],
                          ['pages/team.html', '../lib/permissions.js?v=135']]) {
  const html = fs.readFileSync(path.join(root, rel), 'utf8');
  ok(html.includes(`src="${src}"`), rel + ' loads permissions lib');
  ok(html.includes('id="inv-perm-picker"'), rel + ' invite picker container');
  ok(html.includes('initInvitePermPicker()'), rel + ' invite picker init');
  ok(html.includes('_invPermPicker.setRole(sel.value)'), rel + ' role change re-ticks');
  ok(html.includes("sbp_set_staff_permissions"), rel + ' RPC name present');
  ok(html.includes("select('id,permissions')"), rel + ' verify re-reads shop_users.permissions');
  ok(html.includes('sbp_pending_permissions'), rel + ' local pending fallback');
  ok(html.includes('id="perm-edit-modal"') && html.includes('openEditAccess('), rel + ' edit-access modal+button');
  ok(html.includes('saveEditAccess()') && html.includes('Access saved and verified'), rel + ' verified-save toast');
  ok(html.includes('_permChips(u)'), rel + ' access summary chips per row');
  ok(html.includes('Full access · locked'), rel + ' owner row locked');
  ok(html.includes('_canEditAccessRow(u)'), rel + ' manager limits in UI');
  ok(html.includes('const _invPerms=_invitePermSelected()'), rel + ' invite captures ticks');
  ok(html.includes('_permNote'), rel + ' honest access note in invite toast');
  /* existing behaviour kept */
  ok(html.includes('SBPStaffInvite.inviteStaff'), rel + ' invite flow kept');
  ok(html.includes('id="team-loading"') && html.includes('__sbpTeamReady'), rel + ' blank-fix kept');
  ok(html.includes('passwordSet'), rel + ' password honesty kept');
  /* no duplicate sidebar nav added by this change */
  ok((html.match(/class="bnav"/g) || []).length === 1, rel + ' single bottom nav');
  /* inline scripts parse */
  const scripts = [...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  scripts.forEach((s, i) => {
    let err = null;
    try { new Function(s); } catch (e) { err = e; }
    ok(!err, rel + ' inline script ' + i + ' parses' + (err ? ': ' + err.message : ''));
  });
}

console.log('manual-permissions-ui: ' + n + ' checks passed');
