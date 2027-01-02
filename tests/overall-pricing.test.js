/* Batch 1 pricing/payment/free-limit/claims (2027-01-02).
   Logic tests for lib/plan-truth.js with fake data + static checks
   that owned files carry no stale price / add-on / false claim +
   inline-script parse of touched HTML. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + a + ', want ' + b + ')'); }

const root = path.join(__dirname, '..');
const PT = require(path.join(root, 'lib/plan-truth.js'));

/* ── price truth ── */
eq(PT.PLANS.free.monthly, 0, 'Free ₹0');
eq(PT.PLANS.free.billsPerMonth, 100, 'Free 100 bills/month');
eq(PT.PLANS.free.warnAt, 80, 'warn at 80');
eq(PT.PLANS.pro.monthly, 99, 'Pro ₹99/month');
eq(PT.PLANS.pro.yearly, 999, 'Pro ₹999/year');
eq(PT.PLANS.business.monthly, 499, 'Business ₹499/month');
eq(PT.PLANS.business.yearly, 4999, 'Business founding ₹4,999/year');
eq(PT.PLANS.business.founding.firstStores, 20, 'founding first 20');
eq(PT.PLANS.business.founding.lockMonths, 12, 'founding 12-month lock');
ok(PT.NO_SETUP_FEE && PT.NO_ADD_ONS, 'no setup fee / no add-ons flags');
eq(PT.amountFor('pro', 'monthly'), 99, 'amountFor pro monthly');
eq(PT.amountFor('pro', 'yearly'), 999, 'amountFor pro yearly');
eq(PT.amountFor('biz', 'yearly'), 4999, 'amountFor biz yearly (alias)');
eq(PT.amountFor('business', 'monthly'), 499, 'amountFor business monthly');
eq(PT.perDay('pro'), 3, 'Pro ₹3/day');
eq(PT.perDay('business'), 17, 'Business ₹17/day');
eq(PT.fmtINR(4999), '₹4,999', 'fmtINR Indian grouping');

/* ── quota decision boundaries ── */
const free = { plan: 'free' };
eq(PT.quotaDecision(free, 0).state, 'ok', '0 ok');
eq(PT.quotaDecision(free, 79).state, 'ok', '79 ok');
eq(PT.quotaDecision(free, 80).state, 'warn', '80 warn');
eq(PT.quotaDecision(free, 99).state, 'warn', '99 warn');
eq(PT.quotaDecision(free, 99).remaining, 1, '99 → 1 remaining');
eq(PT.quotaDecision(free, 100).state, 'block', '100 block');
eq(PT.quotaDecision(free, 100).allowed, false, '100 not allowed');
eq(PT.quotaDecision(free, 150).state, 'block', '150 block');
eq(PT.quotaDecision({ plan: 'pro' }, 500).state, 'exempt', 'Pro exempt');
eq(PT.quotaDecision({ plan: 'business' }, 500).allowed, true, 'Business exempt');
eq(PT.quotaDecision({ plan: 'enterprise' }, 500).state, 'exempt', 'enterprise=business exempt');
const future = new Date(Date.now() + 864e5).toISOString();
const past = new Date(Date.now() - 864e5).toISOString();
eq(PT.quotaDecision({ plan: 'free', is_beta_signup: true, plan_expires_at: future }, 500).state,
   'exempt', 'active beta exempt');
eq(PT.quotaDecision({ plan: 'free', is_beta_signup: true, plan_expires_at: past, beta_grace_until: future }, 500).state,
   'exempt', 'beta grace exempt');
eq(PT.quotaDecision({ plan: 'free', is_beta_signup: true, plan_expires_at: past, beta_grace_until: past }, 100).state,
   'block', 'expired beta blocked at 100');
eq(PT.quotaDecision({ plan: 'pro', plan_expires_at: past }, 100).state,
   'block', 'expired Pro falls back to Free quota');

/* ── IST month counting (fake bills) ── */
const now = new Date('2027-01-15T10:00:00+05:30');
const bills = [
  { created_at: '2027-01-02T05:00:00+05:30' },
  { created_at: '2027-01-31T23:59:00+05:30' },
  { created_at: '2026-12-31T23:59:00+05:30' },              // last month
  { created_at: '2027-01-10T05:00:00+05:30', status: 'voided' },
  { created_at: '2027-01-10T05:00:00+05:30', voided_at: '2027-01-11T00:00:00Z' },
  { created_at: '2027-01-01T00:30:00+05:30' }               // IST Jan 1 (=UTC Dec 31)
];
eq(PT.countThisMonthIST(bills, now), 3, 'IST month count excludes voided/last-month');

