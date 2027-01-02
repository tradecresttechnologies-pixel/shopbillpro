/* Theme/lang stability regression (2027-01-02 live bugs):
   1. Pages auto-refreshing / never stable (MutationObserver loop).
   2. Hindi click = blank page (.lang-hi class on <html> hidden by CSS).
   3. Data not loading -> refresh loop (bounded retries, error UI). */
const fs = require('fs'); const path = require('path'); const vm = require('vm');
let n = 0;
function ok(c, m) { n++; if (!c) { console.error('FAIL:', m); process.exit(1); } }
const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

/* ---------- minimal fake DOM ---------- */
class ClassList {
  constructor(el) { this.el = el; }
  add(c) { this.el._cls.add(c); } remove(c) { this.el._cls.delete(c); }
  contains(c) { return this.el._cls.has(c); }
  toggle(c, force) { const on = force == null ? !this.contains(c) : !!force;
    on ? this.add(c) : this.remove(c); return on; }
}
class El {
  constructor(tag) { this.tagName = (tag || 'DIV').toUpperCase(); this.nodeType = 1;
    this.children = []; this.childNodes = this.children; this.parentElement = null;
    this._cls = new Set(); this.classList = new ClassList(this); this.attrs = {};
    this.style = {}; this._text = ''; }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; this.childNodes = this.children; }
  get previousElementSibling() { if (!this.parentElement) return null;
    const sibs = this.parentElement.children.filter(c => c.nodeType === 1);
    const i = sibs.indexOf(this); return i > 0 ? sibs[i - 1] : null; }
  closest(sel) { let e = this;
    while (e) { if (sel.includes('[data-no-translate]') && e.attrs && 'data-no-translate' in e.attrs) return e;
      if (sel.includes('.lang-en') && e._cls && e._cls.has('lang-en')) return e;
      if (sel.includes('.lang-hi') && e._cls && e._cls.has('lang-hi')) return e;
      e = e.parentElement; } return null; }
  querySelectorAll(sel) { const out = [];
    const walk = e => { for (const c of e.children) { if (c.nodeType !== 1) continue;
      const hit = sel.split(',').some(part => { part = part.trim();
        if (part.startsWith('.')) return c._cls.has(part.slice(1));
        if (part.startsWith('[')) return part.slice(1, -1) in c.attrs;
        return c.tagName === part.toUpperCase(); });
      if (hit) out.push(c); walk(c); } };
    walk(this); out.forEach = Array.prototype.forEach.bind(out); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener() {}
}
function textNode(v, parent) { return { nodeType: 3, nodeValue: v, parentElement: parent,
  get textContent() { return this.nodeValue; } }; }

