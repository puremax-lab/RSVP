// Christmas Bingo Battle: host remote and projection.
//   bingo.html            host remote (organizers only)
//   bingo.html?ecran      projection
//   &test                 rehearsal game, kept apart from the real one
//   &local                no internet: both windows on the same computer
(function(){
  var B = window.Bingo;
  var params = new URLSearchParams(location.search);
  var isScreen = params.has('ecran');
  var isTest = params.has('test');
  var isLocal = params.has('local') || typeof firebase === 'undefined';
  var KEY = isTest ? 'cp2_bingo_test' : 'cp2_bingo';
  var SPIN_MS = 2600;
  var EVENING = GameShow.game('bingo').points;   // overall ranking points, 1st to 5th

  var $ = function(id){ return document.getElementById(id); };
  var notice = $('notice'), host = $('host'), stage = $('stage');
  var state = null;
  var ref = null;          // Firestore document, when online
  var saved = true;        // the last change reached the server
  var channel = 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;

  if('serviceWorker' in navigator && location.protocol !== 'file:'){
    navigator.serviceWorker.register('bingo-sw.js', { scope: 'bingo.html' }).catch(function(){});
  }

  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
    });
  }
  function img(id){ return 'images/bingo/' + id + '.webp'; }
  function name(id){ var t = B.team(id); return t ? t.name : ''; }
  function link(options){
    var q = [];
    if(options.ecran) q.push('ecran');
    if(options.test === undefined ? isTest : options.test) q.push('test');
    if(options.local === undefined ? params.has('local') : options.local) q.push('local');
    return 'bingo.html' + (q.length ? '?' + q.join('&') : '');
  }
  function randomInt(n){
    var box = new Uint32Array(1), limit = Math.floor(4294967296 / n) * n;
    do { crypto.getRandomValues(box); } while(box[0] >= limit);
    return box[0] % n;
  }

  // =====================================================================
  // Saving and sharing the game
  // =====================================================================
  function readLocal(){
    try { return JSON.parse(localStorage.getItem(KEY)); } catch(e){ return null; }
  }
  function keepLocal(){
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch(e){ /* private window */ }
  }

  // Every change is applied here first, then shared: the other windows of this
  // computer get it without internet, the other devices through Firestore.
  function publish(next){
    state = next;
    keepLocal();
    if(channel) channel.postMessage(state);
    push();
    render();
  }
  function push(){
    if(!ref) return;
    var rev = state.rev;
    saved = false;
    ref.set(state).then(function(){
      if(state.rev === rev){ saved = true; showStatus(); }
    }).catch(function(err){ say('Enregistrement en ligne impossible : ' + (err.message || err)); });
  }

  function adopt(incoming){
    if(!incoming || (state && incoming.rev <= state.rev)) return;
    state = incoming;
    if(!isScreen) keepLocal();
    render();
  }

  function begin(){
    if(channel) channel.onmessage = function(e){ if(state) adopt(e.data); };
    if(!ref){
      state = readLocal() || B.fresh();
      open();
      return;
    }
    var first = true;
    ref.onSnapshot(function(snap){
      var remote = snap.exists ? snap.data() : null;
      if(!first){ adopt(remote); return; }
      first = false;
      var local = readLocal();
      // No network at start-up: go on with the copy kept on this device.
      if(!remote && snap.metadata && snap.metadata.fromCache){ state = local || B.fresh(); open(); return; }
      state = remote || B.fresh();
      open();
      if(!isScreen && local && local.rev > state.rev && local.phase !== 'setup'){
        if(window.confirm("Cet appareil a une partie plus récente, jouée sans connexion. La reprendre ?")) publish(local);
        else { state.rev = local.rev + 1; publish(state); }
      }
    }, function(err){
      if(state){ say('Connexion perdue : ' + (err.message || err)); return; }
      tell('Accès impossible', 'La partie ne peut pas être chargée (' + esc(err.message || err) + ').');
    });
  }

  function open(){
    notice.hidden = true;
    (isScreen ? stage : host).hidden = false;
    if(isScreen) openStage();
    render();
    keepAwake();
  }

  function tell(title, html){
    notice.innerHTML = '<h1 class="script">' + esc(title) + '</h1><p>' + html + '</p>';
    notice.hidden = false;
  }

  function keepAwake(){
    if(!navigator.wakeLock) return;
    navigator.wakeLock.request('screen').catch(function(){});
  }
  document.addEventListener('visibilitychange', function(){ if(!document.hidden && state) keepAwake(); });

  // =====================================================================
  // Icons (drawn, so they look the same on every device)
  // =====================================================================
  function svg(body){ return '<svg viewBox="0 0 48 48" aria-hidden="true">' + body + '</svg>'; }
  var ICONS = {
    santa: svg('<path fill="#b5121f" d="M6 20h36v22H6z"/><path fill="#d4202e" d="M4 14h40v8H4z"/><path fill="#ffde59" d="M21 14h6v28h-6zM24 14c-4-9-14-9-12-3 1 3 7 3 12 3zm0 0c4-9 14-9 12-3-1 3-7 3-12 3z"/>'),
    steal: svg('<path fill="#8a5a2b" d="M17 14c-12 8-15 28-3 30h20c12-2 9-22-3-30z"/><path fill="#6b4320" d="M15 6c4 3 5-1 9-1s5 4 9 1l-3 8H18z"/><path fill="#ffde59" d="M15 12h18v4H15zM24 21l2.500 5.500 6 .6-4.500 4 1.300 5.900-5.300-3.100-5.300 3.100 1.300-5.900-4.500-4 6-.6z"/>'),
    lock: svg('<path fill="none" stroke="#cfd5da" stroke-width="5" d="M14 24v-8a10 10 0 0 1 20 0v8"/><rect x="8" y="21" width="32" height="23" rx="4" fill="#ffcf3f"/><path fill="#5a0009" d="M24 27a4 4 0 0 1 2 7.500V39h-4v-4.500A4 4 0 0 1 24 27z"/>'),
    snow: svg('<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path id="a" d="M24 4v40M19 8l5 5 5-5M19 40l5-5 5 5"/><path d="M24 4v40M19 8l5 5 5-5M19 40l5-5 5 5" transform="rotate(60 24 24)"/><path d="M24 4v40M19 8l5 5 5-5M19 40l5-5 5 5" transform="rotate(120 24 24)"/></g>').replace(' id="a"', ''),
    // A green glove making off with a bauble: no film character is shown.
    grinch: svg('<path fill="#79b34a" d="M15 48V30c-4-3-8-9-5-11 3-1 5 4 7 5V9c0-4 5-4 5 0v11l1-13c0-4 5-4 5 0v13l2-10c1-4 5-3 5 1l-2 14c0 6-3 9-5 11v12z"/><path fill="#b5121f" d="M11 38h20v10H11z"/><path fill="#fff8ec" d="M9 35h24v6H9z"/><circle cx="39" cy="31" r="7" fill="#ffcf3f"/><path stroke="#ffde59" stroke-width="2" d="M39 24v-8"/>'),
    bingo: svg('<path fill="#ffde59" d="M24 3l6 14 15 1-11.500 10L37 43l-13-8-13 8 3.500-15L3 18l15-1z"/>')
  };

  var PRIZE_TEXT = {
    santa: { place: '1re place', title: 'Cadeau du Père Noël', screen: 'Une case bonus à cocher librement sur votre grille !' },
    steal: { place: '2e place', title: 'Cadeau volé', screen: 'Volez un symbole déjà coché à cette équipe : ' },
    lock: { place: '3e place', title: 'Bingo interdit', screen: "Interdiction d'annoncer BINGO pendant les 2 prochains tirages. Merci qui ? " },
    snow: { place: '4e place', title: 'Tempête de neige', screen: 'Impossible de cocher le symbole du prochain tirage.' },
    grinch: { place: '5e place', title: 'Le Grinch est passé', screen: 'Une case perdue, au profit de cette équipe : ' }
  };

  function draws(n){ return n + ' tirage' + (n > 1 ? 's' : ''); }
  function penaltyLabel(p){ return p.left > 0 ? 'encore ' + draws(p.left) : 'ce tirage'; }

  // =====================================================================
  // Host remote
  // =====================================================================
  var form = { max: 24, order: [], target: '', tie: null };
  var message = '';
  var messageTimer = null;
  var spinningUntil = 0;

  function say(text){
    if(isScreen) return;
    message = text || '';
    clearTimeout(messageTimer);
    if(message) messageTimer = setTimeout(function(){ say(''); }, 6000);
    var box = $('msg');
    if(box) box.textContent = message;
  }

  function showStatus(){
    var box = $('status');
    if(!box) return;
    var off = !ref || !saved || !navigator.onLine;
    box.className = 'status' + (off ? ' off' : '');
    box.textContent = !ref ? "Mode sans Internet : ouvre l'écran sur ce même ordinateur."
      : navigator.onLine ? (saved ? "En ligne : l'écran suit en direct." : 'Enregistrement...')
      : "Hors ligne : la partie continue sur cet appareil et sera envoyée au retour d'Internet.";
  }
  window.addEventListener('online', showStatus);
  window.addEventListener('offline', showStatus);

  function send(action){
    try {
      publish(B.act(state, action, randomInt));
      say('');
      return true;
    } catch(err){ say(err.message); return false; }
  }

  function sendToEvening(button){
    var eveningRef = firebase.firestore().collection('quiz').doc('current');
    button.disabled = true;
    firebase.firestore().runTransaction(function(tx){
      return tx.get(eveningRef).then(function(snap){
        var evening = GameShow.normalize(snap.exists ? snap.data() : {});
        if(!evening.teams.length) evening.teams = B.quizTeams();
        // Bingo teams are found in the overall ranking by their name.
        var order = state.order.map(function(id){
          var t = evening.teams.filter(function(x){ return x.id === id || x.name.trim().toLowerCase() === name(id).toLowerCase(); })[0];
          if(!t) throw new Error(name(id) + " : équipe introuvable dans le classement général. Ouvre sa page et touche « Mettre les 5 équipes du bingo ».");
          return t.id;
        });
        var err = GameShow.transfer(evening, 'bingo', order);
        if(err) throw new Error(err);
        tx.set(eveningRef, evening);
      });
    }).then(function(){ say("Points ajoutés au classement général, en attente. Touche « Envoyer à l'écran » dans sa page pour les révéler."); })
      .catch(function(err){ say(err.message || String(err)); })
      .then(function(){ button.disabled = false; });
  }

  function chips(ids, kind){
    return '<div class="chips">' + ids.map(function(id){
      var i = kind === 'order' ? form.order.indexOf(id) : (form.target === id ? 0 : -1);
      return '<button type="button" class="chip' + (i > -1 ? ' on' : '') + '" aria-pressed="' + (i > -1) + '" data-do="pick-' + kind + '" data-id="' + id + '"><b>' +
        (i > -1 ? (kind === 'order' ? i + 1 : '✓') : '') + '</b>' + esc(name(id)) + '</button>';
    }).join('') + '</div>';
  }

  function cardHtml(c){
    var t = PRIZE_TEXT[c.kind];
    var what = {
      santa: 'Une case bonus à cocher sur sa grille.',
      steal: 'Vole un symbole coché : ' + name(c.other) + '.',
      lock: 'Pas de BINGO pendant 2 tirages. Choisi par : ' + name(c.other) + '.',
      snow: 'Ne coche pas le prochain symbole.',
      grinch: 'Perd une case au profit de : ' + name(c.other) + " (c'est la case du cadeau volé)."
    }[c.kind];
    var button = c.status === 'todo' ? '<button type="button" class="btn main" data-do="announce" data-id="' + c.id + '">Annoncer</button>'
      : c.status === 'announced' ? '<button type="button" class="btn red" data-do="confirm" data-id="' + c.id + '">Fait sur la grille</button>'
      : '<span class="ok">Fait</span>';
    return '<div class="card"><div class="ic">' + ICONS[c.kind] + '</div><p><strong>' + esc(t.title) + ' : ' + esc(name(c.team)) + '</strong>' +
      (c.rotation !== state.rotation ? 'Rotation ' + c.rotation + '. ' : '') + esc(what) + '</p>' + button + '</div>';
  }

  function challengeHtml(){
    var s = state, h = '<h2 class="slab">Christmas Challenge ' + s.rotation + ' sur ' + B.ROTATIONS + '</h2>';
    var cards = s.cards.filter(function(c){ return c.rotation === s.rotation || c.status !== 'done'; });
    if(s.challenge === 'idle'){
      h += '<p>Affiche l\'écran Christmas Challenge et appelle les représentants.</p><div class="btns"><button type="button" class="btn main" data-do="challenge">Lancer la rotation ' + s.rotation + '</button></div>';
    } else if(s.challenge === 'running'){
      h += s.screen === 'challenge'
        ? '<p>L\'écran affiche Christmas Challenge. Tirer un symbole ramène aussi au bingo.</p><div class="btns"><button type="button" class="btn main" data-do="showBingo">Revenir au bingo</button></div>'
        : '<p>Défi en cours. Les tirages continuent normalement.</p><div class="btns"><button type="button" class="btn" data-do="challenge">Réafficher l\'écran du défi</button></div>';
      h += '<p style="margin-top:20px">À la fin du défi, touche les équipes dans l\'ordre d\'arrivée, de la 1re à la 5e.</p>' +
        chips(B.TEAMS.map(function(t){ return t.id; }), 'order');
      if(form.order.length === B.TEAMS.length){
        h += '<p>' + esc(name(form.order[2])) + ' (3e place) interdisent le BINGO à :</p>' +
          chips(form.order.filter(function(id, i){ return i !== 2; }), 'target') +
          '<div class="btns"><button type="button" class="btn main" data-do="rank">Valider le classement du défi</button></div>';
      }
    }
    if(cards.length) h += '<div>' + cards.map(cardHtml).join('') + '</div>';
    if(s.challenge === 'ranked' && s.cards.every(function(c){ return c.rotation !== s.rotation || c.status === 'todo'; })){
      h += '<div class="btns" style="margin-top:14px"><button type="button" class="btn" data-do="unrank">Corriger le classement</button></div>';
    }
    if(s.rotation < B.ROTATIONS) h += '<div class="btns" style="margin-top:14px"><button type="button" class="btn" data-do="nextRotation">Passer à la rotation ' + (s.rotation + 1) + '</button></div>';
    return '<section class="block">' + h + '</section>';
  }

  function teamsHtml(){
    var penalties = B.activePenalties(state);
    return '<section class="block"><h2 class="slab">BINGO et scores</h2>' + B.TEAMS.map(function(t){
      var own = penalties.filter(function(p){ return p.team === t.id; });
      return '<div class="row"><div class="n">' + esc(t.name) + own.map(function(p){
        return '<small>' + (p.kind === 'lock' ? 'BINGO interdit' : 'Tempête de neige') + ' (' + penaltyLabel(p) + ') <button type="button" class="textlink" style="background:none;border:0;padding:6px;text-decoration:underline" data-do="lift" data-id="' + p.id + '">Lever</button></small>';
      }).join('') + '</div><div class="s slab">' + state.scores[t.id] + '</div>' +
      '<button type="button" class="btn red" data-do="bingo" data-id="' + t.id + '"' + (B.isLocked(state, t.id) ? ' disabled>BINGO interdit' : '>BINGO +10') + '</button>' +
      '<button type="button" class="btn" data-do="minus" data-id="' + t.id + '" aria-label="Retirer 10 points : ' + esc(t.name) + '">-10</button></div>';
    }).join('') + '</section>';
  }

  function finishHtml(){
    if(!form.tie) return '<section class="block"><h2 class="slab">Fin de partie</h2><div class="btns"><button type="button" class="btn" data-do="finish">Terminer la partie</button></div></section>';
    return '<section class="block"><h2 class="slab">Égalité à départager</h2><p>Remonte les équipes à égalité pour fixer l\'ordre final, puis affiche le classement.</p>' +
      form.tie.map(function(id, i){
        var up = i && state.scores[form.tie[i - 1]] === state.scores[id];
        return '<div class="row"><div class="n">' + (i + 1) + '. ' + esc(name(id)) + '</div><div class="s slab">' + state.scores[id] + '</div>' +
          (up ? '<button type="button" class="btn" data-do="up" data-id="' + id + '">Monter</button>' : '<span></span>') + '<span></span></div>';
      }).join('') +
      '<div class="btns" style="margin-top:14px"><button type="button" class="btn main" data-do="showFinal">Afficher le classement final</button><button type="button" class="btn" data-do="cancelFinish">Continuer à jouer</button></div></section>';
  }

  function renderHost(){
    var s = state;
    if(s.phase !== 'play') form.tie = null;
    if(s.challenge !== 'running'){ form.order = []; form.target = ''; }
    var h = '<div class="top"><a href="admin.html">← Espace organisateur</a><a class="btn" href="' + link({ ecran: true }) + '" target="_blank" rel="noopener">Ouvrir l\'écran</a></div>' +
      '<h1 class="script">Christmas Bingo Battle</h1><p class="status" id="status" role="status"></p>';
    if(isTest) h += '<p class="ribbon">Mode test : rien ne touche à la vraie partie.</p>';

    if(s.phase === 'setup'){
      h += '<section class="block"><h2 class="slab">Nouvelle partie</h2><p>Nombre maximum de symboles à tirer pendant la partie, sur les 24 :</p>' +
        '<div class="stepper"><button type="button" class="btn" data-do="less" aria-label="Moins">-</button><output class="slab">' + form.max + '</output><button type="button" class="btn" data-do="more" aria-label="Plus">+</button></div></section>';
    } else if(s.phase === 'play'){
      var last = B.symbol(s.drawn[s.drawn.length - 1]);
      h += '<section class="block"><h2 class="slab">Tirage ' + s.drawn.length + ' sur ' + s.max + '</h2>' +
        (last ? '<div class="now"><img src="' + img(last.id) + '" alt=""><div><strong class="slab">' + esc(last.name) + '</strong><button type="button" class="btn" style="margin-top:8px" data-do="undoDraw">Annuler ce tirage</button></div></div>'
              : '<p>Aucun symbole tiré pour le moment.</p>') + '</section>' +
        teamsHtml() + challengeHtml() +
        '<section class="block"><h2 class="slab">Vérifier une grille</h2><div class="grid24">' + B.SYMBOLS.map(function(x){
          return '<figure class="' + (s.drawn.indexOf(x.id) > -1 ? 'in' : '') + '"><img src="' + img(x.id) + '" alt=""><figcaption>' + esc(x.name) + '</figcaption></figure>';
        }).join('') + '</div></section>' + finishHtml();
    } else {
      h += '<section class="block"><h2 class="slab">Classement final</h2>' + s.order.map(function(id, i){
        return '<div class="row"><div class="n">' + (i + 1) + '. ' + esc(name(id)) + '<small>' + s.scores[id] + ' points au bingo</small></div><div class="s slab">' + (EVENING[i] ? '+' : '') + EVENING[i] + '</div></div>';
      }).join('') + '<p style="margin-top:14px">' + (isTest ? "En mode test, ces points ne partent pas au classement général."
        : ref ? 'Ajoute ces points au <a class="textlink" href="quiz.html">classement général de la soirée</a>, une seule fois.'
        : 'Sans Internet, ces points sont à encoder plus tard dans le classement général de la soirée.') + '</p>' +
      '<div class="btns">' + (ref && !isTest ? '<button type="button" class="btn main" data-do="toEvening">Envoyer au classement général</button>' : '') + '<button type="button" class="btn" data-do="resume">Reprendre la partie</button></div></section>';
    }

    h += '<section class="block"><h2 class="slab">Réglages</h2><div class="btns"><button type="button" class="btn" data-do="sound">' + (s.sound ? 'Couper les sons' : 'Activer les sons') + '</button>' +
      '<a class="btn" href="' + link({ test: !isTest }) + '">' + (isTest ? 'Quitter le mode test' : 'Mode test') + '</a>' +
      '<button type="button" class="btn" data-do="reset">Tout réinitialiser</button></div></section>';

    if(s.phase !== 'final'){
      var full = s.phase === 'play' && s.drawn.length >= s.max;
      h += '<div class="bar"><div><p class="msg" id="msg" role="status"></p>' + (s.phase === 'setup'
        ? '<button type="button" class="btn main slab" data-do="start">Commencer la partie</button>'
        : '<button type="button" class="btn main slab" id="drawBtn" data-do="draw"' + (full ? ' disabled' : '') + '>' + (full ? 'Tous les tirages sont faits' : 'Tirer un symbole') + '</button>') + '</div></div>';
    } else h += '<p class="status" id="msg" role="status"></p>';

    host.innerHTML = h;
    $('msg').textContent = message;
    showStatus();
    holdDraw();
  }

  // The draw button waits for the animation on the big screen to end.
  function holdDraw(){
    var b = $('drawBtn'), wait = spinningUntil - Date.now();
    if(!b || wait <= 0 || state.drawn.length >= state.max) return;
    b.disabled = true;
    b.textContent = 'Tirage en cours...';
    setTimeout(function(){ if(Date.now() >= spinningUntil) renderHost(); }, wait + 20);
  }

  host.addEventListener('click', function(e){
    var b = e.target.closest('[data-do]');
    if(!b) return;
    var id = b.getAttribute('data-id'), s = state;
    switch(b.getAttribute('data-do')){
      case 'less': form.max = Math.max(1, form.max - 1); renderHost(); break;
      case 'more': form.max = Math.min(24, form.max + 1); renderHost(); break;
      case 'start': send({ type: 'start', max: form.max }); break;
      case 'draw':
        if(Date.now() < spinningUntil) return;
        spinningUntil = Date.now() + SPIN_MS + 400;
        if(!send({ type: 'draw' })) spinningUntil = 0;
        break;
      case 'undoDraw':
        if(window.confirm('Annuler le dernier tirage (' + B.symbol(s.drawn[s.drawn.length - 1]).name + ') ?')){ spinningUntil = 0; send({ type: 'undoDraw' }); }
        break;
      case 'bingo':
        send({ type: 'score', team: id, delta: 1 });
        break;
      case 'minus': send({ type: 'score', team: id, delta: -1 }); break;
      case 'lift': if(window.confirm('Lever cette pénalité ?')) send({ type: 'lift', penalty: id }); break;
      case 'pick-order':
        var at = form.order.indexOf(id);
        if(at > -1) form.order = form.order.slice(0, at); else form.order.push(id);
        form.target = '';
        renderHost();
        break;
      case 'pick-target': form.target = id; renderHost(); break;
      case 'rank': send({ type: 'rank', order: form.order.slice(), target: form.target }); break;
      case 'announce': case 'confirm': send({ type: b.getAttribute('data-do'), card: id }); break;
      case 'nextRotation':
        var open = s.challenge !== 'ranked' || s.cards.some(function(c){ return c.rotation === s.rotation && c.status === 'todo'; });
        if(open && !window.confirm("Le défi de cette rotation n'est pas terminé, ou des bonus ne sont pas encore annoncés. Passer quand même à la suivante ?")) return;
        send({ type: 'nextRotation' });
        break;
      case 'finish':
        if(!window.confirm('Terminer la partie de bingo ?')) return;
        if(B.hasTies(s)){ form.tie = B.ranking(s); renderHost(); } else send({ type: 'finish', order: B.ranking(s) });
        break;
      case 'up':
        var i = form.tie.indexOf(id);
        form.tie.splice(i - 1, 0, form.tie.splice(i, 1)[0]);
        renderHost();
        break;
      case 'toEvening':
        if(window.confirm('Ajouter ces points au classement général de la soirée ?')) sendToEvening(b);
        break;
      case 'cancelFinish': form.tie = null; renderHost(); break;
      case 'showFinal': send({ type: 'finish', order: form.tie }); break;
      case 'reset':
        if(window.confirm('Effacer toute la partie : tirages, scores, rotations et pénalités ?')){ spinningUntil = 0; send({ type: 'reset' }); }
        break;
      default: send({ type: b.getAttribute('data-do') });
    }
  });

  // =====================================================================
  // Projection
  // =====================================================================
  var lastEvent = 0;      // number of the last event already played
  var queue = [];         // events waiting for their animation
  var playing = false;
  var shownFull = '';     // full-screen view on display: challenge, final or none

  function openStage(){
    document.body.classList.add('projection');
    var bulbs = '';
    for(var i = 0; i < 24; i++) bulbs += '<i class="bulb" style="transform:rotate(' + i * 15 + 'deg) translateY(-256px)"></i>';
    stage.innerHTML = '<img class="logo" src="images/bingo/logo.webp" alt="Christmas Game Show">' +
      '<h1 class="title script">Christmas Bingo Battle</h1><div class="meters" id="meters"></div>' +
      '<div class="teams" id="teams"></div>' +
      '<div class="centre"><div class="marquee" id="marquee">' + bulbs + '<div class="disc" id="disc"></div></div><p class="symbol-name slab" id="symbolName"></p></div>' +
      '<div class="history"><h2 class="slab">Symboles tirés</h2><ol id="history"></ol></div>' +
      '<p class="cue slab" id="cue"></p>' + (isTest ? '<div class="testflag slab">MODE TEST</div>' : '') +
      '<div id="overlay"></div><canvas id="particles" width="1920" height="1080"></canvas>' +
      '<div class="curtain" id="curtain"><button type="button" class="slab" id="goBtn">Lancer la projection</button><p>Plein écran et sons. La touche F quitte ou remet le plein écran.</p></div>';
    B.SYMBOLS.forEach(function(s){ new Image().src = img(s.id); });
    lastEvent = state.seq;
    $('goBtn').addEventListener('click', function(){
      $('curtain').remove();
      document.body.classList.add('playing');
      startAudio();
      fullscreen(true);
    });
    document.addEventListener('keydown', function(e){
      if(skip && (e.key === ' ' || e.key === 'Enter')){ e.preventDefault(); skip(); }
      if(e.key === 'f' || e.key === 'F') fullscreen(!document.fullscreenElement);
    });
    stage.addEventListener('click', function(){ if(skip) skip(); });
    window.addEventListener('resize', fit);
    fit();
  }

  function fullscreen(on){
    var root = document.documentElement;
    var p = on ? root.requestFullscreen && root.requestFullscreen() : document.exitFullscreen && document.exitFullscreen();
    if(p) p.catch(function(){});
  }
  function fit(){
    var k = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'scale(' + k + ') translate(-50%, -50%)';
  }

  // Symbols whose animation is still waiting are not given away.
  function visibleDrawn(){
    var hidden = queue.filter(function(e){ return e.type === 'draw'; }).map(function(e){ return e.symbol; });
    return state.drawn.filter(function(id){ return hidden.indexOf(id) === -1; });
  }

  function renderStage(){
    var fresh = state.events.filter(function(e){ return e.n > lastEvent; });
    if(fresh.length) lastEvent = fresh[fresh.length - 1].n;
    // Back after a lost connection: do not replay everything that was missed.
    if(fresh.length > 3) fresh = fresh.slice(-1);
    // A cancelled draw or a closed game leaves nothing to play.
    queue = queue.concat(fresh).filter(function(e){
      return e.type === 'draw' ? state.drawn.indexOf(e.symbol) > -1 : e.type !== 'final' || state.phase === 'final';
    });
    if(state.phase === 'setup') queue = [];
    drawStage();
    if(!playing) playNext();
  }

  function drawStage(){
    var drawn = visibleDrawn(), penalties = B.activePenalties(state);
    $('meters').innerHTML = '<div>Rotation<b class="slab">' + state.rotation + '<span> / ' + B.ROTATIONS + '</span></b></div>' +
      '<div>Tirages<b class="slab">' + drawn.length + '<span> / ' + state.max + '</span></b></div>';

    $('teams').innerHTML = B.TEAMS.map(function(t){
      var own = penalties.filter(function(p){ return p.team === t.id; });
      var gifts = state.cards.filter(function(c){ return c.team === t.id && c.status === 'announced'; });
      var has = function(k){ return own.some(function(p){ return p.kind === k; }); };
      return '<div class="team' + (has('lock') ? ' locked' : '') + (has('snow') ? ' snowed' : '') + '" data-team="' + t.id + '" style="--team:' + t.color + '"><div><div class="tn slab">' + esc(t.name) + '</div><div class="fx">' +
        own.map(function(p){ return '<span><i>' + ICONS[p.kind] + '</i>' + penaltyLabel(p) + '</span>'; }).join('') +
        gifts.map(function(c){ return '<span><i>' + ICONS[c.kind] + '</i>' + (c.kind === 'santa' ? 'case bonus' : 'vol en cours') + '</span>'; }).join('') +
        '</div></div><div class="ts slab">' + state.scores[t.id] + '</div></div>';
    }).join('');

    if(!playing || playing !== 'draw'){
      var last = B.symbol(drawn[drawn.length - 1]);
      setDisc(last ? last.id : '');
      $('symbolName').textContent = last ? last.name : state.phase === 'setup' ? 'La partie va commencer' : 'Prêts pour le tirage ?';
    }
    var slots = '';
    for(var i = 0; i < state.max; i++){
      var s = B.symbol(drawn[i]);
      slots += s ? '<li class="in' + (i === drawn.length - 1 ? ' last' : '') + '"><img src="' + img(s.id) + '" alt="' + esc(s.name) + '"></li>' : '<li></li>';
    }
    $('history').innerHTML = slots;
    $('cue').textContent = state.phase === 'play' && state.challenge === 'running' ? 'Christmas Challenge en cours' : '';

    if(shownFull === 'challenge' && (state.phase !== 'play' || state.screen !== 'challenge')) showFull('');
    if(shownFull === 'final' && state.phase !== 'final') showFull('');
    // After a page refresh there is no event to play: show the view directly.
    if(!playing && !queue.length){
      if(state.phase === 'final' && shownFull !== 'final') showFinal(false);
      if(state.phase === 'play' && state.screen === 'challenge' && shownFull !== 'challenge') showChallenge();
    }
  }

  function setDisc(id){
    var want = id ? img(id) : 'images/bingo/cage.webp';
    var now = $('disc').firstChild;
    if(now && now.getAttribute('src') === want) return;
    $('disc').innerHTML = '<img src="' + want + '"' + (id ? '' : ' class="cage"') + ' alt="">';
  }

  function showFull(kind, html){
    shownFull = kind;
    $('overlay').innerHTML = kind ? '<section class="full ' + kind + '">' + html + '</section>' : '';
  }
  function showChallenge(){
    showFull('challenge', '<img src="images/bingo/logo.webp" alt=""><h2 class="script">Christmas Challenge</h2><p class="slab">Rotation ' + state.rotation + ' sur ' + B.ROTATIONS +
      '<small>Représentants, rendez-vous dans l\'espace des défis !</small></p>');
  }

  function showFinal(animated){
    showFull('final', '<h2 class="script">Classement du Bingo Battle</h2><ol>' + state.order.map(function(id, i){
      return '<li class="slab' + (animated ? '' : ' in') + '" style="--team:' + B.team(id).color + '"><b>' + (i + 1) + '</b>' + esc(name(id)) + '<span>' + state.scores[id] + ' au bingo</span><em>' + (EVENING[i] ? '+' : '') + EVENING[i] + '</em></li>';
    }).join('') + '</ol>');
  }

  function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  function playNext(){
    var e = queue[0];
    if(!e){ playing = false; return; }
    playing = e.type;
    // The event stays in the queue while it plays, which keeps it hidden.
    Promise.resolve(PLAY[e.type] ? PLAY[e.type](e) : null).catch(function(){}).then(function(){
      queue = queue.filter(function(x){ return x !== e; });
      playing = false;
      drawStage();
      playNext();
    });
  }

  // Announcements leave by themselves; a click, the space bar or Enter on the
  // projected screen passes them at once.
  var skip = null;

  function announce(kind, title, who, text, ms){
    var box = document.createElement('section');
    box.className = 'announce ' + kind;
    box.innerHTML = '<div class="big">' + ICONS[kind] + '</div><h2 class="script">' + esc(title) + '</h2><p class="who slab">' + esc(who) + '</p><p>' + esc(text).replace(/ ([:!?])/g, '&nbsp;$1') + '</p>';
    $('overlay').appendChild(box);
    return Promise.race([wait(ms), new Promise(function(r){ skip = r; })]).then(function(){ skip = null; box.classList.add('out'); return wait(350); }).then(function(){ box.remove(); });
  }
  function flash(id){
    var el = stage.querySelector('[data-team="' + id + '"]');
    if(el) el.classList.add('hit');
  }

  var PLAY = {
    draw: function(e){
      var marquee = $('marquee'), start = performance.now(), step = 70, last = '';
      marquee.classList.add('spinning');
      $('symbolName').textContent = 'Tirage...';
      return new Promise(function(done){
        (function tick(){
          // Cancelled while turning: stop there.
          if(state.drawn.indexOf(e.symbol) === -1){ marquee.classList.remove('spinning'); done(); return; }
          if(performance.now() - start > SPIN_MS){
            marquee.classList.remove('spinning');
            setDisc(''); setDisc(e.symbol);
            marquee.classList.add('reveal');
            $('symbolName').textContent = B.symbol(e.symbol).name;
            sound('reveal');
            particles('stars', 50);
            setTimeout(function(){ marquee.classList.remove('reveal'); }, 800);
            done(wait(700));
            return;
          }
          var s;
          do { s = B.SYMBOLS[Math.floor(Math.random() * B.SYMBOLS.length)].id; } while(s === last || s === e.symbol);
          last = s;
          setDisc(s);
          sound('tick');
          step *= 1.09;
          setTimeout(tick, step);
        })();
      });
    },
    bingo: function(e){
      flash(e.team); sound('bingo'); particles('confetti', 260);
      return announce('bingo', 'BINGO !', name(e.team), '+10 points', 6000);
    },
    challenge: function(){
      if(state.screen !== 'challenge') return null;
      sound('challenge'); showChallenge();
      return wait(900);
    },
    santa: function(e){ flash(e.team); sound('santa'); particles('stars', 120); return prize(e); },
    steal: function(e){ flash(e.team); sound('steal'); return prize(e, name(e.other) + '.'); },
    lock: function(e){ flash(e.team); sound('lock'); return prize(e, name(e.other) + ' !'); },
    snow: function(e){ flash(e.team); sound('snow'); particles('snow', 240); return prize(e); },
    grinch: function(e){ flash(e.team); sound('grinch'); return prize(e, name(e.other) + '.'); },
    final: function(){
      showFinal(true);
      var rows = [].slice.call(stage.querySelectorAll('.final li')).reverse();
      return rows.reduce(function(p, row, i){
        return p.then(function(){ return wait(i === rows.length - 1 ? 1800 : 900); }).then(function(){
          row.classList.add('in');
          sound(i === rows.length - 1 ? 'bingo' : 'tick');
        });
      }, Promise.resolve()).then(function(){ particles('confetti', 420); return wait(600); });
    }
  };
  function prize(e, more){
    var t = PRIZE_TEXT[e.type];
    return announce(e.type, t.title, name(e.team), t.screen + (more || ''), 8000);
  }

  // ---------- Confetti, stars and snow ----------
  var bits = [], running = false;
  function particles(kind, n){
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var colors = { confetti: ['#ffde59', '#fff8ec', '#e83a10', '#7fa277', '#d4202e'], stars: ['#ffde59', '#fff39a'], snow: ['#ffffff'] }[kind];
    for(var i = 0; i < n; i++){
      var burst = kind === 'stars';
      var angle = Math.random() * 6.283, speed = 4 + Math.random() * 13;
      bits.push({
        kind: kind, color: colors[i % colors.length], size: kind === 'snow' ? 4 + Math.random() * 9 : 9 + Math.random() * 13,
        x: burst ? 960 : Math.random() * 1920, y: burst ? 504 : -20 - Math.random() * 900,
        vx: burst ? Math.cos(angle) * speed : (Math.random() - .5) * 3 + (kind === 'snow' ? 3 : 0),
        vy: burst ? Math.sin(angle) * speed : 5 + Math.random() * 6, a: Math.random() * 6, life: burst ? 70 : 400
      });
    }
    if(!running){ running = true; requestAnimationFrame(frame); }
  }
  function frame(){
    var c = $('particles'), x = c.getContext('2d');
    x.clearRect(0, 0, 1920, 1080);
    bits = bits.filter(function(b){ return b.life-- > 0 && b.y < 1100; });
    bits.forEach(function(b){
      b.x += b.vx; b.y += b.vy; b.a += .12;
      x.save(); x.translate(b.x, b.y); x.fillStyle = b.color; x.globalAlpha = Math.min(1, b.life / 25);
      if(b.kind === 'snow'){ x.beginPath(); x.arc(0, 0, b.size / 2, 0, 7); x.fill(); }
      else { x.rotate(b.a); x.scale(b.kind === 'stars' ? 1 : Math.cos(b.a * 1.7), 1); x.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2); }
      x.restore();
    });
    if(bits.length) requestAnimationFrame(frame); else { running = false; x.clearRect(0, 0, 1920, 1080); }
  }

  // ---------- Sounds, made on the spot: no file to load ----------
  var audio = null;
  function startAudio(){
    var A = window.AudioContext || window.webkitAudioContext;
    if(!A) return;
    audio = audio || new A();
    audio.resume();
  }
  function note(freq, at, length, type, volume, to){
    var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(freq, t);
    if(to) o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(volume || .2, t);
    g.gain.exponentialRampToValueAtTime(.0001, t + length);
    o.connect(g); g.connect(audio.destination);
    o.start(t); o.stop(t + length);
  }
  function tune(list, gap, length, type, volume){ list.forEach(function(f, i){ note(f, i * gap, length, type, volume); }); }
  var SOUNDS = {
    tick: function(){ note(880, 0, .05, 'square', .06); },
    reveal: function(){ tune([523, 659, 784, 1047], .09, .5); },
    bingo: function(){ tune([523, 523, 523, 698, 880, 784, 880, 1047], .13, .4, 'sawtooth', .13); },
    challenge: function(){ tune([392, 523, 659, 784, 659, 784], .15, .5, 'sawtooth', .12); },
    santa: function(){ for(var i = 0; i < 9; i++){ note(2100, i * .16, .12, 'sine', .12); note(2800, i * .16 + .04, .1, 'sine', .08); } },
    steal: function(){ note(900, 0, .5, 'sawtooth', .12, 200); note(700, .55, .6, 'sawtooth', .12, 120); },
    lock: function(){ note(160, 0, .18, 'square', .25); note(110, .22, .4, 'square', .25); note(1800, .22, .08, 'square', .08); },
    snow: function(){
      var n = audio.sampleRate * 2.6, b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0);
      for(var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
      var s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
      s.buffer = b; f.type = 'bandpass'; f.Q.value = 4; g.gain.value = .5;
      f.frequency.setValueAtTime(400, audio.currentTime);
      f.frequency.linearRampToValueAtTime(1300, audio.currentTime + 1.2);
      f.frequency.linearRampToValueAtTime(350, audio.currentTime + 2.6);
      s.connect(f); f.connect(g); g.connect(audio.destination); s.start();
    },
    grinch: function(){ tune([196, 185, 175, 165, 131], .26, .34, 'sawtooth', .16); }
  };
  function sound(kind){
    if(!audio || audio.state !== 'running' || !state.sound) return;
    try { SOUNDS[kind](); } catch(e){ /* a missing sound never stops the game */ }
  }

  // =====================================================================
  function render(){ if(isScreen) renderStage(); else renderHost(); }

  if(isLocal){ begin(); return; }

  firebase.initializeApp(window.FIREBASE_CONFIG);
  firebase.auth().onAuthStateChanged(function(user){
    var admins = (window.ADMIN_EMAILS || []).map(function(e){ return e.toLowerCase(); });
    if(!user || admins.indexOf(String(user.email || '').toLowerCase()) === -1){
      if(state) return;
      tell('Bingo Battle', (user ? "Ce compte n'est pas autorisé comme organisateur." : "Cette page est réservée aux organisatrices. Connecte-toi d'abord à l'espace organisateur sur cet appareil, puis reviens ici.") +
        '</p><p><a href="admin.html">Espace organisateur</a></p><p>Pas d\'Internet ? <a href="' + link({ ecran: isScreen, local: true }) + '">Jouer sur cet ordinateur uniquement</a>');
      return;
    }
    if(ref) return;
    ref = firebase.firestore().collection('quiz').doc(isTest ? 'bingo-test' : 'bingo');
    begin();
  });
})();
