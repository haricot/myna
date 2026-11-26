"use strict";
/* MYNA_R3_S4_1A — navigation is scoped to the sidebar's own window. */
const $=id=>document.getElementById(id);
const context=globalThis.MynaSidebarContext;
const status=s=>{$("status").textContent=s;};
let lastEpoch=null, permissionSeq=0, commandSeq=0;
function patternFor(c){if(!c?.origin)return null;const u=new URL(c.url);return u.protocol+'//'+u.hostname+'/*';}
function controls(enabled){for(const id of ['list','cancel'])$(id).disabled=!enabled;for(const b of $("form").querySelectorAll('button:not([type]),button[type="submit"],input[type="submit"]'))b.disabled=!enabled;}
async function refresh(c=context.get()){
 const seq=++permissionSeq;const pattern=patternFor(c);
 $("grant").disabled=true;controls(false);
 $("site").textContent=c?(c.origin?'Onglet : '+c.origin:'Page non autorisable'):'Synchronisation…';
 if(!pattern||c.loading){status(c?.loading?'Chargement de la page…':'Aucun onglet web autorisable.');return;}
 try{const granted=await browser.permissions.contains({origins:[pattern]});if(seq!==permissionSeq||!context.isCurrent(c))return;$("grant").disabled=granted;controls(granted);if(!granted)status('Autorisez ce site pour utiliser la navigation.');else if(!$("status").textContent||$("status").textContent==='Synchronisation…')status('Site autorisé.');}catch(_){if(seq===permissionSeq&&context.isCurrent(c))status('Permission indisponible.');}
}
context.subscribe(c=>{if(lastEpoch!==c?.epoch){lastEpoch=c?.epoch;commandSeq++;$("results").replaceChildren();$("phrase").value='';status('Synchronisation…');}void refresh(c);});
$("grant").addEventListener('click',async()=>{const c=context.get(),pattern=patternFor(c);if(!pattern||c.loading)return;try{const ok=await browser.permissions.request({origins:[pattern]});if(!context.isCurrent(c))return;status(ok?'Site autorisé.':'Permission refusée.');await refresh(c);}catch(_){if(context.isCurrent(c))status('Autorisation impossible.');}});
async function perform(action,source=null){
 const c=context.get();if(!c?.origin||c.loading)return;
 if(source&&(!context.isCurrent(source.c)||source.seq!==commandSeq))return;
 if(action.type==='sequence')return globalThis.MynaSequentialSidebar.start(action,c);
 if(action.type==='response_watch')return globalThis.MynaResponseWatchSidebar.start(action.mode,c);
 const seq=++commandSeq;const live=()=>seq===commandSeq&&context.isCurrent(c);
 try{if(!await browser.permissions.contains({origins:[patternFor(c)]})){if(live())status('Site non autorisé.');return;}
 const documentId=await context.inject(c,['navigation.js']);if(!live())return;
 if(source&&source.documentId!==documentId){$("results").replaceChildren();status('Document changé : actualisez la liste.');return;}
 const response=await context.send(c,{type:'myna.nav.execute',version:1,action},documentId);if(!live())return;
 if(!response?.ok){status('Action refusée / indisponible : '+(response?.code||'AUCUNE_REPONSE'));return;}
 const messages={menu_opened:'Menu ouvert (vérifié)',navigation_verified:'Navigation vérifiée',menu_item_dispatched:'Entrée activée — effet non vérifié',click_dispatched:'Clic transmis — effet non vérifié'};
 status('Résultat : '+(messages[response.action]||response.action||'éléments trouvés'));$("results").replaceChildren();if(Array.isArray(response.items))for(const item of response.items){const li=document.createElement('li');
 const name=document.createElement('span');name.textContent=item.index+' · '+item.role+' · '+item.label;
 const button=document.createElement('button');button.type='button';button.textContent='Cliquer';button.style.marginLeft='8px';
 const source={c,seq,documentId};
 button.addEventListener('click',()=>{if(!live())return;void perform({type:'click',target:{kind:'index',index:item.index}},source);});
 li.append(name,button);$("results").append(li);}
 }catch(e){if(live())status('Erreur Firefox : '+e.message);}
}
$("form").addEventListener('submit',event=>{event.preventDefault();const answer=MynaIntentRouter.route($("phrase").value);if(answer.status!=='ready'||!MynaIntentRouter.validate(answer.action)){status('Commande non reconnue : aucune action exécutée.');return;}void perform(answer.action);});
$("list").addEventListener('click',()=>void perform({type:'list'}));$("cancel").addEventListener('click',()=>void perform({type:'cancel'}));
browser.permissions.onAdded.addListener(()=>void refresh());browser.permissions.onRemoved.addListener(()=>void refresh());
