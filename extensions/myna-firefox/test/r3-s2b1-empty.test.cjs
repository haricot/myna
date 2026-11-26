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
const empty='<div contenteditable="true" class="ProseMirror"><p class="is-empty is-editor-empty" data-placeholder="Message"><br class="ProseMirror-trailingBreak"></p></div>';
function pText(host) { return host.firstElementChild.firstChild; }
const cases = [
 ['empty decorated paragraph, first and second commit',w=>{
   const {host,sel}=fixture(w,empty);const a=new w.MynaRichAnchor(host);
   assert.equal(a.anchor.offset,0);assert.equal(a.anchor.value,'');
   host.addEventListener('input',()=>{const p=host.firstElementChild;p.querySelector('br')?.remove();p.removeAttribute('class');p.removeAttribute('data-placeholder');p.normalize();});
   assert.equal(a.insert('Bonjour'),true);assert.equal(a.insert(' monde'),true);assert.equal(host.textContent,'Bonjour monde');assert.equal(sel.anchorNode.parentElement,host.firstElementChild);assert.equal(sel.anchorNode.data.slice(0,sel.anchorOffset),'Bonjour monde');
 }],
 ['caret at host boundary inserts inside paragraph',w=>{
   const {host}=fixture(w,empty,'host');const a=new w.MynaRichAnchor(host);
   assert.equal(a.insert('X'),true);assert.equal(host.childNodes.length,1);assert.equal(host.firstChild.textContent,'X');
 }],
 ['focused empty editor without DOM range',w=>{
   const {host,sel}=fixture(w,empty,'none');const a=new w.MynaRichAnchor(host);
   assert.equal(a.insert('X'),true);assert.equal(host.textContent,'X');assert.equal(sel.anchorNode.textContent,'X');
 }],
 ['empty paragraph rerender before first commit',w=>{
   const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);
   host.firstChild.replaceWith(host.firstChild.cloneNode(true));assert.equal(a.insert('X'),true);assert.equal(host.textContent,'X');
 }],
 ['asynchronous removal of placeholder before second commit',w=>{
   const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);assert.equal(a.insert('X'),true);
   const p=host.firstChild;p.querySelector('br').remove();p.className='';p.removeAttribute('data-placeholder');p.normalize();assert.equal(a.insert('Y'),true);assert.equal(host.textContent,'XY');
 }],
 ['real BR remains a newline',w=>{
   const {host,d}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc<br>def</p></div>');
   const r=d.createRange();r.setStart(host.querySelector('p').firstChild,3);r.collapse(true);d.getSelection().removeAllRanges();d.getSelection().addRange(r);
   const a=new w.MynaRichAnchor(host);assert.equal(a.anchor.value,'abc\ndef');assert.equal(a.insert('X'),true);assert.equal(host.querySelectorAll('br').length,1);assert.equal(host.textContent,'abcXdef');
 }],
 ['noneditable content is still refused',w=>{
   const {host}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p><span contenteditable="false">pill</span><br class="ProseMirror-trailingBreak"></p></div>');assert.throws(()=>new w.MynaRichAnchor(host));
 }],
 ['unexpected nonempty mutation before first commit refused',w=>{
   const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);host.firstChild.textContent='unexpected';assert.equal(a.insert('X'),false);assert.equal(host.textContent,'unexpected');
 }],
 ['empty paragraph without BR',w=>{
   const {host}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p></p></div>');const a=new w.MynaRichAnchor(host);assert.equal(a.insert('X'),true);assert.equal(host.firstChild.textContent,'X');
 }],
 ['noncollapsed selection at equivalent placeholder offset refused',w=>{
   const {host,d,sel}=fixture(w,empty);const r=d.createRange();r.selectNodeContents(host.firstChild);sel.removeAllRanges();sel.addRange(r);assert.throws(()=>new w.MynaRichAnchor(host));
 }],
 ['synchronous input normalization relocates caret to paragraph boundary',w=>{
   const {host,sel,d}=fixture(w,empty);const a=new w.MynaRichAnchor(host);
   host.addEventListener('input',()=>{const p=host.firstElementChild;p.querySelector('br')?.remove();p.normalize();const r=d.createRange();r.setStart(p,p.childNodes.length);r.collapse(true);sel.removeAllRanges();sel.addRange(r);});
   assert.equal(a.insert('Bonjour'),true);assert.equal(sel.anchorNode,pText(host));assert.equal(sel.anchorOffset,7);
   assert.equal(a.insert(' monde'),true);assert.equal(sel.anchorNode,pText(host));assert.equal(sel.anchorOffset,13);
 }],
 ['independent caret is not moved to the dictation anchor',w=>{
   const {host,sel,d}=fixture(w,'<div contenteditable="true" class="ProseMirror"><p>abc</p><p>def</p></div>');
   const a=new w.MynaRichAnchor(host);const second=host.lastElementChild.firstChild;
   const r=d.createRange();r.setStart(second,1);r.collapse(true);sel.removeAllRanges();sel.addRange(r);
   host.addEventListener('input',()=>host.firstElementChild.normalize());
   assert.equal(a.insert('X'),true);assert.equal(a.insert('Y'),true);assert.equal(host.firstElementChild.textContent,'XYabc');assert.equal(sel.anchorNode,second);assert.equal(sel.anchorOffset,1);
 }],

];


