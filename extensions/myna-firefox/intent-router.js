/* Myna Firefox Navigation R1 — deterministic, bounded, no LLM or eval. */
(function (root) {
  "use strict";
  class MynaIntentRouter {
    static fold(value) {
      return String(value || "").normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/[’]/g, "'")
        .toLocaleLowerCase("fr").replace(/\s+/g, " ").trim();
    }
    static route(input) {
      if (typeof input !== "string" || !input.length || input.length > 220 ||
          /[\u0000-\u001f]/.test(input)) return { version: 1, status: "unmatched" };
      const s = this.fold(input).replace(/[.!?;,]+$/g, "").trim();
      const out = action => this.validate(action)
        ? { version: 1, status: "ready", action }
        : { version: 1, status: "unmatched" };
      // MYNA_R3_S4_1: explicit opt-in to local response transfer.
      if (/^attends? la fin de la reponse,? puis (?:transmets[- ]la|envoie[- ]la) au routeur(?: local)?$/.test(s))
        return out({type:"sequence",steps:[{type:"wait_transition",from:"stop",to:"voice"},{type:"emit_response"}]});
      // MYNA_R3_S3_2: deterministic natural language to a bounded plan.
      if (/^(?:attends?|attendre) que le bouton ['"]?arreter['"]? disparaisse,? puis (?:previens[- ]moi|notifie[- ]moi)$/.test(s))
        return out({type:"sequence",steps:[{type:"wait_transition",from:"stop",to:"voice"},{type:"notify",event:"response_idle"}]});
      // MYNA_R3_S3_1 — narrowly scoped response-state watcher.
      if (/^(?:attends? la fin de la reponse|previens[- ]moi quand la reponse est terminee|notifie[- ]moi quand la reponse est terminee)(?:,? puis (?:previens[- ]moi|notifie[- ]moi))?$/.test(s))
        return out({type:"response_watch",mode:"notify"});
      if (/^attends? la fin de la reponse,? puis (?:demarre une conversation vocale|clique sur (?:le bouton )?demarrer une conversation vocale)$/.test(s))
        return out({type:"response_watch",mode:"click"});
      // MYNA_R3_S1: deterministic, narrowly scoped natural-language aliases.
      if (/^(?:va|vais|aller|rends-toi|rendre) (?:dans |aux |a |sur )?(?:les )?parametres (?:d'|de l')utilisation$/.test(s) ||
          /^(?:affiche|afficher|montre|ouvrir|ouvre) (?:les )?parametres (?:d'|de l')utilisation$/.test(s)) {
        return out({type:"menu_path",menu:"utilisation",item:"gerer l'utilisation"});
      }
      if (/^(?:ouvre|ouvrir|va dans|aller dans) (?:le menu )?(?:du profil|mon profil|le profil|profil)$/.test(s)) {
        return out({type:"click",target:{kind:"label",role:"button",label:"ouvrir le menu du profil"}});
      }
      if (/^(?:ouvre|ouvrir|va dans|aller dans) (?:le menu )?utilisation$/.test(s)) {
        return out({type:"click",target:{kind:"label",role:"button",label:"utilisation"}});
      }
      // MYNA_R2_VERIFIED_MENUS
      const sequence = s.match(/^(?:ouvre|ouvrir) (?:le menu )?(.+?),? puis (?:clique sur|ouvrir|ouvre) (.+)$/);
      if (sequence) return out({type:"menu_path", menu:sequence[1].trim().replace(/,$/,""), item:sequence[2].trim()});
      const menu = s.match(/^(?:ouvre|ouvrir) (?:le )?menu (.+)$/);
      if (menu) return out({type:"click",target:{kind:"label",role:"button",label:menu[1]==="du profil"?"ouvrir le menu du profil":menu[1]}});
      const row = s.match(/^(?:\d{1,2}\s*·\s*)?(button|link|menuitem)\s*·\s*(.+)$/);
      if (row) return out({type:"click",target:{kind:"label",role:row[1],label:row[2]}});
      if (/^(?:affiche|montre|liste|enumere|show|list)(?:[- ]moi)? (?:les |des )?(?:liens|boutons|elements|resultats|links|buttons)$/.test(s)) {
        return out({ type: "list" });
      }
      if (/^(?:descends?|defile(?: vers)? le bas|scroll down|page suivante|plus bas|scroll vers le bas)(?: (?:dans )?la page)?$/.test(s)) {
        return out({ type: "scroll", direction: "down" });
      }
      if (/^(?:remonte|monte|defile(?: vers)? le haut|scroll up|page precedente|plus haut|scroll vers le haut)(?: (?:dans )?la page)?$/.test(s)) {
        return out({ type: "scroll", direction: "up" });
      }
      let m = s.match(/^(?:des que|quand|lorsque) (?:le |la |l')?(?:(bouton|lien|element) )?(.+?) (?:apparait|apparaisse|est disponible|devient disponible|est pret|sera pret)(?:,? (?:clique|appuie|ouvre)(?: dessus| sur (?:lui|elle))?)?$/);
      if (m && /(?:clique|appuie|ouvre)/.test(s.split(m[2]).pop())) {
        return out({ type: "wait_click", target: { kind: "label", role: m[1]==="lien"?"link":m[1]==="bouton"?"button":"any", label: m[2] }, timeout_ms: 8000 });
      }
      m = s.match(/^(?:attends|attendre|wait for|patiente)(?: que)? (?:le |la |l')?(?:(bouton|lien|element) )?(.+?)(?: (?:apparaisse|apparait|soit disponible|soit pret))?$/);
      if (m) return out({ type: "wait", target: { kind: "label", role: m[1]==="lien"?"link":m[1]==="bouton"?"button":"any", label: m[2] }, timeout_ms: 8000 });
      const numbers={ premier:1,premiere:1,deuxieme:2,second:2,seconde:2,troisieme:3,quatrieme:4,cinquieme:5,sixieme:6,septieme:7,huitieme:8,neuvieme:9,dixieme:10 };
      m = s.match(/^(?:clique|appuie|ouvre|click|open)(?: sur)? (?:le |la |l')?(?:(?:lien|bouton|element|resultat)(?: numero | n°? | )?)?(\d{1,2}|premier|premiere|deuxieme|second|seconde|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|neuvieme|dixieme)(?: (?:lien|bouton|element|resultat))?$/);
      if (m) return out({ type: "click", target: { kind: "index", index: numbers[m[1]]||Number(m[1]) } });
      m = s.match(/^(?:clique|appuie|click)(?: sur)? (?:le |la |l')?(?:(bouton|lien) )?(.+)$/);
      if (m) return out({ type: "click", target: { kind: "label", role: m[1]==="lien"?"link":m[1]==="bouton"?"button":"any", label: m[2] } });
      m = s.match(/^(?:ouvre|open)(?: le | la | l')?(?:lien |link )(.+)$/);
      if (m) return out({ type: "click", target: { kind: "label", role:"link", label:m[1] } });

      // MYNA_R2_MENU_COMMANDS

      // Intitulés copiés depuis les fiches DOM.
      m = s.match(/^(button|link)\s*·\s*(.+)$/);
      if (m) return out({
        type: "click",
        target: {
          kind: "label",
          role: m[1] === "link" ? "link" : "button",
          label: m[2]
        }
      });

      // Menus et navigation par langage naturel.
      m = s.match(/^(?:ouvre|ouvrir|affiche|afficher|montre|va dans|aller dans)\s+(?:(?:le|la)\s+)?menu\s+(.+)$/);
      if (m) {
        const name = m[1] === "du profil"
          ? "ouvrir le menu du profil"
          : m[1];
        return out({
          type: "click",
          target: {
            kind: "label",
            role: "button",
            label: name
          }
        });
      }

      m = s.match(/^(?:va dans|aller dans|accede a)\s+(.+)$/);
      if (m) return out({
        type: "click",
        target: {
          kind: "label",
          role: "any",
          label: m[1]
        }
      });

      return { version: 1, status:"unmatched" };
    }
    // Stable action contract for a possible future Liquid D1/Mistral decision
    // adapter: a provider may SELECT an approved action, never invent a new op.
    static validate(action) {
      if (!action || Object.getPrototypeOf(action)!==Object.prototype) return false;
      if (action.type==="menu_path") return Object.keys(action).length===3 &&
        [action.menu,action.item].every(x=>typeof x==="string" && x.length>=2 && x.length<=100 && !/[<>\\\u0000-\u001f]/.test(x));
      if (action.type==="sequence") {
const TARGETS=Object.freeze({stop:'Arrêter',voice:'Démarrer une conversation vocale'});
const OUTPUTS=Object.freeze({response_idle:'Le bouton Arrêter a disparu et le bouton vocal est disponible.'});
const own=(o,k)=>Object.hasOwn(o,k);
const exact=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).length===keys.length && keys.every(k=>own(o,k));
function validStep(s){
 if(!s || typeof s!=='object')return false;
 if(s.type==='wait_visible'||s.type==='wait_hidden')return exact(s,['type','target'])&&typeof s.target==='string'&&own(TARGETS,s.target);
 if(s.type==='wait_transition')return exact(s,['type','from','to'])&&typeof s.from==='string'&&typeof s.to==='string'&&own(TARGETS,s.from)&&own(TARGETS,s.to)&&s.from!==s.to;
 if(s.type==='emit_response')return exact(s,['type']);
 if(s.type==='notify')return exact(s,['type','event'])&&typeof s.event==='string'&&own(OUTPUTS,s.event);
 if(s.type==='click')return exact(s,['type','target'])&&s.target==='voice';
 return false;
}
function validate(action){return exact(action,['type','steps'])&&action.type==='sequence'&&Array.isArray(action.steps)&&action.steps.length>=2&&action.steps.length<=8&&action.steps.every(validStep)&&action.steps[0].type.startsWith('wait_')&&(action.steps.some(s=>s.type==='emit_response')?action.steps.length===2&&action.steps[0].type==='wait_transition'&&action.steps[0].from==='stop'&&action.steps[0].to==='voice'&&action.steps[1].type==='emit_response':action.steps.slice(1).some(s=>s.type==='notify'||s.type==='click'));}

return validate(action);
      }
      if (action.type==="response_watch") return Object.keys(action).length===2 && ["notify","click"].includes(action.mode);
      if (action.type==="list") return Object.keys(action).length===1;
      if (action.type==="scroll") return Object.keys(action).length===2 && ["up","down"].includes(action.direction);
      if (!["wait","click","wait_click"].includes(action.type)) return false;
      if (action.type==="wait" || action.type==="wait_click") {
        if (action.timeout_ms!==8000 || Object.keys(action).length!==3) return false;
      } else if (Object.keys(action).length!==2) return false;
      const t=action.target;
      if (!t || Object.getPrototypeOf(t)!==Object.prototype) return false;
      if (t.kind==="index") return action.type==="click" && Object.keys(t).length===2 &&
        Number.isInteger(t.index) && t.index>=1 && t.index<=60;
      return t.kind==="label" && ["any","link","button","menuitem"].includes(t.role) &&
        Object.keys(t).length===3 && typeof t.label==="string" &&
        t.label.length>=2 && t.label.length<=100 && !/[<>\\\u0000-\u001f]/.test(t.label);
    }
  }
  root.MynaIntentRouter = MynaIntentRouter;
  if (typeof module==="object" && module.exports) module.exports = MynaIntentRouter;
})(globalThis);
