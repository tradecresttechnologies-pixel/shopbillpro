const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++};
const P=require('../lib/push-client.js');
ok(P.urlB64ToU8('AQID').join(',')==='1,2,3','vapid b64 decode');
const sql=fs.readFileSync('db/migrations/113_push_notifications.sql','utf8');
for(const t of ['push_subscriptions','push_send_log','get_vapid_public_key','save_push_subscription','admin_push_log','ENABLE ROW LEVEL SECURITY','shop_access_denied','admin_push_subscriptions'])
  ok(sql.includes(t),'sql '+t);
ok(!/VAPID_PRIVATE/.test(sql),'no private key in sql');
const edge=fs.readFileSync('supabase/functions/push-send/index.ts','utf8');
for(const t of ['web-push','setVapidDetails','sendNotification','admin_verify_token','support_reply','support_new','no_subscribers','push_send_log','404','410','not_connected'])
  ok(edge.includes(t),'edge '+t);
ok(!edge.includes('sender_not_implemented'),'stub gone');
const adm=fs.readFileSync('admin-notifications.html','utf8');
ok(adm.includes('db.sendNotification(title, message, type, target, priority)'),'target+priority passed');
ok(!adm.includes('alert(`✓ Notification sent'),'fake alert gone');
ok(adm.includes('push-send')&&adm.includes('pushTestBtn')&&adm.includes('loadPushStatus'),'admin push UI');
const sup=fs.readFileSync('admin-support.html','utf8');
ok(sup.includes("action:'support_reply'"),'support reply push');
const chat=fs.readFileSync('lib/support-chat.js','utf8');
ok(chat.includes('notifyAdmins')&&chat.includes('support_new'),'user message pushes admins');
const sw=fs.readFileSync('service-worker.js','utf8');
ok(sw.includes('data.url')&&sw.includes('data.tag'),'user SW generic payload');
const set=fs.readFileSync('settings.html','utf8');
ok(set.includes('push-toggle-row')&&set.includes('lib/push-client.js'),'settings toggle');
ok(set.indexOf('push-toggle-row')<set.indexOf('About ShopBill Pro'),'toggle before About');
const shp=fs.readFileSync('support.html','utf8');
ok(shp.includes('push-enable-btn'),'support banner');
console.log('push-notifications: '+n+' assertions passed');