function blankAt(w, before, after, offset=1) {
  const {host,sel,d}=fixture(w,`<div class="ProseMirror" contenteditable="true">${before}<p class="is-empty" data-placeholder="Message"><br class="ProseMirror-trailingBreak"></p>${after}</div>`);
  const p=host.querySelector('p.is-empty');
  const r=d.createRange(); r.setStart(p,offset); r.collapse(true);sel.removeAllRanges();sel.addRange(r);
  return {host,sel,d,p};
}
for(const [name,before,after] of [['sole','',''],['last','<p>abc</p>',''],['middle','<p>abc</p>','<p>def</p>'],['first','','<p>def</p>']]) {
 cases.push(['Rev3: '+name+' blank paragraph after trailing BR',w=>{
  const {host,sel,p}=blankAt(w,before,after);const a=new w.MynaRichAnchor(host);
  const expected=a.anchor.value, at=a.anchor.offset;
  host.addEventListener('input',()=>{p.querySelector('br')?.remove();p.removeAttribute('class');p.removeAttribute('data-placeholder');p.normalize();});
  assert.equal(a.insert('Bonjour'),true);assert.equal(a.insert(' monde'),true);
  assert.equal(a.anchor.value,expected.slice(0,at)+'Bonjour monde'+expected.slice(at));
  assert.equal(p.textContent,'Bonjour monde');assert.equal(sel.anchorNode.parentElement,p);
 }]);
}
cases.push(['Rev3: empty middle paragraph rebuilt before first commit',w=>{
 const {host,p}=blankAt(w,'<p>abc</p>','<p>def</p>');const a=new w.MynaRichAnchor(host);
 const copy=p.cloneNode(true);p.replaceWith(copy);assert.equal(a.insert('X'),true);assert.equal(copy.textContent,'X');assert.equal(host.firstChild.textContent,'abc');assert.equal(host.lastChild.textContent,'def');
}]);
cases.push(['Rev3: adjacent text mutation before first commit refused',w=>{
 const {host,p}=blankAt(w,'<p>abc</p>','<p>def</p>');const a=new w.MynaRichAnchor(host);p.replaceWith(p.cloneNode(true));host.firstChild.textContent='unexpected';assert.equal(a.insert('X'),false);assert.equal(host.children[1].textContent,'');
}]);
cases.push(['Rev3: whitespace is real content, not erased',w=>{
 const {host,d,sel}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>  <br class="ProseMirror-trailingBreak"></p></div>');const p=host.firstChild;const r=d.createRange();r.setStart(p.firstChild,2);r.collapse(true);sel.removeAllRanges();sel.addRange(r);const a=new w.MynaRichAnchor(host);assert.equal(a.anchor.value,'  ');assert.equal(a.insert('X'),true);assert.equal(p.textContent,'  X');
}]);


cases.push(['Rev4: host end boundary on sole empty paragraph uses paragraph start',w=>{
 const {host,d,sel}=fixture(w,empty);const r=d.createRange();r.setStart(host,1);r.collapse(true);sel.removeAllRanges();sel.addRange(r);
 const a=new w.MynaRichAnchor(host);assert.equal(a.bookmark.startContainer,host.firstChild);assert.equal(a.bookmark.startOffset,0);
 assert.equal(a.insert('X'),true);assert.equal(host.children.length,1);assert.equal(host.firstChild.textContent,'X');
 assert.equal(sel.anchorNode.parentElement,host.firstChild);
}]);
cases.push(['Rev4: raw caret in trailing break uses paragraph start',w=>{
 const {host,d,sel}=fixture(w,empty);const p=host.firstChild;const r=d.createRange();r.setStart(p.firstChild,0);r.collapse(true);sel.removeAllRanges();sel.addRange(r);
 const a=new w.MynaRichAnchor(host);assert.equal(a.bookmark.startContainer,p);assert.equal(a.bookmark.startOffset,0);assert.equal(a.insert('X'),true);assert.equal(p.textContent,'X');
}]);
cases.push(['Rev4: nonempty caret is not relocated to paragraph start',w=>{
 const {host,d,sel}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>abc</p></div>');const p=host.firstChild;const r=d.createRange();r.setStart(p.firstChild,2);r.collapse(true);sel.removeAllRanges();sel.addRange(r);
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('X'),true);assert.equal(p.textContent,'abXc');
}]);
cases.push(['Rev4: capture probe contains no text or HTML',w=>{
 const records={};w.browser={storage:{local:{set(data){Object.assign(records,data);return Promise.resolve();}}}};
 const {host,d,sel}=fixture(w,'<div class="ProseMirror" contenteditable="true"><p>privateXYZ</p></div>');new w.MynaRichAnchor(host);
 assert.equal(records.mynaR3Line_capture.paragraph.children[0].length,10);
 assert.equal(JSON.stringify(records).includes('privateXYZ'),false);
}]);


