"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const R=require("../intent-router.js");
const src=fs.readFileSync(path.join(__dirname,"..","background.js"),"utf8");
// Exercise the actual instrumented arm() and queue in a bounded fake browser.
const trace=src.slice(src.indexOf("// MYNA_R3_S1:"),src.indexOf("async function prepare("));
function fixture({refuse=false,noPort=false}={}) {
 let data={}, badges=[], active=null;
 const context={browser:{storage:{local:{async get(k){return {[k]:data[k]};},async set(v){Object.assign(data,v);}}},scripting:{async executeScript(){}},tabs:{async sendMessage(){return refuse?{ok:false,error:"Select a supported rich editor and a collapsed caret",diagnostic:{tag:"DIV",editable:true,collapsed:true,selectionInside:true,richAdapter:true,nonEditableCount:2,proseMirror:true,secret:"must not persist"}}:{ok:true};}}},crypto:{randomUUID:()=>"test-session"},port:noPort?null:{},connect(){},send(){return true;},async stop(){},async badge(id,name){badges.push(name);},active};
 vm.createContext(context);vm.runInContext(trace+"\nglobalThis.runArm=arm;globalThis.flushTrace=()=>r3TraceQueue;",context);
 return {async run(){const ok=await context.runArm({id:1});await context.flushTrace();return ok;}, get history(){return data.mynaAnchorTraceR3;},badges};
}
test("R3 natural usage route remains bounded",()=>{
 for(const phrase of ["Va dans les paramètres d’utilisation","Ouvre les paramètres d'utilisation"]){const r=R.route(phrase);assert.deepEqual(r.action,{type:"menu_path",menu:"utilisation",item:"gerer l'utilisation"});assert.equal(R.validate(r.action),true);}
 assert.equal(R.route("Ouvre mon profil").action.target.label,"ouvrir le menu du profil");
 assert.equal(R.route("Ouvre Utilisation").action.target.label,"utilisation");
 assert.equal(R.route("ouvre terminal").status,"unmatched");
 assert.equal(R.route("supprime ce dossier").status,"unmatched");
});
test("R3 success persists arm stages without dictation",async()=>{const h=fixture();assert.equal(await h.run(),true);assert.deepEqual(h.badges,["ARM"]);assert.equal(h.history.at(-1).stage,"armed");assert.ok(!JSON.stringify(h.history).includes("test-session"));});
test("R3 failure persists capture metadata and actual reason",async()=>{const h=fixture({refuse:true});assert.equal(await h.run(),false);assert.deepEqual(h.badges,["ERR"]);const event=h.history.find(e=>e.stage==="capture-refused");assert.equal(event.meta.proseMirror,true);assert.equal(event.meta.nonEditableCount,2);assert.ok(!JSON.stringify(h.history).includes("must not persist"));assert.equal(h.history.at(-1).stage,"arm-failed:capture");});
test("R3 early native failure is visible",async()=>{const h=fixture({noPort:true});assert.equal(await h.run(),false);assert.equal(h.history.at(-1).stage,"native-unavailable");});
test("R3 ProseMirror refusal preserves response contract and exposes metadata",async()=>{
 let listener;
 const host={tagName:"DIV",isConnected:true,isContentEditable:true,classList:{contains:n=>n==="ProseMirror"},contains:()=>true,querySelectorAll:()=>[{},{}]};
 const context={document:{activeElement:host,getSelection:()=>({isCollapsed:true,anchorNode:{}})},HTMLTextAreaElement:class{},HTMLInputElement:class{},MynaRichEditingHost:()=>host,MynaRichAnchor:class{constructor(){throw Error("refused");}},browser:{runtime:{onMessage:{addListener(f){listener=f;}}}},addEventListener(){}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","content.js"),"utf8"),context);
 const result=await listener({type:"myna.anchor.arm",session_id:"test"});
 assert.equal(result.ok,false);assert.equal(Object.keys(result).length,2);
 const meta=await listener({type:"myna.anchor.diagnostic"});
 assert.equal(meta.proseMirror,true);assert.equal(meta.nonEditableCount,2);assert.equal(meta.collapsed,true);assert.equal(meta.selectionInside,true);
});
