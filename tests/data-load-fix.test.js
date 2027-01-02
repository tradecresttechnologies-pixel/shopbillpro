/* Data-load fix tests: fake Supabase, no network.
   Owner load (saved shop wins, else oldest — never unordered empty
   shop), cashier load via staff RPC, query-error support code,
   empty-shop state, timeout, strict bills fetch. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const DL = require('../lib/sbp-data-load.js');
const Cache = require('../lib/sbp-cache.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }

function fakeStorage(init) {
  const m = Object.assign({}, init || {});
  return { getItem: k => (k in m ? m[k] : null),
           setItem: (k, v) => { m[k] = String(v); },
           removeItem: k => { delete m[k]; }, _m: m };
}
function fakeSb({ user, owned, ownedError, rpc }) {
  return {
    auth: { getSession: async () => ({ data: { session: user ? { user } : null } }) },
    from(table) {
      const chain = {
        select() { return chain; }, eq() { return chain; },
        order() { return chain; }, limit() { return chain; },
        range() { return Promise.resolve(chain._res); },
        then(res, rej) { return Promise.resolve(chain._res).then(res, rej); }
      };
      chain._res = table === 'shops'
        ? { data: owned || [], error: ownedError || null }
        : { data: [], error: null };
      return chain;
    },
    rpc: async () => rpc || { data: { ok: false, code: 'not_linked' }, error: null }
  };
}
const owner = { id: 'u-owner', email: 'owner@example.com', user_metadata: {} };
const sharma = { id: 'shop-sharma', name: 'Sharma Medical Store', created_at: '2026-01-01T00:00:00Z' };
const emptyNew = { id: 'shop-empty', name: 'Empty Test Shop', created_at: '2027-01-02T00:00:00Z' };
const curry = { id: 'shop-curry', name: 'Curry', created_at: '2026-06-01T00:00:00Z' };

(async () => {
  /* pickShop: saved wins; else oldest regardless of input order */
  ok(DL.pickShop([emptyNew, curry, sharma], null).id === 'shop-sharma', 'oldest shop picked');
  ok(DL.pickShop([emptyNew, sharma], 'shop-empty').id === 'shop-empty', 'saved shop wins');
  ok(DL.pickShop([emptyNew, sharma], 'gone').id === 'shop-sharma', 'stale saved id falls back to oldest');
  ok(DL.pickShop([], null) === null, 'empty list -> null');

  /* owner load: unordered server rows still land on Sharma */
  let st = fakeStorage({});
  let ctx = await DL.ensureContext(
    fakeSb({ user: owner, owned: [emptyNew, curry, sharma] }), st);
  ok(ctx.shopId === 'shop-sharma' && ctx.isStaff === false, 'owner lands oldest shop');
  ok(st.getItem('sbp_shop_id') === 'shop-sharma', 'context written');
  ok(JSON.parse(st.getItem('sbp_outlets')).length === 3, 'outlets written');

  /* owner load: saved shop preserved across logins */
  st = fakeStorage({ sbp_shop_id: 'shop-curry' });
  ctx = await DL.ensureContext(
    fakeSb({ user: owner, owned: [emptyNew, curry, sharma] }), st);
  ok(ctx.shopId === 'shop-curry', 'saved outlet preserved');

  /* cashier load: staff RPC authoritative, inviting shop */
  const cashier = { id: 'u-cash', email: 'cashier@example.com',
                    user_metadata: { is_staff: 'true', role: 'cashier' } };
  st = fakeStorage({ sbp_is_staff: '1', sbp_shop_id: 'shop-empty' });
  ctx = await DL.ensureContext(fakeSb({ user: cashier, owned: [emptyNew],
    rpc: { data: { ok: true, role: 'cashier', shop: sharma }, error: null } }), st);
  ok(ctx.shopId === 'shop-sharma' && ctx.isStaff === true && ctx.role === 'cashier',
     'cashier lands inviting shop, not own dummy');
  ok(st.getItem('sbp_is_staff') === '1', 'staff flag canonical');

  /* another sector login: restaurant owner + receptionist staff */
  const rest = { id: 'shop-rest', name: 'Curry Restaurant', shop_type: 'restaurant', created_at: '2026-03-01T00:00:00Z' };
  st = fakeStorage({});
  ctx = await DL.ensureContext(fakeSb({ user: owner, owned: [emptyNew, rest] }), st);
  ok(ctx.shopId === 'shop-rest', 'restaurant owner lands own oldest shop');
  const recep = { id: 'u-rec', email: 'rec@example.com',
                  user_metadata: { is_staff: 'true', role: 'receptionist' } };
  ctx = await DL.ensureContext(fakeSb({ user: recep, owned: [],
    rpc: { data: { ok: true, role: 'receptionist', shop: rest }, error: null } }),
    fakeStorage({ sbp_is_staff: '1' }));
  ok(ctx.shopId === 'shop-rest' && ctx.role === 'receptionist',
     'receptionist lands restaurant shop');

  /* empty-shop state: typed error with support code, not silent */
  let threw = null;
  try {
    await DL.ensureContext(fakeSb({ user: owner, owned: [] }), fakeStorage({}));
  } catch (e) { threw = e; }
  ok(threw && threw.supportCode === 'SBP-DL-shop-context-no_shop',
     'empty shop support code: ' + (threw && threw.supportCode));

  /* query error: shops RLS failure surfaces code, never empty data */
  threw = null;
  try {
    await DL.ensureContext(fakeSb({ user: owner,
      ownedError: { code: '42501', message: 'permission denied' } }), fakeStorage({}));
  } catch (e) { threw = e; }
  ok(threw && threw.supportCode === 'SBP-DL-shops-42501', 'RLS support code');
  ok(/permission/i.test(threw.message), 'plain reason category');

  /* shops query fails (RLS recursion 42P17) + saved shop exists:
     keep Sharma context, warning carries support code — never
     collapse to empty "My Business" */
  st = fakeStorage({ sbp_shop_id: 'shop-sharma',
                     sbp_shop: JSON.stringify(sharma) });
  ctx = await DL.ensureContext(fakeSb({ user: owner,
    ownedError: { code: '42P17', message: 'infinite recursion detected in policy for relation "shops"' } }), st);
  ok(ctx.shopId === 'shop-sharma' && ctx.source === 'saved-fallback',
     'saved shop survives shops query failure');
  ok(ctx.warning && ctx.warning.supportCode === 'SBP-DL-shops-42P17',
     'recursion support code');

  /* migration 134: recursion-free policies via SECURITY DEFINER */
  const mig = fs.readFileSync(path.join(__dirname, '..',
    'db/migrations/134_rls_recursion_fix.sql'), 'utf8');
  ok(mig.includes('SECURITY DEFINER') && mig.includes('sbp_is_shop_member'),
     '134 definer helper');
  ok(!/CREATE POLICY r133_shops_staff_select[\s\S]*?EXISTS \(SELECT 1 FROM public\.shop_users/.test(mig),
     '134 shops policy has no shop_users subquery');

  /* no session */
  threw = null;
  try { await DL.ensureContext(fakeSb({ user: null }), fakeStorage({})); }
  catch (e) { threw = e; }
  ok(threw && threw.code === 'no_session', 'no session typed');

  /* timeout: hanging query rejects with timeout code */
  threw = null;
  try { await DL.withTimeout(new Promise(() => {}), 20, 'bills'); }
  catch (e) { threw = e; }
  ok(threw && threw.supportCode === 'SBP-DL-bills-timeout', 'timeout support code');

  /* strict bills: error throws; success returns rows */
  global.SbpDataLoad = DL;
  const badSb = { from: () => ({ select() { return this; }, eq() { return this; },
    order() { return this; },
    range: async () => ({ data: null, error: { code: '42P01', message: 'relation missing' } }) }) };
  threw = null;
  try { await Cache.fetchAllBillsStrict(badSb, 'shop-sharma'); } catch (e) { threw = e; }
  ok(threw && threw.supportCode === 'SBP-DL-bills-42P01', 'strict bills error code');
  const goodSb = { from: () => ({ select() { return this; }, eq() { return this; },
    order() { return this; },
    range: async () => ({ data: [{ id: 'b1', shop_id: 'shop-sharma' }], error: null }) }) };
  const rows = await Cache.fetchAllBillsStrict(goodSb, 'shop-sharma');
  ok(rows.length === 1, 'strict bills rows');

  /* support code carries no PII/secrets shape */
  ok(!/@|eyJ/.test(DL.supportCode('bills', { code: '42501', message: 'x@y.z' })),
     'support code clean');

  /* wiring: every audited page loads the lib + surfaces errors */
  const root = path.join(__dirname, '..');
  const pages = ['dashboard.html', 'index.html', 'team.html', 'stock.html',
                 'reports.html', 'billing.html', 'reminders.html', 'pharmacy.html',
                 'bills.html', 'customers.html', 'settings.html'];
  pages.forEach(p => {
    const html = fs.readFileSync(path.join(root, p), 'utf8');
    ok(html.includes('lib/sbp-data-load.js?v=135'), p + ' loads data-load lib');
    ok(/supportCode|SBP-DL-/.test(html), p + ' surfaces support code');
  });
  const dash = fs.readFileSync(path.join(root, 'dashboard.html'), 'utf8');
  ok(dash.includes('ensureContext'), 'dashboard resolves context');
  ok(dash.includes('fetchAllBillsStrict'), 'dashboard strict bills');
  ok(!dash.includes("shops.find(s => s.id === savedId) || shops[0]"),
     'unordered shops[0] pick gone');
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  ok(idx.includes('pickShop'), 'login deterministic pick');

  console.log('data-load-fix: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
