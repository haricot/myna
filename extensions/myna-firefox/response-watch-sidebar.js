/* R3/S3.1 — separate panel; no change to dictation or existing DOM executor. */
(() => {
  'use strict';
  const panel=document.createElement('section');panel.id='myna-response-watch';
  const heading=document.createElement('h3');heading.textContent='R3/S3.1 — Fin de réponse';panel.append(heading);
  const info=document.createElement('p');info.textContent='Arrêter → Démarrer une conversation vocale. Attente maximale : 15 min.';panel.append(info);
  const result=document.createElement('p');result.setAttribute('role','status');result.textContent='Au repos.';
  const labels={idle:'Au repos',waiting_for_stop:'En attente de « Arrêter »',generating:'Réponse en cours — attente du bouton vocal',completed:'Réponse terminée — notification demandée',click_dispatched:'Clic vocal transmis — ouverture non vérifiée',click_blocked:'Réponse terminée — clic bloqué (page/bouton non disponible)',click_failed:'Clic vocal échoué',cancelled:'Surveillance annulée',page_changed:'Surveillance arrêtée : page changée',timeout:'Délai maximal atteint',ambiguous:'Surveillance arrêtée : plusieurs boutons correspondants'};
  let busy=false, watchedTab=null;
  function display(r){result.textContent=r?.ok===false?'Refus : '+r.code:(labels[r?.state]||'État indisponible');}
  async function tab(){const [t]=await browser.tabs.query({active:true,currentWindow:true});return t;}
  async function command(id,op,extra={}){return browser.tabs.sendMessage(id,{type:'myna.response-watch.command',version:1,op,...extra},{frameId:0});}
  async function start(mode){
    if(busy)return;busy=true;
    try{
      // Must request immediately in the user gesture, before any awaited API.
      const granted=mode==='notify'?await browser.permissions.request({permissions:['notifications']}):true;
      if(!granted)return display({ok:false,code:'NOTIFICATION_PERMISSION'});
      const t=await tab();
      if(!Number.isInteger(t?.id)||new URL(t.url).origin!=='https://chatgpt.com')return display({ok:false,code:'CHATGPT_ONLY'});
      if(!await browser.permissions.contains({origins:['https://chatgpt.com/*']}))return display({ok:false,code:'SITE_NOT_AUTHORIZED'});
      await browser.scripting.executeScript({target:{tabId:t.id},files:['response-watch.js']});
      watchedTab=t.id;display(await command(t.id,'start',{mode,url:t.url}));
    }catch(_){display({ok:false,code:'WATCH_START_FAILED'});}finally{busy=false;}
  }
  async function cancel(){
    try{const id=watchedTab??(await tab())?.id;if(Number.isInteger(id))display(await command(id,'cancel'));}
    catch(_){display({state:'idle'});}
  }
  async function refresh(){try{const id=(await tab())?.id;watchedTab=id??null;if(Number.isInteger(id)){const r=await command(id,'status');if(r?.ok)display(r);}}catch(_){display({state:'idle'});}}
  function button(label,handler){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',handler);panel.append(b);}
  button('Attendre + notifier',()=>void start('notify'));
  button('Attendre + cliquer (voix)',()=>void start('click'));
  button('Annuler la surveillance',()=>void cancel());panel.append(result);
  document.body.append(panel);
  browser.runtime.onMessage.addListener((m,sender)=>{
    if(m?.type==='myna.response-watch.event' && sender.tab?.id===watchedTab)display(m);
    return false;
  });
  browser.tabs.onActivated.addListener(()=>void refresh());
  browser.tabs.onUpdated.addListener((id,c)=>{if(id===watchedTab && c.url)void refresh();});
  globalThis.MynaResponseWatchSidebar={start,cancel};void refresh();
})();