function makeEnv(lang) {
  const store = { sbp_lang: lang, sbp_theme: 'dark' };
  const html = new El('HTML'); const head = new El('HEAD'); const body = new El('BODY');
  html.appendChild(head); html.appendChild(body);
  const byId = {};
  const listeners = {};
  let reloads = 0, observerCb = null, observerOn = false;
  const document = {
    documentElement: html, head, body, readyState: 'complete',
    getElementById: id => byId[id] || null,
    createElement: tag => { const e = new El(tag);
      Object.defineProperty(e, 'id', { get() { return e.attrs.id || ''; },
        set(v) { e.attrs.id = v; byId[v] = e; } }); return e; },
    createTreeWalker: (rootEl, _what, filter) => { const nodes = [];
      const walk = e => { for (const c of e.children) {
        if (c.nodeType === 3) { if (!filter || filter.acceptNode(c) === 1) nodes.push(c); }
        else walk(c); } };
      walk(rootEl); let i = 0; return { nextNode: () => nodes[i++] || null }; },
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
    dispatchEvent: ev => { (listeners[ev.type] || []).slice().forEach(fn => fn(ev)); return true; },
    querySelector: sel => body.querySelector(sel),
    querySelectorAll: sel => body.querySelectorAll(sel),
  };
  class MutationObserver { constructor(cb) { observerCb = cb; }
    observe() { observerOn = true; } disconnect() { observerOn = false; } }
  const sandbox = { console, setTimeout, clearTimeout, Promise,
    localStorage: { getItem: k => store[k] ?? null,
      setItem: (k, v) => { store[k] = String(v); }, removeItem: k => delete store[k] },
    document, MutationObserver,
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
    location: { reload: () => { reloads++; } },
    addEventListener: () => {},
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  return { sandbox, body, html, head, store,
    fireMutations: muts => { if (observerOn && observerCb) observerCb(muts); },
    reloads: () => reloads, listeners };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  /* ---- 1. Hindi switch: content visible, never blank, no reload ---- */
  let env = makeEnv('en');
  const card = new El('DIV'); env.body.appendChild(card);
  const h = new El('H3'); h.appendChild(textNode('Dashboard', h)); card.appendChild(h);
  const pair = new El('SPAN'); card.appendChild(pair);
  const en = new El('SPAN'); en.className = 'lang-en'; en.appendChild(textNode('Sales Today', en));
  const hiEmpty = new El('SPAN'); hiEmpty.className = 'lang-hi'; /* empty Hindi span */
  pair.appendChild(en); pair.appendChild(hiEmpty);
  const owner = new El('DIV'); owner.appendChild(textNode('Sharma Medical Store', owner));
  card.appendChild(owner);
  env.html.classList.add('lang-hi'); env.body.classList.add('lang-hi'); /* legacy poison */
  vm.runInNewContext(read('lang.js'), env.sandbox);
  ok(!env.html.classList.contains('lang-hi') && !env.body.classList.contains('lang-hi'),
     'lang-hi class stripped from html/body (blank-page root)');
  env.sandbox.sbpSetLang('hi');
  ok(env.html.lang === 'hi', 'html lang=hi');
  ok(h.textContent.trim() === 'डैशबोर्ड', 'heading translated Hindi, non-empty: ' + h.textContent);
  ok(hiEmpty.textContent.trim().length > 0, 'empty .lang-hi filled from English sibling');
  ok(owner.textContent === 'Sharma Medical Store', 'owner-entered name untouched');
  ok(card.textContent.trim().length > 0, 'card text non-empty in Hindi');
  ok(env.reloads() === 0, 'no reload on Hindi switch');
  env.sandbox.sbpSetLang('en');
  ok(h.textContent.trim() === 'Dashboard', 'back to English in place');
  ok(env.reloads() === 0, 'no reload on English switch');

  /* ---- 2. Mutation cycle: observer must not loop ---- */
  env = makeEnv('hi');
  const main = new El('DIV'); env.body.appendChild(main);
  const lbl = new El('SPAN'); lbl.appendChild(textNode('Reports', lbl)); main.appendChild(lbl);
  let langEvents = 0;
  env.sandbox.document.addEventListener('sbp:lang', () => { langEvents++; });
  vm.runInNewContext(read('lang.js'), env.sandbox);
  const eventsAfterInit = langEvents;
  /* Simulate theme-lang button text rewrite + dynamic renders, repeatedly */
  for (let i = 0; i < 5; i++) {
    const dyn = new El('DIV'); dyn.appendChild(textNode('Customers', dyn));
    main.appendChild(dyn);
    env.fireMutations([{ addedNodes: [dyn] }]);
    await sleep(260);
  }
  ok(main.textContent.includes('ग्राहक'), 'dynamic node translated in Hindi');
  ok(langEvents === eventsAfterInit,
     'no sbp:lang re-dispatch from observer passes (loop root) events=' + langEvents);
  /* English mode: observer does nothing at all */
  env.sandbox.sbpSetLang('en');
  const evEn = langEvents;
  const dyn2 = new El('DIV'); dyn2.appendChild(textNode('Reports', dyn2));
  main.appendChild(dyn2);
  env.fireMutations([{ addedNodes: [dyn2] }]);
  await sleep(260);
  ok(dyn2.textContent === 'Reports' && langEvents === evEn, 'English observer inert');

  /* ---- 3. No reload in theme/lang paths (except explicit retry) ---- */
  const tl = read('lib/theme-lang.js'), lg = read('lang.js');
  ok(!tl.includes('location.reload'), 'theme-lang never reloads');
  ok(!lg.includes('location.reload'), 'lang.js never reloads');
  ok(tl.includes('sbp-lang-pill') && tl.includes('data-sbp-lang-opt="hi"') &&
     tl.includes('linear-gradient(135deg,var(--acc'), 'premium segmented EN/Hindi pill');
  ok(!read('settings.html').includes('Reload page to apply language'), 'settings lang no reload');
  ok(!lg.includes("classList.toggle('lang-hi'"), 'lang.js never classes html/body lang-hi');
  ok(read('lib/sidebar-engine.js').includes('body .lang-hi{display:none'),
     'sidebar CSS scoped to body descendants');
  for (const f of ['dashboard.html','settings.html','stock.html','pages/dashboard.html']) {
    ok(!read(f).includes("body.classList.toggle('lang-hi'"), f + ' no body lang-hi toggle');
  }

  /* ---- 4. Failing/slow Supabase: bounded retries, error UI, no reload ---- */
  const Failsafe = require('../lib/page-failsafe.js');
  let calls = 0;
  const el = { innerHTML: '', children: [], textContent: '',
    querySelector: () => null };
  const out = await Failsafe.load(el,
    () => { calls++; return Promise.reject(new Error('network down')); },
    () => { throw new Error('render must not run'); },
    { retries: 2, backoffMs: 1, delayFn: () => Promise.resolve() });
  ok(calls === 3, 'bounded retries: 1 + 2, then stops (calls=' + calls + ')');
  ok(out === null && el.innerHTML.includes('data-sbp-failsafe-error') &&
     el.innerHTML.includes('Retry'), 'error UI with manual Retry after retries');
  /* Slow then success renders once */
  calls = 0; let rendered = 0;
  const el2 = { innerHTML: 'old data', children: [{}], textContent: 'old data',
    querySelector: () => null };
  const data = await Failsafe.load(el2,
    () => { calls++; return calls < 3 ? Promise.reject(new Error('slow'))
                                      : Promise.resolve({ sales: 189 }); },
    d => { rendered++; return d; },
    { retries: 3, backoffMs: 1, delayFn: () => Promise.resolve() });
  ok(data.sales === 189 && rendered === 1, 'slow Supabase eventually renders once');
  /* Watchdog: blank -> error UI only, never auto-reload */
  const el3 = { innerHTML: '', children: [], textContent: '', querySelector: () => null };
  ok(Failsafe.blankVerdict(el3, 9000, 8000) === 'blank', 'watchdog blank verdict');
  ok(Failsafe.blankVerdict({ textContent: 'Sales ₹189', children: [{}] }, 9000, 8000) === 'ok',
     'watchdog healthy page untouched');

  /* ---- 5. Dashboard data-load guards ---- */
  const dash = read('dashboard.html');
  ok(dash.includes('_dashLoading'), 'dashboard load deduped in-flight');
  ok(dash.includes('ctx.warning'), 'shops query error keeps saved shop + pill, no ensure-shop/reload');
  ok(!dash.includes('sbp_ensure_shop'), 'dashboard never ensure-shops/reloads on context failure');
  ok(dash.includes('Data could not load'), 'dashboard no-cache failure shows error+Retry');

  /* ---- 6. Premium toggle + cache-bust on every app page ---- */
  const EXCLUDE = new Set(['index.html','s.html','pharmacy-public.html','guest-portal.html',
    'qr-menu.html','bill.html','domain-router.html','password-hasher.html','test-harness.html',
    'shopbillpro_website.html']);
  const pages = [];
  for (const dir of ['', 'pages/'])
    for (const f of fs.readdirSync(path.join(root, dir || '.'))) {
      if (!f.endsWith('.html') || EXCLUDE.has(f) || f.startsWith('admin-') ||
          f.includes('backup') || f.includes('before-')) continue;
      pages.push(dir + f);
    }
  ok(pages.length >= 55, 'app pages ' + pages.length);
  for (const p of pages) {
    const htm = read(p);
    ok(htm.includes('theme-lang.js?v=136'), p + ' premium toggle v136 (no stale cache)');
    ok(htm.includes('lang.js?v=136'), p + ' lang v136');
    ok(!htm.includes('v=133'), p + ' no stale v133 script');
  }
  console.log('theme-lang-stability: ' + n + ' assertions passed (' + pages.length + ' app pages)');
})().catch(e => { console.error('FAIL:', e && e.stack || e); process.exit(1); });