/* ── checkQuota: server RPC + fail-open ── */
(async () => {
  const sbOk = { rpc: async () => ({ data: { plan: 'free', is_beta: false, used: 80 }, error: null }) };
  eq((await PT.checkQuota(sbOk, { id: 's1', plan: 'free' })).state, 'warn', 'RPC 80 → warn');
  const sbErr = { rpc: async () => ({ data: null, error: { message: 'nope' } }) };
  eq((await PT.checkQuota(sbErr, { id: 's1', plan: 'free' }, bills)).state, 'ok',
     'RPC error → local fallback');
  eq((await PT.checkQuota(null, { plan: 'free' })).allowed, true, 'no sb → fail-open unknown');
  const sbThrow = { rpc: async () => { throw new Error('offline'); } };
  eq((await PT.checkQuota(sbThrow, { id: 's1', plan: 'pro' })).state, 'exempt',
     'RPC throw + paid → exempt via local');

  /* ── static: owned files, no stale prices / add-ons / false claims ── */
  const owned = ['subscription.html', 'settings.html', 'index.html', 'upgrade-popup.js', 'lib/plan-truth.js'];
  (function walk(d) {
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const rel = d + '/' + e.name;
      if (e.isDirectory()) { if (rel !== 'site/tools') walk(rel); }
      else if (/\.(html|txt)$/.test(e.name)) owned.push(rel);
    }
  })('site');

  const stale = /₹\s?(?:2,?999|1,?499|299(?![0-9])|990(?![0-9])|4,?990|4,?788|4,?790|948|950)|196 free tools|₹16\/day/;
  const falseClaim = /Offline-First|full offline support|true P&L|true P&amp;L|COGS|GST 12%|KOT and table management on the way|automatic ledger|Auto-WhatsApp|auto-WhatsApp/i;
  for (const rel of owned) {
    const t = fs.readFileSync(path.join(root, rel), 'utf8');
    ok(!stale.test(t), rel + ': no stale price/add-on/196-tools/₹16');
    ok(!falseClaim.test(t), rel + ': no false offline/P&L/COGS/GST12/KOT/WhatsApp-auto claim');
  }

  /* settings: no payment handler, no placeholder, no client plan grant */
  const settings = fs.readFileSync(path.join(root, 'settings.html'), 'utf8');
  ok(!/rzp_live_X|tradecrest@upi|shopbillpro@upi|919999999999|91XXXXXXXXXX/.test(settings),
     'settings: no placeholder key/UPI/WhatsApp');
  ok(!/plan\s*=\s*'pro'|plan:\s*'pro'/.test(settings), 'settings: never grants plan=pro');
  ok(/function initiateUpgrade\(\) \{\s*window\.location\.href = 'subscription\.html';/.test(settings),
     'settings: upgrade redirects to subscription.html only');
  ok(settings.includes('lib/plan-truth.js'), 'settings includes plan-truth');

  /* subscription: truth-wired, pending_verification, placeholder guards */
  const sub = fs.readFileSync(path.join(root, 'subscription.html'), 'utf8');
  ok(sub.includes('lib/plan-truth.js'), 'subscription includes plan-truth');
  ok(sub.includes('SBPPlanTruth.amountFor'), 'subscription charges amountFor()');
  ok(!/12 \* 0\.8/.test(sub), 'subscription: no 0.8 annual formula');
  ok((sub.match(/pending_verification/g) || []).length >= 2, 'subscription: pending_verification path');
  ok(!/shopbillpro@paytm|919999999999/.test(sub), 'subscription: no placeholder UPI/WhatsApp presented as real');
  ok(sub.includes('₹4,999/year for the first 20 stores'), 'subscription: founding offer stated');

  /* pricing page: founding + included, no add-ons section */
  const pricing = fs.readFileSync(path.join(root, 'site/pricing.html'), 'utf8');
  ok(pricing.includes('₹4,999/year'), 'pricing: founding ₹4,999');
  ok(pricing.includes('first 20 stores'), 'pricing: first 20');
  ok(pricing.includes('No setup fee'), 'pricing: no setup fee');
  ok(!/Optional add-ons/.test(pricing), 'pricing: add-ons section removed');

  /* upgrade popup: monthly quota, warn80, honest copy */
  const up = fs.readFileSync(path.join(root, 'upgrade-popup.js'), 'utf8');
  ok(up.includes('warn80') && up.includes('countThisMonthIST'), 'popup: warn80 + monthly IST count');
  ok(!/HARD_LIMIT = 50|7-day FREE trial|1000\+ shopkeepers|auto bill/.test(up),
     'popup: no 50-limit / fake trial / fake counts / auto-WhatsApp');

  /* migration 128 shape */
  const mig = fs.readFileSync(path.join(root, 'db/migrations/128_free_bill_quota.sql'), 'utf8');
  ok(mig.includes('sbp_bill_quota_check') && mig.includes('trg_sbp_free_bill_quota'), '128: RPC + trigger');
  ok(mig.includes('Asia/Kolkata') && mig.includes('>= 100'), '128: IST month, block at 100');
  ok(/RAISE NOTICE '128: SKIPPED/.test(mig), '128: defensive NOTICE skip');
  ok(fs.existsSync(path.join(root, 'db/migrations/128_free_bill_quota_rollback.sql')), '128: rollback exists');

  /* ── inline-script parse of touched HTML ── */
  const touched = ['subscription.html', 'settings.html', 'index.html',
    'site/pricing.html', 'site/faq.html', 'site/index.html', 'site/refund.html', 'site/terms.html'];
  let blocks = 0;
  for (const rel of touched) {
    const html = fs.readFileSync(path.join(root, rel), 'utf8');
    const re = /<script(?![^>]*\bsrc=)(?![^>]*type="(?!text\/javascript)[^"]*")[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) {
      if (!m[1].trim() || m[1].trim().startsWith('{')) continue; // JSON-LD
      blocks++;
      try { new vm.Script(m[1], { filename: rel }); }
      catch (e) { ok(false, rel + ' inline script parses: ' + e.message); }
    }
  }
  ok(blocks > 10, 'parsed ' + blocks + ' inline script blocks');

  console.log('overall-pricing: ' + n + ' assertions PASS');
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
