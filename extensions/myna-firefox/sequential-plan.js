/* MYNA_R3_S3_2 — bounded plan engine, no arbitrary selectors or text extraction. */
(function(root){'use strict';
const TARGETS=Object.freeze({stop:'Arrêter',voice:'Démarrer une conversation vocale'});
const OUTPUTS=Object.freeze({response_idle:'Le bouton Arrêter a disparu et le bouton vocal est disponible.'});
const own=(o,k)=>Object.hasOwn(o,k);
const exact=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).length===keys.length && keys.every(k=>own(o,k));
function validStep(s){
 if(!s || typeof s!=='object')return false;
 if(s.type==='wait_visible'||s.type==='wait_hidden')return exact(s,['type','target'])&&typeof s.target==='string'&&own(TARGETS,s.target);
 if(s.type==='wait_transition')return exact(s,['type','from','to'])&&typeof s.from==='string'&&typeof s.to==='string'&&own(TARGETS,s.from)&&own(TARGETS,s.to)&&s.from!==s.to;
 if(s.type==='emit_response')return exact(s,['type']);
 if(s.type==='notify')return exact(s,['type','event'])&&typeof s.event==='string'&&own(OUTPUTS,s.event);
 if(s.type==='click')return exact(s,['type','target'])&&s.target==='voice';
 return false;
}
function validate(action){return exact(action,['type','steps'])&&action.type==='sequence'&&Array.isArray(action.steps)&&action.steps.length>=2&&action.steps.length<=8&&action.steps.every(validStep)&&action.steps[0].type.startsWith('wait_')&&(action.steps.some(s=>s.type==='emit_response')?action.steps.length===2&&action.steps[0].type==='wait_transition'&&action.steps[0].from==='stop'&&action.steps[0].to==='voice'&&action.steps[1].type==='emit_response':action.steps.slice(1).some(s=>s.type==='notify'||s.type==='click'));}
function responsePlan(){return {type:'sequence',steps:[{type:'wait_transition',from:'stop',to:'voice'},{type:'notify',event:'response_idle'}]};}
function responseExtractPlan(){return {type:'sequence',steps:[{type:'wait_transition',from:'stop',to:'voice'},{type:'emit_response'}]};}
function visible(el,win){if(!el.isConnected||el.closest('[hidden],[inert],[aria-hidden="true"]'))return false;for(let n=el;n;n=n.parentElement){const s=win.getComputedStyle(n);if(s.display==='none'||['hidden','collapse'].includes(s.visibility)||Number(s.opacity)===0)return false;}return el.getClientRects().length>0;}
function candidates(doc,win,target){return [...doc.querySelectorAll('button[aria-label]')].filter(e=>e.getAttribute('aria-label')===TARGETS[target]&&visible(e,win));}
function enabled(e){return !e.disabled&&!e.matches(':disabled')&&e.getAttribute('aria-disabled')!=='true';}
function safeClick(e,doc,win){if(!enabled(e)||doc.visibilityState!=='visible'||!doc.hasFocus()||(e.closest('form')&&e.type!=='button'))return false;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(x<0||y<0||x>=win.innerWidth||y>=win.innerHeight)return false;const hit=doc.elementFromPoint(x,y);return !!hit&&(e===hit||e.contains(hit));}
function createPlanner({doc,win,now=()=>Date.now(),publish=()=>{},output,captureResponse,emitResponse,responseState,stableMs=750,maxMs=900000}){
 let job=null,observer=null,timer=null,last={state:'idle',index:0,total:0},ownerUrl=win.location.href;
 function resetForPage(){if(ownerUrl===win.location.href)return;if(job)finish('page_changed');ownerUrl=win.location.href;last={state:'idle',index:0,total:0};}
 function scopedStatus(){resetForPage();return {...last,active:!!job,stage:detail().stage,context_url:ownerUrl};}
 function detail(){const stop=candidates(doc,win,'stop'),voice=candidates(doc,win,'voice');return {stopRaw:[...doc.querySelectorAll('button[aria-label]')].filter(e=>e.getAttribute('aria-label')===TARGETS.stop).length,voiceRaw:[...doc.querySelectorAll('button[aria-label]')].filter(e=>e.getAttribute('aria-label')===TARGETS.voice).length,stopVisible:stop.length,voiceVisible:voice.length,voiceEnabled:voice.length===1&&enabled(voice[0]),seenStop:!!job?.seen,captured:!!job?.context,stage:!job?last.state:job.pending?'output_pending':job.steps[job.index]?.type==='emit_response'?'ready_to_emit':job.captureError?'capture_retry':job.seen?(job.since===null?(responseState&&job.steps.some(s=>s.type==='emit_response')?'waiting_response_ready':'waiting_voice'):(responseState&&job.steps.some(s=>s.type==='emit_response')?'stabilizing_response':'stabilizing_voice')):(responseState&&job.steps.some(s=>s.type==='emit_response')?'waiting_generation':'waiting_stop'),captureError:job?.captureError||null};}
 function responseObservation(){
  const stop=candidates(doc,win,'stop'),voice=candidates(doc,win,'voice');
  const modern=responseState?responseState():{state:'legacy'};
  const rawStop=[...doc.querySelectorAll('button[aria-label]')].filter(e=>e.getAttribute('aria-label')===TARGETS.stop).length;
  if(stop.length>1)return {state:'unknown',code:'AMBIGUOUS_TARGET'};
  if(stop.length===1)return {state:'busy',candidate:stop[0]};
  if(modern.state==='busy')return modern;
  if(rawStop)return {state:'unknown',code:'STOP_PRESENT'};
  if(modern.state!=='legacy')return modern;
  return voice.length===1&&enabled(voice[0])?{state:'ready',candidate:voice[0]}:{state:'unknown',code:'VOICE_NOT_READY'};
 }
 function idleGuard(){return responseObservation().state==='ready';}
 function report(state,code){last={state,index:job?.index??last.index,total:job?.steps.length??last.total,...(code?{code}:{})};publish({...last});}
 function finish(state,code){report(state,code);observer?.disconnect();observer=null;win.clearInterval(timer);timer=null;job=null;}
 function advance(){job.index++;job.seen=false;job.since=null;job.candidate=null;if(job.index===job.steps.length)finish('completed');else report('running');}
 function check(){if(!job)return;if(win.location.href!==job.url)return finish('page_changed');if(now()>=job.deadline)return finish('timeout');if(job.pending)return;
  const s=job.steps[job.index];
  if(s.type==='notify'||s.type==='emit_response'){
   const j=job;j.pending=true;report('output_pending');
   Promise.resolve().then(()=>{if(job!==j||win.location.href!==j.url||now()>=j.deadline)return {ok:false};if(s.type==='notify')return output(s.event);if(!idleGuard())return {ok:false,code:'RESPONSE_STATE_CHANGED'};return emitResponse(j.context,j.url,()=>job===j&&win.location.href===j.url&&now()<j.deadline&&idleGuard());}).then(r=>{if(job!==j)return;j.pending=false;if(win.location.href!==j.url)return finish('page_changed');if(now()>=j.deadline)return finish('timeout');if(r?.ok!==true)return finish('failed',r?.code||'OUTPUT_FAILED');advance();}).catch(()=>{if(job===j)finish('failed','OUTPUT_FAILED');});return;
  }
  if(responseState&&s.type==='wait_transition'&&job.steps.some(step=>step.type==='emit_response')){
   const observation=responseObservation();
   if(observation.code==='AMBIGUOUS_TARGET')return finish('failed',observation.code);
   if(observation.state==='busy'){
    job.since=null;job.candidate=null;
    if(!job.seen){if(job.captureStart==null)job.captureStart=now();try{job.context=captureResponse();job.captureError=null;job.seen=true;}catch(e){const code=/^[A-Z_]+$/.test(e.message)?e.message:'CAPTURE_FAILED';if(!['TURN_NOT_FOUND','QUESTION_NOT_FOUND','QUESTION_ID_MISSING','QUESTION_EMPTY'].includes(code)||now()-job.captureStart>=5000)return finish('failed',code);if(job.captureError!==code){job.captureError=code;report('running',code);}}}return;
   }
   if(observation.state==='ready'&&job.captureError)return finish('failed',job.captureError);
   if(!job.seen||observation.state!=='ready'){job.since=null;job.candidate=null;return;}
   if(job.since===null||job.candidate!==observation.candidate){job.since=now();job.candidate=observation.candidate;return;}
   if(now()-job.since>=stableMs)advance();return;
  }
  const a=candidates(doc,win,s.type==='wait_transition'?s.from:s.target),b=s.type==='wait_transition'?candidates(doc,win,s.to):[];
  if(a.length>1||b.length>1)return finish('failed','AMBIGUOUS_TARGET');
  if(s.type==='click'){if(a.length!==1||!safeClick(a[0],doc,win))return finish('failed','CLICK_BLOCKED');try{a[0].click();advance();}catch(_){finish('failed','CLICK_FAILED');}return;}
  let ok=false, candidate=null;
  if(s.type==='wait_visible'){ok=a.length===1&&enabled(a[0]);candidate=a[0];}
  else if(s.type==='wait_hidden'){if(a.length===1)job.seen=true;ok=job.seen&&a.length===0;}
  else {if(a.length===1){if(!job.seen&&job.steps.some(step=>step.type==='emit_response')){
    if(job.captureStart==null)job.captureStart=now();
    try{job.context=captureResponse();job.captureError=null;}catch(e){const code=/^[A-Z_]+$/.test(e.message)?e.message:'CAPTURE_FAILED';
     if(!['TURN_NOT_FOUND','QUESTION_NOT_FOUND','QUESTION_ID_MISSING','QUESTION_EMPTY'].includes(code)||now()-job.captureStart>=5000)return finish('failed',code);
     if(job.captureError!==code){job.captureError=code;report('running',code);}return;
    }
   }job.seen=true;}else if(job.captureError&&b.length===1)return finish('failed',job.captureError);
   ok=job.seen&&a.length===0&&b.length===1&&enabled(b[0]);candidate=b[0];}
  if(!ok){job.since=null;job.candidate=null;return;}
  if(job.since===null||job.candidate!==candidate){job.since=now();job.candidate=candidate;return;}
  if(now()-job.since>=stableMs)advance();
 }
 function start(action,url){resetForPage();if(job)return {ok:false,code:'PLAN_ALREADY_RUNNING'};if(!validate(action)||win.location.origin!=='https://chatgpt.com'||url!==win.location.href)return {ok:false,code:'INVALID_PLAN_OR_PAGE'};
  job={steps:JSON.parse(JSON.stringify(action.steps)),index:0,url,deadline:now()+maxMs,seen:false,since:null,candidate:null,pending:false};
  observer=new win.MutationObserver(check);observer.observe(doc.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label','aria-disabled','disabled','hidden','inert','aria-hidden','class','style','data-d-streaming-reveal','data-response-starting','data-turn-key','data-response-body']});timer=win.setInterval(check,250);report('running');check();return {ok:true,...last};}
 return {start,check,status:()=>({...last}),scopedStatus,detail,idleGuard,cancel:()=>{if(job)finish('cancelled');return {ok:true,...last};},pagehide:()=>{if(job)finish('page_changed');}};
}
const api={validate,responsePlan,responseExtractPlan,createPlanner,OUTPUTS};if(typeof module==='object'&&module.exports)module.exports=api;else root.MynaSequentialPlan=api;
})(globalThis);
