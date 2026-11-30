const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../response-bridge-background.js'),'utf8');
const url='https://chatgpt.com/g/g-p-0123456789abcdef0123456789abcdef-mistralrs/c/a';
const sender={id:'x',frameId:0,url,tab:{id:3,url}};
const event={type:'response_completed',version:1,conversation:new URL(url).pathname,event_id:'a'.repeat(64),question:'SECRET QUESTION',answer:'SECRET ANSWER 😀'};
const m={type:'myna.response.bridge',version:1,event};
function harness({ack={ok:true,duplicate:false},allowed=true,reject=false,nativeReject=false,containsReject=false,hold=false,speechReject=false,speechStatus='accepted'}={}){
 const listeners=[],calls=[],native=[],permission=[];let release;
 const browser={runtime:{id:'x',getURL:()=> 'moz-extension://test/sidebar.html',onMessage:{addListener:f=>listeners.push(f)},sendNativeMessage:async(...a)=>{native.push(a);if(a[0]==='myna.speech_adapter'){if(speechReject)throw Error('offline');return {status:speechStatus};}if(nativeReject)throw Error('offline');if(hold)return new Promise(r=>release=r);return ack;}},permissions:{contains:async p=>{permission.push(p);if(containsReject)throw Error('unavailable');return allowed;}},notifications:{create:async(...a)=>{calls.push(a);if(reject)throw Error('denied');return a[0];}}};
 vm.runInNewContext(source,{browser,URL,TextEncoder,setTimeout,clearTimeout});return {listeners,calls,native,permission,release:r=>release(r),send:()=>listeners[0](m,sender)};
}
test('notify once only after positive acknowledgement, metadata only',async()=>{const h=harness({hold:true});const p=h.send();assert.equal(h.calls.length,0);h.release({ok:true,duplicate:false});const r=await p;assert.equal(r.notification,'submitted');assert.equal(r.ok,true);assert.equal(h.calls.length,1);const [id,n]=h.calls[0];assert.equal(id,'myna-delivery-'+event.event_id);assert.match(n.message,/mistralrs · 15 caractères/);assert.doesNotMatch(JSON.stringify(n),/SECRET|0123456789abcdef/);});
test('duplicates, queue full, unknown ack and bridge failure never notify',async()=>{for(const opts of [{ack:{ok:true,duplicate:true}},{ack:{ok:false,code:'QUEUE_FULL'}},{ack:{ok:true}},{nativeReject:true}]){const h=harness(opts);const r=await h.send();assert.equal(h.calls.length,0);assert.equal(h.permission.length,0);if(opts.ack?.duplicate)assert.equal(r.duplicate,true);if(opts.ack?.code)assert.equal(r.code,'QUEUE_FULL');if(opts.nativeReject)assert.equal(r.code,'NATIVE_BRIDGE_UNAVAILABLE');}});
test('permission denied does not invalidate receipt',async()=>{const h=harness({allowed:false});const r=await h.send();assert.equal(r.ok,true);assert.equal(r.notification,'permission_required');assert.equal(h.calls.length,0);});
test('notification failures do not invalidate receipt',async()=>{for(const opts of [{reject:true},{containsReject:true}]){const r=await harness(opts).send();assert.equal(r.ok,true);assert.equal(r.notification,'failed');}});
test('untrusted sender or wrong conversation cannot transmit or notify',()=>{const h=harness();const f=h.listeners[0];for(const s of [{...sender,id:'other'},{...sender,frameId:1},{...sender,url:'https://chatgpt.com/c/other'}])assert.equal(f(m,s),false);assert.equal(h.native.length,0);assert.equal(h.calls.length,0);});
test('queue reads never notify',async()=>{const h=harness();await h.listeners[1]({type:'myna.response.queue.list',version:1},{id:'x',url:'moz-extension://test/sidebar.html'});assert.equal(h.calls.length,0);});
test('concurrent duplicate ACK notifies once',async()=>{const h=harness();let count=0; // Separate harnesses emulate the authoritative native admission result.
 const hs=[h,harness({ack:{ok:true,duplicate:true}})];await Promise.all(hs.map(x=>x.send()));count=hs.reduce((n,x)=>n+x.calls.length,0);assert.equal(count,1);});
