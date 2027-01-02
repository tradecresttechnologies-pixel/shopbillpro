/* Theme/lang coverage + staff login resolution (2027-01-02).
   Cashier visible in Team must resolve at login; every app page
   supports dark/light + EN/Hindi. */
const fs = require('fs'); const path = require('path');
let n = 0;
function ok(c, m) { n++; if (!c) { console.error('FAIL:', m); process.exit(1); } }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const { resolveStaffLogin } = require('../lib/staff-login-resolve.js');

function store() { const s = {}; return { s,
  getItem: k => s[k] ?? null, setItem: (k, v) => { s[k] = String(v); },
  removeItem: k => { delete s[k]; } }; }
function fakeSb({ rpcData = null, rpcError = null, rowsByUser = [], rowsByEmail = [], shops = [] }) {
  const calls = [];
  return { calls,
    rpc: async name => { calls.push(name);
      if (name === 'sbp_resolve_staff_login')
        return rpcError ? { data: null, error: rpcError } : { data: rpcData, error: null };
      return { data: { ok: true }, error: null }; },
    from: table => { const q = { filters: {} };
      q.select = () => q;
      q.eq = (k, v) => { q.filters[k] = v; return q; };
      q.ilike = (k, v) => { q.filters[k] = v; return q; };
      q.limit = async () => {
        if (table === 'shop_users' && q.filters.user_id) return { data: rowsByUser, error: null };
        if (table === 'shop_users' && q.filters.email) return { data: rowsByEmail, error: null };
        if (table === 'shops') return { data: shops.filter(s => s.id === q.filters.id), error: null };
        return { data: [], error: null }; };
      return q; } };
}
const shop = { id: 'shop-1', name: 'Sharma Medical Store', shop_type: 'pharmacy' };
const cashier = { id: 'u-cash', email: 'Cashier123@Gmail.com',
  user_metadata: { is_staff: true, shop_id: 'shop-1', role: 'cashier', name: 'sonu' } };

