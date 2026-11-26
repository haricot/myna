const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
let JSDOM;
try { JSDOM = require(process.env.MYNA_TEST_JSDOM || "jsdom").JSDOM; }
catch (e) { if (process.env.MYNA_TEST_JSDOM) throw e; }
const root = path.join(__dirname, "..");
function fixture(window, markup, caretOffset, selector="p") {
  const doc = window.document;
  doc.body.innerHTML=markup;
  const host=doc.querySelector("[contenteditable]");
  host.focus();
  const n=host.querySelector(selector).firstChild;
  const r=doc.createRange(); r.setStart(n,caretOffset); r.collapse(true);
  doc.getSelection().removeAllRanges(); doc.getSelection().addRange(r);
  const anchor=new window.MynaRichAnchor(host);
  return {host,anchor,doc};
}
const cases = [
 ["successive commits after text-node normalization", w=>{
   const {host,anchor,doc}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc</p></div>', 2);
   assert.equal(anchor.insert("X"),true);
   host.normalize();
   assert.equal(anchor.insert("Y"),true);
   assert.equal(host.textContent,"abXYc");
   assert.equal(doc.getSelection().toString(),"");
 }],
 ["equivalent paragraph replacement preserves inline affinity and independent caret", w=>{
   const {host,anchor,doc}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p><strong>abc</strong>def</p></div>',3,"strong");
   assert.equal(anchor.insert("X"),true);
   const p=host.firstElementChild; p.replaceWith(p.cloneNode(true)); host.normalize();
   const tail=host.firstElementChild.lastChild;
   const r=doc.createRange();r.setStart(tail,2);r.collapse(true);
   doc.getSelection().removeAllRanges();doc.getSelection().addRange(r);
   assert.equal(anchor.insert("Y"),true);
   assert.equal(host.querySelector("strong").textContent,"abcXY");
   assert.equal(doc.getSelection().anchorNode,tail);
   assert.equal(doc.getSelection().anchorOffset,2);
 }],
 ["synchronous normalization from input listener", w=>{
   const {host,anchor}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc</p></div>',2);
   host.addEventListener("input",()=>host.normalize());
   assert.equal(anchor.insert("X"),true);
   assert.equal(anchor.insert("Y"),true);
   assert.equal(host.textContent,"abXYc");
 }],
 ["changed text with replaced nodes is refused", w=>{
   const {host,anchor}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc</p></div>',2);
   assert.equal(anchor.insert("X"),true);
   host.firstElementChild.textContent="different";
   assert.equal(anchor.insert("Y"),false);
   assert.equal(anchor.failureReason,"recovery-document-changed");
   assert.equal(host.textContent,"different");
 }],
 ["same text but changed formatting is refused", w=>{
   const {host,anchor}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc</p></div>',2);
   assert.equal(anchor.insert("X"),true);
   host.firstElementChild.innerHTML="<strong>abXc</strong>";
   assert.equal(anchor.insert("Y"),false);
   assert.equal(anchor.failureReason,"recovery-document-changed");
 }],
 ["ordinary rich hosts retain fail-closed behavior", w=>{
   const {host,anchor}=fixture(w,'<div contenteditable="true"><p>abc</p></div>',2);
   assert.equal(anchor.insert("X"),true);
   host.normalize();
   assert.equal(anchor.insert("Y"),false);
   assert.equal(anchor.failureReason,"untracked-dom-change");
 }],
 ["ProseMirror rerender before first commit is refused", w=>{
   const {host,anchor}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc</p></div>',2);
   const p=host.firstElementChild;p.replaceWith(p.cloneNode(true));
   assert.equal(anchor.insert("X"),false);
   assert.equal(anchor.failureReason,"untracked-dom-change");
 }],
 ["noneditable controls remain refused", w=>{
   const doc=w.document;doc.body.innerHTML='<div class="ProseMirror" contenteditable="true"><p>abc<span contenteditable="false">pill</span></p></div>';
   const host=doc.querySelector("[contenteditable]");host.focus();
   const r=doc.createRange();r.setStart(host.querySelector("p").firstChild,2);r.collapse(true);
   doc.getSelection().removeAllRanges();doc.getSelection().addRange(r);
   assert.throws(()=>new w.MynaRichAnchor(host));
 }],
];
for(const [name,run] of cases) test("R3/S2A: "+name,{skip:!JSDOM},()=>{
 const dom=new JSDOM("<!doctype html><body></body>",{runScripts:"outside-only"});
 try{for(const f of ["anchor.js","rich.js"])dom.window.eval(fs.readFileSync(path.join(root,f),"utf8"));run(dom.window);}
 finally{dom.window.close();}
});
