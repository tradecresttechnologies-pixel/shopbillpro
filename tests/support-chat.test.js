const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++};
const S=require('../lib/support-chat.js');
ok(S.esc('<b>"x"</b>')==='&lt;b&gt;&quot;x&quot;&lt;/b&gt;','esc');
ok(S.validateTicket('ab','hello'),'short subject rejected');
ok(!S.validateTicket('Billing problem','Total is wrong'),'valid ticket');
ok(S.validateMessage(''),'empty message rejected');
ok(S.validateMessage('hi','http://x.com/a.png'),'non-https attachment rejected');
ok(!S.validateMessage('hi','https://x.com/a.png'),'https attachment ok');
ok(S.unreadTotal([{user_unread:2},{user_unread:3},{}])===5,'unread total');
ok(S.sortTickets([{last_message_at:'2026-01-01'},{last_message_at:'2026-01-02'}])[0].last_message_at==='2026-01-02','sort newest');
ok(S.statusLabel('pending')==='Waiting for you','status label');
const sql=fs.readFileSync('db/migrations/110_support_chat.sql','utf8');
for(const t of ['support_tickets','support_messages','admin_support_list','admin_support_reply','admin_support_unread','admin_verify_token','ENABLE ROW LEVEL SECURITY','shop_users','supabase_realtime'])
  ok(sql.includes(t),'sql '+t);
ok(!/GRANT[^;]*TO anon[^;]*support_(tickets|messages)/.test(sql),'no anon table grant');
const eng=fs.readFileSync('lib/sidebar-engine.js','utf8');
ok(eng.includes("href: 'support.html'"),'universal sidebar support');
const shell=fs.readFileSync('lib/admin-shell.js','utf8');
ok(shell.includes('admin-support.html')&&shell.includes('Support Inbox'),'admin nav');
ok(shell.includes('admin_support_unread'),'admin unread badge');
for(const f of ['support.html','admin-support.html','dashboard.html','pharmacy.html']){
  const h=fs.readFileSync(f,'utf8');ok(h.includes('support-chat')||h.includes('Support Inbox'),f+' wired');}
const css=fs.readFileSync('lib/support-chat.css','utf8');
ok(css.includes('@media(max-width:768px)'),'mobile layout');
ok(css.includes('min-height:44px')&&css.includes('min-height:46px'),'touch targets');
const adm=fs.readFileSync('admin-support.html','utf8');
ok(adm.includes('@media(max-width:900px)'),'admin responsive');
ok(adm.includes('admin_support_reply')&&adm.includes('admin_support_set_status'),'admin reply/status');
console.log('support-chat: '+n+' assertions passed');
