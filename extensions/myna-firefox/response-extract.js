/* MYNA_R3_S4_1 — read-only ChatGPT turn extraction; DOM is untrusted data. */
(function(root){'use strict';
const MAX=240000, ID=/^[A-Za-z0-9_-]{1,160}$/;
const ignored='button,[role="button"],svg,script,style,template,[hidden],[aria-hidden="true"],.sr-only,[data-testid="copy-turn-action-button"]';
function hidden(el){return !!el.closest('[hidden],[aria-hidden="true"],.sr-only');}
function inlineCode(s){const n=Math.max(0,...Array.from(s.matchAll(/`+/g),m=>m[0].length))+1;const q='`'.repeat(n);return q+(s.startsWith('`')||s.endsWith('`')?' '+s+' ':s)+q;}
function markdown(el){let count=0;
 // Coalesce only adjacent synthetic layout separators; never rewrite literal content.
 function render(parts){const out=[];let pending=0;for(const part of parts){if(typeof part==='number'){pending=Math.max(pending,part);continue;}if(!part)continue;if(pending){out.push('\n'.repeat(pending));pending=0;}out.push(part);}if(pending)out.push('\n'.repeat(pending));return out.join('');}
 function walk(n,depth=0){if(++count>30000||depth>80)throw Error('DOM_LIMIT');if(n.nodeType===3)return [n.nodeValue||''];if(n.nodeType!==1||n.matches(ignored))return [];const tag=n.tagName;
 if(tag==='PRE'){const c=n.querySelector('code');const text=(c||n).textContent;const runs=text.match(/`+/g)||[];const f='`'.repeat(Math.max(3,...runs.map(x=>x.length+1)));const lang=(c?.className||'').toString().match(/(?:^|\s)language-([\w+-]{1,40})(?:\s|$)/)?.[1]||'';return [2,f+lang+'\n'+text+(text.endsWith('\n')?'':'\n')+f,2];}
 if(tag==='BR')return ['\n'];if(tag==='IMG')return [n.getAttribute('alt')||''];
 const kids=()=>Array.from(n.childNodes,c=>walk(c,depth+1)).flat();
 if(tag==='UL'||tag==='OL'){let idx=Number(n.getAttribute('start'))||1;return [1,Array.from(n.children).filter(c=>c.tagName==='LI').map(c=>{const prefix=tag==='OL'?`${idx++}. `:'- ';return prefix+render(walk(c,depth+1)).trim().replace(/\n/g,'\n'+' '.repeat(prefix.length));}).join('\n'),1];}
 if(tag==='TABLE'){const rows=Array.from(n.querySelectorAll('tr')).map(r=>Array.from(r.cells,c=>render(walk(c,depth+1)).trim().replace(/\|/g,'\\|').replace(/\n/g,' ')));if(!rows.length)return [];const cols=rows[0].length;if(!cols||rows.some(r=>r.length!==cols))return [1,...kids(),1];const line=r=>'| '+r.join(' | ')+' |';return [2,[line(rows[0]),line(Array(cols).fill('---')),...rows.slice(1).map(line)].join('\n'),2];}
 const parts=kids();if(tag==='P')return [2,...parts,2];
 if(!/^H[1-6]$/.test(tag)&&!['BLOCKQUOTE','STRONG','B','EM','I','CODE','A'].includes(tag))return parts;
 const s=render(parts);if(/^H[1-6]$/.test(tag))return [2,'#'.repeat(Number(tag[1]))+' '+s.trim(),2];if(tag==='BLOCKQUOTE')return [2,s.trim().split('\n').map(x=>'> '+x).join('\n'),2];if(tag==='STRONG'||tag==='B')return [s?'**'+s+'**':''];if(tag==='EM'||tag==='I')return [s?'*'+s+'*':''];if(tag==='CODE')return [inlineCode(s)];if(tag==='A'){const href=n.getAttribute('href')||'';try{const u=new URL(href,'https://chatgpt.com');if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return ['['+s+']('+u.href.replace(/\)/g,'%29')+')'];}catch(_){}return [s];}return parts;
 }const result=render(walk(el)).trim();if(result.length>MAX)throw Error('RESPONSE_TOO_LARGE');return result;}
// Prefer explicit author markers, independent of the HTML main tag. Never infer roles from text or position.
const ROLE='[data-message-author-role="user"],[data-message-author-role="assistant"]';
const TURN='[data-turn="user"],[data-turn="assistant"]';
function role(e){return e.getAttribute('data-message-author-role')||e.getAttribute('data-turn');}
function eligible(e){return !hidden(e)&&!e.closest('nav,aside,dialog,[role="dialog"],form,[contenteditable="true"]');}
function messageId(e){return e.getAttribute('data-message-id')||e.getAttribute('data-turn-id');}
function diagnosticCounts(doc){const count=s=>doc.querySelectorAll(s).length;return {main:count('main'),roleMain:count('[role="main"]'),authorUser:count('[data-message-author-role="user"]'),authorAssistant:count('[data-message-author-role="assistant"]'),visibleAuthors:[...doc.querySelectorAll(ROLE)].filter(eligible).length,turnUser:count('[data-turn="user"]'),turnAssistant:count('[data-turn="assistant"]'),turnTestId:count('[data-testid^="conversation-turn-"]'),messageId:count('[data-message-id]'),turnId:count('[data-turn-id]'),markdown:count('.markdown')};}
function diagnosticStructure(doc){
 const MAX_NODES=30000, MAX_ROOTS=40, MAX_FRAMES=20;
 const SEMANTIC=/(?:^|[-_])(?:message|turn|conversation|assistant|user|human|markdown|prose|thread|chat|content|response|answer|question|prompt|text|bubble|role|author|group|article|richtext|rendered|paragraph|composer|scroll|transcript|virtual|agent)(?:$|[-_])/i;
 const labels=new Set(['Arrêter','Démarrer une conversation vocale','Copier','Copier le message','Copier la réponse','Lire à voix haute','Modifier','Modifier le message','Régénérer','Réessayer','Bonne réponse','Mauvaise réponse','Stop','Start voice conversation','Copy','Copy message','Read aloud','Edit','Regenerate','Retry']);
 const semanticValues=new Set(['user','assistant','human','system','tool','bot','model','agent','main','article','log','list','listitem','group','region','document','feed','button','true','false','presentation','none']);
 const semanticAttrs=/^(?:role|data-(?:message-author-role|turn|role|author|author-role|speaker|message-role|message-type|testid|slot|state|type|part|component)|slot|part)$/;
 function desc(e){const d={tag:e.localName};const classes=(e.getAttribute('class')||'').split(/\s+/).filter(x=>x.length<=65&&/^[a-zA-Z0-9_-]+$/.test(x)&&SEMANTIC.test(x)).slice(0,8);if(classes.length)d.classes=classes;
  const attrs=[...e.attributes].map(a=>a.name).filter(n=>n!=='class'&&n!=='style'&&n!=='id').slice(0,24);if(attrs.length)d.attrs=attrs;
  const semantic={};for(const a of e.attributes){if(!semanticAttrs.test(a.name))continue;const v=a.value;if(semanticValues.has(v))semantic[a.name]=v;else if(a.name==='data-testid'&&/^(?:conversation-turn|message|assistant|user|chat|thread|copy-turn-action-button|composer)(?:[-_][a-zA-Z0-9_-]+)?$/.test(v)){semantic[a.name]=v.replace(/[0-9a-f]{8,}/gi,'#').replace(/\d+/g,'#').slice(0,80);}}
  if(Object.keys(semantic).length)d.semantic=semantic;const label=e.getAttribute('aria-label');if(labels.has(label))d.label=label;return d;}
 function path(e,limit=12){const out=[];for(let n=e;n&&out.length<limit;){out.push(desc(n));if(n.parentElement)n=n.parentElement;else{const r=n.getRootNode();if(r?.host){out.push({tag:'#shadow-root'});n=r.host;}else break;}}return out.reverse();}
 function bucket(n){return n===0?'0':n<=15?'1-15':n<=80?'16-80':n<=300?'81-300':'301+';}
 const roots=[{root:doc,kind:'document'}],visited=new Set([doc]),frames=[],shadows=[];let scanned=0,truncated=false;
 const markers='[data-message-author-role],[data-turn],[data-message-id],[data-turn-id],[data-testid^="conversation-turn-"],.markdown';
 const rootsOut=[];
 for(let i=0;i<roots.length;i++){
  const {root,kind}=roots[i];const all=root.querySelectorAll('*');const main=[...root.querySelectorAll('main,[role="main"]')];const scope=main.length?main:[root];const candidates=[],buttons=[];let n=0;
  for(const e of all){if(++scanned>MAX_NODES){truncated=true;break;}n++;
   let sr=e.shadowRoot;let access='open';if(!sr){try{sr=globalThis.browser?.dom?.openOrClosedShadowRoot?.(e)||e.openOrClosedShadowRoot||null;access='privileged';}catch(_){}}
   if(sr&&!visited.has(sr)){if(roots.length<MAX_ROOTS){visited.add(sr);roots.push({root:sr,kind:'shadow'});shadows.push({access,host:path(e,8),rootIndex:roots.length-1});}else truncated=true;}
   if(e.localName==='iframe'&&frames.length<MAX_FRAMES){let child=null;try{child=e.contentDocument;}catch(_){}const f={element:path(e,8),accessible:!!child};if(child&&!visited.has(child)&&roots.length<MAX_ROOTS){visited.add(child);roots.push({root:child,kind:'frame'});f.rootIndex=roots.length-1;}frames.push(f);}
   if(!scope.some(s=>s===root||s.contains(e))||e.closest('nav,aside,script,style,template,svg,[hidden],[aria-hidden="true"],form,[contenteditable="true"]'))continue;
   if(labels.has(e.getAttribute('aria-label'))&&buttons.length<20)buttons.push(path(e,10));
   if(/^(p|h[1-6]|pre|blockquote|li|div|span|article|section|canvas)$/.test(e.localName)){
    const direct=[...e.childNodes].filter(x=>x.nodeType===3).reduce((s,x)=>s+(x.nodeValue||'').trim().length,0);
    if(direct>=12||/^(p|h[1-6]|pre|blockquote|article|canvas)$/.test(e.localName)&&e.textContent.length>=12||e.localName==='canvas')candidates.push({path:path(e,12),directTextLength:bucket(direct),childCount:e.children.length});
   }
  }
  const outline=[];function outlineWalk(e,depth){if(outline.length>=70||depth>7)return;outline.push({depth,...desc(e),childCount:e.children.length});if(/^(svg|script|style|template|canvas)$/.test(e.localName))return;for(const child of [...e.children].slice(0,8))outlineWalk(child,depth+1);}
  for(const s of main.length?main:[root.documentElement||root]){if(s.nodeType===1)outlineWalk(s,0);else for(const c of [...s.children].slice(0,8))outlineWalk(c,0);}
  const unique=[];const signatures=new Set();for(const c of [...candidates.slice(-30).reverse(),...candidates.slice(0,20)]){const sig=JSON.stringify(c.path);if(signatures.has(sig))continue;signatures.add(sig);unique.push(c);if(unique.length>=12)break;}
  rootsOut.push({kind,elementCount:all.length,scanned:n,mainCount:main.length,markerCount:root.querySelectorAll(markers).length,paragraphCount:root.querySelectorAll('p').length,articleCount:root.querySelectorAll('article').length,canvasCount:root.querySelectorAll('canvas').length,mainTextSize:main.map(m=>bucket(m.textContent.length)),candidateCount:candidates.length,outline,candidates:unique,knownActionButtons:buttons});if(scanned>MAX_NODES)break;
 }
 let selection=null;try{const s=doc.getSelection();const n=s?.anchorNode;const e=n?.nodeType===1?n:n?.parentElement;if(e)selection={collapsed:s.isCollapsed,anchor:path(e,15)};}catch(_){}
 return {structureVersion:3,originIsChatGPT:doc.location?.origin==='https://chatgpt.com',pathKind:/\/c\//.test(doc.location?.pathname||'')?'conversation':'other',topFrame:doc.defaultView?.top===doc.defaultView,scanned,truncated,roots:rootsOut,shadows,frames,selection};
}

function diagnostic(doc){const c=s=>doc.querySelectorAll(s).length;return {...diagnosticCounts(doc),transcript:c(TRANSCRIPT),turnKey:c('[data-turn-key]'),userBubble:c(BUBBLE),responseBody:c(BODY),dilResponse:c(DIL),structure:diagnosticStructure(doc)};}

// R3/S4.1 Rev4: transcript layout observed in the user's Firefox structural report.
const TRANSCRIPT='[data-rail-chat-transcript][data-chatgpt-conversation-selection-target]';
const BUBBLE='[data-user-message-bubble]';
const BODY='[data-response-body]';
const DIL='[data-dil-response]';
function modernEligible(e){if(!eligible(e)||e.closest('[inert]'))return false;const win=e.ownerDocument.defaultView;for(let n=e;n;n=n.parentElement){const s=win?.getComputedStyle(n);if(s&&(s.display==='none'||s.visibility==='hidden'||s.visibility==='collapse'))return false;}return true;}
function modernId(kind,raw){if(typeof raw!=='string'||!raw.trim())return null;const prefix=kind+'_';if(ID.test(prefix+raw)&&!raw.startsWith('encoded_'))return prefix+raw;const bytes=new TextEncoder().encode(raw);const v=prefix+'encoded_'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');return ID.test(v)?v:null;}
function modernTurnKey(e){return e.closest('[data-turn-key]')?.getAttribute('data-turn-key');}
function modernMessageId(e){if(e.matches(BUBBLE))return modernId('q',modernTurnKey(e));
 const ids=[...e.querySelectorAll('[data-chatgpt-selection-message-id]')].filter(modernEligible).map(x=>x.getAttribute('data-chatgpt-selection-message-id')).filter(Boolean);
 const unique=[...new Set(ids)];if(unique.length>1)throw Error('AMBIGUOUS_ANSWER_ID');if(unique.length===1)return modernId('a',unique[0]);
 const sources=[...new Set([...e.querySelectorAll('[data-dil-source-message-id]')].filter(modernEligible).map(x=>x.getAttribute('data-dil-source-message-id')).filter(Boolean))];
 if(sources.length>1)throw Error('AMBIGUOUS_ANSWER_ID');return modernId('a',sources[0]);
}
function modernTurns(doc){
 const all=[...doc.querySelectorAll(TRANSCRIPT)].filter(modernEligible);if(!all.length)return null;if(all.length!==1)throw Error('AMBIGUOUS_TRANSCRIPT');const transcript=all[0];
 const els=[...transcript.querySelectorAll(BUBBLE+','+BODY)].filter(e=>modernEligible(e)&&e.closest(TRANSCRIPT)===transcript&&!e.parentElement?.closest(BUBBLE+','+BODY));
 const u=els.findLastIndex(e=>e.matches(BUBBLE));if(u<0)throw Error('QUESTION_NOT_FOUND');const user=els[u],id=modernMessageId(user);if(!id)throw Error('QUESTION_ID_MISSING');
 if(els.filter(e=>e.matches(BUBBLE)&&modernMessageId(e)===id).length!==1)throw Error('AMBIGUOUS_QUESTION');
 const answer=els.slice(u+1).filter(e=>e.matches(BODY)).at(-1)||null;
 if(answer&&!modernTurnKey(answer))throw Error('ANSWER_ID_INVALID');
 return {user,id,answer,els,layout:'transcript'};
}
function modernAnswer(a){const blocks=[...a.querySelectorAll(DIL)].filter(modernEligible);const top=blocks.filter(e=>!blocks.some(p=>p!==e&&p.contains(e)));if(!top.length)throw Error('ANSWER_MARKDOWN_NOT_UNIQUE');return top.map(markdown).filter(Boolean).join('\n\n');}

function turns(doc){
 const current=modernTurns(doc);if(current)return current;
 const explicit=[...doc.querySelectorAll(ROLE)].filter(eligible);
 const wrappers=[...doc.querySelectorAll(TURN)].filter(eligible);
 // A wrapper with an explicit author descendant represents the same message, not a second turn.
 const els=[...new Set([...explicit,...wrappers.filter(e=>!explicit.some(x=>e.contains(x)||x.contains(e)))])].sort((a,b)=>a===b?0:a.compareDocumentPosition(b)&4?-1:1).filter(e=>!e.parentElement?.closest(ROLE+','+TURN)||explicit.includes(e)&&!e.parentElement?.closest(ROLE));
 if(!els.length)throw Error('TURN_NOT_FOUND');
 const u=els.findLastIndex(e=>role(e)==='user');if(u<0)throw Error('QUESTION_NOT_FOUND');
 const user=els[u],id=messageId(user);if(!ID.test(id||''))throw Error('QUESTION_ID_MISSING');
 if(els.filter(e=>messageId(e)===id).length!==1)throw Error('AMBIGUOUS_QUESTION');
 const tail=els.slice(u+1).filter(e=>role(e)==='assistant');
 return {user,id,answer:tail.at(-1)||null,els,layout:'legacy'};
}
function question(user){const preferred=[...user.querySelectorAll('[data-message-content],.whitespace-pre-wrap')].filter(e=>!hidden(e));const top=preferred.filter(e=>!preferred.some(p=>p!==e&&p.contains(e)));if(top.length>1)throw Error('AMBIGUOUS_QUESTION_CONTENT');const q=markdown(top[0]||user);if(!q)throw Error('QUESTION_EMPTY');return q;}
function capture(doc){const t=turns(doc);return {question_id:t.id,question:question(t.user),layout:t.layout};}
async function extract(doc,url,context,cryptoApi=root.crypto){if(!context)throw Error('NO_GENERATION_CONTEXT');const t=turns(doc);if(t.layout!==context.layout||t.id!==context.question_id||question(t.user)!==context.question)throw Error('QUESTION_CHANGED');const a=t.answer;if(!a)throw Error('ANSWER_NOT_FOUND');const modern=t.layout==='transcript';const idFor=modern?modernMessageId:messageId;const aid=idFor(a);if(!ID.test(aid||'')||aid===t.id||t.els.filter(e=>idFor(e)===aid).length!==1)throw Error('ANSWER_ID_INVALID');let answer;if(modern){answer=modernAnswer(a);}else{const blocks=[...(a.matches('.markdown')?[a]:[]),...a.querySelectorAll('.markdown')].filter(e=>!hidden(e));const top=blocks.filter(e=>!blocks.some(p=>p!==e&&p.contains(e)));if(top.length!==1)throw Error('ANSWER_MARKDOWN_NOT_UNIQUE');answer=markdown(top[0]);}if(!answer)throw Error('ANSWER_EMPTY');const u=new URL(url);if(u.origin!=='https://chatgpt.com')throw Error('INVALID_ORIGIN');const conversation=u.pathname;if(!/^\/(?:c\/[A-Za-z0-9_-]+|g\/[A-Za-z0-9_-]+\/c\/[A-Za-z0-9_-]+)$/.test(conversation))throw Error('CONVERSATION_ID_MISSING');const fields={type:'response_completed',version:1,source:'chatgpt',completion:'ui_idle_unverified',conversation,question_id:t.id,response_id:aid,question:context.question,answer,format:'rendered_markdown'};const enc=new TextEncoder();const digest=await cryptoApi.subtle.digest('SHA-256',enc.encode(JSON.stringify(fields)));const event_id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');const event={...fields,event_id};if(enc.encode(JSON.stringify(event)).length>MAX)throw Error('RESPONSE_TOO_LARGE');return event;}
// Response lifecycle is independent of the composer and scoped to the latest question.
function responseState(doc){
 const meta={state:'unknown',streaming:0,finalControls:0,answerPresent:false,code:null};
 try{
  const t=modernTurns(doc);if(!t)return {...meta,state:'legacy'};
  const transcript=t.user.closest(TRANSCRIPT);
  const afterUser=n=>!!(t.user.compareDocumentPosition(n)&4)&&!t.user.contains(n);
  const markers=[...transcript.querySelectorAll('[data-d-streaming-reveal],[data-response-starting]')].filter(n=>modernEligible(n)&&afterUser(n)&&n.closest(TRANSCRIPT)===transcript);
  meta.streaming=markers.length;meta.answerPresent=!!t.answer;
  if(markers.length)return {...meta,state:'busy'};
  if(!t.answer)return {...meta,code:'ANSWER_NOT_FOUND'};
  const turn=t.answer.closest('[data-turn-key]');if(!turn)return {...meta,code:'ANSWER_ID_INVALID'};
  const controls=[...turn.querySelectorAll('.turn-action-controls button[aria-label]')].filter(n=>modernEligible(n)&&!n.disabled&&n.getAttribute('aria-disabled')!=='true'&&n.closest('[data-turn-key]')===turn&&!!(t.answer.compareDocumentPosition(n)&4)&&!t.answer.contains(n)&&['Copier','Copier la réponse','Copy','Copy response','Lire à voix haute','Read aloud'].includes(n.getAttribute('aria-label')));
  meta.finalControls=controls.length;
  if(!controls.length)return {...meta,code:'FINAL_CONTROLS_NOT_FOUND'};
  // The answer must have an actual rendered payload and identity before reporting readiness.
  if(!modernMessageId(t.answer)||!t.answer.querySelector(DIL))return {...meta,code:'ANSWER_NOT_READY'};
  return {...meta,state:'ready',candidate:t.answer};
 }catch(e){return {...meta,code:/^[A-Z_]+$/.test(e.message)?e.message:'RESPONSE_STATE_UNKNOWN'};}
}
const api={markdown,capture,extract,diagnostic,responseState};if(typeof module==='object'&&module.exports)module.exports=api;else root.MynaResponseExtract=api;
})(globalThis);
