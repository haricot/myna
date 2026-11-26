"use strict";
const test=require("node:test"), assert=require("node:assert/strict"), vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const src=fs.readFileSync(path.join(__dirname,"..","background.js"),"utf8");
function harness(){
  const sent=[],stops=[],badges=[];let tab={id:1,url:"https://example.org/a"}, focused=true, allowed=true,n=0;
  const noop={addListener(){}};
  const c={console,URL,crypto:{randomUUID:()=>`session-${++n}`},setTimeout,clearTimeout,
    browser:{runtime:{connectNative(){return {onMessage:noop,onDisconnect:noop,postMessage(m){sent.push(m);}};}},
    action:{onClicked:noop,async setBadgeText(m){badges.push(m);},async setBadgeBackgroundColor(){}},
    tabs:{onRemoved:noop,onUpdated:noop,async query(){return [tab];},async sendMessage(id,m){if(m.type==="myna.anchor.stop")stops.push({id,...m});return {ok:true};}},
    windows:{async getLastFocused(){return {id:1,focused,type:"normal"};}},
    permissions:{async contains(){return allowed;}},scripting:{async executeScript(){}}}};
  vm.createContext(c);vm.runInContext(src+"\nglobalThis.h={arm,prepare,onNativeMessage,state:()=>active};",c);
  return {...c.h,sent,stops,badges,tab(t){tab=t;},focus(v){focused=v;},allow(v){allowed=v;}};
}
const release=(h,id)=>h.onNativeMessage({type:"release",protocol:1,session_id:id});
test("S2B automatic lease is released and next tab captures a fresh cursor",async()=>{
 const h=harness();assert.equal(await h.prepare(),true);let id=h.state().sessionId;
 await release(h,id);assert.equal(h.state(),null);assert.equal(h.stops[0].session_id,id);assert.equal(h.sent.at(-1).retained,false);
 h.tab({id:2,url:"https://example.org/b"});assert.equal(await h.prepare(),true);assert.equal(h.state().tabId,2);assert.notEqual(h.state().sessionId,id);
});
test("S2B manual pin survives release and non-foreground prepare",async()=>{
 const h=harness();await h.arm({id:1},false);const id=h.state().sessionId;await release(h,id);assert.equal(h.sent.at(-1).retained,true);assert.equal(h.stops.length,0);h.focus(false);assert.equal(await h.prepare(),true);assert.equal(h.state().sessionId,id);
});
test("S2B stale release does not stop a newer lease",async()=>{
 const h=harness();await h.prepare();const id=h.state().sessionId;await release(h,"old");assert.equal(h.state().sessionId,id);assert.equal(h.stops.length,0);assert.equal(h.sent.at(-1).retained,false);
});
test("S2B permission remains mandatory for automatic capture",async()=>{
 const h=harness();h.allow(false);assert.equal(await h.prepare(),false);assert.equal(h.state(),null);
});
