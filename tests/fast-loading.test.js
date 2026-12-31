'use strict';
/* Fast + professional loading (Vinay live 2026-12-31): old data stays
   till fresh arrives, skeleton first load, updating pill, error keeps
   old data. Root causes locked here:
   1. Billing POS ran loadAll (13 queries, 4 sequential waits) for
      medicine cards; medicines were never cached -> blank/Loading.
   2. pharmacy.html blanked main with plain "Loading pharmacy data…".
   3. loadAll awaited shop, then 10, then rx, then inspections. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('../lib/sbp-swr.js');
const D = require('../lib/pharmacy-data.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const mem = () => { const m = {}; return {
  getItem: k => (k in m ? m[k] : null),
  setItem: (k, v) => { m[k] = String(v); },
  removeItem: k => { delete m[k]; }, _m: m }; };

(async () => {
  /* --- cache envelope + per-shop isolation --- */
  const st = mem();
  S.write(st, 'sbp_pharm_pos', 'shopA', { medicines: [{ id: 1 }] });
  ok(S.read(st, 'sbp_pharm_pos', 'shopA').data.medicines.length === 1, 'cache read');
  ok(S.read(st, 'sbp_pharm_pos', 'shopB') === null, 'no cross-shop leak');
  ok(S.keyFor('sbp_pharm_pos', 'shopA') === 'sbp_pharm_pos_shopA', 'key per shop');
  ok(S.isFresh(S.read(st, 'sbp_pharm_pos', 'shopA'), 60000), 'fresh within TTL');
  S.invalidate(st, 'sbp_pharm_pos', 'shopA');
  ok(S.read(st, 'sbp_pharm_pos', 'shopA') === null, 'invalidate');

  /* --- SWR: cached renders synchronously, fresh replaces --- */
  const st2 = mem();
  S.write(st2, 'x', 's1', ['old']);
  const seen = [];
  const p = S.swr({ storage: st2, base: 'x', shopId: 's1', ttlMs: 0,
    fetcher: async () => ['fresh'],
    onData: (d, i) => seen.push([d[0], i.stale]) });
  ok(seen.length === 1 && seen[0][0] === 'old' && seen[0][1] === true,
     'old data on screen before fetch resolves');
  const out = await p;
  ok(out[0] === 'fresh' && seen[1][0] === 'fresh' && seen[1][1] === false,
     'fresh replaces in place');
  ok(S.read(st2, 'x', 's1').data[0] === 'fresh', 'fresh written to cache');

  /* --- SWR error keeps old data, never throws with cache --- */
  const seen2 = []; let errInfo = null;
  const out2 = await S.swr({ storage: st2, base: 'x', shopId: 's1', ttlMs: 0,
    fetcher: async () => { throw new Error('network'); },
    onData: d => seen2.push(d[0]),
    onError: (e, i) => { errInfo = i; } });
  ok(out2[0] === 'fresh' && seen2.length === 1, 'error keeps old data');
  ok(errInfo && errInfo.hasCache === true, 'error knows cache exists');

  /* --- first load: skeleton, hard error without cache --- */
  const st3 = mem(); let skel = 0;
  await assert.rejects(S.swr({ storage: st3, base: 'y', shopId: 's1',
    fetcher: async () => { throw new Error('down'); },
    onSkeleton: () => { skel++; } }));
  ok(skel === 1, 'skeleton on first-ever load'); n++;

  /* --- TTL: fresh cache skips network --- */
  let fetches = 0;
  await S.swr({ storage: st2, base: 'x', shopId: 's1', ttlMs: 60000,
    fetcher: async () => { fetches++; return ['newer']; }, onData: () => {} });
  ok(fetches === 0, 'within TTL no refetch');

  /* --- dedupe: parallel same-key = one fetch --- */
  let calls = 0;
  const slow = () => new Promise(r => setTimeout(() => { calls++; r(42); }, 20));
  const [a, b] = await Promise.all([S.dedupe('k1', slow), S.dedupe('k1', slow)]);
  ok(a === 42 && b === 42 && calls === 1, 'in-flight dedupe');

  /* --- skeleton + pill markup --- */
  ok((S.skeletonCards(8).match(/sbp-skel-card/g) || []).length === 8, 'skeleton cards');
  ok((S.skeletonRows(3).match(/sbp-skel-row/g) || []).length === 3, 'skeleton rows');

  /* --- loadPosData: exactly 3 parallel column-limited queries --- */
  const queries = [];
  const mockSb = { from(table) {
    const q = { table, cols: null,
      select(c) { q.cols = c; return q; }, eq() { return q; },
      order() { return q; }, limit() { return q; },
      maybeSingle: async () => { queries.push(q); return { data: null, error: null }; },
      then(res, rej) { queries.push(q); return Promise.resolve({ data: [], error: null }).then(res, rej); } };
    return q; } };
  const pos = await D.create(mockSb).loadPosData('s1');
  ok(queries.length === 3, 'POS load = 3 queries, got ' + queries.length);
  ok(queries.map(q => q.table).join(',') ===
     'pharmacy_medicines,pharmacy_batches,pharmacy_pharmacists', 'POS tables');
  ok(queries.every(q => q.cols && q.cols !== '*'), 'POS columns limited, no select *');
  ok(Array.isArray(pos.medicines) && Array.isArray(pos.batches), 'POS shape');

  /* --- loadAll: all queries issued in one parallel round --- */
  queries.length = 0;
  await D.create(mockSb).loadAll('s1', {});
  /* 14th query = website slug for clean public URL, same parallel round */
  ok(queries.length === 14, 'loadAll 14 queries parallel, got ' + queries.length);

  /* --- wiring in pages --- */
  const billing = read('billing.html'), pharm = read('pharmacy.html'),
        dash = read('dashboard.html'), stock = read('stock.html'),
        bills = read('bills.html'), cust = read('customers.html'),
        settings = read('settings.html'), sidebar = read('lib/sidebar-engine.js'),
        pdata = read('lib/pharmacy-data.js');
  ok(billing.includes('lib/sbp-swr.js'), 'billing loads swr');
  ok(billing.includes("base:'sbp_pharm_pos'") && billing.includes('loadPosData'),
     'POS SWR cache + loadPosData');
  ok(!billing.includes('.loadAll(_shopId'), 'POS no longer loadAll');
  ok(billing.includes('skeletonCards(8)'), 'POS skeleton cards');
  ok(!billing.includes('Loading medicines…</div>'), 'no plain Loading medicines');
  ok(billing.includes('_pharmPersistPosCache()'), 'bill updates POS cache stock');
  ok(pharm.includes("SbpSwr.read(localStorage,'sbp_pharmacy_state'"), 'pharmacy cached render');
  ok(!pharm.includes('Loading pharmacy data…'), 'pharmacy no blank loading text');
  ok(pharm.includes('skeletonCards(6)'), 'pharmacy skeleton');
  ok(pharm.includes('showRetry'), 'pharmacy error keeps old + retry');
  ok(dash.includes('skeletonRows(4)') && dash.includes('showUpdating'), 'dashboard skeleton+pill');
  ok(dash.includes('requestIdleCallback') && dash.includes('loadPosData'),
     'dashboard idle POS prefetch');
  ok(stock.includes("SbpSwr.read(localStorage,'sbp_pharm_pos'"), 'stock cached medicines');
  ok(stock.includes('const _pharmP=loadPharmacyStock()'), 'stock parallel load');
  ok(bills.includes('skeletonRows(6)') && bills.includes('showUpdating'), 'bills skeleton+pill');
  ok(cust.includes('showUpdating') && cust.includes('lib/sbp-swr.js'), 'customers pill');
  ok(settings.includes('Promise.all([') && settings.includes('refreshShopProfile'),
     'settings parallel profile');
  ok(sidebar.includes('prefetchPosMedicines') && sidebar.includes('mouseover'),
     'sidebar hover prefetch');
  ok(pdata.includes('async function loadPosData'), 'loadPosData exists');

  console.log('fast-loading: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
