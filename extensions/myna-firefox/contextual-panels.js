/* Shared contextual controls; all jobs stay in their original content document. */
(function(root){'use strict';
const ctx=root.MynaSidebarContext;
function mount({id,title,kind,files,labels,actions}){
 const panel=document.createElement('section');panel.id=id;const h=document.createElement('h3');h.textContent=title;const state=document.createElement('p');state.setAttribute('role','status');const stamp=document.createElement('small');stamp.textContent='État automatique — en attente';const feedback=document.createElement('p');feedback.setAttribute('role','status');const diagnostic=document.createElement('pre');diagnostic.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto';diagnostic.hidden=true;panel.append(h);
 const buttons=[],pending=new Set();let epoch=null,ticket=0,checking=false,authorized=false,closed=false;
 const supported=c=>c?.origin==='https://chatgpt.com';
 const code=e=>/^[A-Z_]+$/.test(e?.message||'')?e.message:'COMMANDE_INDISPONIBLE';
 function display(r){
  const phase={waiting_stop:'Surveillance armée — attente de génération',waiting_generation:'Surveillance armée — attente de génération',capture_retry:'Capture de la question',waiting_voice:'Génération observée — attente de fin',waiting_response_ready:'Génération observée — attente de fin',stabilizing_voice:'Fin de génération — vérification',stabilizing_response:'Fin de génération — vérification',ready_to_emit:'Réponse prête — transmission à venir'};
  const label=r?.state==='running'&&kind==='myna.sequence.command'?(phase[r.stage]||'Séquence active — étape non précisée'):labels[r?.state];
  state.textContent=r?.ok===false?'Refus : '+(r.code||'AUCUNE_REPONSE'):(label||'État indisponible')+(r?.total?' — '+r.index+'/'+r.total:'')+(r?.ok!==false&&r?.code?' : '+r.code:'');
 }
 function displayStatus(r,c){if(kind==='myna.sequence.command'&&r?.ok===true&&(r.context_url!==c.url||typeof r.active!=='boolean'||r.active!==['running','output_pending'].includes(r.state))){state.textContent='État non vérifié — actualisez cette page.';return false;}display(r);return r?.ok===true;}
 function updateButtons(){const c=ctx.get();for(const b of buttons)b.disabled=!supported(c)||c.loading||!authorized||pending.has(c.tabId);}
 const message=(op,extra={})=>({type:kind,version:1,op,...extra});
 function stamped(c,verified){stamp.textContent=`Fenêtre ${c.windowId} · Onglet ${c.tabId} · ${verified?'Vérifié':'Tentative'} à ${new Date().toLocaleTimeString('fr-FR')}`;}
 async function refresh(c=ctx.get(),force=false){
  if(closed||!supported(c)||c.loading||!ctx.isCurrent(c))return;
  if(checking&&!force)return;checking=true;const t=++ticket;
  const live=()=>!closed&&t===ticket&&ctx.isCurrent(c);let timer;
  try{
   const result=await Promise.race([(async()=>{const allowed=await browser.permissions.contains({origins:['https://chatgpt.com/*']});if(!live())return null;authorized=allowed;updateButtons();if(!allowed)return {allowed:false};return {allowed:true,r:await ctx.send(c,message('status'))};})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('STATUS_TIMEOUT')),3500);})]);
   if(!live()||!result)return;authorized=result.allowed;updateButtons();if(!authorized){state.textContent='Site non autorisé.';stamped(c,false);return;}
   stamped(c,displayStatus(result.r,c));
  }catch(e){if(live()){
    const absent=/receiving end does not exist|could not establish connection|no matching message handler/i.test(e?.message||'');
    // Missing receiver after an authorized query means no injected planner here.
    if(absent&&authorized){updateButtons();state.textContent='Au repos — moteur non armé dans cette page.';}
    else{authorized=false;updateButtons();state.textContent='État indisponible — nouvelle tentative automatique.';}
    stamped(c,false);
  }}finally{clearTimeout(timer);if(t===ticket){checking=false;ticket++;}}
 }
 function wake(){
  if(closed)return;const before=ctx.get();if(supported(before)){ticket++;checking=false;state.textContent='Vérification de cette page…';stamp.textContent='État automatique — synchronisation';}
  // Re-read the owner context even when Firefox did not emit an activation event.
  void ctx.refresh().then(()=>refresh(ctx.get(),true)).catch(()=>{});
 }
 async function run(op,extra={},c=ctx.get(),needsNotification=false){
  if(!supported(c)||c.loading||!ctx.isCurrent(c)||pending.has(c.tabId))return;
  pending.add(c.tabId);ticket++;checking=false;updateButtons();feedback.textContent='Commande en cours…';diagnostic.hidden=true;
  try{
   // Request optional permission synchronously from the direct user gesture.
   if(needsNotification&&!await browser.permissions.request({permissions:['notifications']}))throw Error('NOTIFICATION_PERMISSION');
   if(!await browser.permissions.contains({origins:['https://chatgpt.com/*']}))throw Error('SITE_NOT_AUTHORIZED');
   const documentId=await ctx.inject(c,files);
   const r=await ctx.send(c,message(op,{...extra,...(op==='start'?{url:c.url}:{})}),documentId);
   if(!ctx.isCurrent(c))return;
   if(['inspect','probe','send_latest'].includes(op)){diagnostic.hidden=false;diagnostic.textContent=JSON.stringify(r?.diagnostic||r||{ok:false,code:'AUCUNE_REPONSE'},null,2);feedback.textContent=r?.ok===true?(op==='send_latest'?(r.duplicate?'Réponse déjà enregistrée.':'Transmission acceptée par le routeur.'):'Commande terminée.'):'Refus : '+(r?.code||'AUCUNE_REPONSE');}
   else{feedback.textContent=r?.ok===false?'Refus : '+r.code:'';}
  }catch(e){if(ctx.isCurrent(c))feedback.textContent='Refus : '+code(e);}
  finally{pending.delete(c.tabId);updateButtons();void refresh(ctx.get(),true);}
 }
 function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',fn);buttons.push(b);panel.append(b);}
 for(const a of actions)button(a.label,()=>a.fn(run));
 panel.append(state,stamp,feedback,diagnostic);document.body.append(panel);
 ctx.subscribe(c=>{panel.hidden=!supported(c);if(epoch!==c?.epoch){epoch=c?.epoch;ticket++;checking=false;authorized=false;state.textContent=c?.loading?'Chargement…':'Vérification de cette page…';stamp.textContent='État automatique — synchronisation';feedback.textContent='';diagnostic.textContent='';diagnostic.hidden=true;}updateButtons();void refresh(c);});
 browser.runtime.onMessage.addListener((m,sender)=>{const type=kind==='myna.sequence.command'?'myna.sequence.status':'myna.response-watch.event';if(m?.type===type&&m.version===1&&ctx.matchesSender(sender))void refresh();return false;});
 browser.permissions.onAdded.addListener(()=>void refresh());browser.permissions.onRemoved.addListener(()=>void refresh());
 // Local sidebar lifecycle events complement Firefox tab/window notifications.
 addEventListener('focus',wake);addEventListener('pageshow',wake);
 const visibility=()=>{if(document.visibilityState!=='hidden')wake();};document.addEventListener?.('visibilitychange',visibility);
 // The context manager handles owner focus invalidation. Request a fresh status even
 // if the selected tab did not change; never follow another window.
 browser.windows.onFocusChanged.addListener(id=>{if(id===ctx.ownerWindowId())wake();});
 const timer=setInterval(()=>void refresh(),1000);addEventListener('unload',()=>{closed=true;ticket++;clearInterval(timer);},{once:true});
 return {run};
}
root.MynaContextualPanels={mount};
})(globalThis);
