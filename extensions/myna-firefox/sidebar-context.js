/* R3/S4.1A: one context per sidebar document. Never follow the last focused window. */
(function(root){'use strict';
function createContext(api){
 let windowId=null,current=null,epoch=0,serial=0,started=false,closed=false;
 const listeners=new Set(), removers=[];
 const emit=()=>{for(const f of listeners)f(current);};
 function listen(event,fn){if(!event)return;event.addListener(fn);removers.push(()=>event.removeListener(fn));}
 function invalidate(){epoch++;serial++;current=null;emit();}
 function origin(url){try{const u=new URL(url);return ['https:','http:'].includes(u.protocol)?u.origin:null;}catch(_){return null;}}
 function normalize(t){if(!t||!Number.isInteger(t.id)||t.windowId!==windowId)return null;const url=typeof t.url==='string'?t.url:'';return {windowId,tabId:t.id,url,title:typeof t.title==='string'?t.title:'',origin:origin(url),loading:t.status==='loading'};}
 const same=(a,b)=>!!a&&!!b&&a.windowId===b.windowId&&a.tabId===b.tabId&&a.url===b.url&&a.loading===b.loading;
 const isCurrent=c=>!!c&&!!current&&c.epoch===current.epoch&&same(c,current);
 async function read(){const ts=await api.tabs.query({active:true,windowId});return ts.length===1?normalize(ts[0]):null;}
 async function refresh(){if(closed||windowId===null)return;const id=++serial;let t;try{t=await read();}catch(_){t=null;}if(closed||id!==serial)return;if(!same(t,current)){if(!t&&!current)return;epoch++;}else if(t.title===current.title)return;current=t?Object.freeze({...t,epoch}):null;emit();}
 function changed(){invalidate();void refresh();}
 async function start(){if(started)return;started=true;try{const w=await api.windows.getCurrent();if(closed)return;if(!Number.isInteger(w?.id)||w.id<0)throw Error('WINDOW_UNAVAILABLE');windowId=w.id;
 listen(api.tabs.onActivated,i=>{if(i.windowId===windowId)changed();});
 listen(api.tabs.onUpdated,(id,ch,t)=>{if(t?.windowId!==windowId||!t.active)return;if('url' in ch||ch.status==='loading')changed();else if(ch.status==='complete'||'title' in ch)void refresh();});
 listen(api.tabs.onRemoved,(id,i)=>{if(i.windowId===windowId&&(current?.tabId===id||!current))changed();});
 listen(api.tabs.onDetached,(id,i)=>{if(i.oldWindowId===windowId)changed();});
 listen(api.tabs.onAttached,(id,i)=>{if(i.newWindowId===windowId)void refresh();});
 listen(api.windows.onFocusChanged,id=>{if(id===windowId)changed();});
 await refresh();}catch(_){invalidate();}}
 async function verify(c){if(!isCurrent(c)||!c.origin||c.loading)throw Error('CONTEXT_CHANGED');const t=await read();if(!isCurrent(c)||!same(c,t)){if(isCurrent(c))changed();throw Error('CONTEXT_CHANGED');}return c;}
 async function inject(c,files){await verify(c);const rows=await api.scripting.executeScript({target:{tabId:c.tabId,frameIds:[0]},files});const row=rows?.find(r=>r.frameId===0);if(!row||row.error||typeof row.documentId!=='string'||!row.documentId)throw Error('DOCUMENT_ID_UNAVAILABLE');await verify(c);return row.documentId;}
 async function send(c,message,documentId){await verify(c);const response=await api.tabs.sendMessage(c.tabId,{...message,context_url:c.url},documentId?{frameId:0,documentId}:{frameId:0});if(message.op==='status')await verify(c);return response;}
 const matchesSender=(s,c=current)=>isCurrent(c)&&s?.tab?.id===c.tabId&&s.tab.windowId===c.windowId&&s.frameId===0&&s.url===c.url;
 return {start,refresh,verify,inject,send,isCurrent,matchesSender,ownerWindowId:()=>windowId,get:()=>current,subscribe:f=>{listeners.add(f);f(current);return()=>listeners.delete(f);},close:()=>{closed=true;serial++;current=null;for(const r of removers)r();listeners.clear();}};
}
if(typeof module==='object'&&module.exports){module.exports={createContext};return;}
const ctx=root.MynaSidebarContext=createContext(browser);
const header=document.createElement('section');header.style.cssText='border:1px solid #888;padding:8px;margin:8px 0;border-radius:8px';const title=document.createElement('strong');title.textContent='Myna — Contexte de cette fenêtre';const status=document.createElement('p');status.setAttribute('role','status');status.style.overflowWrap='anywhere';const note=document.createElement('small');note.textContent='Les journaux d’ancrage restent des diagnostics globaux. Les commandes et séquences concernent uniquement la page affichée.';header.append(title,status,note);document.body.prepend(header);
ctx.subscribe(c=>{status.textContent=c?`Fenêtre ${c.windowId} · Onglet ${c.tabId}\n${c.title||c.origin||'Page non autorisable'}${c.loading?' — chargement…':''}`:'Synchronisation du contexte…';status.style.whiteSpace='pre-wrap';});
const refreshTimer=setInterval(()=>void ctx.refresh(),2000);addEventListener('unload',()=>{clearInterval(refreshTimer);ctx.close();},{once:true});void ctx.start();
})(globalThis);
