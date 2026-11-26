const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
let JSDOM;
try { JSDOM = require(process.env.MYNA_TEST_JSDOM || "jsdom").JSDOM; }
catch (e) { if (process.env.MYNA_TEST_JSDOM) throw e; }
const root = path.join(__dirname, "..");
function fixture(w, markup, where='p') {
  const d=w.document;d.body.innerHTML=markup;
  const host=d.querySelector('[contenteditable]');host.focus();
  const sel=d.getSelection();sel.removeAllRanges();
  if(where!=='none') {
    const r=d.createRange();r.setStart(where==='host'?host:host.querySelector(where),0);r.collapse(true);sel.addRange(r);
  }
  return {host,sel,d};
}
// Representative fixture, not a copy of ChatGPT's private DOM.
const pillMarkup = '<span contenteditable="false" data-inline-selection-pill="true" class="tool-pill"><span>Recherche sur le Web</span><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M1 1L2 2"/></svg><button type="button" aria-label="Retirer">×</button></span>';
const atomMark = '\uFFFC';
function atomFixture(w, before='', after='', trailing=false, two=false) {
  const {host,sel,d}=fixture(w,'<div contenteditable="true" class="ProseMirror"><p>'+before+pillMarkup+(two?pillMarkup:'')+after+(trailing?'<br class="ProseMirror-trailingBreak">':'')+'</p></div>');
  const p=host.firstElementChild, pill=p.querySelector('[data-inline-selection-pill]');
  return {host,sel,d,p,pill};
}
function caretAt(h,node,offset) {
  const r=h.d.createRange();r.setStart(node,offset);r.collapse(true);h.sel.removeAllRanges();h.sel.addRange(r);
}
function plainChildren(p) {return Array.from(p.childNodes).filter(n=>n.nodeType===3).map(n=>n.data).join('');}
const atomCases = [
 ['capture after pill alone and multiple commits',w=>{
  const h=atomFixture(w,'','',true), original=h.pill.outerHTML;caretAt(h,h.p,1);
  const a=new w.MynaRichAnchor(h.host);assert.equal(a.anchor.value,atomMark);assert.equal(a.anchor.offset,1);
  assert.equal(a.insert('Bonjour'),true);h.p.querySelector('br')?.remove();h.p.normalize();
  assert.equal(a.insert(' monde'),true);assert.equal(a.insert(' !'),true);
  assert.equal(plainChildren(h.p),'Bonjour monde !');assert.equal(h.p.firstChild,h.pill);assert.equal(h.pill.outerHTML,original);
 }],
 ['before a pill, including repeated commits',w=>{
  const h=atomFixture(w,'',' suite');const original=h.pill.outerHTML;caretAt(h,h.p,0);
  const a=new w.MynaRichAnchor(h.host);assert.equal(a.anchor.offset,0);assert.equal(a.insert('Bonjour '),true);
  h.p.normalize();assert.equal(a.insert('ici '),true);assert.equal(Array.from(h.p.childNodes).slice(0,Array.from(h.p.childNodes).indexOf(h.pill)).map(n=>n.textContent).join(''),'Bonjour ici ');assert.equal(h.pill.outerHTML,original);
 }],
 ['after trailing rendering BR with pill',w=>{
  const h=atomFixture(w,'','',true);caretAt(h,h.p,2);const a=new w.MynaRichAnchor(h.host);
  assert.equal(a.anchor.offset,1);assert.equal(a.insert('X'),true);assert.equal(h.p.childNodes[1].data,'X');
 }],
 ['sole host boundary resolves inside paragraph',w=>{
  const h=atomFixture(w,'','',true);caretAt(h,h.host,1);const a=new w.MynaRichAnchor(h.host);
  assert.equal(a.insert('X'),true);assert.equal(h.host.childNodes.length,1);assert.equal(h.p.childNodes[1].data,'X');
 }],
 ['between two protected pills',w=>{
  const h=atomFixture(w,'','',false,true);const second=h.p.lastChild;caretAt(h,h.p,1);
  const a=new w.MynaRichAnchor(h.host);assert.equal(a.anchor.value,atomMark+atomMark);assert.equal(a.insert('X'),true);
  assert.equal(h.p.firstChild,h.pill);assert.equal(h.p.lastChild,second);assert.equal(h.p.childNodes[1].data,'X');
 }],
 ['after text following pill with independent caret',w=>{
  const h=atomFixture(w,'abc','def');caretAt(h,h.p.lastChild,3);const a=new w.MynaRichAnchor(h.host);const first=h.p.firstChild;caretAt(h,first,1);
  assert.equal(a.insert('!'),true);assert.equal(h.sel.anchorNode,first);assert.equal(h.sel.anchorOffset,1);assert.equal(plainChildren(h.p),'abcdef!');
 }],
 ['equivalent replacement after own write',w=>{
  const h=atomFixture(w);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);
  assert.equal(a.insert('bonjour'),true);const clone=h.p.cloneNode(true);h.p.replaceWith(clone);clone.normalize();
  assert.equal(a.insert(' encore'),true);assert.equal(plainChildren(clone),'bonjour encore');
 }],
 ['synchronous framework normalization after first write',w=>{
  const h=atomFixture(w);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);
  h.host.addEventListener('input',()=>{const p=h.host.firstChild;p.replaceWith(p.cloneNode(true));},{once:true});
  assert.equal(a.insert('bonjour'),true);assert.equal(a.insert(' encore'),true);assert.equal(plainChildren(h.host.firstChild),'bonjour encore');
 }],
 ['caret inside protected label is refused',w=>{
  const h=atomFixture(w);caretAt(h,h.pill.firstChild.firstChild,2);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['selection spanning atom refused',w=>{
  const h=atomFixture(w);const r=h.d.createRange();r.setStart(h.p,0);r.setEnd(h.p,1);h.sel.removeAllRanges();h.sel.addRange(r);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['unrecognized noneditable span still refused',w=>{
  const h=atomFixture(w);h.pill.removeAttribute('data-inline-selection-pill');caretAt(h,h.p,1);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['non-PM host still refuses marked span',w=>{
  const h=atomFixture(w);h.host.className='';caretAt(h,h.p,1);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['nested editable descendant refused',w=>{
  const h=atomFixture(w);h.pill.firstChild.setAttribute('contenteditable','true');caretAt(h,h.p,1);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['atom label change after commit invalidates session',w=>{
  const h=atomFixture(w);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);assert.equal(a.insert('X'),true);
  h.pill.firstChild.textContent='Autre outil';assert.equal(a.insert('Y'),false);assert.equal(a.failureReason,'protected-atom-changed');assert.equal(plainChildren(h.p),'X');
 }],
 ['atom removal invalidates session',w=>{
  const h=atomFixture(w);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);h.pill.remove();assert.equal(a.insert('X'),false);
 }],
 ['untracked same-markup replacement before first write refused',w=>{
  const h=atomFixture(w);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);h.pill.replaceWith(h.pill.cloneNode(true));assert.equal(a.insert('X'),false);
 }],
 ['reserved character cannot impersonate an atom',w=>{
  const h=atomFixture(w);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);assert.equal(a.insert(atomMark),false);assert.equal(plainChildren(h.p),'');
 }],
 ['real text edit before atom rebases anchor',w=>{
  const h=atomFixture(w,'abc','def');caretAt(h,h.p.lastChild,3);const a=new w.MynaRichAnchor(h.host);caretAt(h,h.p.firstChild,1);
  a.beforeInput({inputType:'insertText',data:'X'});h.p.firstChild.insertData(1,'X');assert.equal(a.observe(true),true);
  assert.equal(a.insert('!'),true);assert.equal(plainChildren(h.p),'aXbcdef!');
 }],
 ['edit crossing protected atom refused even with identical token',w=>{
  const h=atomFixture(w,'abc','def');caretAt(h,h.p.lastChild,3);const a=new w.MynaRichAnchor(h.host);
  const r=h.d.createRange();r.setStart(h.p.firstChild,1);r.setEnd(h.p.lastChild,1);h.sel.removeAllRanges();h.sel.addRange(r);
  a.beforeInput({inputType:'insertReplacementText',data:'X'});h.p.firstChild.data='aX';h.p.lastChild.data='ef';assert.equal(a.observe(true),false);
 }],
 ['user-side changes to atom order rejected',w=>{
  const h=atomFixture(w,'','',false,true);caretAt(h,h.p,2);const a=new w.MynaRichAnchor(h.host);h.p.append(h.pill);assert.equal(a.observe(true),false);
 }],
 ['pill plus formatted text preserves exact boundary',w=>{
  const h=atomFixture(w,'<strong>abc</strong>','<em>def</em>');caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);assert.equal(a.insert('X'),true);
  assert.equal(h.p.firstChild.textContent,'abc');assert.equal(h.p.childNodes[1].data,'X');assert.equal(h.p.childNodes[2],h.pill);assert.equal(h.p.lastChild.textContent,'def');
 }],
 ['literal U+FFFC in existing PM text rejected',w=>{
  const h=atomFixture(w,'x'+atomMark,'');caretAt(h,h.p,2);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['oversized atom subtree refused',w=>{
  const h=atomFixture(w);h.pill.firstChild.textContent='x'.repeat(100001);caretAt(h,h.p,1);assert.throws(()=>new w.MynaRichAnchor(h.host));
 }],
 ['protected controls remain untouched and receive no input',w=>{
  const h=atomFixture(w);let called=0;h.pill.addEventListener('input',()=>called++);h.pill.addEventListener('click',()=>called++);caretAt(h,h.p,1);const a=new w.MynaRichAnchor(h.host);
  assert.equal(a.insert('X'),true);assert.equal(called,0);assert.equal(h.pill.querySelector('button').textContent,'×');
 }]
];

for (const [name,run] of atomCases) test("R3/S2C: "+name,{skip:!JSDOM},()=>{
  const dom=new JSDOM("<!doctype html><body></body>",{runScripts:"outside-only"});
  try { for (const f of ["anchor.js","rich.js"]) dom.window.eval(fs.readFileSync(path.join(root,f),"utf8")); run(dom.window); }
  finally { dom.window.close(); }
});
