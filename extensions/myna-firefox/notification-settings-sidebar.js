/* S1B — global local settings for newly admitted response notifications only. */
(()=>{'use strict';
 const VISUAL='myna.delivery.visual', SPEECH='myna.delivery.speech';
 const panel=document.createElement('section'),h=document.createElement('h3');
 h.textContent='Notifications de réception — S1B';
 panel.append(h);
 function toggle(label){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.disabled=true;
  row.style.display='block';row.append(input,document.createTextNode(' '+label));
  panel.append(row);return input;
 }
 const visual=toggle('Notification visuelle Firefox');
 const speech=toggle('Notification vocale (Haricot Speech)');
 const hint=document.createElement('small');
 hint.textContent='Réglages globaux de réception locale. La dictée et les commandes de surveillance restent indépendantes.';
 const state=document.createElement('p');state.setAttribute('role','status');
 state.textContent='Réglages : chargement…';
 const permission=document.createElement('button'),permissionState=document.createElement('p');
 permission.type='button';permission.textContent='Autoriser les notifications de réception';permission.disabled=true;
 permissionState.setAttribute('role','status');permissionState.textContent='Notifications de réception : vérification…';
 panel.append(hint,state,permission,permissionState);document.body.append(panel);
 let revision=0,writing=false,requesting=false,permissionRevision=0;
 function setBusy(busy){visual.disabled=busy;speech.disabled=busy;}
 async function refresh(){
  const rev=++revision;setBusy(true);
  try{
   const data=await browser.storage.local.get([VISUAL,SPEECH]);
   if(rev!==revision)return;
   visual.checked=!Object.hasOwn(data,VISUAL)||data[VISUAL]===true;
   speech.checked=!Object.hasOwn(data,SPEECH)||data[SPEECH]===true;
   state.textContent='Réglages enregistrés localement. Applicables aux prochaines réceptions.';
   setBusy(writing);
  }catch(_){if(rev===revision){state.textContent='Réglages indisponibles : notifications suspendues si la lecture échoue.';setBusy(true);}}
 }
 async function write(key,input){
  if(writing)return;writing=true;setBusy(true);++revision;
  let failed=false;
  try{await browser.storage.local.set({[key]:input.checked===true});}
  catch(_){failed=true;}
  finally{writing=false;await refresh();if(failed)state.textContent='Échec de l’enregistrement. Réglages relus si disponibles.';}
 }
 visual.addEventListener('change',()=>void write(VISUAL,visual));
 speech.addEventListener('change',()=>void write(SPEECH,speech));
 browser.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&(Object.hasOwn(changes,VISUAL)||Object.hasOwn(changes,SPEECH)))void refresh();
 });
 async function refreshPermission(){
  const rev=++permissionRevision;
  try{
   const allowed=await browser.permissions.contains({permissions:['notifications']});
   if(rev!==permissionRevision)return;
   permission.hidden=allowed;permission.disabled=requesting;
   permissionState.textContent=allowed?'Notifications de réception : autorisées par Firefox.':'Notifications de réception : non autorisées. La voix et la file restent indépendantes.';
  }catch(_){if(rev===permissionRevision){permission.hidden=false;permission.disabled=requesting;permissionState.textContent='Notifications de réception : permission indisponible.';}}
 }
 permission.addEventListener('click',async()=>{
  if(requesting)return;requesting=true;permission.disabled=true;
  try{await browser.permissions.request({permissions:['notifications']});}catch(_){}
  finally{requesting=false;void refreshPermission();}
 });
 browser.permissions.onAdded.addListener(()=>void refreshPermission());
 browser.permissions.onRemoved.addListener(()=>void refreshPermission());
 void refresh();void refreshPermission();
})();
