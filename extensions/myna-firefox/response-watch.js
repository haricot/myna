/* R3/S3.1 — one-shot response-state watcher, no page content exported. */
(() => {
  'use strict';
  const STOP = 'Arrêter', READY = 'Démarrer une conversation vocale';
  const MAX_MS = 15 * 60 * 1000, STABLE_MS = 750;
  function visible(el, win) {
    if (!el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    for (let n=el; n; n=n.parentElement) {
      const s=win.getComputedStyle(n);
      if (s.display==='none' || s.visibility==='hidden' || s.visibility==='collapse' || Number(s.opacity)===0) return false;
    }
    return el.getClientRects().length>0;
  }
  function candidates(doc, win, name) {
    return Array.from(doc.querySelectorAll('button[aria-label]')).filter(e=>e.getAttribute('aria-label')===name && visible(e,win));
  }
  function enabled(el) {return !el.disabled && !el.matches(':disabled') && el.getAttribute('aria-disabled')!=='true';}
  function eligibleClick(el, doc, win) {
    if (doc.visibilityState!=='visible' || !doc.hasFocus() || !enabled(el)) return false;
    if (el.closest('form') && el.type!=='button') return false;
    const r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
    if (x<0 || y<0 || x>=win.innerWidth || y>=win.innerHeight) return false;
    const hit=doc.elementFromPoint(x,y);
    return !!hit && (el===hit || el.contains(hit));
  }
  // Injectable clock/environment keeps the state machine deterministically testable.
  function createWatcher({doc,win,now=()=>Date.now(),publish,stableMs=STABLE_MS,maxMs=MAX_MS}) {
    let job=null, last={state:'idle'}, observer=null, interval=null, wake=null;
    const report=(state,mode)=>{last={state,mode};publish(last);};
    function clear() {
      observer?.disconnect(); observer=null;
      win.clearInterval(interval);interval=null;win.clearTimeout(wake);wake=null;
      job=null;
    }
    function finish(state) {const mode=job?.mode;clear();report(state,mode);}
    function check() {
      if(!job)return;
      if(win.location.href!==job.url) return finish('page_changed');
      const t=now();if(t>=job.deadline)return finish('timeout');
      const busy=candidates(doc,win,STOP), ready=candidates(doc,win,READY);
      if(busy.length>1 || ready.length>1) return finish('ambiguous');
      if(busy.length===1) {
        job.seenBusy=true;job.readySince=null;job.candidate=null;
        if(last.state!=='generating')report('generating',job.mode);
        return;
      }
      if(!job.seenBusy || ready.length!==1 || !enabled(ready[0])) {
        job.readySince=null;job.candidate=null;return;
      }
      const el=ready[0];
      if(job.candidate!==el) {job.candidate=el;job.readySince=t;return;}
      if(t-job.readySince<stableMs)return;
      if(job.mode==='notify')return finish('completed');
      // No clicks on hidden/background tabs, ambiguous targets, forms or overlays.
      if(!eligibleClick(el,doc,win))return finish('click_blocked');
      const mode=job.mode;clear();
      try {el.click();report('click_dispatched',mode);}
      catch (_) {report('click_failed',mode);}
    }
    function start(mode,url) {
      if(!['notify','click'].includes(mode) || win.location.origin!=='https://chatgpt.com' || url!==win.location.href)
        return {ok:false,code:'WRONG_PAGE_OR_MODE'};
      if(job)return {ok:false,code:'WATCH_ALREADY_RUNNING'};
      job={mode,url,deadline:now()+maxMs,seenBusy:false,readySince:null,candidate:null};
      observer=new win.MutationObserver(()=>{if(job && wake===null)wake=win.setTimeout(()=>{wake=null;check();},50);});
      observer.observe(doc.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label','aria-disabled','disabled','hidden','inert','aria-hidden','class','style']});
      interval=win.setInterval(check,250);
      report('waiting_for_stop',mode);check();
      return {ok:true,...last};
    }
    return {start,check,status:()=>({...last}),cancel:()=>{if(job)finish('cancelled');return {ok:true,...last};},pagehide:()=>{if(job)finish('page_changed');}};
  }
  if(typeof module==='object' && module.exports){module.exports={createWatcher};return;}
  if(globalThis.__mynaR3ResponseWatch)return;
  globalThis.__mynaR3ResponseWatch=true;
  const w=createWatcher({doc:document,win:window,publish:result=>{
    void browser.runtime.sendMessage({type:'myna.response-watch.event',version:1,...result}).catch(()=>{});
  }});
  browser.runtime.onMessage.addListener(message=>{
    if(message?.type!=='myna.response-watch.command' || message.version!==1)return false;
    if(message.context_url!==undefined && message.context_url!==location.href)return Promise.resolve({ok:false,code:"CONTEXT_CHANGED"});
    if(message.op==='start')return Promise.resolve(w.start(message.mode,message.url));
    if(message.op==='cancel')return Promise.resolve(w.cancel());
    if(message.op==='status')return Promise.resolve({ok:true,...w.status()});
    return Promise.resolve({ok:false,code:'BAD_WATCH_OPERATION'});
  });
  addEventListener('pagehide',()=>w.pagehide());
})();