function uiTransition(host,p) {
  host.setAttribute('class','ProseMirror ProseMirror-focused has-content');
  host.style.minHeight='24px';host.setAttribute('data-empty','false');
  host.removeAttribute('aria-placeholder');host.setAttribute('aria-describedby','updated-description');
  p.removeAttribute('class');p.removeAttribute('data-placeholder');p.setAttribute('data-empty','false');
  p.querySelector('br')?.remove();p.normalize();
}
cases.push(['Rev5: delayed blank bootstrap UI changes, two commits',w=>{
 const {host}=fixture(w,empty);host.setAttribute('data-empty','true');host.setAttribute('aria-placeholder','Message');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour ici'),true);
 uiTransition(host,host.firstChild);assert.equal(a.insert(' encore'),true);
 assert.equal(host.textContent,'Bonjour ici encore');assert.equal(a.anchor.offset,18);
}]);
cases.push(['Rev5: synchronous blank bootstrap UI transition',w=>{
 const {host}=fixture(w,empty);host.addEventListener('input',()=>uiTransition(host,host.firstChild),{once:true});
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour ici'),true);assert.equal(a.insert(' encore'),true);
 assert.equal(host.textContent,'Bonjour ici encore');
}]);
cases.push(['Rev5: empty middle paragraph with delayed UI change',w=>{
 const {host,p}=blankAt(w,'<p>abc</p>','<p>def</p>');const a=new w.MynaRichAnchor(host);
 assert.equal(a.insert('Bonjour ici'),true);uiTransition(host,p);assert.equal(a.insert(' encore'),true);
 assert.equal(p.textContent,'Bonjour ici encore');assert.equal(host.firstChild.textContent,'abc');assert.equal(host.lastChild.textContent,'def');
}]);
cases.push(['Rev5: same-length changed text refused, metadata only',w=>{
 const records={};w.browser={storage:{local:{set(data){Object.assign(records,data);return Promise.resolve();}}}};
 const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);assert.equal(a.insert('secretXYZ'),true);
 uiTransition(host,host.firstChild);host.firstChild.firstChild.data='secretABC';
 assert.equal(a.insert('!'),false);assert.equal(a.failureReason,'recovery-document-changed');
 const d=records.mynaR3Line_failure.comparison;assert.equal(d.textEqual,false);assert.equal(d.expectedLength,9);assert.equal(d.actualLength,9);
 assert.equal(JSON.stringify(records).includes('secretXYZ'),false);assert.equal(JSON.stringify(records).includes('secretABC'),false);
}]);
cases.push(['Rev5: new formatting in the first paragraph refused',w=>{
 const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour ici'),true);
 uiTransition(host,host.firstChild);host.firstChild.style.fontWeight='bold';assert.equal(a.insert('!'),false);
}]);
cases.push(['Rev5: new identity attribute refused',w=>{
 const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour ici'),true);
 uiTransition(host,host.firstChild);host.setAttribute('id','different-editor');assert.equal(a.insert('!'),false);
}]);
cases.push(['Rev5: UI tolerance is restricted to first empty paragraph write',w=>{
 const {host}=fixture(w,empty);const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour ici'),true);
 uiTransition(host,host.firstChild);assert.equal(a.insert(' encore'),true);
 host.setAttribute('data-state','unexpected');assert.equal(a.insert('!'),false);
}]);


