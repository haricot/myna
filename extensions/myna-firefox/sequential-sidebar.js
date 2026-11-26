/* R3/S4.1A: display the current tab's sequence, not the last watched tab. */
(()=>{'use strict';
 const start=(action,c)=>{if(MynaSequentialPlan.validate(action))return panel.run('start',{action},c,action.steps.some(s=>s.type==='notify'));};
 const panel=MynaContextualPanels.mount({id:'myna-sequential-planner',title:'R3/S3.2 — Séquences',kind:'myna.sequence.command',files:['response-extract.js','sequential-plan.js','sequential-content.js'],labels:{idle:'Au repos',running:'Action en cours',output_pending:'Sortie en cours',completed:'Séquence terminée',failed:'Séquence interrompue',cancelled:'Séquence annulée',page_changed:'Page changée',timeout:'Délai dépassé'},actions:[
 {label:'Attendre la disparition de Arrêter + notifier',fn:()=>start(MynaSequentialPlan.responsePlan())},
 {label:'R3/S4.1 — Attendre + transmettre au routeur local',fn:()=>start(MynaSequentialPlan.responseExtractPlan())},
 {label:'Annuler la séquence de cet onglet',fn:run=>run('cancel')},
 {label:'R3/S4.1 — Diagnostic DOM (sans texte)',fn:run=>run('inspect')},
 {label:'R3/S4.1 — État compact et extraction à blanc',fn:run=>run('probe')},
 {label:'R3/S4.1 — Transmettre la dernière réponse maintenant',fn:run=>run('send_latest')}
 ]});globalThis.MynaSequentialSidebar={start};
})();
