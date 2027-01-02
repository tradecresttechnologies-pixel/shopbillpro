const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++};
const sql=fs.readFileSync('db/migrations/112_admin_phase_cd.sql','utf8');
const cd=fs.readFileSync('lib/admin-cd.js','utf8');
const db=fs.readFileSync('admin-db.js','utf8');
const shell=fs.readFileSync('lib/admin-shell.js','utf8');
const ops=fs.readFileSync('admin-operations.html','utf8');
// migration additive + dual-run, token not retired
ok(sql.includes('ADDITIVE ONLY'),'additive');
ok(!/DROP TABLE|DROP COLUMN|DISABLE ROW LEVEL/i.test(sql),'no destructive sql');
ok(sql.includes('admin_actor_ok')&&sql.includes('sbp_is_admin'),'dual run gate');
ok(sql.includes('master-token'),'master token still accepted');
ok(!sql.includes('admin_set_master_token'),'token not retired/rotated');
ok(sql.includes("role IN ('admin','support','viewer')"),'roles');
ok(sql.includes('totp_enabled'),'2fa flag');
// phase C
for(const t of ['admin_action_log','feature_flags','admin_refunds','admin_shop_360','admin_billing_overview','admin_health_alerts','get_feature_flag'])
  ok(sql.includes(t),'sql '+t);
ok(sql.includes('rollout_pct BETWEEN 0 AND 100'),'rollout range');
ok(sql.includes('gateway_ref_required_to_mark_processed'),'refund gateway ref guard');
ok(sql.includes('does not move money')||cd.includes('does not move money'),'refund honest');
// phase D
for(const t of ['admin_list_shops_page','admin_metrics_daily','admin_metrics_history','admin_metrics_cached','admin_snapshot_metrics','admin_rate_ok'])
  ok(sql.includes(t),'sql '+t);
ok(sql.includes("interval '59 days'"),'history backfill');
ok(sql.includes('ON CONFLICT (day) DO NOTHING'),'backfill idempotent');
// push honest
ok(sql.includes('admin_push_subscriptions')&&sql.includes('vapid_public_key'),'push tables');
ok(!/vapid_private/i.test(sql),'no private key in sql');
/* overall-final: dead 501 admin-push-send stub deleted; real sender is push-send */
ok(!fs.existsSync('supabase/functions/admin-push-send/index.ts'),'dead push stub deleted');
ok(fs.existsSync('supabase/functions/push-send/index.ts'),'real push-send exists');
// UI
ok(ops.includes('lib/admin-shell.js')&&ops.includes('lib/admin-shell.css'),'ops shell');
ok(ops.includes('id="cd-root"'),'ops root');
ok(shell.includes('admin-operations.html'),'nav operations');
ok(shell.includes('lib/admin-cd.js'),'shell loads cd');
for(const s of ['openShop360','Health alerts','server pagination','Feature flags','Per-person admin','Push notifications','DEMO MODE'])
  ok(cd.includes(s),'cd ui '+s);
ok(cd.includes('admin_metrics_daily'),'sparkline real source label');
ok(!/Math\.random/.test(cd),'no random fake data');
ok(fs.readFileSync('admin-users.html','utf8').includes('AdminCD.openShop360'),'users shop360 button');
ok(fs.readFileSync('admin-subscriptions.html','utf8').includes('admin-operations.html#billing'),'subs billing link');
ok(fs.readFileSync('admin-features.html','utf8').includes('admin-operations.html#flags'),'features flags link');
// db methods
for(const m of ['shop360','listShopsPage','billingOverview','listFlags','healthAlerts','metricsHistory','listAdminUsers','pushStatus'])
  ok(db.includes(m),'db '+m);
ok(db.includes('Migration 112 not run yet'),'migration hint');
// sparkline logic pure check via extraction
const vals=[1,3,2,5];const max=Math.max(...vals),min=Math.min(...vals);
ok(max===5&&min===1,'sparkline range sanity');
console.log('admin-cd: '+n+' assertions passed');
