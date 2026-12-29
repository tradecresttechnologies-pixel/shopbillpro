/* ShopBillPro Admin Phase C+D: shop 360 drawer, operations page,
   health alerts, real metrics sparkline. Demo only with ?demo=1 (labelled). */
(function(){
'use strict';
var DEMO=/[?&]demo=1/.test(location.search);
var page=(location.pathname.split('/').pop()||'').toLowerCase();
function esc(s){return window.adminEsc?adminEsc(s):String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function fmt(n){return '₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:0});}
function dt(d){return d?new Date(d).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'—';}
function db(){return window.AdminDB?AdminDB.getInstance():null;}
var demoHistory=Array.from({length:30},function(_,i){return{day:new Date(Date.now()-(29-i)*864e5).toISOString().slice(0,10),shops_total:40+i,shops_new:i%5,bills_count:20+((i*7)%35),bills_amount:9000+i*420,revenue:i%6?0:499,active_paid:8+Math.floor(i/6),support_open:i%4,source:'demo'};});
var DEMO_DATA={
 alerts:{alerts:[{severity:'warning',code:'support_unread',count:2,message:'Unread support messages',href:'admin-support.html'},{severity:'info',code:'subs_expiring_3d',count:1,message:'Subscriptions expiring within 3 days',href:'#billing'}],not_connected:['Supabase quota','edge function failures','website uptime']},
 history:demoHistory,
 billing:{pending_verification:2,pending_amount:998,pending_oldest_at:new Date(Date.now()-36*36e5).toISOString(),expiring_7d:1,expired_active:0,refunded_count:0,
  dunning:[{shop_name:'DEMO Sharma Medical Store',plan:'pro',amount:499,status:'pending_verification',created_at:new Date(Date.now()-36*36e5).toISOString()}],
  refunds:[{id:'demo-refund',amount:499,reason:'DEMO duplicate payment',status:'requested',created_at:new Date().toISOString()}]},
 flags:[{key:'pharmacy_public_page',description:'Public pharmacy page',enabled:true,rollout_pct:50,target_plan:'all',updated_by:'demo'}],
 shops:{total:2,rows:[{id:'00000000-0000-4000-8000-000000000001',name:'DEMO Sharma Medical Store',plan:'pro',bill_count:128,created_at:new Date().toISOString(),last_activity:new Date().toISOString()},{id:'00000000-0000-4000-8000-000000000002',name:'DEMO Gupta Kirana',plan:'free',bill_count:42,created_at:new Date().toISOString(),last_activity:new Date().toISOString()}]},
 actions:{total:1,rows:[{actor:'demo',action:'feature_flag.set',target:'pharmacy_public_page',status:'done',created_at:new Date().toISOString()}]},
 admins:{actor:'master-token',master_token_still_active:true,users:[]},
 push:{vapid_public_key:null,subscriptions:0,sender_connected:false,note:'Subscriptions are stored. Sending needs the admin-push-send edge function with VAPID private key in its secrets.'},
 shop360:{shop:{name:'DEMO Sharma Medical Store',plan:'pro',created_at:new Date().toISOString()},staff_active:2,bills_total:128,bills_30d:31,revenue_total:184500,last_bill_at:new Date().toISOString(),
  subscriptions:[{plan:'pro',amount:499,status:'active',billing_cycle:'monthly',created_at:new Date().toISOString()}],
  support:[{subject:'DEMO printer setup',status:'open',priority:'normal',admin_unread:1,created_at:new Date().toISOString()}],
  actions:[{actor:'demo',action:'plan.change',reason:'DEMO',status:'done',created_at:new Date().toISOString()}],refunds:[]}
};
function call(method,args,demoVal){
 if(DEMO)return Promise.resolve(demoVal);
 var d=db(); if(!d)return Promise.reject(new Error('Admin data layer not loaded'));
 return d[method].apply(d,args||[]);
}
/* Real sparkline: points come only from admin_metrics_daily rows. */
function sparkline(rows,key,label){
 var vals=(rows||[]).map(function(r){return Number(r[key]||0);});
 if(vals.length<2)return '<div class="cd-muted">Not enough history yet for '+esc(label)+' trend.</div>';
 var max=Math.max.apply(null,vals),min=Math.min.apply(null,vals),range=(max-min)||1;
 var pts=vals.map(function(v,i){return (i/(vals.length-1)*260).toFixed(1)+','+(44-((v-min)/range)*38).toFixed(1);}).join(' ');
 var delta=vals[vals.length-1]-vals[0];
 return '<div class="cd-spark"><div class="cd-spark-head"><span>'+esc(label)+' · '+vals.length+' days</span><strong class="'+(delta>=0?'cd-up':'cd-down')+'">'+(delta>=0?'+':'')+delta.toLocaleString('en-IN')+'</strong></div>'+
 '<svg viewBox="0 0 260 48" role="img" aria-label="'+esc(label)+' trend"><polyline points="'+pts+'" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg>'+
 '<div class="cd-muted">'+esc(rows[0].day)+' → '+esc(rows[rows.length-1].day)+' · source: '+(DEMO?'DEMO data':'admin_metrics_daily')+'</div></div>';
}
window.AdminCD={sparkline:sparkline,demo:DEMO};

/* ── Shop 360 drawer (any admin page) ── */
function ensureDrawer(){
 var el=document.getElementById('cd-drawer');
 if(el)return el;
 el=document.createElement('div');el.id='cd-drawer';el.className='cd-drawer-wrap';el.hidden=true;
 el.innerHTML='<div class="cd-drawer-scrim" data-close></div><aside class="cd-drawer" role="dialog" aria-label="Shop 360">'+
 '<div class="cd-drawer-head"><div><strong>Shop 360</strong><span id="cd-drawer-sub"></span></div><button type="button" class="admin-btn" data-close aria-label="Close">Close</button></div>'+
 '<div id="cd-drawer-body" class="cd-drawer-body">Loading…</div></aside>';
 document.body.appendChild(el);
 el.querySelectorAll('[data-close]').forEach(function(b){b.addEventListener('click',closeDrawer);});
 document.addEventListener('keydown',function(e){if(e.key==='Escape')closeDrawer();});
 return el;
}
function closeDrawer(){var el=document.getElementById('cd-drawer');if(el)el.hidden=true;document.body.classList.remove('cd-drawer-open');}
function row(k,v){return '<div class="cd-row"><span>'+esc(k)+'</span><strong>'+esc(v==null||v===''?'—':v)+'</strong></div>';}
window.AdminCD.openShop360=function(shopId){
 var el=ensureDrawer();el.hidden=false;document.body.classList.add('cd-drawer-open');
 var body=document.getElementById('cd-drawer-body');body.innerHTML='Loading shop 360…';
 call('shop360',[shopId],DEMO_DATA.shop360).then(function(d){
  var s=d.shop||{};
  document.getElementById('cd-drawer-sub').textContent=(DEMO?'DEMO · ':'')+(s.name||shopId);
  body.innerHTML=
   '<div class="cd-kpis"><div><span>Plan</span><strong>'+esc((s.plan||'free').toUpperCase())+'</strong></div>'+
   '<div><span>Bills</span><strong>'+esc(d.bills_total||0)+'</strong></div>'+
   '<div><span>Revenue</span><strong>'+fmt(d.revenue_total)+'</strong></div>'+
   '<div><span>Staff</span><strong>'+esc(d.staff_active||0)+'</strong></div></div>'+
   row('Joined',dt(s.created_at))+row('Bills last 30 days',d.bills_30d)+row('Last bill',dt(d.last_bill_at))+
   (s.suspended?'<div class="cd-alert critical">Suspended'+(s.suspended_reason?': '+esc(s.suspended_reason):'')+'</div>':'')+
   '<h3>Subscriptions</h3>'+((d.subscriptions||[]).map(function(x){return row((x.plan||'')+' · '+dt(x.created_at),(x.status||'')+' · '+fmt(x.amount));}).join('')||'<p class="cd-muted">None</p>')+
   '<h3>Support</h3>'+(d.support===null?'<p class="cd-muted">Support table not connected.</p>':((d.support||[]).map(function(t){return row(t.subject,(t.status||'')+(t.admin_unread?' · '+t.admin_unread+' unread':''));}).join('')||'<p class="cd-muted">No tickets</p>'))+
   '<h3>Refunds</h3>'+((d.refunds||[]).map(function(r){return row(fmt(r.amount)+' · '+r.reason,r.status);}).join('')||'<p class="cd-muted">None</p>')+
   '<h3>Timeline (audited actions)</h3>'+((d.actions||[]).map(function(a){return '<div class="cd-timeline"><strong>'+esc(a.action)+'</strong><span>'+esc(a.actor)+' · '+dt(a.created_at)+(a.reason?' · '+esc(a.reason):'')+'</span></div>';}).join('')||'<p class="cd-muted">No audited actions yet.</p>')+
   '<h3>Support actions</h3><div class="cd-actions">'+
   '<button type="button" class="admin-btn" data-act="resend_confirmation">Request email resend</button>'+
   '<a class="admin-btn" href="admin-support.html">Open Support Inbox</a>'+
   '<a class="admin-btn" href="admin-users.html">Plan / Suspend</a></div>'+
   '<p class="cd-muted">Email resend is recorded as a request with audit. It is not sent until the auth-email sender is connected.</p>'+
   '<div id="cd-action-msg" role="status"></div>';
  body.querySelector('[data-act]').addEventListener('click',function(){
   var msg=document.getElementById('cd-action-msg');
   if(DEMO){msg.textContent='DEMO: request would be audit-logged.';return;}
   db().logAction('support.resend_confirmation',shopId,s.name||shopId,'Requested from Shop 360','requested',{})
    .then(function(){msg.textContent='Request recorded in audit log. Not sent yet — sender not connected.';})
    .catch(function(e){msg.textContent=e.message;});
  });
 }).catch(function(e){body.innerHTML='<div class="admin-error-state">'+esc(e.message)+'</div>';});
};

/* ── Health alerts + sparkline injection on dashboard/technical ── */
function injectDashboard(){
 if(page!=='admin-dashboard.html'&&page!=='admin-dashboard'&&page!=='admin-technical.html'&&page!=='admin-technical')return;
 var main=document.querySelector('.main-content');if(!main||document.getElementById('cd-home'))return;
 var box=document.createElement('section');box.id='cd-home';box.className='cd-panel';
 box.innerHTML='<div class="cd-panel-head"><h2>Health alerts & real trend</h2><a class="admin-btn" href="admin-operations.html">Operations</a></div><div id="cd-home-body">Loading…</div>';
 main.appendChild(box);
 Promise.allSettled([call('healthAlerts',[],DEMO_DATA.alerts),call('metricsHistory',[30],DEMO_DATA.history)])
 .then(function(r){
  var body=document.getElementById('cd-home-body');var html='';
  if(r[0].status==='fulfilled'){var a=r[0].value.alerts||[];
   html+=a.length?a.map(function(x){return '<a class="cd-alert '+esc(x.severity)+'" href="'+esc(x.href||'#')+'"><strong>'+esc(x.count)+'</strong> '+esc(x.message)+'</a>';}).join('')
        :'<div class="cd-alert ok">No active health alerts.</div>';
  }else html+='<div class="cd-alert warning">'+esc(r[0].reason.message)+'</div>';
  if(r[1].status==='fulfilled')html+='<div class="cd-grid2">'+sparkline(r[1].value,'shops_total','Total shops')+sparkline(r[1].value,'bills_count','Bills per day')+'</div>';
  else html+='<div class="cd-alert warning">'+esc(r[1].reason.message)+'</div>';
  body.innerHTML=html;
 });
}

/* ── Operations page ── */
var shopPage={offset:0,limit:10,search:'',plan:'all',total:0};
function section(id,title,sub){return '<section class="cd-panel" id="'+id+'"><div class="cd-panel-head"><div><h2>'+esc(title)+'</h2><p>'+esc(sub)+'</p></div></div><div id="'+id+'-body">Loading…</div></section>';}
function setBody(id,html){var el=document.getElementById(id+'-body');if(el)el.innerHTML=html;}
function errHtml(e){return '<div class="admin-error-state">'+esc(e&&e.message||e)+'</div>';}
function loadAlerts(){return call('healthAlerts',[],DEMO_DATA.alerts).then(function(d){
 setBody('alerts',((d.alerts||[]).map(function(x){return '<a class="cd-alert '+esc(x.severity)+'" href="'+esc(x.href||'#')+'"><strong>'+esc(x.count)+'</strong> '+esc(x.message)+'</a>';}).join('')||'<div class="cd-alert ok">No active health alerts.</div>')+
 '<p class="cd-muted">Not connected yet: '+esc((d.not_connected||[]).join(', '))+'. No alert is shown for those instead of a fake OK.</p>');
}).catch(function(e){setBody('alerts',errHtml(e));});}
function loadMetrics(){return call('metricsHistory',[30],DEMO_DATA.history).then(function(rows){
 setBody('metrics','<div class="cd-grid2">'+sparkline(rows,'shops_total','Total shops')+sparkline(rows,'bills_count','Bills per day')+
 sparkline(rows,'revenue','Revenue per day (₹)')+sparkline(rows,'shops_new','New shops per day')+'</div>'+
 '<div class="cd-actions"><button type="button" class="admin-btn" id="cd-snapshot">Snapshot today now</button>'+
 '<button type="button" class="admin-btn" id="cd-cache">Check metrics cache</button><span id="cd-metrics-msg"></span></div>'+
 '<p class="cd-muted">History is backfilled from real created_at dates in migration 112, then daily snapshots. Schedule admin_snapshot_metrics daily (pg_cron/Supabase scheduled function) — until then use Snapshot today.</p>');
 document.getElementById('cd-snapshot').addEventListener('click',function(){
  if(DEMO){document.getElementById('cd-metrics-msg').textContent='DEMO only.';return;}
  db().snapshotMetrics().then(function(){loadMetrics();}).catch(function(e){document.getElementById('cd-metrics-msg').textContent=e.message;});});
 document.getElementById('cd-cache').addEventListener('click',function(){
  if(DEMO){document.getElementById('cd-metrics-msg').textContent='DEMO: cache RPC not called.';return;}
  db().metricsCached(60).then(function(d){document.getElementById('cd-metrics-msg').textContent=(d.cached?'Cached':'Fresh')+' · '+dt(d.captured_at)+(d.stale?' · STALE (backend failed)':'');})
  .catch(function(e){document.getElementById('cd-metrics-msg').textContent=e.message;});});
}).catch(function(e){setBody('metrics',errHtml(e));});}
function loadShops(){return call('listShopsPage',[{search:shopPage.search,plan:shopPage.plan,limit:shopPage.limit,offset:shopPage.offset}],DEMO_DATA.shops).then(function(d){
 shopPage.total=d.total||0;
 var from=shopPage.total?shopPage.offset+1:0,to=Math.min(shopPage.offset+shopPage.limit,shopPage.total);
 setBody('shops','<form id="cd-shop-form" class="cd-form"><input name="search" placeholder="Search shop name (server)" value="'+esc(shopPage.search)+'">'+
 '<select name="plan"><option value="all">All plans</option>'+['free','pro','business'].map(function(p){return '<option '+(shopPage.plan===p?'selected':'')+'>'+p+'</option>';}).join('')+'</select>'+
 '<button class="admin-btn" type="submit">Search</button></form>'+
 '<div class="admin-table-wrap"><table><thead><tr><th>Shop</th><th>Plan</th><th>Bills</th><th>Joined</th><th>Last activity</th><th></th></tr></thead><tbody>'+
 (d.rows||[]).map(function(s){return '<tr><td data-label="Shop"><strong>'+esc(s.name)+'</strong></td><td data-label="Plan">'+esc(s.plan||'free')+'</td><td data-label="Bills">'+esc(s.bill_count||0)+'</td><td data-label="Joined">'+dt(s.created_at)+'</td><td data-label="Last activity">'+dt(s.last_activity)+'</td><td><button type="button" class="admin-btn" data-shop360="'+esc(s.id)+'">Shop 360</button></td></tr>';}).join('')+
 '</tbody></table></div><div class="cd-actions"><button type="button" class="admin-btn" id="cd-prev" '+(shopPage.offset<=0?'disabled':'')+'>Previous</button>'+
 '<span>Showing '+from+'–'+to+' of '+shopPage.total+' (server pagination)</span>'+
 '<button type="button" class="admin-btn" id="cd-next" '+(to>=shopPage.total?'disabled':'')+'>Next</button></div>');
 document.getElementById('cd-shop-form').addEventListener('submit',function(e){e.preventDefault();var f=new FormData(e.target);shopPage.search=f.get('search');shopPage.plan=f.get('plan');shopPage.offset=0;loadShops();});
 document.getElementById('cd-prev').addEventListener('click',function(){shopPage.offset=Math.max(0,shopPage.offset-shopPage.limit);loadShops();});
 document.getElementById('cd-next').addEventListener('click',function(){shopPage.offset+=shopPage.limit;loadShops();});
 document.querySelectorAll('[data-shop360]').forEach(function(b){b.addEventListener('click',function(){AdminCD.openShop360(b.getAttribute('data-shop360'));});});
}).catch(function(e){setBody('shops',errHtml(e));});}
function loadBilling(){return call('billingOverview',[],DEMO_DATA.billing).then(function(d){
 setBody('billing','<div class="cd-kpis"><div><span>Pending verification</span><strong>'+esc(d.pending_verification)+'</strong></div>'+
 '<div><span>Pending amount</span><strong>'+fmt(d.pending_amount)+'</strong></div>'+
 '<div><span>Expiring 7 days</span><strong>'+esc(d.expiring_7d)+'</strong></div>'+
 '<div><span>Expired but active</span><strong>'+esc(d.expired_active)+'</strong></div></div>'+
 '<h3>Dunning queue</h3>'+((d.dunning||[]).map(function(x){return row((x.shop_name||x.shop_id||'Shop')+' · '+(x.plan||''),x.status+' · '+fmt(x.amount)+' · '+dt(x.created_at));}).join('')||'<p class="cd-muted">Queue empty.</p>')+
 '<h3>Refund requests</h3>'+((d.refunds||[]).map(function(r){return '<div class="cd-row"><span>'+fmt(r.amount)+' · '+esc(r.reason)+'<br><small>'+dt(r.created_at)+'</small></span><strong>'+esc(r.status)+'</strong>'+
 (r.status==='requested'?'<button type="button" class="admin-btn" data-refund-approve="'+esc(r.id)+'">Approve</button>':'')+
 (r.status==='approved'?'<button type="button" class="admin-btn" data-refund-process="'+esc(r.id)+'">Mark processed</button>':'')+'</div>';}).join('')||'<p class="cd-muted">No refund requests.</p>')+
 '<form id="cd-refund-form" class="cd-form"><input name="shop" placeholder="Shop UUID" required><input name="amount" type="number" min="1" step="0.01" placeholder="Amount ₹" required>'+
 '<input name="reason" placeholder="Reason" required><button class="admin-btn" type="submit">Request refund</button></form>'+
 '<p class="cd-muted">Refund workflow records decision + gateway reference. It does not move money — do the refund in Razorpay/UPI, then Mark processed with that reference.</p><div id="cd-billing-msg"></div>');
 function bind(sel,fn){document.querySelectorAll(sel).forEach(function(b){b.addEventListener('click',function(){fn(b);});});}
 bind('[data-refund-approve]',function(b){if(DEMO)return demoMsg('cd-billing-msg');db().setRefundStatus(b.getAttribute('data-refund-approve'),'approved').then(loadBilling).catch(showErr('cd-billing-msg'));});
 bind('[data-refund-process]',function(b){var ref=prompt('Gateway refund reference (required):');if(!ref)return;if(DEMO)return demoMsg('cd-billing-msg');db().setRefundStatus(b.getAttribute('data-refund-process'),'processed',ref).then(loadBilling).catch(showErr('cd-billing-msg'));});
 document.getElementById('cd-refund-form').addEventListener('submit',function(e){e.preventDefault();if(DEMO)return demoMsg('cd-billing-msg');var f=new FormData(e.target);
  db().createRefund(f.get('shop'),null,Number(f.get('amount')),f.get('reason')).then(loadBilling).catch(showErr('cd-billing-msg'));});
}).catch(function(e){setBody('billing',errHtml(e));});}
function demoMsg(id){document.getElementById(id).textContent='DEMO only — nothing saved.';}
function showErr(id){return function(e){document.getElementById(id).textContent=e.message;};}
function loadFlags(){return call('listFlags',[],DEMO_DATA.flags).then(function(flags){
 setBody('flags',((flags||[]).map(function(f){return '<div class="cd-row"><span><strong>'+esc(f.key)+'</strong><br><small>'+esc(f.description||'')+' · target '+esc(f.target_plan)+' · updated by '+esc(f.updated_by||'—')+'</small></span>'+
 '<strong>'+(f.enabled?esc(f.rollout_pct)+'% rollout':'OFF')+'</strong></div>';}).join('')||'<p class="cd-muted">No server flags yet. Old Features page flags were browser-local; create the real one below.</p>')+
 '<form id="cd-flag-form" class="cd-form"><input name="key" placeholder="flag_key" required pattern="[a-z0-9_.-]{2,80}"><input name="desc" placeholder="Description">'+
 '<label>Rollout <input name="rollout" type="range" min="0" max="100" value="0" oninput="this.nextElementSibling.textContent=this.value+\'%\'"><span>0%</span></label>'+
 '<select name="target"><option>all</option><option>free</option><option>pro</option><option>business</option></select>'+
 '<label><input name="enabled" type="checkbox"> Enabled</label><button class="admin-btn" type="submit">Save flag</button></form>'+
 '<p class="cd-muted">App check: get_feature_flag(key, shop_id) — deterministic per shop, same shop stays in/out at a given %.</p><div id="cd-flag-msg"></div>');
 document.getElementById('cd-flag-form').addEventListener('submit',function(e){e.preventDefault();if(DEMO)return demoMsg('cd-flag-msg');var f=new FormData(e.target);
  db().setFlag(f.get('key'),f.get('desc'),!!f.get('enabled'),Number(f.get('rollout')),f.get('target')).then(loadFlags).catch(showErr('cd-flag-msg'));});
}).catch(function(e){setBody('flags',errHtml(e));});}
function loadActions(){return call('listActions',[{limit:15}],DEMO_DATA.actions).then(function(d){
 setBody('actions',((d.rows||[]).map(function(a){return '<div class="cd-timeline"><strong>'+esc(a.action)+'</strong><span>'+esc(a.actor)+' · '+dt(a.created_at)+' · '+esc(a.status)+(a.reason?' · '+esc(a.reason):'')+'</span></div>';}).join('')||'<p class="cd-muted">No audited support actions yet.</p>'));
}).catch(function(e){setBody('actions',errHtml(e));});}
function loadAdmins(){return call('listAdminUsers',[],DEMO_DATA.admins).then(function(d){
 setBody('admins','<div class="cd-alert warning">Dual-run: master token is still active. Retire it only after per-person login + 2FA are proven for one week.</div>'+
 row('You are acting as',d.actor)+
 ((d.users||[]).map(function(u){return row((u.email||u.user_id)+' · '+u.role,(u.is_active?'active':'inactive')+' · 2FA '+(u.totp_enabled?'on':'off'));}).join('')||'<p class="cd-muted">No per-person admins yet.</p>')+
 '<form id="cd-admin-form" class="cd-form"><input name="uuid" placeholder="Supabase Auth user UUID" required><input name="email" type="email" placeholder="Email">'+
 '<select name="role"><option>admin</option><option>support</option><option>viewer</option></select>'+
 '<label><input name="active" type="checkbox" checked> Active</label><button class="admin-btn" type="submit">Save admin user</button></form>'+
 '<p class="cd-muted">Create the person first in Supabase Dashboard → Authentication → Add user, copy UUID here. 2FA (TOTP) is enrolled by that person in Supabase Auth MFA after first login; totp_enabled is shown, not faked.</p><div id="cd-admin-msg"></div>');
 document.getElementById('cd-admin-form').addEventListener('submit',function(e){e.preventDefault();if(DEMO)return demoMsg('cd-admin-msg');var f=new FormData(e.target);
  db().upsertAdminUser(f.get('uuid'),f.get('email'),f.get('role'),!!f.get('active')).then(loadAdmins).catch(showErr('cd-admin-msg'));});
}).catch(function(e){setBody('admins',errHtml(e));});}
function loadPush(){return call('pushStatus',[],DEMO_DATA.push).then(function(d){
 setBody('push',row('VAPID public key',d.vapid_public_key?'Set':'Not set')+row('Stored subscriptions',d.subscriptions)+
 row('Sender connected',d.sender_connected?'Yes':'No')+'<p class="cd-muted">'+esc(d.note||'')+'</p>'+
 '<div class="cd-actions"><button type="button" class="admin-btn" id="cd-push-enable">Enable push on this device</button><span id="cd-push-msg"></span></div>'+
 '<form id="cd-vapid-form" class="cd-form"><input name="key" placeholder="VAPID public key (master token only)"><button class="admin-btn" type="submit">Save public key</button></form>'+
 '<p class="cd-muted">Private VAPID key goes only in edge-function secrets, never here or in the database.</p>');
 document.getElementById('cd-push-enable').addEventListener('click',function(){enablePush(d.vapid_public_key);});
 document.getElementById('cd-vapid-form').addEventListener('submit',function(e){e.preventDefault();if(DEMO)return demoMsg('cd-push-msg');var f=new FormData(e.target);
  db().setVapidPublic(f.get('key')).then(loadPush).catch(showErr('cd-push-msg'));});
}).catch(function(e){setBody('push',errHtml(e));});}
function urlB64ToU8(s){var pad='='.repeat((4-s.length%4)%4);var b=(s+pad).replace(/-/g,'+').replace(/_/g,'/');var raw=atob(b);return Uint8Array.from(raw,function(c){return c.charCodeAt(0);});}
function enablePush(vapid){
 var msg=document.getElementById('cd-push-msg');
 if(DEMO){msg.textContent='DEMO only.';return;}
 if(!vapid){msg.textContent='Set VAPID public key first.';return;}
 if(!('serviceWorker' in navigator)||!('PushManager' in window)){msg.textContent='Push not supported on this browser.';return;}
 navigator.serviceWorker.ready.then(function(reg){
  return Notification.requestPermission().then(function(p){
   if(p!=='granted')throw new Error('Notification permission denied');
   return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64ToU8(vapid)});
  });
 }).then(function(sub){
  var j=sub.toJSON();
  return db().savePushSubscription(j.endpoint,j.keys,navigator.userAgent);
 }).then(function(){msg.textContent='Subscribed and stored. Sending starts when edge sender + VAPID private secret are deployed.';loadPush();})
 .catch(function(e){msg.textContent=e.message;});
}
function initOperations(){
 var root=document.getElementById('cd-root');if(!root)return;
 root.innerHTML=(DEMO?'<div class="cd-alert warning">DEMO MODE — sample data, nothing is saved.</div>':'')+
  section('alerts','Health alerts','Real thresholds. No fake OK for unconnected sources.')+
  section('metrics','Metrics history','Real daily series for sparklines + 60-second metrics cache.')+
  section('shops','Shops — server pagination','Search and paging happen in the database. Open Shop 360 drawer.')+
  section('billing','Billing, refunds & dunning','Pending, expiring, refund workflow with audit.')+
  section('flags','Feature flags','Server flags with rollout % and plan targeting.')+
  section('actions','Support action audit','Who did what, when, why.')+
  section('admins','Per-person admin (dual-run)','Master token stays until new login is proven.')+
  section('push','Push notifications','VAPID structure, honest sender state.');
 loadAlerts();loadMetrics();loadShops();loadBilling();loadFlags();loadActions();loadAdmins();loadPush();
}
function init(){injectDashboard();initOperations();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
