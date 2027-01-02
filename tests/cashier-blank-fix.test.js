/* Cashier blank-screen regression (2027-01-02): cashier login said
   "Welcome back" then a completely blank lavender page. Owner fine.
   Guards: (1) no bare .lang-hi CSS can hide html/body on any app page,
   (2) blank watchdog heals + shows recovery (Retry/Login/support code),
   (3) every staff role lands on an allowed page with sidebar items,
   (4) login never redirects without session keys. */
const fs = require('fs'); const path = require('path'); const vm = require('vm');
let n = 0;
function ok(c, m) { n++; if (!c) { console.error('FAIL:', m); process.exit(1); } }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

/* ---- 1. Scoped lang CSS on every app page ---- */
const appHtml = [];
for (const dir of ['.', 'pages']) {
  for (const f of fs.readdirSync(path.join(root, dir))) {
    if (f.endsWith('.html') && !f.includes('backup')) appHtml.push(path.join(dir, f));
  }
}
ok(appHtml.length > 50, 'app pages found: ' + appHtml.length);
for (const rel of appHtml) {
  const s = read(rel);
  ok(!/(^|\n)\.lang-hi\{display:none/.test(s), rel + ': no bare .lang-hi hide rule');
  ok(!/(^|\n)html\[lang="hi"\] \.lang-(hi|en)\{/.test(s), rel + ': lang span CSS scoped to body');
}
ok(read('lang.js').includes('html.lang-hi,body.lang-hi{display:block!important'),
  'lang.js guards body.lang-hi visible');

/* ---- 2. Early watchdog snippet + failsafe on role landing pages ---- */
for (const rel of ['dashboard.html','housekeeping.html','kitchen.html',
                   'front-desk.html','billing.html','pages/dashboard.html']) {
  const s = read(rel);
  ok(s.includes('sbp-blank-watchdog'), rel + ': early blank watchdog inline');
  ok(s.includes('SBP-DL-blank-'), rel + ': recovery support code');
  ok(s.includes('Back to login'), rel + ': recovery back-to-login');
  ok(s.includes('page-failsafe.js?v=136'), rel + ': failsafe v136 include');
}

/* ---- 3. Failsafe watchdog behaviour (fake DOM) ---- */
class ClassList { constructor(el){this.el=el;}
  add(c){this.el._cls.add(c);} remove(c){this.el._cls.delete(c);}
  contains(c){return this.el._cls.has(c);}
  toggle(c,f){ const on=f==null?!this.contains(c):!!f;
    on?this.add(c):this.remove(c); return on; } }
class El {
  constructor(tag){ this.tagName=(tag||'DIV').toUpperCase(); this.nodeType=1;
    this.children=[]; this._cls=new Set(); this.classList=new ClassList(this);
    this.attrs={}; this.style={}; this._text=''; this.parentElement=null; }
  setAttribute(k,v){ this.attrs[k]=String(v); if(k==='id') this.id=v; }
  getAttribute(k){ return this.attrs[k]||null; }
  appendChild(c){ c.parentElement=this; this.children.push(c); return c; }
  prepend(c){ c.parentElement=this; this.children.unshift(c); return c; }
  remove(){ if(this.parentElement) this.parentElement.children =
    this.parentElement.children.filter(x=>x!==this); }
  set innerHTML(v){ this._html=String(v); this.children=[]; }
  get innerHTML(){ return this._html||''; }
  set textContent(v){ this._text=String(v); }
  get textContent(){ return this._text + this.children.map(c=>c.textContent).join(''); }
  querySelector(sel){ return this.children.find(c=>
    sel.includes('retry') ? 'data-sbp-recovery-retry' in c.attrs :
    sel.includes('login') ? 'data-sbp-recovery-login' in c.attrs : false) || null; }
  addEventListener(ev,fn){ (this._ls=this._ls||{})[ev]=fn; }
}
function makeFailsafeEnv(bodyText, bodyHidden) {
  const body = new El('BODY'); body._text = bodyText;
  if (bodyHidden) { body._cls.add('lang-hi'); body.style.display = 'none'; }
  const html = new El('HTML');
  const byId = {};
  const document = { body, documentElement: html, readyState: 'complete',
    createElement: t => new El(t),
    getElementById: id => body.children.find(c => c.id === id) || byId[id] || null,
    addEventListener: () => {} };
  const store = { sbp_role: 'cashier' };
  const sandbox = { console, document, setTimeout, clearTimeout,
    localStorage: { getItem: k => store[k] || null },
    location: { pathname: '/dashboard.html', href: '', reload() { sandbox._reloaded = true; } },
    getComputedStyle: el => ({ display: el.style.display || 'block',
                               visibility: el.style.visibility || 'visible',
                               opacity: '1' }) };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.SBP_NO_BLANK_WATCHDOG = true; /* arm manually in tests */
  vm.createContext(sandbox);
  vm.runInContext(read('lib/page-failsafe.js'), sandbox, { filename: 'page-failsafe.js' });
  return { sandbox, body, html, F: sandbox.SbpFailsafe };
}
(async () => {
  /* hidden body with text = blank verdict (cashier pattern) */
  let env = makeFailsafeEnv('Sharma Medical Store Billing POS', true);
  ok(env.F.hasContent(env.body) === false, 'hidden body counts as blank');
  ok(env.F.blankVerdict(env.body, 7000, 6000) === 'blank', 'blank verdict when hidden');
  env.F.healBlank();
  ok(!env.body.classList.contains('lang-hi'), 'heal strips body lang-hi');
  ok(env.body.style.display === '', 'heal restores body display');
  ok(env.F.hasContent(env.body) === true, 'content visible after heal');

  /* truly blank body -> recovery overlay with code + buttons */
  env = makeFailsafeEnv('', false);
  const overlay = env.F.showRecovery(env.body, {});
  ok(overlay && overlay.id === 'sbp-blank-recovery', 'recovery overlay shown');
  ok(overlay.innerHTML.includes('SBP-DL-blank-dashboard-cashier'),
     'support code names page+role');
  ok(overlay.innerHTML.includes('Retry') && overlay.innerHTML.includes('Back to login'),
     'recovery has Retry + Back to login');
  ok(env.F.showRecovery(env.body, {}) === null, 'recovery dedupes');

  /* watchdog: blank -> heal fails -> overlay within timeout+400ms */
  env = makeFailsafeEnv('', false);
  env.F.watchdog(env.body, { timeoutMs: 50 });
  await new Promise(r => setTimeout(r, 700));
  ok(env.body.children.some(c => c.id === 'sbp-blank-recovery'),
     'watchdog surfaces blank page with recovery');

  /* watchdog: healthy page -> no overlay */
  env = makeFailsafeEnv('Sharma Medical Store dashboard data', false);
  env.F.watchdog(env.body, { timeoutMs: 50 });
  await new Promise(r => setTimeout(r, 300));
  ok(!env.body.children.some(c => c.id === 'sbp-blank-recovery'),
     'healthy page gets no overlay');

  /* ---- 4. Every role lands allowed + sidebar renders items ---- */
  const guard = require(path.join(root, 'lib/auth-guard.js'));
  const roles = { manager:'dashboard.html', pharmacist:'dashboard.html',
    cashier:'dashboard.html', viewer:'dashboard.html',
    receptionist:'dashboard.html', kitchen:'kitchen.html',
    housekeeper:'housekeeping.html' };
  for (const [role, dest] of Object.entries(roles)) {
    ok(guard.destinationFor(role, 'pharmacy') === dest, role + ' destination ' + dest);
    ok(guard.canAccess(role, dest, true) === true, role + ' allowed on ' + dest);
  }
  ok(guard.destinationFor('receptionist', 'hotel') === 'front-desk.html',
     'receptionist hotel destination');
  ok(guard.canAccess('cashier', 'settings.html', true) === false,
     'cashier still blocked from settings');
  ok(guard.canAccess('cashier', 'billing.html', true) === true,
     'cashier allowed billing POS');

  /* sidebar renders non-empty for every role (pharmacy shop) */
  function sidebarItems(role, staff) {
    const store = { sbp_role: role, sbp_is_staff: staff, sbp_shop_id: 'shop1',
      sbp_shop: JSON.stringify({ id:'shop1', name:'Sharma Medical Store',
        shop_type:'pharmacy', plan:'business' }) };
    const body = new El('BODY');
    const sandbox = { console, setTimeout, clearTimeout,
      document: { body, documentElement: new El('HTML'), readyState:'complete',
        createElement: t => new El(t), getElementById: () => null,
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener: () => {} },
      localStorage: { getItem: k => store[k] || null,
        setItem: (k,v) => { store[k] = String(v); },
        removeItem: k => { delete store[k]; },
        key: i => Object.keys(store)[i] || null,
        get length() { return Object.keys(store).length; } },
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      navigator: { onLine: true, userAgent: 'node' },
      location: { pathname: '/dashboard.html' }, innerWidth: 1440,
      requestAnimationFrame: f => f(),
      MutationObserver: class { observe(){} disconnect(){} } };
    sandbox.window = sandbox; sandbox.globalThis = sandbox;
    sandbox.addEventListener = () => {};
    sandbox.matchMedia = () => ({ matches: false });
    sandbox._sb = { rpc: async () => ({ data: [], error: null }) };
    vm.createContext(sandbox);
    vm.runInContext(read('lib/sidebar-engine.js'), sandbox, { filename: 'sidebar' });
    return Promise.resolve(sandbox.SBPSidebar.render(
      { layout: 'desktop', currentPage: 'dashboard' }))
      .then(() => new Promise(r => setTimeout(r, 30)))
      .then(() => {
        const dsb = body.children[0];
        return dsb ? ((dsb._html || '').match(/dsb-item/g) || []).length : 0;
      });
  }
  for (const role of Object.keys(roles)) {
    const items = await sidebarItems(role, '1');
    ok(items >= 1, role + ' sidebar renders ' + items + ' items');
  }
  ok(await sidebarItems('cashier', '1') >= 8, 'cashier pharmacy sidebar rich');
  ok(await sidebarItems('Admin', '0') >= 20, 'owner sidebar unchanged rich');

  /* ---- 5. Login + dashboard hardening present ---- */
  const idx = read('index.html');
  ok(idx.includes('SBP-DL-blank-login-session'), 'login refuses blank redirect');
  const dash = read('dashboard.html');
  ok(dash.includes('SBP-DL-blank-dashboard-init'), 'dashboard init failure surfaces');
  ok(!dash.includes("document.getElementById('theme-btn').textContent"),
     'dashboard theme-btn null-guarded');

  console.log('cashier-blank-fix: ' + n + ' assertions passed');
})().catch(e => { console.error('FAIL:', e && e.stack || e); process.exit(1); });
