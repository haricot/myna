/* Fixed notifications only; this listener has no access to dictation content. */
(() => {
  'use strict';
  const notifications={completed:'La réponse est terminée : le bouton vocal est de nouveau disponible.',click_blocked:'Réponse terminée. Clic vocal non exécuté : page ou bouton indisponible au premier plan.',click_failed:'Réponse terminée. Le clic vocal a échoué.'};
  browser.runtime.onMessage.addListener((m,sender)=>{
    if(m?.type!=='myna.response-watch.event' || m.version!==1 || sender.id!==browser.runtime.id || sender.frameId!==0 || !Number.isInteger(sender.tab?.id))return false;
    try {if(new URL(sender.url).origin!=='https://chatgpt.com')return false;}catch(_){return false;}
    if(!Object.hasOwn(notifications,m.state) || !['notify','click'].includes(m.mode))return false;
    if(m.state==='completed' && m.mode!=='notify')return false;
    return (async()=>{
      if(!await browser.permissions.contains({permissions:['notifications']}))return {ok:false,code:'NOTIFICATION_PERMISSION'};
      await browser.notifications.create({type:'basic',title:'Myna — fin de réponse',message:notifications[m.state]});
      return {ok:true};
    })().catch(()=>({ok:false,code:'NOTIFICATION_FAILED'}));
  });
})();
