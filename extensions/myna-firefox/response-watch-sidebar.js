/* R3/S4.1A: the legacy watcher remains independent, scoped to this tab. */
(()=>{'use strict';
 const start=(mode,c)=>{if(['notify','click'].includes(mode))return panel.run('start',{mode},c,mode==='notify');};
 const panel=MynaContextualPanels.mount({id:'myna-response-watch',title:'R3/S3.1 — Fin de réponse',kind:'myna.response-watch.command',files:['response-watch.js'],labels:{idle:'Au repos',waiting_for_stop:'En attente de « Arrêter »',generating:'Réponse en cours — attente du bouton vocal',completed:'Réponse terminée — notification demandée',click_dispatched:'Clic vocal transmis — ouverture non vérifiée',click_blocked:'Réponse terminée — clic bloqué',click_failed:'Clic vocal échoué',cancelled:'Surveillance annulée',page_changed:'Surveillance arrêtée : page changée',timeout:'Délai maximal atteint',ambiguous:'Surveillance arrêtée : plusieurs boutons correspondants'},actions:[
 {label:'Attendre + notifier',fn:()=>start('notify')},{label:'Attendre + cliquer (voix)',fn:()=>start('click')},{label:'Annuler la surveillance de cet onglet',fn:run=>run('cancel')}
 ]});globalThis.MynaResponseWatchSidebar={start,cancel:()=>panel.run('cancel')};
})();
