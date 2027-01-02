/* Staff login must never auto-create a shop (2027-01-02 P0).
   Static order checks + logic tests for the extracted staff-first
   resolver + inline-script parse regression for every touched page. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const index = read('index.html');
const dashboard = read('dashboard.html');
const settings = read('settings.html');

// ── Static: staff resolution runs before owner/ensure paths ──
const iStaff = index.indexOf('if(sbpIsInviteStaff(data.user)){');
const iOwner = index.indexOf("from('shops').select('*').eq('owner_id',data.user.id)");
const iEnsure = index.indexOf("await _sb.rpc('sbp_ensure_shop'");
ok(iStaff !== -1 && iOwner !== -1 && iStaff < iOwner, 'invite-staff resolution before owner shop lookup');
ok(iStaff < iEnsure, 'invite-staff resolution before sbp_ensure_shop');
ok(index.includes("localStorage.setItem('sbp_is_staff', '1')"), "staff flag canonical '1' (sidebar-engine signal)");
ok(!index.includes("sbp_is_staff','true'"), "no stale 'true' staff flag writes");
ok(index.includes('Staff account is not linked to a shop. Please contact the shop owner.'),
   'unlinked staff gets clear error');
ok(/sbpResolveStaffLogin\(data\.user, emailFmt\)[\s\S]{0,400}signOut/.test(index),
   'unlinked invite staff is signed out, never enters shopless');
ok(index.includes('const _ownerIntent = !resumed && !!((pending && pending.name) || meta.shop);'),
   'ensure-shop resume only on owner-signup intent');
ok(index.includes('if(sbpIsInviteStaff(user)) return null;'), 'sbpEnsureShop refuses invite staff');
ok(!index.includes('meta.shop || meta.name'), 'meta.name alone is not shop-creation intent');
ok(index.includes('sbpResolveStaffLogin(session.user, session.user.email)'),
   'session resume re-resolves staff to inviting shop');

// ── Static: dashboard/settings never owner-sync a staff session ──
ok(dashboard.includes('ensureContext'), 'dashboard resolves one shop context (staff via RPC, never owner-sync overwrite)');
ok(require('fs').readFileSync(require('path').join(__dirname,'..','lib/sbp-data-load.js'),'utf8').includes("storage.setItem('sbp_is_staff', isStaff ? '1' : '0')"), 'context resolver heals staff flag');
ok(settings.includes('!_staffAcctS'), 'settings recovery/ensure skipped for staff');
ok(!settings.includes('meta.shop || meta.name'), 'settings intent excludes staff meta.name');

// ── Static: URL role guards ──
for (const rel of ['website-builder.html', 'marketing.html', 'pages/marketing.html']) {
  const h = read(rel);
  ok(h.includes('sbp-staff-url-guard') && h.includes("'cashier'") && h.includes("'pharmacist'"),
     rel + ' blocks cashier/pharmacist by URL');
}
for (const rel of ['reports.html', 'pages/reports.html']) {
  const h = read(rel);
  ok(h.includes('sbp-staff-url-guard') && h.includes("'cashier'") && !h.includes("'pharmacist'"),
     rel + ' blocks cashier, pharmacist keeps reports');
}

// ── Static: migration 126 defensive wrapper ──
const mig = read('db/migrations/126_ensure_shop_staff_guard.sql');
ok(mig.includes('sbp_ensure_shop_impl_126'), 'migration wraps live function, no reimplementation');
ok(mig.includes("'staff_account'"), 'migration returns staff_account code');
ok(mig.includes("raw_user_meta_data->>'is_staff'"), 'migration checks invite metadata');
ok(mig.includes('NOT FOUND - nothing wrapped'), 'migration honest when signature missing');
ok(mig.includes('REVOKE ALL ON FUNCTION public.sbp_ensure_shop_impl_126'),
   'impl not directly callable (no guard bypass)');
const rb = read('db/migrations/126_ensure_shop_staff_guard_rollback.sql');
ok(rb.includes('RENAME TO sbp_ensure_shop'), 'rollback restores original name');

// ── Inline-script parse regression (blank-page lesson) ──
for (const rel of ['index.html', 'dashboard.html', 'settings.html',
                   'website-builder.html', 'marketing.html', 'pages/marketing.html',
                   'reports.html', 'pages/reports.html']) {
  const html = read(rel);
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  ok(blocks.length >= 1, rel + ' inline blocks found');
  blocks.forEach((b, i) => {
    let err = null;
    try { new vm.Script(b); } catch (e) { err = e; }
    ok(!err, rel + ' inline block ' + i + ' parses' + (err ? ' (' + err.message + ')' : ''));
  });
}

// ── Logic: extracted resolver against a fake Supabase ──
function extractHelpers(html) {
  const start = html.indexOf('function sbpIsInviteStaff(user){');
  const end = html.indexOf('async function sbpEnsureShop(user){');
  ok(start !== -1 && end > start, 'helper extraction markers');
  return html.slice(start, end);
}
function fakeSb({ staffRows = [], emailRows = [], shops = [] }) {
  const calls = [];
  return {
    calls,
    rpc: async name => { calls.push('rpc:' + name); return name==='sbp_resolve_staff_login' ? { data:{ok:false,code:'not_linked'}, error:null } : { data: { ok: true }, error: null }; },
    from: table => {
      const q = { table, filters: {} };
      q.select = () => q;
      q.eq = (k, v) => { q.filters[k] = v; return q; };
      q.ilike = (k, v) => { q.filters[k] = v; return q; };
      q.limit = async () => {
        calls.push(table + ':' + JSON.stringify(q.filters));
        if (table === 'shop_users' && q.filters.user_id) return { data: staffRows, error: null };
        if (table === 'shop_users' && q.filters.email) return { data: emailRows, error: null };
        if (table === 'shops') return { data: shops.filter(s => s.id === q.filters.id), error: null };
        return { data: [], error: null };
      };
      return q;
    }
  };
}
async function runResolver(sb, user, email) {
  const store = { sbp_shop_id: 'dummy-auto-shop', sbp_shop: '{"id":"dummy-auto-shop"}' };
  const sandbox = {
    _sb: sb, console, window: {},
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(read('lib/staff-login-resolve.js'), sandbox);
  vm.runInContext(extractHelpers(index), sandbox);
  const result = await sandbox.sbpResolveStaffLogin(user, email);
  return { result, store, sandbox };
}

(async () => {
  const invitingShop = { id: 'shop-inviting', name: 'Inviting Medical Store', shop_type: 'pharmacy' };
  const staffUser = { id: 'u-staff', email: 'staff@test.invalid',
    user_metadata: { name: 'Staff Test', is_staff: true, shop_id: 'shop-inviting', role: 'cashier' } };

  // Polluted account: dummy own shop cached, must land in inviting shop.
  let sb = fakeSb({ staffRows: [{ shop_id: 'shop-inviting', role: 'cashier' }], shops: [invitingShop] });
  let r = await runResolver(sb, staffUser, staffUser.email);
  ok(r.result && r.result.shop.id === 'shop-inviting', 'staff resolves to inviting shop over dummy cache');
  ok(r.store.sbp_shop_id === 'shop-inviting' && r.store.sbp_role === 'cashier'
     && r.store.sbp_is_staff === '1', 'staff session keys written');
  ok(sb.calls[0] === 'rpc:sbp_resolve_staff_login', 'resolve RPC runs first');

  // No link row yet: metadata shop_id fallback still resolves.
  sb = fakeSb({ staffRows: [], emailRows: [], shops: [invitingShop] });
  r = await runResolver(sb, staffUser, staffUser.email);
  ok(r.result && r.result.shop.id === 'shop-inviting', 'metadata shop_id fallback resolves');

  // Unlinked staff: null (caller signs out, never creates a shop).
  const orphan = { id: 'u-orphan', email: 'orphan@test.invalid',
    user_metadata: { name: 'Orphan', is_staff: 'true', role: 'cashier' } };
  sb = fakeSb({ staffRows: [], emailRows: [], shops: [] });
  r = await runResolver(sb, orphan, orphan.email);
  ok(r.result === null, 'unlinked staff resolves null');

  // is_staff detection truth table.
  const sb2 = fakeSb({});
  const { sandbox } = await runResolver(sb2, staffUser, staffUser.email);
  ok(sandbox.sbpIsInviteStaff({ user_metadata: { is_staff: true } }) === true, 'is_staff boolean true');
  ok(sandbox.sbpIsInviteStaff({ user_metadata: { is_staff: 'true' } }) === true, "is_staff string 'true'");
  ok(sandbox.sbpIsInviteStaff({ user_metadata: { name: 'Owner', shop: 'My Shop' } }) === false,
     'owner signup metadata is not staff');
  ok(sandbox.sbpIsInviteStaff(null) === false, 'null user is not staff');

  console.log(`staff-login-fix: ${n} assertions passed`);
})().catch(e => { console.error('FAIL:', e && e.message); process.exit(1); });