test('slow permission check times out without late notification',async()=>{const ls=[],calls=[];let release;const browser={runtime:{id:'x',onMessage:{addListener:f=>ls.push(f)},sendNativeMessage:async()=>({ok:true,duplicate:false})},permissions:{contains:()=>new Promise(r=>release=r)},notifications:{create:async(...a)=>calls.push(a)}};vm.runInNewContext(source,{browser,URL,TextEncoder,setTimeout:(f)=>setTimeout(f,5),clearTimeout});const r=await ls[0](m,sender);assert.equal(r.ok,true);assert.equal(r.notification,'timeout');release(true);await new Promise(r=>setImmediate(r));assert.equal(calls.length,0);});

test('sidebar permission prompt only on a user click; existing granted permission hides button',async()=>{
 const sidebar=fs.readFileSync(require.resolve('../response-queue-sidebar.js'),'utf8');let granted=false,requests=0;const created=[],permissionEvents=[];
 const element=()=>({children:[],listeners:{},append(...nodes){this.children.push(...nodes)},setAttribute(){},addEventListener(k,f){this.listeners[k]=f},replaceChildren(){this.children=[]}});
 const document={body:element(),createElement:()=>{const e=element();created.push(e);return e;}};
 const ctx={get:()=>null,subscribe:f=>f(null),isCurrent:()=>true};
 const browser={runtime:{sendMessage:async()=>({ok:true,items:[]})},permissions:{contains:async()=>granted,request:async()=>{requests++;granted=true;return true;},onAdded:{addListener:f=>permissionEvents.push(f)},onRemoved:{addListener:f=>permissionEvents.push(f)}}};
 vm.runInNewContext(sidebar,{browser,document,MynaSidebarContext:ctx,URL,setInterval:()=>1,clearInterval(){},addEventListener(){}});
 await new Promise(r=>setImmediate(r));const btn=created.find(x=>x.textContent==='Autoriser les notifications de réception');const status=created.find(x=>x.textContent?.startsWith('Notifications de réception :'));
 assert.equal(btn.hidden,false);assert.equal(btn.disabled,false);assert.equal(requests,0);assert.match(status.textContent,/non autorisées/);
 await btn.listeners.click();await new Promise(r=>setImmediate(r));assert.equal(requests,1);assert.equal(btn.hidden,true);assert.match(status.textContent,/autorisées/);
 granted=false;permissionEvents[1]();await new Promise(r=>setImmediate(r));assert.equal(btn.hidden,false);assert.equal(requests,1);
});

test('S1A speech only on fresh admission, fixed title and opaque ID',async()=>{
 const h=harness();const r=await h.send();assert.equal(r.speech,'accepted');assert.equal(h.native.length,2);
 assert.equal(h.native[1][0],'myna.speech_adapter');
 assert.deepEqual(JSON.parse(JSON.stringify(h.native[1][1])),{version:1,type:'delivery_title',event_id:event.event_id,title:'Myna — Nouvelle réponse disponible'});
 for(const opts of [{ack:{ok:true,duplicate:true}},{ack:{ok:true}},{ack:{ok:false,code:'QUEUE_FULL'}},{nativeReject:true}]){
  const n=harness(opts);await n.send();assert.equal(n.native.filter(x=>x[0]==='myna.speech_adapter').length,0);
 }
});
test('S1A speech failure never changes admission or visual notification',async()=>{
 for(const opts of [{speechReject:true},{speechStatus:'unknown'},{speechStatus:'duplicate'},{speechStatus:'rejected'}]){
  const h=harness(opts);const r=await h.send();assert.equal(r.ok,true);assert.equal(r.notification,'submitted');assert.equal(r.speech,opts.speechReject?'unavailable':opts.speechStatus);
 }
});
