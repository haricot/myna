"use strict";
const test=require("node:test"), assert=require("node:assert/strict"), vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const R=require("../intent-router.js");
const code=fs.readFileSync(path.join(__dirname,"..","navigation.js"),"utf8");
function fixture(options={}) {
  let listener, open=false, dispatched=0, clicked=0, extra=[], itemReady=!options.delayed;
  const location={href:"https://example.org/",origin:"https://example.org"};
  function node(text,attrs={},tagName="DIV") {
    return {tagName,isConnected:true,innerText:text,textContent:text,
      getAttribute(k){return attrs[k]??null;},hasAttribute(k){return k in attrs;},matches(){return false;},
      closest(q){return q==='[role="menu"]'?menu:null;},getBoundingClientRect(){return {x:0,y:0,width:100,height:20};},
      click(){clicked++;if(!options.noNavigation)location.href="https://example.org/usage";},
      dispatchEvent(e){assert.equal(e.type,"pointerdown");dispatched++;if(!options.stuck){open=true;attrs["aria-expanded"]="true";attrs["data-state"]="open";if(options.delayed)setTimeout(()=>{itemReady=true;},120);}return true;}};
  }
  const trigger=node("Utilisation",{"aria-haspopup":"menu","aria-expanded":"false","aria-controls":"usage-menu"},"BUTTON");
  const menu=node("",{role:"menu",id:"usage-menu"});
  const item=node(options.sensitive?"Ajouter des crédits":"Gérer l’utilisation",{role:"menuitem"});
  menu.querySelectorAll=()=>!itemReady?[]:options.ambiguous?[item,node("Gérer l’utilisation",{role:"menuitem"})]:[item,...extra];
  vm.runInNewContext(code,{browser:{runtime:{onMessage:{addListener(f){listener=f;}}}},document:{visibilityState:"visible",querySelectorAll(q){return q==='[role="menu"]'?(open?[menu]:[]):[trigger,...(open?[item,...extra]:[])];}},location,URL,PointerEvent:class{constructor(type,opts){this.type=type;Object.assign(this,opts);}},getComputedStyle(){return {display:"block",visibility:"visible",opacity:"1"};},setTimeout,clearTimeout,addEventListener(){}});
  return {request:action=>listener({type:"myna.nav.execute",version:1,action}),get dispatched(){return dispatched;},get clicked(){return clicked;}};
}
const sequence=()=>R.route("Ouvre le menu Utilisation, puis clique sur Gérer l’utilisation").action;
test("R2 route menu paths and apostrophes",()=>{
  assert.deepEqual(sequence(),{type:"menu_path",menu:"utilisation",item:"gerer l'utilisation"});
  assert.equal(R.route("button · Ouvrir le menu du profil").status,"ready");
  assert.equal(R.route("ouvre le menu Utilisation").status,"ready");
  assert.equal(R.route("ouvre terminal").status,"unmatched");
  assert.equal(R.validate({type:"menu_path",menu:"<script>",item:"test"}),false);
});
test("R2 opens a menu, lists entries and does not toggle it closed",async()=>{
  const h=fixture(), a=R.route("ouvre le menu Utilisation").action;
  let out=await h.request(a);assert.equal(out.action,"menu_opened");assert.equal(out.items[0].role,"menuitem");
  out=await h.request(a);assert.equal(out.action,"menu_opened");assert.equal(h.dispatched,1);assert.equal(h.clicked,0);
});
test("R2 compound navigation verifies URL change",async()=>{
  const h=fixture(), out=await h.request(sequence());assert.equal(out.action,"navigation_verified");assert.equal(h.dispatched,1);assert.equal(h.clicked,1);
});
test("R2 waits for delayed menu item",async()=>{
  const h=fixture({delayed:true}), out=await h.request(sequence());assert.equal(out.action,"navigation_verified");assert.equal(h.clicked,1);
});
test("R2 credit action is blocked",async()=>{
  const h=fixture({sensitive:true});const out=await h.request({type:"menu_path",menu:"Utilisation",item:"Ajouter des crédits"});assert.equal(out.code,"SENSITIVE_ACTION");assert.equal(h.clicked,0);
});
test("R2 ambiguous item is refused",async()=>{
  const h=fixture({ambiguous:true});const out=await h.request(sequence());assert.equal(out.code,"AMBIGUOUS_MENU_ITEM");assert.equal(h.clicked,0);
});
test("R2 pending menu opening can be cancelled",async()=>{
  const h=fixture({stuck:true}), pending=h.request(sequence());await h.request({type:"cancel"});const out=await pending;assert.equal(out.code,"CANCELLED");assert.equal(h.clicked,0);
});
test("R2 dispatch without URL change is not reported verified",async()=>{
  const h=fixture({noNavigation:true});const out=await h.request(sequence());assert.equal(out.action,"menu_item_dispatched");assert.equal(h.clicked,1);
});
