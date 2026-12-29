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
ok(!eng.includes("code: 'support'"),'support moved out of sidebar to Settings');
const settings=fs.readFileSync('settings.html','utf8');
ok(settings.includes('id="support-section"')&&settings.indexOf('support-section')<settings.indexOf('About ShopBill Pro'),'support in Settings before About');
ok(!fs.readFileSync('dashboard.html','utf8').includes('supportWidget'),'no floating widget dashboard');
const shell=fs.readFileSync('lib/admin-shell.js','utf8');
ok(shell.includes('admin-support.html')&&shell.includes('Support Inbox'),'admin nav');
ok(shell.includes('admin_support_unread'),'admin unread badge');
for(const f of ['support.html','admin-support.html','settings.html']){
  const h=fs.readFileSync(f,'utf8');ok(h.includes('support')||h.includes('Support'),f+' wired');}
const css=fs.readFileSync('lib/support-chat.css','utf8');
ok(css.includes('@media(max-width:768px)'),'mobile layout');
ok(css.includes('min-height:44px')&&css.includes('min-height:46px'),'touch targets');
const adm=fs.readFileSync('admin-support.html','utf8');
ok(adm.includes('@media(max-width:900px)'),'admin responsive');
ok(adm.includes('admin_support_reply')&&adm.includes('admin_support_set_status'),'admin reply/status');
console.log('support-chat: '+n+' assertions passed');

ok(css.includes('[hidden]{display:none!important}'),'panel hidden fix');
const js=fs.readFileSync('lib/support-chat.js','utf8');
ok(js.includes('resolveShop')&&js.includes('Sending'),'robust submit');
