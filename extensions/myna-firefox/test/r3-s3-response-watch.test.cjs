'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createWatcher}=require('../response-watch.js');
const STOP='Arrêter', READY='Démarrer une conversation vocale', URL='https://chatgpt.com/c/test';
function harness(){
 let time=0, buttons=[],events=[],clicks=0,focus=true,hit=true,cleaned=0;
 const doc={documentElement:{},visibilityState:'visible',hasFocus:()=>focus,querySelectorAll:()=>buttons,elementFromPoint:()=>hit?buttons[0]:null};
 const win={location:{href:URL,origin:'https://chatgpt.com'},innerWidth:100,innerHeight:100,getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),MutationObserver:class{observe(){}disconnect(){cleaned++;}},setInterval:()=>1,clearInterval(){},setTimeout:()=>2,clearTimeout(){}};
 const button=(name,opts={})=>({isConnected:true,parentElement:null,type:'button',disabled:false,getAttribute:k=>k==='aria-label'?name:null,closest:q=>q==='form'&&opts.form?{}:null,matches:()=>false,getClientRects:()=>opts.hidden?[]:[1],getBoundingClientRect:()=>({left:0,top:0,width:20,height:20}),contains:()=>false,click(){clicks++;},...opts});
 const w=createWatcher({doc,win,now:()=>time,publish:x=>events.push(x.state),stableMs:750,maxMs:10000});
 return {w,doc,win,events,button,set(...b){buttons=b;},advance(n){time+=n;w.check();},focus(v){focus=v;},hit(v){hit=v;},get clicks(){return clicks;},get cleaned(){return cleaned;}};
}
function busy(h){h.set(h.button(STOP));h.w.check();}
function ready(h,opts){h.set(h.button(READY,opts));h.w.check();h.advance(750);}
function start(h,mode='notify'){assert.equal(h.w.start(mode,URL).ok,true);}
test('initial idle does not notify; actual busy-to-ready transition does',()=>{const h=harness();h.set(h.button(READY));start(h);h.advance(1000);assert.equal(h.w.status().state,'waiting_for_stop');busy(h);ready(h);assert.equal(h.w.status().state,'completed');assert.equal(h.clicks,0);assert.equal(h.cleaned,1);});
test('watch can start during generation',()=>{const h=harness();h.set(h.button(STOP));start(h);assert.equal(h.w.status().state,'generating');ready(h);assert.equal(h.w.status().state,'completed');});
test('stop disappearing alone does not finish',()=>{const h=harness();start(h);busy(h);h.set();h.advance(1500);assert.equal(h.w.status().state,'generating');});
test('ready must remain stable; replaced nodes and stop reset stability',()=>{const h=harness();start(h);busy(h);h.set(h.button(READY));h.w.check();h.advance(600);busy(h);h.set(h.button(READY));h.w.check();h.advance(749);assert.equal(h.w.status().state,'generating');h.advance(1);assert.equal(h.w.status().state,'completed');});
test('click exactly once on foreground ready button',()=>{const h=harness();start(h,'click');busy(h);ready(h);h.advance(1000);assert.equal(h.clicks,1);assert.equal(h.w.status().state,'click_dispatched');});
test('hidden tab can notify but cannot click',()=>{for(const mode of ['notify','click']){const h=harness();start(h,mode);busy(h);h.doc.visibilityState='hidden';ready(h);assert.equal(h.w.status().state,mode==='notify'?'completed':'click_blocked');assert.equal(h.clicks,0);}});
test('unfocused or occluded click blocked',()=>{for(const prop of ['focus','hit']){const h=harness();start(h,'click');busy(h);h[prop](false);ready(h);assert.equal(h.w.status().state,'click_blocked');assert.equal(h.clicks,0);}});
test('form submission blocked',()=>{const h=harness();start(h,'click');busy(h);ready(h,{form:true,type:'submit'});assert.equal(h.w.status().state,'click_blocked');});
test('disabled ready button is not completion',()=>{const h=harness();start(h);busy(h);ready(h,{disabled:true});assert.equal(h.w.status().state,'generating');});
test('ambiguous targets fail closed',()=>{const h=harness();start(h,'click');busy(h);h.set(h.button(READY),h.button(READY));h.w.check();assert.equal(h.w.status().state,'ambiguous');assert.equal(h.clicks,0);});
test('hidden duplicate ignored',()=>{const h=harness();start(h);busy(h);h.set(h.button(READY),h.button(READY,{hidden:true}));h.w.check();h.advance(750);assert.equal(h.w.status().state,'completed');});
test('cancellation and changed URL prevent actions',()=>{for(const kind of ['cancel','navigate','pagehide']){const h=harness();start(h,'click');busy(h);if(kind==='cancel')h.w.cancel();if(kind==='navigate'){h.win.location.href=URL+'2';h.w.check();}if(kind==='pagehide')h.w.pagehide();ready(h);assert.equal(h.clicks,0);assert.equal(h.w.status().state,kind==='cancel'?'cancelled':'page_changed');}});
test('timeout, no duplicate watchers, wrong origin refused',()=>{const h=harness();start(h);assert.equal(h.w.start('click',URL).ok,false);h.advance(10000);assert.equal(h.w.status().state,'timeout');h.win.location.origin='https://example.com';assert.equal(h.w.start('notify',URL).ok,false);});
test('natural route bounded; no generic selectors or arbitrary action',()=>{const R=require('../intent-router.js');assert.deepEqual(R.route('Préviens-moi quand la réponse est terminée').action,{type:'response_watch',mode:'notify'});assert.deepEqual(R.route('Attends la fin de la réponse puis démarre une conversation vocale').action,{type:'response_watch',mode:'click'});assert.equal(R.validate({type:'response_watch',mode:'click',selector:'button'}),false);assert.equal(R.validate({type:'response_watch',mode:'send'}),false);});
