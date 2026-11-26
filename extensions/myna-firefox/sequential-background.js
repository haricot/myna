/* Output adapter boundary: only fixed events, no DOM or dictation content. */
(()=>{'use strict';const events={response_idle:'Le bouton Arrêter a disparu et le bouton vocal est disponible.'};
 async function notify(event){if(!await browser.permissions.contains({permissions:['notifications']}))return {ok:false,code:'NOTIFICATION_PERMISSION'};await browser.notifications.create({type:'basic',title:'Myna — fin de réponse',message:events[event]});return {ok:true};}
 browser.runtime.onMessage.addListener((m,sender)=>{if(m?.type!=='myna.sequence.output'||m.version!==1||sender.id!==browser.runtime.id||sender.frameId!==0||!Number.isInteger(sender.tab?.id)||!Object.hasOwn(events,m.event))return false;try{if(new URL(sender.url).origin!=='https://chatgpt.com')return false;}catch(_){return false;}return notify(m.event).catch(()=>({ok:false,code:'NOTIFICATION_FAILED'}));});
})();
