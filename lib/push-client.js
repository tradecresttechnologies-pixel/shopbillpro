/* lib/push-client.js — user Web Push opt-in (Settings / Support).
   Honest states: unsupported / permission denied / VAPID not set are
   reported, never faked. Subscription saved via save_push_subscription. */
(function(){'use strict';
function urlB64ToU8(b){var p='='.repeat((4-b.length%4)%4);var s=(b+p).replace(/-/g,'+').replace(/_/g,'/');
 var raw=atob(s),u=new Uint8Array(raw.length);for(var i=0;i<raw.length;i++)u[i]=raw.charCodeAt(i);return u;}
function supported(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;}
async function shopId(){
 try{var s=JSON.parse(localStorage.getItem('sbp_shop')||'null');if(s&&(s.id||s.shop_id))return s.id||s.shop_id;}catch(e){}
 var id=localStorage.getItem('sbp_shop_id');if(id)return id;
 if(window._sb){var u=await window._sb.auth.getUser();
  if(u&&u.data&&u.data.user){var r=await window._sb.from('shops').select('id').eq('owner_id',u.data.user.id).limit(1);
   if(r.data&&r.data[0])return r.data[0].id;
   var st=await window._sb.from('shop_users').select('shop_id').eq('user_id',u.data.user.id).eq('is_active',true).limit(1);
   if(st.data&&st.data[0])return st.data[0].shop_id;}}
 return null;}
async function enable(){
 if(!supported())return{ok:false,error:'unsupported',message:'Push is not supported on this browser. On iPhone, install the app first (Share → Add to Home Screen).'};
 if(!window._sb)return{ok:false,error:'no_backend',message:'App backend not loaded. Refresh and try again.'};
 var perm=await Notification.requestPermission();
 if(perm!=='granted')return{ok:false,error:'permission_denied',message:'Notification permission was not granted.'};
 var vk=await window._sb.rpc('get_vapid_public_key');
 if(vk.error)return{ok:false,error:'migration_113',message:'Push setup is not finished on the server yet.'};
 if(!vk.data)return{ok:false,error:'vapid_not_set',message:'Push keys are not configured yet. Support replies still appear inside the app.'};
 var shop=await shopId();
 if(!shop)return{ok:false,error:'no_shop',message:'Could not find your shop. Log in again and retry.'};
 var reg=await navigator.serviceWorker.ready;
 var sub=await reg.pushManager.getSubscription();
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64ToU8(vk.data)});
 var j=sub.toJSON();
 var r=await window._sb.rpc('save_push_subscription',{p_shop:shop,p_endpoint:j.endpoint,
  p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_user_agent:navigator.userAgent});
 if(r.error)return{ok:false,error:r.error.message,message:'Could not save this device: '+r.error.message};
 return{ok:true,message:'Notifications are ON for this device.'};}
async function status(){
 if(!supported())return'supported_no';
 if(Notification.permission==='denied')return'denied';
 try{var reg=await navigator.serviceWorker.ready;var sub=await reg.pushManager.getSubscription();
  return sub?'on':'off';}catch(e){return'off';}}
async function disable(){
 if(!supported())return{ok:true};
 var reg=await navigator.serviceWorker.ready;var sub=await reg.pushManager.getSubscription();
 if(sub){if(window._sb)await window._sb.rpc('delete_push_subscription',{p_endpoint:sub.endpoint});
  await sub.unsubscribe();}
 return{ok:true,message:'Notifications are OFF for this device.'};}
var api={enable:enable,disable:disable,status:status,supported:supported,urlB64ToU8:urlB64ToU8};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(typeof window!=='undefined')window.SBPPush=api;
})();