// Exact Rev5 physical failure: same text and only data-empty-paragraph differs.
for(const [label,before,after] of [['sole','',''],['last','<p>12345678</p>',''],['middle','<p>abc</p>','<p>def</p>']]) {
 cases.push(['Rev6: delayed data-empty-paragraph removal '+label,w=>{
  const {host,p}=blankAt(w,before,after,0);p.setAttribute('data-empty-paragraph','true');
  const a=new w.MynaRichAnchor(host);const at=a.anchor.offset, original=a.anchor.value;
  assert.equal(a.insert('Bonjour a tous'),true);
  p.querySelector('br')?.remove();p.removeAttribute('data-empty-paragraph');p.normalize();
  assert.equal(a.insert(' encore'),true);assert.equal(a.insert(' !'),true);
  assert.equal(p.textContent,'Bonjour a tous encore !');
  assert.equal(a.anchor.value,original.slice(0,at)+'Bonjour a tous encore !'+original.slice(at));
 }]);
}
cases.push(['Rev6: synchronous data-empty-paragraph value change',w=>{
 const {host,p}=blankAt(w,'<p>abc</p>','',0);p.setAttribute('data-empty-paragraph','true');
 host.addEventListener('input',()=>{p.setAttribute('data-empty-paragraph','false');p.querySelector('br')?.remove();p.normalize();},{once:true});
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour'),true);assert.equal(a.insert(' encore'),true);
 assert.equal(p.textContent,'Bonjour encore');
}]);
cases.push(['Rev6: same marker on adjacent paragraph still significant',w=>{
 const {host,p}=blankAt(w,'<p>abc</p>','',0);p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour'),true);
 p.removeAttribute('data-empty-paragraph');host.firstElementChild.setAttribute('data-empty-paragraph','false');
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Bonjour');
}]);
cases.push(['Rev6: marker not ignored after later ordinary commit',w=>{
 const {host,p}=blankAt(w,'','',0);p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Bonjour'),true);p.removeAttribute('data-empty-paragraph');
 assert.equal(a.insert(' encore'),true);p.setAttribute('data-empty-paragraph','true');
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Bonjour encore');
}]);
cases.push(['Rev6: marker does not mask same-length text change',w=>{
 const {host,p}=blankAt(w,'','',0);p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('abc'),true);p.removeAttribute('data-empty-paragraph');p.firstChild.data='xyz';
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'xyz');
}]);


// Rev7: physical Firefox report, exact attribute names, identical text.
// Class token names below are fixtures; production token names were not logged.
function rev7Transition(p) {
  p.removeAttribute('data-empty-paragraph');
  p.setAttribute('class','fixture-filled');
  p.querySelector('br')?.remove();p.normalize();
}
for(const mode of ['delayed','synchronous']) {
 cases.push(['Rev7: sole empty document class and marker transition '+mode,w=>{
  const {host,p}=blankAt(w,'','',0);
  p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
  if(mode==='synchronous') host.addEventListener('input',()=>rev7Transition(p),{once:true});
  const a=new w.MynaRichAnchor(host);assert.equal(a.anchor.offset,0);
  assert.equal(a.insert('Salut '),true);
  if(mode==='delayed') rev7Transition(p);
  assert.equal(a.insert('monde'),true);assert.equal(a.insert(' !'),true);
  assert.equal(p.textContent,'Salut monde !');assert.equal(a.anchor.offset,13);
 }]);
}
cases.push(['Rev7: sole paragraph replaced during transition',w=>{
 const {host,p}=blankAt(w,'','',0);p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Salut '),true);
 const copy=p.cloneNode(true);p.replaceWith(copy);rev7Transition(copy);
 assert.equal(a.insert('monde'),true);assert.equal(copy.textContent,'Salut monde');
}]);
cases.push(['Rev7: sole bootstrap class change does not mask changed text',w=>{
 const {host,p}=blankAt(w,'','',0);p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Salut '),true);rev7Transition(p);p.firstChild.data='Autre ';
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Autre ');
}]);
cases.push(['Rev7: sole bootstrap class change does not mask inline formatting',w=>{
 const {host,p}=blankAt(w,'','',0);p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Salut '),true);rev7Transition(p);
 const strong=w.document.createElement('strong');strong.append(p.firstChild);p.append(strong);
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Salut ');
}]);
cases.push(['Rev7: later paragraph class change remains significant',w=>{
 const {host,p}=blankAt(w,'','',0);p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Salut '),true);rev7Transition(p);
 assert.equal(a.insert('monde'),true);p.className='unexpected';
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Salut monde');
}]);
cases.push(['Rev7: class exception does not extend to a multi-paragraph document',w=>{
 const {host,p}=blankAt(w,'<p>abc</p>','',0);p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Salut '),true);rev7Transition(p);
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Salut ');
}]);
cases.push(['Rev7: sole bootstrap class change does not mask paragraph style',w=>{
 const {host,p}=blankAt(w,'','',0);p.className='fixture-empty';p.setAttribute('data-empty-paragraph','true');
 const a=new w.MynaRichAnchor(host);assert.equal(a.insert('Salut '),true);rev7Transition(p);p.style.fontWeight='bold';
 assert.equal(a.insert('!'),false);assert.equal(p.textContent,'Salut ');
}]);

for(const [name,run] of cases) test("R3/S2B.1: "+name,{skip:!JSDOM},()=>{
 const dom=new JSDOM("<!doctype html><body></body>",{runScripts:"outside-only"});
 try{for(const f of ["anchor.js","rich.js"])dom.window.eval(fs.readFileSync(path.join(root,f),"utf8"));run(dom.window);}
 finally{dom.window.close();}
});
