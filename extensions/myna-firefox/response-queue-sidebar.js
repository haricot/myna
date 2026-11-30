/* R3/S4.1B — metadata only; no conversation text or consumer mutations. */
(function(root){'use strict';
function view(r,c){
 if(!c||c.loading||c.origin!=='https://chatgpt.com')return null;
 let path;try{path=new URL(c.url).pathname;}catch(_){return null;}
 if(!r?.ok||!Array.isArray(r.items))return {status:'File indisponible : '+(r?.code||'ROUTER_UNAVAILABLE'),rows:[]};
 const rows=r.items.filter(x=>x.conversation===path).map(x=>`#${x.sequence} · ${x.answer_chars} caractères · ${x.pending.map(p=>p==='summary'?'Résumé':'D1').join(' + ')}`);
 return {status:`Cette conversation : ${rows.length} · Toutes conversations : ${r.count}/${r.limit}`,rows};
}
if(typeof module==='object'&&module.exports){module.exports={view};return;}
const ctx=root.MynaSidebarContext,panel=document.createElement('section'),h=document.createElement('h3'),status=document.createElement('p'),items=document.createElement('ul'),button=document.createElement('button');
h.textContent='R3/S4.1B — File locale';status.setAttribute('role','status');button.type='button';button.textContent='Actualiser la file';panel.append(h,status,items,button);document.body.append(panel);let ticket=0,busy=false;
// Reuse existing optional notifications permission; permission prompts only on click.
const deliveryPermission=document.createElement('button'),deliveryState=document.createElement('p');
deliveryPermission.type='button';deliveryPermission.textContent='Autoriser les notifications de réception';deliveryPermission.disabled=true;
deliveryState.setAttribute('role','status');deliveryState.textContent='Notifications de réception : vérification…';panel.append(deliveryPermission,deliveryState);
let permissionTicket=0,requesting=false;
async function refreshDeliveryPermission(){
 const t=++permissionTicket;
 try{const allowed=await browser.permissions.contains({permissions:['notifications']});if(t!==permissionTicket)return;
  deliveryPermission.hidden=allowed;deliveryPermission.disabled=requesting;
  deliveryState.textContent=allowed?'Notifications de réception : autorisées (nouvelles réponses uniquement).':'Notifications de réception : non autorisées. La file reste fonctionnelle.';
 }catch(_){if(t===permissionTicket){deliveryPermission.hidden=false;deliveryPermission.disabled=requesting;deliveryState.textContent='Notifications de réception : permission indisponible.';}}
}
deliveryPermission.addEventListener('click',async()=>{if(requesting)return;requesting=true;deliveryPermission.disabled=true;try{await browser.permissions.request({permissions:['notifications']});}catch(_){}finally{requesting=false;void refreshDeliveryPermission();}});
browser.permissions.onAdded.addListener(()=>void refreshDeliveryPermission());browser.permissions.onRemoved.addListener(()=>void refreshDeliveryPermission());void refreshDeliveryPermission();

async function refresh(c=ctx.get(),force=false){
 panel.hidden=!c||c.origin!=='https://chatgpt.com';if(panel.hidden||c.loading)return;
 if(busy&&!force)return;busy=true;const t=++ticket;
 try{let r;try{r=await browser.runtime.sendMessage({type:'myna.response.queue.list',version:1});}catch(_){r={ok:false,code:'NATIVE_BRIDGE_UNAVAILABLE'};}
 if(t!==ticket||!ctx.isCurrent(c))return;const v=view(r,c);if(!v)return;status.textContent=v.status;items.replaceChildren();for(const row of v.rows){const li=document.createElement('li');li.textContent=row;items.append(li);}}
 finally{if(t===ticket)busy=false;}
}
let epoch=null;ctx.subscribe(c=>{if(epoch!==c?.epoch){epoch=c?.epoch;ticket++;busy=false;status.textContent='Synchronisation…';items.replaceChildren();}void refresh(c);});button.addEventListener('click',()=>void refresh(ctx.get(),true));const timer=setInterval(()=>void refresh(),4000);addEventListener('unload',()=>{clearInterval(timer);ticket++;},{once:true});
})(globalThis);
