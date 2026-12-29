/* ShopBillPro direct support chat — user side.
   Floating widget (dashboard/pharmacy) + full page (support.html).
   Data: support_tickets/support_messages via window._sb + RLS.
   Realtime channel when available, 15s polling fallback always on. */
(function (root) {
  'use strict';
  function esc(s){return (s==null?'':String(s)).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  var STATUSES=['open','pending','closed'], PRIORITIES=['low','normal','high','urgent'];
  function statusLabel(s){return {open:'Open',pending:'Waiting for you',closed:'Closed'}[s]||'Open';}
  function validateTicket(subject,body){
    if(!subject||subject.trim().length<3) return 'Please enter a subject (at least 3 characters).';
    if(subject.trim().length>160) return 'Subject is too long (160 characters maximum).';
    if(!body||!body.trim()) return 'Please write your message.';
    if(body.length>4000) return 'Message is too long (4000 characters maximum).';
    return null;
  }
  function validateMessage(body,url){
    if(!body||!body.trim()) return 'Please write your message.';
    if(body.length>4000) return 'Message is too long (4000 characters maximum).';
    if(url&&!/^https:\/\//.test(url)) return 'Attachment link must start with https://';
    return null;
  }
  function unreadTotal(tickets){return (tickets||[]).reduce(function(a,t){return a+(+t.user_unread||0);},0);}
  function sortTickets(t){return (t||[]).slice().sort(function(a,b){return new Date(b.last_message_at)-new Date(a.last_message_at);});}
  var api={esc:esc,STATUSES:STATUSES,PRIORITIES:PRIORITIES,statusLabel:statusLabel,
    validateTicket:validateTicket,validateMessage:validateMessage,unreadTotal:unreadTotal,sortTickets:sortTickets};
  if(typeof module!=='undefined'&&module.exports){module.exports=api;return;}
  root.SBPSupport=api;
  if(typeof document==='undefined')return;

  var demo=/[?&]demo=1/.test(location.search);
  var state={tickets:[],active:null,messages:[],open:false,poll:null};
  var DEMO=[{id:'d1',subject:'GST bill total is not matching',status:'pending',priority:'high',user_unread:1,last_message_at:new Date().toISOString()},
            {id:'d2',subject:'How to add a new staff member?',status:'closed',priority:'normal',user_unread:0,last_message_at:new Date(Date.now()-864e5).toISOString()}];
  var DEMO_MSG=[{sender_type:'user',body:'My GST bill total is not matching the item total. Please help.',created_at:new Date(Date.now()-36e5).toISOString()},
                {sender_type:'admin',body:'Hello, please share the bill number and we will check it right away.',created_at:new Date(Date.now()-18e5).toISOString()}];

  function shopId(){try{var s=JSON.parse(localStorage.getItem('sbp_shop')||'{}');return localStorage.getItem('sbp_shop_id')||s.id||null;}catch(e){return null;}}
  function sb(){return root._sb||null;}
  function el(html){var d=document.createElement('div');d.innerHTML=html;return d.firstElementChild;}

  function mount(mode){
    if(document.querySelector('.sbp-support-root'))return;
    var host = mode==='page' ? document.getElementById('support-app') : document.body;
    if(!host)return;
    var rootEl=el('<div class="sbp-support-root '+(mode==='page'?'page':'widget')+'"></div>');
    rootEl.innerHTML=
      (mode==='page'?'':'<button type="button" class="sbp-support-fab" aria-label="Open support chat">Support<span class="sbp-support-badge" hidden></span></button>')+
      '<section class="sbp-support-panel" '+(mode==='page'?'':'hidden')+' aria-label="Support chat">'+
      '<header><div><strong>Support</strong><small>Chat directly with the ShopBillPro team</small></div>'+
      (mode==='page'?'':'<button type="button" class="sbp-support-close" aria-label="Close support chat">×</button>')+'</header>'+
      '<div class="sbp-support-body"><div class="sbp-support-list"></div><div class="sbp-support-thread"></div></div>'+
      '</section>';
    host.appendChild(rootEl);
    var fab=rootEl.querySelector('.sbp-support-fab'),panel=rootEl.querySelector('.sbp-support-panel');
    if(fab)fab.onclick=function(){state.open=!state.open;panel.hidden=!state.open;if(state.open)refresh(rootEl);};
    var close=rootEl.querySelector('.sbp-support-close');
    if(close)close.onclick=function(){state.open=false;panel.hidden=true;};
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&state.open){state.open=false;panel.hidden=true;}});
    renderList(rootEl);renderThread(rootEl);
    refresh(rootEl);
    state.poll=setInterval(function(){if(mode==='page'||state.open)refresh(rootEl,true);},15000);
    // Realtime (best effort; polling above is the fallback)
    try{var c=sb();if(c&&c.channel&&shopId()){c.channel('support-'+shopId())
      .on('postgres_changes',{event:'*',schema:'public',table:'support_messages',filter:'shop_id=eq.'+shopId()},
        function(){refresh(rootEl,true);}).subscribe();}}catch(e){}
  }

  function badge(rootEl){var b=rootEl.querySelector('.sbp-support-badge');if(!b)return;
    var n=unreadTotal(state.tickets);b.hidden=!n;b.textContent=n>9?'9+':n;}

  function renderList(rootEl){
    var list=rootEl.querySelector('.sbp-support-list');if(!list)return;
    var html='<button type="button" class="sbp-support-new">+ New conversation</button>';
    if(!state.tickets.length)html+='<p class="sbp-support-empty">No conversations yet. Start a new conversation and our team will reply here.</p>';
    sortTickets(state.tickets).forEach(function(t){
      html+='<button type="button" class="sbp-support-item'+(state.active&&state.active.id===t.id?' active':'')+'" data-id="'+esc(t.id)+'">'+
        '<span class="sbp-support-subject">'+esc(t.subject)+'</span>'+
        '<span class="sbp-support-meta"><em class="st-'+esc(t.status)+'">'+esc(statusLabel(t.status))+'</em>'+
        (t.priority==='high'||t.priority==='urgent'?'<em class="pr">'+esc(t.priority)+'</em>':'')+
        (+t.user_unread?'<b>'+t.user_unread+' new</b>':'')+'</span></button>';
    });
    list.innerHTML=html;
    list.querySelector('.sbp-support-new').onclick=function(){state.active=null;state.messages=[];renderList(rootEl);renderThread(rootEl,true);};
    list.querySelectorAll('[data-id]').forEach(function(b){b.onclick=function(){openTicket(rootEl,b.getAttribute('data-id'));};});
    badge(rootEl);
  }

  function renderThread(rootEl,isNew){
    var th=rootEl.querySelector('.sbp-support-thread');if(!th)return;
    if(isNew||!state.active){
      th.innerHTML='<form class="sbp-support-form"><h3>New conversation</h3>'+
        '<label>Subject<input name="subject" maxlength="160" placeholder="Example: Bill printing problem" required></label>'+
        '<label>Priority<select name="priority">'+PRIORITIES.map(function(p){return '<option'+(p==='normal'?' selected':'')+'>'+p+'</option>';}).join('')+'</select></label>'+
        '<label>Message<textarea name="body" rows="4" maxlength="4000" placeholder="Describe your problem clearly" required></textarea></label>'+
        '<label>Attachment link (optional)<input name="url" type="url" placeholder="https://… screenshot link"></label>'+
        '<p class="sbp-support-error" role="alert"></p><button class="sbp-support-send">Send to Support</button></form>';
      th.querySelector('form').onsubmit=function(e){e.preventDefault();createTicket(rootEl,e.target);};
      return;
    }
    var t=state.active;
    var html='<div class="sbp-support-thread-head"><strong>'+esc(t.subject)+'</strong><em class="st-'+esc(t.status)+'">'+esc(statusLabel(t.status))+'</em></div><div class="sbp-support-msgs">';
    state.messages.forEach(function(m){
      html+='<div class="sbp-support-msg '+(m.sender_type==='admin'?'admin':'user')+'"><p>'+esc(m.body)+'</p>'+
        (m.attachment_url?'<a href="'+esc(m.attachment_url)+'" target="_blank" rel="noopener">View attachment</a>':'')+
        '<small>'+(m.sender_type==='admin'?'ShopBillPro Support':'You')+' · '+new Date(m.created_at).toLocaleString()+'</small></div>';
    });
    html+='</div><form class="sbp-support-reply"><textarea name="body" rows="2" maxlength="4000" placeholder="Write your reply…" required></textarea>'+
      '<input name="url" type="url" placeholder="Attachment link (optional) https://…">'+
      '<p class="sbp-support-error" role="alert"></p><button class="sbp-support-send">Send</button></form>';
    th.innerHTML=html;
    var msgs=th.querySelector('.sbp-support-msgs');msgs.scrollTop=msgs.scrollHeight;
    th.querySelector('form').onsubmit=function(e){e.preventDefault();reply(rootEl,e.target);};
  }
  function showError(form,msg){var e=form.querySelector('.sbp-support-error');if(e)e.textContent=msg||'';}

  async function refresh(rootEl,quiet){
    if(demo){state.tickets=DEMO;renderList(rootEl);return;}
    var c=sb(),sid=shopId();if(!c||!sid)return;
    var r=await c.from('support_tickets').select('*').eq('shop_id',sid).order('last_message_at',{ascending:false}).limit(50);
    if(r.error){if(!quiet)console.warn('support',r.error.message);return;}
    state.tickets=r.data||[];
    if(state.active){var cur=state.tickets.filter(function(t){return t.id===state.active.id;})[0];
      if(cur&&cur.user_unread>0)await loadMessages(rootEl,cur,true);}
    renderList(rootEl);
  }
  async function loadMessages(rootEl,ticket,keep){
    state.active=ticket;
    if(demo){state.messages=DEMO_MSG;ticket.user_unread=0;renderList(rootEl);renderThread(rootEl);return;}
    var c=sb();var r=await c.from('support_messages').select('*').eq('ticket_id',ticket.id).order('created_at').limit(500);
    if(!r.error){state.messages=r.data||[];
      if(ticket.user_unread>0){await c.from('support_tickets').update({user_unread:0}).eq('id',ticket.id);ticket.user_unread=0;}}
    renderList(rootEl);renderThread(rootEl);
  }
  function openTicket(rootEl,id){var t=state.tickets.filter(function(x){return x.id===id;})[0];if(t)loadMessages(rootEl,t);}
  async function resolveShop(c){
    var sid=shopId(); if(sid) return sid;
    var u=(await c.auth.getUser()).data.user; if(!u) return null;
    var r=await c.from('shops').select('id').eq('owner_id',u.id).limit(1);
    if(r.data&&r.data[0]){try{localStorage.setItem('sbp_shop_id',r.data[0].id);}catch(e){} return r.data[0].id;}
    var st=await c.from('shop_users').select('shop_id').eq('user_id',u.id).eq('is_active',true).limit(1);
    return st.data&&st.data[0]?st.data[0].shop_id:null;
  }
    function notifyAdmins(ticketId){try{var c=sb();if(c&&c.functions)c.functions.invoke('push-send',{body:{action:'support_new',ticket_id:ticketId}}).catch(function(){});}catch(e){}}
async function createTicket(rootEl,form){
    var subject=form.querySelector('[name=subject]').value,body=form.querySelector('[name=body]').value,url=form.querySelector('[name=url]').value.trim(),prio=form.querySelector('[name=priority]').value;
    var err=validateTicket(subject,body)||validateMessage(body,url);if(err)return showError(form,err);
    if(demo){DEMO.unshift({id:'d'+Date.now(),subject:subject,status:'open',priority:prio,user_unread:0,last_message_at:new Date().toISOString()});
      state.tickets=DEMO;renderList(rootEl);openTicket(rootEl,DEMO[0].id);return;}
    var c=sb();if(!c)return showError(form,'Support is loading. Please try again in a few seconds.');
    var btn=form.querySelector('.sbp-support-send');btn.disabled=true;btn.textContent='Sending…';
    try{
    var sid=await resolveShop(c);if(!sid)return showError(form,'Please log in and select your shop first.');
    var user=(await c.auth.getUser()).data.user;
    var r=await c.from('support_tickets').insert({shop_id:sid,created_by:user?user.id:null,subject:subject.trim(),priority:prio}).select().single();
    if(r.error)return showError(form,r.error.message);
    var m=await c.from('support_messages').insert({ticket_id:r.data.id,shop_id:sid,sender_type:'user',sender_id:user?user.id:null,body:body.trim(),attachment_url:url||null});
      notifyAdmins(r.data.id);
    if(m.error)return showError(form,m.error.message);
    await refresh(rootEl);openTicket(rootEl,r.data.id);
    }catch(e){showError(form,e.message||'Could not send. Please try again.');}
    finally{btn.disabled=false;btn.textContent='Send to Support';}
  }
  async function reply(rootEl,form){
    var body=form.querySelector('[name=body]').value,url=form.querySelector('[name=url]').value.trim();
    var err=validateMessage(body,url);if(err)return showError(form,err);
    if(demo){state.messages.push({sender_type:'user',body:body,created_at:new Date().toISOString()});renderThread(rootEl);return;}
    var c=sb();if(!c)return showError(form,'Support is loading. Please try again.');var sid=await resolveShop(c);var user=(await c.auth.getUser()).data.user;
    var m=await c.from('support_messages').insert({ticket_id:state.active.id,shop_id:sid,sender_type:'user',sender_id:user?user.id:null,body:body.trim(),attachment_url:url||null});
      notifyAdmins(state.active.id);
    if(m.error)return showError(form,m.error.message);
    await loadMessages(rootEl,state.active);refresh(rootEl,true);
  }
  api.mount=mount;
  document.addEventListener('DOMContentLoaded',function(){
    if(document.getElementById('support-app'))mount('page');
    else if(document.body&&document.body.dataset.supportWidget!==undefined)mount('widget');
  });
})(typeof window!=='undefined'?window:this);
