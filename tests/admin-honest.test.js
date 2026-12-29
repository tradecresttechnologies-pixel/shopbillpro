/* Admin honest-numbers regression test.
   No invented metrics anywhere in admin pages/shell: every number must
   come from a real RPC/table, or the UI must say "Not connected yet". */
const fs = require('fs'), assert = require('assert');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const pages = fs.readdirSync('.').filter(f => /^admin-.*\.html$/.test(f));
ok(pages.length === 18, '18 admin pages incl login, got ' + pages.length);
const files = pages.concat(['admin-db.js', 'lib/admin-shell.js', 'lib/admin-shell.css']);
const src = {};
for (const f of files) src[f] = fs.readFileSync(f, 'utf8');
const all = files.map(f => src[f]).join('\n');

// The exact fake values that used to ship (assembled so this test file
// itself does not contain them and trip a repo-wide grep).
const banned = [
  '99' + '.95%', '99' + '.87%', '2' + '.4 GB', '87' + '.4%',
  '2,' + '340', '>' + '847' + '<', '0' + '.2%', '0' + '.1%',
  'Just' + ' now', 'Net' + 'lify', 'All deployments' + ' active',
  'Responding' + ' normally', 'All tables' + ' operational',
  'admin-' + 'spark', 'decorate' + 'Kpis',
  'warnings' + '24h', 'failed' + 'Calls', 'failed' + 'Queries',
  'active' + 'Sessions', 'requests' + 'PerMin', 'cache' + 'HitRate',
  '80+' + ' business types'
];
for (const b of banned) ok(!all.includes(b), 'fake value gone: ' + b);

// No hardcoded numeric metric in static HTML (char counters 0/60, 0/160
// are real input counters and the only allowed exception).
for (const p of pages) {
  const hits = (src[p].match(/>[0-9][0-9,.]*%?</g) || [])
    .filter(h => h !== '>0<');
  ok(hits.length === 0, p + ' no hardcoded metric values: ' + hits.join(' '));
}
// No literal percentage/GB assigned to the DOM in admin scripts.
ok(!/textContent\s*=\s*['"][0-9.]+%/.test(all), 'no literal % textContent');
ok(!/Math\.random/.test(all), 'no Math.random in admin');

// Technical page: honest placeholders + real wiring.
const tech = src['admin-technical.html'];
ok((tech.match(/Not connected yet/g) || []).length >= 8, 'honest placeholders present');
ok(tech.includes('title="Not connected yet'), 'placeholder tooltip present');
ok(tech.includes('getTechnicalHealth()'), 'technical uses real probe');
ok(tech.includes('Checking…'), 'health cards start at Checking, not Operational');
ok(tech.includes('Not checked yet'), 'last check starts honest');
for (const id of ['errors24h', 'webhookTotal24h', 'failedWebhooks', 'webhookUnprocessed',
                  'auditActions24h', 'totalShops', 'activePaid', 'todaySignups', 'supportUnread'])
  ok(tech.includes('id="' + id + '"'), 'real row #' + id);

// Data layer: probes are real queries, null on failure (never invented).
const db = src['admin-db.js'];
ok(db.includes('async getTechnicalHealth()'), 'getTechnicalHealth exists');
ok(db.includes("from('webhook_events')"), 'webhook_events counted');
ok(db.includes("from('admin_audit_log')"), 'admin_audit_log counted');
ok(db.includes("rpc('admin_support_unread'"), 'support unread RPC');
ok(db.includes("rpc('admin_metrics'"), 'metrics RPC for latency/counts');
ok(!/uptime|sessions|cacheHit/i.test(db.split('getTechnicalHealth')[1].split('_mock')[0]
  .replace(/\/\/[^\n]*/g, '')), 'probe returns no uptime/session/cache invention');

// Support v2 untouched: real RPCs + demo only behind ?demo=1.
const sup = src['admin-support.html'];
ok(sup.includes('admin_support_list') && sup.includes('admin_support_reply'), 'support v2 RPCs intact');
ok(/demo=\/\[\?&\]\?demo=1\//.test(sup) || sup.includes('[?&]demo=1'), 'support demo gated by ?demo=1');

// Migration 111: real health RPC + error log, guarded.
const mig = fs.readFileSync('db/migrations/111_admin_health_error_log.sql', 'utf8');
for (const t of ['CREATE TABLE IF NOT EXISTS client_error_log',
                 'ENABLE ROW LEVEL SECURITY',
                 'REVOKE ALL ON client_error_log FROM anon, authenticated',
                 'FUNCTION log_client_error', 'FUNCTION admin_health(p_token text)',
                 'FUNCTION admin_client_errors(p_token text',
                 'admin_verify_token(p_token)', 'pg_database_size',
                 'pg_postmaster_start_time', 'pg_stat_activity', 'pg_stat_database',
                 'Asia/Kolkata', 'to_regclass'])
  ok(mig.includes(t), 'migration111: ' + t);
ok(!/CREATE POLICY[^;]*client_error_log/.test(mig), 'no direct-access policy on error log');
for (const t of ['shops_total','users_total','bills_today','revenue_today','revenue_month',
                 'mrr','subs_pending','client_errors_24h','support','webhook','audit'])
  ok(mig.includes("'" + t + "'"), 'admin_health returns ' + t);

// Client error hook: real reporting, privacy + volume guards.
const hook = fs.readFileSync('lib/client-error-hook.js', 'utf8');
for (const t of ['unhandledrejection', 'log_client_error', 'location.pathname',
                 'sbpReportError', 'keepalive'])
  ok(hook.includes(t), 'error hook: ' + t);
ok(!hook.includes('location.search') && !hook.includes('location.href'),
   'error hook sends path only, no query string');
ok(src['lib/admin-shell.js'].includes('client-error-hook.js'), 'hook on all admin pages');
for (const f of ['dashboard.html', 'billing.html'])
  ok(fs.readFileSync(f, 'utf8').includes('lib/client-error-hook.js'), 'hook in ' + f);
ok(db.includes("rpc('admin_health'"), 'data layer calls admin_health');
ok(db.includes("rpc('admin_client_errors'"), 'data layer calls admin_client_errors');
ok(tech.includes('migrationNote') && tech.includes('111_admin_health_error_log.sql'),
   'page explains when migration 111 is not run');
for (const id of ['dbSize','dbUptime','dbCacheHit','dbSessions','clientErrors24h',
                  'usersTotal','billsToday','revenueToday','revenueMonth','mrr',
                  'subsPending','openTickets','recentErrors'])
  ok(tech.includes('id="' + id + '"'), 'real row #' + id);

console.log('admin-honest: ' + n + ' assertions passed');
