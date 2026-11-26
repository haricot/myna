"use strict";
// MYNA_R3_S1: persistent trace; no content or session IDs.
(() => {
  const section=document.createElement("section");
  section.style.cssText="border:1px solid #888;padding:10px;margin:8px 0;border-radius:8px";
  const title=document.createElement("strong"); title.textContent="Myna R3/S1 — Diagnostic ancrage";
  const output=document.createElement("pre"); output.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;max-height:280px;overflow:auto;font-size:12px";
  const refresh=document.createElement("button"); refresh.type="button"; refresh.textContent="Actualiser";
  const clear=document.createElement("button"); clear.type="button"; clear.textContent="Effacer";
  async function show() {
    try {
      const data=await browser.storage.local.get("mynaAnchorTraceR3");
      const entries=Array.isArray(data.mynaAnchorTraceR3)?data.mynaAnchorTraceR3:[];
      output.textContent=entries.length?entries.slice().reverse().map(e=>`${e.time} | ${e.stage} | ${e.message}${e.meta?"\n"+JSON.stringify(e.meta):""}`).join("\n\n"):"Aucune trace R3 : le background n'a pas encore écrit son état.";
    } catch(e) { output.textContent="Lecture du journal impossible : "+e.message; }
  }
  refresh.addEventListener("click",()=>void show());
  clear.addEventListener("click",async()=>{try{await browser.storage.local.remove("mynaAnchorTraceR3");await show();}catch(e){output.textContent=e.message;}});
  section.append(title,output,refresh,clear); document.body.prepend(section);
  browser.storage.onChanged.addListener((changes,area)=>{if(area==="local" && changes.mynaAnchorTraceR3)void show();});
  void show();
})();


// MYNA_R3_LINE_PROBE: local structural data, no raw content.
(() => {
  const keys=["mynaR3Line_arm","mynaR3Line_capture","mynaR3Line_write","mynaR3Line_failure"];
  const panel=document.createElement("section");
  const title=document.createElement("strong");title.textContent="R3 — Relevé de ligne (Rev4)";
  const out=document.createElement("pre");out.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto;font-size:12px";
  const clear=document.createElement("button");clear.type="button";clear.textContent="Effacer le relevé de ligne";
  const refresh=document.createElement("button");refresh.type="button";refresh.textContent="Actualiser le relevé";
  async function show(){try{const data=await browser.storage.local.get(keys);out.textContent=JSON.stringify(data,null,2);}catch(_){out.textContent="Relevé indisponible";}}
  clear.addEventListener("click",async()=>{await browser.storage.local.remove(keys);await show();});
  refresh.addEventListener("click",()=>void show());
  browser.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&keys.some(k=>k in changes))void show();});
  panel.append(title,out,clear,refresh);document.body.prepend(panel);void show();
})();