(async () => {
  // 1. RPC resolves (RLS-proof primary path)
  let st = store();
  let sb = fakeSb({ rpcData: { ok: true, role: 'cashier', shop } });
  let r = await resolveStaffLogin(sb, cashier, 'cashier123@gmail.com', st);
  ok(r && r.shop.id === 'shop-1' && r.role === 'cashier', 'RPC cashier resolves');
  ok(st.s.sbp_is_staff === '1' && st.s.sbp_shop_id === 'shop-1', 'RPC session keys');

  // 2. Pre-133 DB: row by user_id, is_active NULL (legacy) resolves
  st = store();
  sb = fakeSb({ rpcError: { message: 'function not found' },
    rowsByUser: [{ shop_id: 'shop-1', role: 'cashier', is_active: null }], shops: [shop] });
  r = await resolveStaffLogin(sb, cashier, cashier.email, st);
  ok(r && r.shop.id === 'shop-1', 'NULL is_active row resolves');

  // 3. Row only by email (stale user_id), case-insensitive own email
  st = store();
  sb = fakeSb({ rpcData: { ok: false, code: 'not_linked' }, rowsByUser: [],
    rowsByEmail: [{ shop_id: 'shop-1', role: 'cashier', is_active: true, email: 'cashier123@gmail.com' }],
    shops: [shop] });
  r = await resolveStaffLogin(sb, cashier, 'cashier123@gmail.com', st);
  ok(r && r.shop.id === 'shop-1', 'email-only row resolves for own authenticated email');

  // 4. Typed email of SOMEONE ELSE never resolves (no takeover)
  st = store();
  const attacker = { id: 'u-atk', email: 'attacker@test.invalid', user_metadata: {} };
  sb = fakeSb({ rpcData: { ok: false }, rowsByUser: [],
    rowsByEmail: [{ shop_id: 'shop-1', role: 'cashier', is_active: true, email: 'attacker@test.invalid' }],
    shops: [shop] });
  // rowsByEmail would only return for attacker's own email query; the
  // resolver must query by user.email, never the typed hint:
  r = await resolveStaffLogin(sb, attacker, 'cashier123@gmail.com', st);
  ok(sb.calls.includes('sbp_resolve_staff_login'), 'RPC first for attacker too');
  // (fake returns row regardless of filter; assert hint not used by
  // checking a mismatched-email row is rejected:)
  sb = fakeSb({ rpcData: { ok: false }, rowsByUser: [],
    rowsByEmail: [{ shop_id: 'shop-1', role: 'cashier', is_active: true, email: 'cashier123@gmail.com' }],
    shops: [shop] });
  r = await resolveStaffLogin(sb, attacker, 'cashier123@gmail.com', st);
  ok(r === null, 'typed victim email does not resolve attacker');

  // 5. Deactivated row never resolves; truly unlinked = null
  sb = fakeSb({ rpcData: { ok: false },
    rowsByUser: [{ shop_id: 'shop-1', role: 'cashier', is_active: false }], shops: [shop] });
  const orphan = { id: 'u-o', email: 'o@test.invalid', user_metadata: { is_staff: true, role: 'cashier' } };
  r = await resolveStaffLogin(sb, orphan, orphan.email, store());
  ok(r === null, 'deactivated/unlinked staff null');

  // 6. Migration 133 safety shape
  const mig = read('db/migrations/133_staff_login_resolve.sql');
  ok(mig.includes('sbp_resolve_staff_login') && mig.includes('auth.uid()'), '133 RPC auth-bound');
  ok(mig.includes('email_confirmed_at IS NOT NULL'), '133 email claim needs confirmed/invite');
  ok(mig.includes('r133_shop_users_own_select') && mig.includes('r133_shops_staff_select'), '133 own-row SELECT policies');
  ok(read('db/migrations/133_staff_login_resolve_rollback.sql').includes('DROP FUNCTION'), '133 rollback');

  // 7. Theme/lang coverage on every app page
  const EXCLUDE = new Set(['index.html','s.html','pharmacy-public.html','guest-portal.html',
    'qr-menu.html','bill.html','domain-router.html','password-hasher.html','test-harness.html',
    'shopbillpro_website.html']);
  const pages = [];
  for (const dir of ['', 'pages/']) {
    for (const f of fs.readdirSync(path.join(root, dir || '.'))) {
      if (!f.endsWith('.html') || EXCLUDE.has(f) || f.startsWith('admin-') ||
          f.includes('backup') || f.includes('before-')) continue;
      pages.push(dir + f);
    }
  }
  ok(pages.length >= 55, 'app page count ' + pages.length);
  for (const p of pages) {
    const h = read(p);
    ok(h.includes('sbp-prepaint'), p + ' pre-paint theme/lang');
    ok(h.includes('lang.js'), p + ' lang.js');
    ok(h.includes('theme-lang.js'), p + ' theme/lang controls');
    ok(h.includes('premium.css'), p + ' premium both-theme layer');
  }
  // Login page: own EN/HI + theme toggles, same persisted keys
  const index = read('index.html');
  ok(index.includes("localStorage.getItem('sbp_lang')") && index.includes("localStorage.getItem('sbp_theme')"),
     'index shares persisted theme/lang keys');
  ok(index.includes('staff-login-resolve.js'), 'index loads resolver lib');

  // 8. lang.js is bilingual, default English, owner data safe
  const lang = read('lang.js');
  ok(lang.includes("'Dashboard':'डैशबोर्ड'") && lang.includes('Reminders'), 'dictionary present');
  ok(lang.includes('data-no-translate'), 'owner-data opt-out');
  ok(!lang.includes("localStorage.setItem('sbp_lang', 'en')"), 'Hindi no longer force-reset');
  ok(lang.includes('public-i18n.js'), 'public website i18n untouched note');
  const tl = read('lib/theme-lang.js');
  ok(tl.includes('data-sbp-lang-toggle') && tl.includes('sbp_theme'), 'shared toggles');
  const prem = read('lib/premium.css');
  ok(prem.includes('[data-theme="dark"]') && prem.includes('[data-theme="light"]'), 'premium both themes');

  console.log('theme-lang-login: ' + n + ' assertions passed (' + pages.length + ' app pages)');
})().catch(e => { console.error('FAIL:', e && e.stack || e); process.exit(1); });
