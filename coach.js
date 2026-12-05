(() => {
  'use strict';
  const firstQuestion = 'Tu es toujours au lycée Galilée, à Cergy-Saint-Christophe ?';
  const phases = {decouverte:'Ton lycée aujourd’hui',aide:'Ton aide réelle',methode:'Tes méthodes de travail',langues:'Ton niveau aujourd’hui',choix:'Ton point de préparation',synthese:'Ton plan de préparation'};
  const el = id => document.getElementById(id);
  // Adresse publique du relais uniquement. Aucune clé Mistral ni aucun code d’accès ici.
  const configuredBase = document.querySelector('meta[name="coach-api-base"]')?.content?.trim() || '';
  let base = '';
  try {
    const url = new URL(configuredBase);
    if(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/') base = url.origin;
  } catch {}
  let code = '';
  let history = [];
  let busy = false;
  let finished = false;
  let currentRequest = null;
  let generation = 0;
  let pendingRetry = null;
  const retryButton = document.createElement('button');
  retryButton.id = 'coach-retry';retryButton.type = 'button';retryButton.className = 'btn secondary noPrint';
  retryButton.textContent = 'Réessayer';retryButton.hidden = true;
  retryButton.setAttribute('aria-describedby','coach-status');retryButton.style.marginTop = '10px';
  el('coach-status').insertAdjacentElement('afterend',retryButton);

  // Seuls nos messages fixes sont affichés, jamais le texte brut d’un fournisseur.
  const serviceErrors = {
    invalid_reply: ['La réponse de l’assistant n’a pas abouti. Ton message est conservé : tu peux réessayer.',true],
    provider_unavailable: ['Le service de l’IA rencontre un souci temporaire. Ton message est conservé : réessaie dans un instant.',true],
    provider_auth: ['La connexion au service de l’IA doit être vérifiée par la personne qui gère le site. Ton message est conservé.',false],
    provider_rate_limited: ['Le service de l’IA a atteint sa limite pour le moment. Ton message est conservé : réessaie un peu plus tard.',true],
    timeout: ['L’assistant met plus de temps que prévu. Ton message est conservé : tu peux réessayer.',true],
    not_configured: ['L’assistant doit encore être activé par la personne qui gère le site. Ton message est conservé.',false],
    temporarily_unavailable: ['La conversation est momentanément indisponible. Ton message est conservé : réessaie dans un instant.',true],
    rate_limited: ['Attends une minute avant de réessayer. Ton message est conservé.',true]
  };
  function responseError(httpStatus,errorCode) {
    const defaults = {
      400: ['Ce message ne peut pas être traité. Il est conservé : essaie de le reformuler.',false],
      401: ['Le code d’accès est incorrect. Demande le bon code à ta famille.',false],
      403: ['L’accès à la conversation n’est pas autorisé depuis cette page.',false],
      413: ['L’échange est trop long. Commence une nouvelle conversation avec les points essentiels.',false],
      429: serviceErrors.rate_limited,
      502: serviceErrors.provider_unavailable,
      503: serviceErrors.temporarily_unavailable,
      504: serviceErrors.timeout
    };
    const info=typeof errorCode==='string'&&Object.hasOwn(serviceErrors,errorCode)
      ? serviceErrors[errorCode]
      : defaults[httpStatus]||['La connexion a été interrompue. Ton message est conservé : tu peux réessayer.',true];
    const error=new Error(info[0]);
    error.coachMessage=info[0];error.retryable=info[1];error.status=httpStatus;
    return error;
  }

  function status(text,error=false) {
    el('coach-status').textContent = text;
    el('coach-status').dataset.error = String(error);
  }
  function updateControls() {
    el('coach-send').disabled = busy || finished;
    el('coach-message').disabled = busy || finished;
    el('coach-plan').disabled = busy || finished || history.length === 0;
    el('coach-summary').disabled = busy || finished || history.length === 0;
    el('coach-skip').disabled = busy || finished;
    el('coach-send').textContent = busy ? 'Un instant…' : 'Envoyer';
    el('coach-thread').setAttribute('aria-busy',String(busy));
    el('coach-suggestions').querySelectorAll('button').forEach(button=>button.disabled=busy||finished);
    retryButton.hidden = !pendingRetry || !code || busy || finished;
    retryButton.disabled = busy || finished;
  }
  function addMessage(role,text) {
    const bubble = document.createElement('div');
    bubble.className = 'coach-message';bubble.dataset.role = role;
    const who = document.createElement('span');who.className='coach-speaker';who.textContent=role==='user'?'Toi':'Ton guide · IA';
    const body = document.createElement('span');body.textContent=text;
    bubble.append(who,body);el('coach-thread').append(bubble);
    el('coach-thread').scrollTop=el('coach-thread').scrollHeight;
    return bubble;
  }
  function suggestions(items=[]) {
    const root=el('coach-suggestions');root.replaceChildren();
    for(const text of items.slice(0,3)) {
      if(typeof text!=='string'||text.length>100) continue;
      const button=document.createElement('button');button.type='button';button.className='coach-suggestion';button.textContent=text;
      // Une suggestion prépare la réponse ; l’élève décide de l’envoyer et peut la modifier.
      button.onclick=()=>{pendingRetry=null;el('coach-message').value=text;updateLength();updateControls();el('coach-message').focus();};root.append(button);
    }
  }
  function updateLength() {el('coach-length').textContent=el('coach-message').value.length+' / 1 200 caractères';}
  function showSession() {
    el('coach-unlock').hidden=true;el('coach-session').hidden=false;
    if(!el('coach-thread').childElementCount) {
      addMessage('assistant',firstQuestion);
      suggestions(['Oui, à Galilée','Non, dans un autre lycée']);
    }
    status('Réponds avec tes mots ou choisis une proposition.');updateControls();el('coach-message').focus();
  }
  function reset() {
    generation++;currentRequest?.abort();currentRequest=null;
    code='';history=[];busy=false;finished=false;pendingRetry=null;
    el('coach-access-code').value='';el('coach-message').value='';updateLength();
    el('coach-thread').replaceChildren();suggestions();
    el('coach-checkpoint-text').textContent='';el('coach-checkpoint').hidden=true;
    el('coach-bilan-text').textContent='';el('coach-bilan').hidden=true;
    el('coach-phase').textContent=phases.decouverte;
    el('coach-session').hidden=true;el('coach-unlock').hidden=!base;
    status('L’échange a été effacé de cet onglet.');updateControls();
    if(base) el('coach-access-code').focus();
  }
  async function send(text,requestedAction='chat') {
    text=text.trim();
    if(busy||finished||!text||text.length>1200||!code||!base||!['chat','checkpoint','summary'].includes(requestedAction)) return;
    pendingRetry=null;updateControls();
    const proposed=[...history,{role:'user',content:text}];
    const chars=proposed.reduce((n,m)=>n+m.content.length,0);
    const bytes=new TextEncoder().encode(JSON.stringify({messages:proposed,action:requestedAction})).byteLength;
    const action=requestedAction==='summary'||proposed.length>=35||chars>=16000||bytes>=22000?'summary':requestedAction;
    const summary=action==='summary';
    if(chars>20000||bytes>32768||proposed.length>40) {
      status('Cet échange a atteint sa limite. Tu peux commencer une nouvelle conversation en gardant les points importants.',true);return;
    }
    const requestGeneration=generation;
    const userBubble=addMessage('user',text);
    busy=true;updateControls();suggestions();
    status(summary?'Je prépare ton bilan complet…':action==='checkpoint'?'Je prépare ton plan avec ce que tu m’as expliqué…':'Je lis ta réponse…');
    const controller=new AbortController();currentRequest=controller;
    // Le relais peut corriger une réponse avec un second essai, dans un délai total de 55 s.
    const timeout=setTimeout(()=>controller.abort(),65000);
    const waiting=setTimeout(()=>{
      if(requestGeneration===generation&&busy) status(summary?'Ton bilan est en cours de préparation. Encore un instant…':'L’assistant prépare sa réponse. Encore un instant…');
    },15000);
    try {
      const response=await fetch(base+'/chat',{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json','X-Family-Code':code},body:JSON.stringify({messages:proposed,action}),signal:controller.signal});
      if(requestGeneration!==generation) return;
      if(!response.ok) {
        const detail=await response.json().catch(()=>null);
        if(requestGeneration!==generation) return;
        throw responseError(response.status,detail?.error?.code);
      }
      let reply;
      try {reply=await response.json();}
      catch(error) {if(controller.signal.aborted) throw error;throw responseError(502,'invalid_reply');}
      if(requestGeneration!==generation) return;
      if(!reply||typeof reply.message!=='string'||!reply.message.trim()||reply.message.length>6500||!Object.hasOwn(phases,reply.phase)||!Array.isArray(reply.suggestedReplies)) throw responseError(502,'invalid_reply');
      el('coach-message').value='';updateLength();
      addMessage('assistant',reply.message);el('coach-phase').textContent=phases[reply.phase];
      const checkpoint=!summary&&(reply.checkpoint===true||reply.phase==='choix');
      if(checkpoint) {
        el('coach-checkpoint-text').textContent=reply.message;
        el('coach-checkpoint').hidden=false;
      }
      if(summary||reply.phase==='synthese') {
        finished=true;history=proposed;
        el('coach-bilan-text').textContent=reply.message;el('coach-bilan').hidden=false;
        status('Ton bilan complet est prêt. Tu peux l’imprimer et en discuter avec ta famille.');
        el('coach-bilan').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
      } else {
        history=[...proposed,{role:'assistant',content:reply.message}];suggestions(reply.suggestedReplies);
        status(checkpoint?'Ton point de préparation est à jour. Tu peux continuer la discussion ou préciser ce qui manque.':'Tu peux répondre, passer la question ou demander ton plan maintenant.');
      }
    } catch(error) {
      if(requestGeneration!==generation) return;
      userBubble.remove();el('coach-message').value=text;updateLength();
      const displayed=controller.signal.aborted?responseError(504,'timeout'):error;
      pendingRetry=displayed.retryable===false?null:{text,action};
      status(displayed.coachMessage||'La connexion a été interrompue. Ton message est conservé : tu peux réessayer.',true);
      if(error.status===401) {code='';el('coach-access-code').value='';el('coach-unlock').hidden=false;el('coach-session').hidden=true;el('coach-access-code').focus();}
    } finally {
      clearTimeout(timeout);clearTimeout(waiting);
      if(requestGeneration===generation) {busy=false;currentRequest=null;updateControls();if(!finished&&code) el('coach-message').focus();}
    }
  }
  el('coach-unlock').onsubmit=e=>{e.preventDefault();const entered=el('coach-access-code').value.trim();if(entered.length<16||entered.length>128){status('Vérifie le code familial transmis pour ouvrir la conversation.',true);return;}code=entered;el('coach-access-code').value='';showSession();};
  el('coach-form').onsubmit=e=>{e.preventDefault();send(el('coach-message').value);};
  el('coach-message').oninput=()=>{pendingRetry=null;updateLength();updateControls();};
  retryButton.onclick=()=>{if(pendingRetry) send(pendingRetry.text,pendingRetry.action);};
  el('coach-skip').onclick=()=>send('Je préfère passer cette question. Passons à un autre sujet.');
  el('coach-plan').onclick=()=>send('Fais le point avec ce que je t’ai expliqué : mon niveau actuel et ce qui reste à évaluer, ma priorité de progression, l’aide disponible et la prochaine action. Explique ce qui peut être organisé dans mon lycée actuel ou ce qu’un autre lycée devrait apporter. N’impose pas de fac et laisse-moi poursuivre la discussion.','checkpoint');
  el('coach-summary').onclick=()=>send('Fais mon bilan complet à partir de ce que je t’ai expliqué : mon niveau actuel, ce que je sais faire seule, les difficultés à travailler et les aides réelles. Explique comment progresser, ce qui peut être organisé dans mon lycée actuel et les conditions à vérifier pour comparer les autres lycées. Les formations après le bac viennent ensuite, selon mes progrès et mes envies, sans m’en imposer une.','summary');
  el('coach-clear').onclick=reset;
  el('coach-print').onclick=()=>{document.body.dataset.printCoach='true';window.print();};
  window.addEventListener('afterprint',()=>{delete document.body.dataset.printCoach;});
  window.addEventListener('pagehide',()=>{generation++;currentRequest?.abort();code='';history=[];pendingRetry=null;retryButton.hidden=true;el('coach-access-code').value='';el('coach-message').value='';el('coach-thread').replaceChildren();el('coach-checkpoint-text').textContent='';el('coach-checkpoint').hidden=true;el('coach-bilan-text').textContent='';});
  // Une page restaurée depuis le cache de navigation ne doit pas réafficher un échange privé.
  window.addEventListener('pageshow',event=>{if(event.persisted) reset();});
  el('coach-setup').hidden=Boolean(base);el('coach-unlock').hidden=!base;
  updateControls();
})();
