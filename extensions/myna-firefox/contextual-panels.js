/* Shared contextual controls; all jobs stay in their original content document. */
(function(root){'use strict';
const ctx=root.MynaSidebarContext;
function mount({id,title,kind,files,labels,actions}){
 const panel=document.createElement('section');panel.id=id;const h=document.createElement('h3');h.textContent=title;const state=document.createElement('p');state.setAttribute('role','status');const feedback=document.createElement('p');feedback.setAttribute('role','status');const diagnostic=document.createElement('pre');diagnostic.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto';diagnostic.hidden=true;panel.append(h);
 const buttons=[],pending=new Set();let epoch=null,ticket=0,checking=false,authorized=false;
 const supported=c=>c?.origin==='https://chatgpt.com';
 const code=e=>/^[A-Z_]+$/.test(e?.message||'')?e.message:'COMMANDE_INDISPONIBLE';
 function display(r){state.textContent=r?.ok===false?'Refus : '+(r.code||'AUCUNE_REPONSE'):(labels[r?.state]||'État indisponible')+(r?.total?' — '+r.index+'/'+r.total:'')+(r?.ok!==false&&r?.code?' : '+r.code:'');}
 function updateButtons(){const c=ctx.get();for(const b of buttons)b.disabled=!supported(c)||c.loading||!authorized||pending.has(c.tabId);}
 const message=(op,extra={})=>({type:kind,version:1,op,...extra});
 async function refresh(c=ctx.get()){
  if(!supported(c)||c.loading)return;
  if(checking)return;checking=true;const t=++ticket;
  const live=()=>t===ticket&&ctx.isCurrent(c);
  try{const allowed=await browser.permissions.contains({origins:['https://chatgpt.com/*']});if(!live())return;authorized=allowed;updateButtons();if(!allowed){state.textContent='Site non autorisé.';return;}
   if(pending.has(c.tabId))return;
   const r=await ctx.send(c,message('status'));if(live())display(r);
  }catch(_){if(live())state.textContent='Au repos — aucune surveillance accessible dans cette page.';}
  finally{if(t===ticket)checking=false;}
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
   if(['inspect','probe','send_latest'].includes(op)){diagnostic.hidden=false;diagnostic.textContent=JSON.stringify(r?.diagnostic||r||{ok:false,code:'AUCUNE_REPONSE'},null,2);feedback.textContent=r?.ok===true?'Commande terminée.':'Refus : '+(r?.code||'AUCUNE_REPONSE');}
   else{display(r);feedback.textContent=r?.ok===false?'Refus : '+r.code:'';}
  }catch(e){if(ctx.isCurrent(c))feedback.textContent='Refus : '+code(e);}
  finally{pending.delete(c.tabId);updateButtons();void refresh();}
 }
 function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',fn);buttons.push(b);panel.append(b);}
 for(const a of actions)button(a.label,()=>a.fn(run));
 panel.append(state,feedback,diagnostic);document.body.append(panel);
 ctx.subscribe(c=>{panel.hidden=!supported(c);if(epoch!==c?.epoch){epoch=c?.epoch;ticket++;checking=false;authorized=false;state.textContent=c?.loading?'Chargement…':'Vérification de cette page…';feedback.textContent='';diagnostic.textContent='';diagnostic.hidden=true;}updateButtons();void refresh(c);});
 browser.runtime.onMessage.addListener((m,sender)=>{const type=kind==='myna.sequence.command'?'myna.sequence.status':'myna.response-watch.event';if(m?.type===type&&m.version===1&&ctx.matchesSender(sender))void refresh();return false;});
 browser.permissions.onAdded.addListener(()=>void refresh());browser.permissions.onRemoved.addListener(()=>void refresh());
 const timer=setInterval(()=>void refresh(),2000);addEventListener('unload',()=>clearInterval(timer),{once:true});
 return {run};
}
root.MynaContextualPanels={mount};
})(globalThis);
