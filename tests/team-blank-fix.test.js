/* Team & Users blank-page fail-safe (2027-01-02).
   Static checks on both team.html copies + logic tests that run the
   extracted fail-safe boot script against a fake DOM/localStorage. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('FAIL:', msg); process.exit(1); } }

const root = path.join(__dirname, '..');
const files = {
  'team.html': 'lib/staff-invite.js?v=125',
  'pages/team.html': '../lib/staff-invite.js?v=125'
};

function bootScript(html) {
  const m = html.match(/\/\* SBP_TEAM_BOOT_START([\s\S]*?)\/\* SBP_TEAM_BOOT_END \*\//);
  ok(!!m, 'boot script markers present');
  // Drop the leading comment prose: keep from the IIFE.
  const body = m[1];
  return body.slice(body.indexOf('(function(){'));
}

function runBoot(html, shopRaw) {
  const els = {};
  ['team-loading', 'team-error', 'team-error-msg', 'biz-gate', 'biz-content'].forEach(id => {
    els[id] = { style: { display: id === 'team-loading' ? 'block' : 'none' }, textContent: '' };
  });
  let watchdog = null;
  const sandbox = {
    window: {},
    document: { getElementById: id => els[id] || null },
    localStorage: { getItem: k => (k === 'sbp_shop' ? shopRaw : null) },
    setTimeout: (fn, ms) => { watchdog = { fn, ms }; return 1; },
    Date, JSON, String
  };
  sandbox.window = sandbox; // window.__sbpTeamReady etc. live on sandbox
  vm.createContext(sandbox);
  vm.runInContext(bootScript(html), sandbox);
  return { els, sandbox, watchdog };
}

for (const [rel, staffSrc] of Object.entries(files)) {
  const html = fs.readFileSync(path.join(root, rel), 'utf8');

  // Static: fail-safe states exist and loading is visible by default.
  ok(html.includes('id="team-loading"'), rel + ' loading state present');
  ok(!/id="team-loading" style="display:none/.test(html), rel + ' loading visible by default (never blank)');
  ok(html.includes('id="team-error"') && html.includes('id="team-error-msg"'), rel + ' error state present');
  ok(/onclick="location\.reload\(\)"[^>]*>Retry</.test(html), rel + ' Retry button reloads');
  ok(html.includes('<noscript>'), rel + ' noscript message present');
  ok(html.includes(`src="${staffSrc}"`), rel + ' staff-invite cache-busted ?v=125');

  // Static: no unguarded parses of shop/users, guarded client, init ready flag.
  ok(!html.includes("JSON.parse(localStorage.getItem('sbp_shop')"), rel + ' sbp_shop parses guarded');
  ok(!html.includes("JSON.parse(localStorage.getItem('sbp_shop_users')"), rel + ' sbp_shop_users parses guarded');
  ok(html.includes('function _sbpSafeParse('), rel + ' safe-parse helper present');
  ok(html.includes("window.supabase&&typeof supabase.createClient==='function'"), rel + ' createClient guarded');
  ok(html.includes('window.__sbpTeamReady=true'), rel + ' init marks ready');
  ok(html.includes('init().catch('), rel + ' init rejection handled');
  ok(html.includes('if(!_sb||!window.SBPStaffInvite)'), rel + ' invite guards missing cloud/lib');

  // Every inline script block must parse. Regression: 8548862 shipped a
  // parenthesis error in the invite toast that killed the whole main
  // script block, so init() never ran and the page stayed blank.
  const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  ok(blocks.length >= 4, rel + ' inline script blocks found: ' + blocks.length);
  blocks.forEach((b, i) => {
    let err = null;
    try { new vm.Script(b); } catch (e) { err = e; }
    ok(!err, rel + ' inline script block ' + i + ' parses' + (err ? ' (' + err.message + ')' : ''));
  });

  // Logic: plan gate truth from the boot script alone.
  let r = runBoot(html, JSON.stringify({ plan: 'business' }));
  ok(r.els['biz-content'].style.display === 'block' && r.els['biz-gate'].style.display === 'none'
     && r.els['team-loading'].style.display === 'none', rel + ' business sees content');

  r = runBoot(html, JSON.stringify({ plan: 'enterprise' }));
  ok(r.els['biz-content'].style.display === 'block', rel + ' enterprise normalized to business');

  r = runBoot(html, JSON.stringify({ plan: 'free', is_beta_signup: true,
    plan_expires_at: new Date(Date.now() + 86400000).toISOString() }));
  ok(r.els['biz-content'].style.display === 'block', rel + ' active beta sees content');

  r = runBoot(html, JSON.stringify({ plan: 'free', is_beta_signup: true,
    plan_expires_at: new Date(Date.now() - 86400000).toISOString() }));
  ok(r.els['biz-gate'].style.display === 'block' && r.els['biz-content'].style.display === 'none',
     rel + ' expired beta sees upgrade gate');

  r = runBoot(html, JSON.stringify({ plan: 'free' }));
  ok(r.els['biz-gate'].style.display === 'block', rel + ' free sees upgrade gate');

  r = runBoot(html, null);
  ok(r.els['biz-gate'].style.display === 'block' && r.els['team-loading'].style.display === 'none',
     rel + ' missing shop data still renders gate, not blank');

  // Logic: corrupt saved data -> visible error, neither gate nor content faked.
  r = runBoot(html, '{corrupt json');
  ok(r.els['team-error'].style.display === 'block' && r.els['team-loading'].style.display === 'none'
     && /damaged/.test(r.els['team-error-msg'].textContent), rel + ' corrupt sbp_shop shows error + Retry path');

  // Logic: watchdog fires only when init never marked ready.
  r = runBoot(html, JSON.stringify({ plan: 'business' }));
  ok(r.watchdog && r.watchdog.ms === 8000, rel + ' watchdog armed at 8s');
  r.watchdog.fn();
  ok(r.els['team-error'].style.display === 'block', rel + ' hung init becomes visible error');

  r = runBoot(html, JSON.stringify({ plan: 'business' }));
  r.sandbox.__sbpTeamReady = true;
  r.watchdog.fn();
  ok(r.els['team-error'].style.display === 'none', rel + ' ready init: watchdog stays silent');
}

// pages copy gate price truth (approved Business price).
const pages = fs.readFileSync(path.join(root, 'pages/team.html'), 'utf8');
ok(pages.includes('Upgrade to Business — ₹499/month') && !pages.includes('₹199/month'),
   'pages gate price is ₹499/month');

console.log(`team-blank-fix: ${n} assertions passed`);
