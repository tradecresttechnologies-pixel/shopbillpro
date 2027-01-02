/* Batch 5 logic tests: failsafe, shop switcher role-on-switch,
   reminder due calc, enquiry validation, menu import dedupe/margin,
   expiry buckets, English-only lang, migration 132, dead push stub. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = r => fs.readFileSync(path.join(root, r), 'utf8');
let n = 0;
function ok(c, m) { n++; if (!c) { console.error('FAIL:', m); process.exit(1); } }
function eq(a, b, m) { ok(JSON.stringify(a) === JSON.stringify(b), m + ' got ' + JSON.stringify(a)); }

/* ── page-failsafe ── */
const F = require(path.join(root, 'lib/page-failsafe.js'));
ok(F.isBlankText('  ') && !F.isBlankText('x'), 'blank text');
eq(F.blankVerdict(null, 9000, 8000), 'blank', 'watchdog blank after timeout');
eq(F.blankVerdict(null, 100, 8000), 'waiting', 'watchdog waiting');
eq(F.blankVerdict({ textContent: 'data', children: [] }, 9000, 8000), 'ok', 'watchdog ok with content');
ok(F.skeletonHtml(3).includes('data-sbp-skeleton'), 'skeleton markup');
ok(F.errorHtml('<x>').includes('&lt;x&gt;') && F.errorHtml('e').includes('Retry'), 'error escaped + retry');
(async () => {
  const el = { innerHTML: '<p>old data</p>', textContent: 'old data', children: [{}],
    querySelector: () => null };
  const out = await F.load(el, () => Promise.reject(new Error('offline')), () => 'new');
  ok(out === null && el.innerHTML.includes('old data') && el.innerHTML.includes('Something did not load'),
     'load error keeps old data + banner');

  /* ── shop switcher: role follows target shop, caches never mix ── */
  const S = require(path.join(root, 'lib/shop-switcher.js'));
  const owned = [{ id: 'A', name: 'Alpha' }];
  const staff = [{ shop_id: 'B', role: 'cashier', is_active: true },
                 { shop_id: 'A', role: 'viewer', is_active: true },
                 { shop_id: 'C', role: 'manager', is_active: false }];
  const entries = S.mergeShops(owned, staff, { B: { id: 'B', name: 'Beta' } });
  eq(entries.length, 2, 'owned+staff merged, inactive dropped');
  const a = entries.find(e => e.shop.id === 'A'), b = entries.find(e => e.shop.id === 'B');
  ok(a.role === 'Admin' && a.isStaff === false, 'owned wins over staff row');
  ok(b.role === 'cashier' && b.isStaff === true, 'staff role per shop');
  const store = { m: { sbp_bills: '[{"shop":"A"}]', sbp_bills_B: '[{"shop":"B"}]',
                       sbp_customers: '[{"shop":"A"}]', sbp_pharmacy_demo_v1: 'x' },
    getItem(k) { return k in this.m ? this.m[k] : null; },
    setItem(k, v) { this.m[k] = String(v); }, removeItem(k) { delete this.m[k]; } };
  const r1 = S.applySwitch(store, b);
  eq([store.m.sbp_shop_id, store.m.sbp_role, store.m.sbp_is_staff], ['B', 'cashier', '1'],
     'switch to staff shop sets role/is_staff');
  eq(store.m.sbp_bills, '[{"shop":"B"}]', 'legacy bills swapped to target scoped cache');
  eq(store.m.sbp_customers, '[]', 'no scoped customers -> empty, never previous shop');
  ok(!('sbp_pharmacy_demo_v1' in store.m), 'global pharmacy demo purged');
  const r2 = S.applySwitch(store, a);
  eq([store.m.sbp_role, store.m.sbp_is_staff], ['Admin', '0'], 'switch back to owned = Admin, not staff');
  ok(r1.role === 'cashier' && r2.role === 'Admin', 'applySwitch reports role');

  /* ── reminders due calc (extract pure logic from page) ── */
  const remHtml = read('reminders.html');
  const remSrc = remHtml.match(/<script>\n\/\* Reminders[\s\S]*?<\/script>/)[0]
    .replace(/^<script>|<\/script>$/g, '');
  const remCtx = { window: {}, console };
  vm.runInNewContext(remSrc.match(/\(function \(global\)[\s\S]*?\}\)\(typeof window[^;]+;/)[0], remCtx);
  const R = remCtx.window.SbpReminders;
  const today = new Date('2027-01-02T10:00:00');
  ok(R.refillDue({ repeat_allowed: true, repeat_number: 1, repeat_limit: 3,
       valid_until: '2027-01-05', status: 'dispensed' }, today), 'refill due near valid_until');
  ok(!R.refillDue({ repeat_allowed: false, valid_until: '2027-01-05' }, today), 'no repeat = no refill');
  ok(!R.refillDue({ repeat_allowed: true, repeat_number: 4, repeat_limit: 3,
       valid_until: '2027-01-05' }, today), 'repeats exhausted');
  ok(R.khataDue({ balance: 500 }) && !R.khataDue({ balance: 0 }), 'khata due');
  eq(R.apptWhen({ status: 'confirmed', starts_at: '2027-01-02T12:00:00' }, today), 'today', 'appt today');
  eq(R.apptWhen({ status: 'pending', starts_at: '2027-01-03T12:00:00' }, today), 'tomorrow', 'appt tomorrow');
  eq(R.apptWhen({ status: 'cancelled', starts_at: '2027-01-02T12:00:00' }, today), null, 'cancelled appt hidden');
  ok(R.feeDue({ status: 'active', nextDate: '2027-01-01' }, '2027-01-02'), 'fee due');
  ok(!R.feeDue({ status: 'paused', nextDate: '2027-01-01' }, '2027-01-02'), 'paused fee not due');
  ok(R.waLink('9876543210', 'hi there') === 'https://wa.me/919876543210?text=hi%20there', 'wa.me link');
  ok(remHtml.includes('not automatic') && remHtml.includes('Tap WhatsApp'), 'honest tap-to-send copy');
  ok(remHtml.includes("b5RoleAllowed(['cashier', 'pharmacist', 'receptionist'])"), 'reminders role guard');

  /* ── enquiry validation ── */
  const enqHtml = read('enquiries.html');
  const enqSrc = enqHtml.match(/<script>\n\/\* Website enquiry[\s\S]*?<\/script>/)[0]
    .replace(/^<script>|<\/script>$/g, '');
  const enqCtx = { window: {}, console };
  vm.runInNewContext(enqSrc.match(/\(function \(global\)[\s\S]*?\}\)\(typeof window[^;]+;/)[0], enqCtx);
  const E = enqCtx.window.SbpEnquiries;
  ok(E.validateEnquiry({ name: 'Asha', phone: '9876543210', message: 'price?' }).ok, 'valid enquiry');
  ok(!E.validateEnquiry({ name: '', phone: '9876543210' }).ok, 'name required');
  ok(!E.validateEnquiry({ name: 'Asha', phone: '123' }).ok, 'phone validated');
  ok(enqHtml.includes('not connected yet') && enqHtml.includes('Mark done'), 'enquiries honest + mark done');

  /* ── menu import dedupe + margin ── */
  const menu = read('menu.html');
  const helpers = menu.match(/function dishMargin[\s\S]*?window\.SbpMenuImport=[^;]+;/)[0];
  const menuCtx = { window: {}, fINR: v => 'Rs ' + v, console };
  vm.runInNewContext(helpers, menuCtx);
  const M = menuCtx.window.SbpMenuImport;
  const rows = M.parseMenuImport('Butter Chicken, 320, Mains, 140\nbutter chicken, 999, Mains\nGarlic Naan, 60, Breads\nName, Price');
  eq(rows.length, 2, 'import dedupes case-insensitively + skips header');
  eq(rows[0].cost_price, 140, 'import cost parsed');
  eq(rows[1].cost_price, null, 'missing cost = null, not zero');
  eq(M.dishMargin({ price: 320, cost_price: 140 }), { amount: 180, pct: 56 }, 'dish margin');
  eq(M.dishMargin({ price: 320, cost_price: null }), null, 'no cost = margin unknown');
  ok(M.marginText({ price: 320, cost_price: null }).includes('profit unknown'), 'honest margin copy');
  ok(menu.includes('not connected yet'), 'no fake AI claim');
  ok(menu.includes('Already on menu — will skip') && menu.includes('undoImport'), 'review dedupe + undo');

  /* ── expiry buckets ── */
  const pharm = read('pharmacy.html');
  const bkSrc = pharm.match(/function expiryBuckets[\s\S]*?\n}\nwindow\.SbpExpiryBuckets/)[0]
    .replace(/\nwindow\.SbpExpiryBuckets$/, '');
  const bkCtx = { num: v => Number(v) || 0, console };
  vm.runInNewContext(bkSrc + ';this.out=expiryBuckets;', bkCtx);
  const bk = bkCtx.out([
    { m: { ptr: 10 }, b: { qty: 2, cost: 100 }, days: -5 },
    { m: { ptr: 10 }, b: { qty: 1, cost: 50 }, days: 10 },
    { m: { ptr: 10 }, b: { qty: 3, cost: 0 }, days: 45 },
    { m: { ptr: 10 }, b: { qty: 1, cost: 20 }, days: 80 },
    { m: { ptr: 10 }, b: { qty: 9, cost: 99 }, days: 200 }]);
  eq(bk, { expired: 200, d30: 50, d60: 30, d90: 20 }, 'expiry value buckets at cost, PTR fallback');
  ok(pharm.includes('Reorder List (low stock)') && pharm.includes('No low-stock medicines'),
     'reorder list + honest empty state');

  /* ── English-only app lang; public i18n untouched ── */
  const lang = read('lang.js');
  ok(lang.includes('sbp_lang') && lang.includes("'hi'"), 'lang supports EN+HI persisted');
  ok(lang.includes('html[lang="hi"] body .lang-hi'), 'Hindi spans show in Hindi mode (scoped: never hides html/body)');
  ok(lang.includes('public-i18n.js'), 'public website language noted untouched');

  /* ── wiring ── */
  const dash = read('dashboard.html'), builder = read('website-builder.html');
  ok(dash.includes('lib/page-failsafe.js') && dash.includes('lib/shop-switcher.js'), 'dashboard wiring');
  ok(dash.includes('reminders.html') && dash.includes('enquiries.html'), 'dashboard links');
  ok(builder.includes('lib/page-failsafe.js') && builder.includes('enquiries.html'), 'builder wiring');

  /* ── migration 132 ── */
  const mig = read('db/migrations/132_enquiries_dish_cost.sql');
  for (const s of ['website_enquiries', 'sbp_website_enquiry_submit', 'rate_limited',
                   'cost_price', 'ENABLE ROW LEVEL SECURITY', 'TO anon, authenticated'])
    ok(mig.includes(s), 'migration 132 has ' + s);
  ok(!/DROP TABLE|DROP COLUMN/.test(mig), 'migration 132 additive');
  ok(read('db/migrations/132_enquiries_dish_cost_rollback.sql').includes('DROP TABLE IF EXISTS public.website_enquiries'),
     'rollback present');

  /* ── dead push stub deleted; real sender remains ── */
  ok(!fs.existsSync(path.join(root, 'supabase/functions/admin-push-send')), 'admin-push-send stub deleted');
  ok(fs.existsSync(path.join(root, 'supabase/functions/push-send/index.ts')), 'real push-send remains');

  console.log('overall-advanced: ' + n + ' assertions passed');
})().catch(e => { console.error('FAIL:', e && e.stack || e); process.exit(1); });
