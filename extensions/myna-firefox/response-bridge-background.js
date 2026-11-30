/* Dedicated native host; existing dictation native connection remains untouched. */
(()=>{'use strict';
 // Only metadata from the acknowledged event; never expose question or answer text.
 function projectLabel(path){
  const match=/^\/g\/g-p-[0-9a-f]{32}-([a-z0-9-]{1,80})\/c\/[A-Za-z0-9_-]+$/i.exec(path);
  return match?match[1].replace(/-+/g,' '):'ChatGPT';
 }
 async function speak(event){
  if(!/^[a-f0-9]{64}$/.test(event.event_id||''))return 'invalid_metadata';
  let timer;
  try{
   const r=await Promise.race([
    browser.runtime.sendNativeMessage('myna.speech_adapter',{version:1,type:'delivery_title',event_id:event.event_id,title:'Myna — Nouvelle réponse disponible'}),
    new Promise(resolve=>{timer=setTimeout(()=>resolve({status:'unknown'}),2500);})
   ]);
   return ['accepted','duplicate','rejected','unavailable','unknown'].includes(r?.status)?r.status:'unknown';
  }catch(_){return 'unavailable';}finally{clearTimeout(timer);}
 }
 async function notify(event){
  if(!/^[a-f0-9]{64}$/.test(event.event_id||'')||typeof event.answer!=='string')return 'invalid_metadata';
  let timer,expired=false;
  try{
   return await Promise.race([(async()=>{
    if(!await browser.permissions.contains({permissions:['notifications']}))return 'permission_required';
    if(expired)return 'timeout';
    await browser.notifications.create('myna-delivery-'+event.event_id,{type:'basic',title:'Myna — Nouvelle réponse disponible',message:projectLabel(event.conversation)+' · '+Array.from(event.answer).length+' caractères. Réception locale confirmée.'});
    return 'submitted';
   })(),new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve('timeout');},2000);})]);
  }catch(_){return 'failed';}finally{clearTimeout(timer);}
 }
 browser.runtime.onMessage.addListener((m,sender)=>{if(m?.type!=='myna.response.bridge'||m.version!==1||sender.id!==browser.runtime.id||sender.frameId!==0||!Number.isInteger(sender.tab?.id))return false;try{const u=new URL(sender.url);if(u.origin!=='https://chatgpt.com'||u.pathname!==m.event?.conversation||sender.tab.url!==sender.url)return false;if(m.event?.type!=='response_completed'||m.event.version!==1||new TextEncoder().encode(JSON.stringify(m.event)).length>240000)return false;}catch(_){return false;}
  // Queue acknowledgement is authoritative. Never retry a notification for a duplicate.
  return browser.runtime.sendNativeMessage('myna.response_bridge',m.event).then(async r=>{
   if(r?.ok!==true)return {ok:false,code:typeof r?.code==='string'&&/^[A-Z_]{1,60}$/.test(r.code)?r.code:'BRIDGE_REJECTED'};
   if(r.duplicate===true)return {ok:true,duplicate:true,notification:'duplicate'};
   if(r.duplicate!==false)return {ok:true,duplicate:false,notification:'unconfirmed'};
   const [notification,speech]=await Promise.all([notify(m.event),speak(m.event)]);
   return {ok:true,duplicate:false,notification,speech};
  }).catch(()=>({ok:false,code:'NATIVE_BRIDGE_UNAVAILABLE'}));
 });
})();
/* R3/S4.1B: read-only queue metadata, only from the extension sidebar. */
(()=>{'use strict';browser.runtime.onMessage.addListener((m,sender)=>{
 if(m?.type!=='myna.response.queue.list'||m.version!==1)return false;
 if(sender.id!==browser.runtime.id||sender.url!==browser.runtime.getURL('sidebar.html')||Object.keys(m).length!==2)return false;
 return browser.runtime.sendNativeMessage('myna.response_bridge',{op:'queue_list',version:1}).catch(()=>({ok:false,code:'NATIVE_BRIDGE_UNAVAILABLE'}));
});})();
