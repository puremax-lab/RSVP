// Rules of the Christmas Bingo Battle, with no page or network code so they
// can be tested alone. act(state, action) returns a new state, or throws an
// Error whose message can be shown to the host.
(function(root){
  var SYMBOLS = [
    ['01-pere-noel', 'Père Noël'], ['02-cadeau', 'Cadeau'], ['03-etoile', 'Étoile'],
    ['04-couronne', 'Couronne'], ['05-renne', 'Renne'], ['06-houx', 'Houx'],
    ['07-boule-a-neige', 'Boule à neige'], ['08-pain-epices', "Pain d'épices"], ['09-ange', 'Ange'],
    ['10-chaussette', 'Chaussette'], ['11-cloches', 'Cloches'], ['12-sucre-orge', "Sucre d'orge"],
    ['13-sapin', 'Sapin'], ['14-creche', 'Crèche'], ['15-lanterne', 'Lanterne'],
    ['16-bonhomme-de-neige', 'Bonhomme de neige'], ['17-flocon', 'Flocon'], ['18-bougie', 'Bougie'],
    ['19-colombe', 'Colombe'], ['20-rois-mages', 'Rois mages'], ['21-pomme-de-pin', 'Pomme de pin'],
    ['22-bonnet-de-noel', 'Bonnet de Noël'], ['23-eglise', 'Église'], ['24-jesus-mangeoire', 'Jésus dans la mangeoire']
  ].map(function(s){ return { id: s[0], name: s[1] }; });

  var TEAMS = [
    { id: 'lutins', name: 'Les Lutins', color: '#8a9a4b' },
    { id: 'rennes', name: 'Les Rennes', color: '#a2683c' },
    { id: 'bonhommes', name: 'Les Bonhommes de neige', color: '#a9cfe2' },
    { id: 'epices', name: "Les Pains d'épices", color: '#f2a03d' },
    { id: 'casse', name: 'Les Casse-Noisettes', color: '#d0344a' }
  ];

  var ROTATIONS = 8;
  var BINGO_POINTS = 10;
  var FINAL_POINTS = [40, 30, 20, 10, 0];
  // Prize of each challenge place, first to fifth.
  var PRIZES = ['santa', 'steal', 'lock', 'snow', 'grinch'];
  var PENALTY_DRAWS = { lock: 2, snow: 1 };

  function fresh(rev, seq){
    return {
      rev: rev || 0, seq: seq || 0, phase: 'setup', max: SYMBOLS.length, drawn: [],
      scores: TEAMS.reduce(function(o, t){ o[t.id] = 0; return o; }, {}),
      rotation: 1, challenge: 'idle', screen: 'bingo',
      cards: [], penalties: [], order: [], sound: true, events: []
    };
  }

  function team(id){ return TEAMS.filter(function(t){ return t.id === id; })[0]; }
  function name(id){ return team(id).name; }
  function symbol(id){ return SYMBOLS.filter(function(s){ return s.id === id; })[0]; }

  // A penalty covers the draws that follow it. It stays visible while its last
  // draw is on screen, then goes away with the next one. Nothing is counted
  // down in the state, so cancelling a draw gives the penalty back by itself.
  function activePenalties(state){
    return state.penalties.filter(function(p){
      return state.drawn.length <= p.from + PENALTY_DRAWS[p.kind];
    }).map(function(p){
      return { id: p.id, kind: p.kind, team: p.team, left: p.from + PENALTY_DRAWS[p.kind] - state.drawn.length };
    });
  }

  function isLocked(state, id){
    return activePenalties(state).some(function(p){ return p.kind === 'lock' && p.team === id; });
  }

  function remaining(state){
    return SYMBOLS.filter(function(s){ return state.drawn.indexOf(s.id) === -1; });
  }

  function ranking(state){
    return TEAMS.map(function(t){ return t.id; }).sort(function(a, b){ return state.scores[b] - state.scores[a]; });
  }

  function hasTies(state){
    var r = ranking(state);
    return r.some(function(id, i){ return i && state.scores[id] === state.scores[r[i - 1]]; });
  }

  function isFullOrder(order){
    return Array.isArray(order) && order.length === TEAMS.length
      && TEAMS.every(function(t){ return order.indexOf(t.id) !== -1; });
  }

  // ---------- Overall ranking of the evening (quiz page) ----------
  function quizTeams(){
    return TEAMS.map(function(t, i){ return { id: t.id, name: t.name, score: 0, pending: 0, createdAt: i + 1 }; });
  }

  // Adds the final points to the overall ranking, once. The entry goes in the
  // quiz history, so the undo button of the quiz page can take it back.
  function addToEvening(quiz, order){
    need(isFullOrder(order), "La partie n'est pas terminée.");
    var teams = quiz && quiz.teams && quiz.teams.length ? JSON.parse(JSON.stringify(quiz.teams)) : quizTeams();
    var history = ((quiz && quiz.history) || []).slice();
    need(!history.some(function(h){ return h.bingo; }), 'Les points du bingo sont déjà dans le classement général.');
    var deltas = {};
    order.forEach(function(id, i){
      var t = teams.filter(function(x){ return x.id === id || x.name.trim().toLowerCase() === team(id).name.toLowerCase(); })[0];
      need(t, team(id).name + " : équipe introuvable dans le classement général. Ouvre sa page et touche « Mettre les 5 équipes du bingo ».");
      if(FINAL_POINTS[i]){ t.score = (t.score || 0) + FINAL_POINTS[i]; deltas[t.id] = FINAL_POINTS[i]; }
    });
    return { teams: teams, history: history.concat({ deltas: deltas, bingo: true }) };
  }

  function need(ok, message){ if(!ok) throw new Error(message); }

  // random(n) returns an integer from 0 to n - 1.
  function act(previous, action, random){
    var s = JSON.parse(JSON.stringify(previous));
    function emit(type, data){
      s.seq += 1;
      s.events.push(Object.assign({ n: s.seq, type: type }, data));
      s.events = s.events.slice(-12);
    }
    function playing(){ need(s.phase === 'play', "La partie n'est pas en cours."); }

    switch(action.type){
      case 'start':
        need(s.phase === 'setup', 'La partie a déjà commencé.');
        need(action.max >= 1 && action.max <= SYMBOLS.length && action.max % 1 === 0, 'Choisis entre 1 et ' + SYMBOLS.length + ' tirages.');
        s.max = action.max; s.phase = 'play';
        break;

      case 'draw':
        playing();
        need(s.drawn.length < s.max, 'Tous les tirages prévus sont faits.');
        var left = remaining(s);
        var pick = left[random(left.length)];
        s.drawn.push(pick.id);
        s.screen = 'bingo';
        emit('draw', { symbol: pick.id });
        break;

      case 'undoDraw':
        playing();
        need(s.drawn.length, 'Aucun tirage à annuler.');
        s.drawn.pop();
        s.penalties.forEach(function(p){ p.from = Math.min(p.from, s.drawn.length); });
        break;

      case 'score':
        playing();
        need(team(action.team), 'Équipe introuvable.');
        need(action.delta > 0 || s.scores[action.team] >= BINGO_POINTS, 'Cette équipe est déjà à 0 point.');
        need(action.delta < 0 || !isLocked(s, action.team), name(action.team) + " : BINGO interdit pour le moment. Touche « Lever » si c'est une erreur.");
        s.scores[action.team] += action.delta > 0 ? BINGO_POINTS : -BINGO_POINTS;
        if(action.delta > 0){ s.screen = 'bingo'; emit('bingo', { team: action.team }); }
        break;

      case 'challenge':
        playing();
        need(s.challenge !== 'ranked', 'Le classement de ce défi est déjà encodé.');
        s.challenge = 'running'; s.screen = 'challenge';
        emit('challenge', { rotation: s.rotation });
        break;

      case 'showBingo':
        playing();
        s.screen = 'bingo';
        break;

      case 'rank':
        playing();
        need(s.challenge !== 'ranked', 'Le classement de ce défi est déjà encodé.');
        need(isFullOrder(action.order), 'Classe les cinq équipes.');
        need(team(action.target) && action.target !== action.order[2], "Choisis l'équipe adverse à qui interdire le BINGO.");
        PRIZES.forEach(function(kind, i){
          s.cards.push({
            id: s.rotation + '-' + kind, rotation: s.rotation, kind: kind, status: 'todo',
            team: kind === 'lock' ? action.target : action.order[i],
            other: { santa: '', steal: action.order[4], lock: action.order[2], snow: '', grinch: action.order[1] }[kind]
          });
        });
        s.challenge = 'ranked'; s.screen = 'bingo';
        break;

      case 'unrank':
        playing();
        var mine = s.cards.filter(function(c){ return c.rotation === s.rotation; });
        need(s.challenge === 'ranked', 'Aucun classement à corriger.');
        need(mine.every(function(c){ return c.status === 'todo'; }), 'Un bonus de ce défi a déjà été annoncé.');
        s.cards = s.cards.filter(function(c){ return c.rotation !== s.rotation; });
        s.challenge = 'running';
        break;

      case 'announce':
        playing();
        var card = s.cards.filter(function(c){ return c.id === action.card; })[0];
        need(card && card.status === 'todo', 'Ce bonus a déjà été annoncé.');
        // Moves on the paper grids wait for the host; the others apply at once.
        card.status = card.kind === 'santa' || card.kind === 'steal' ? 'announced' : 'done';
        if(PENALTY_DRAWS[card.kind]){
          s.penalties = s.penalties.filter(function(p){ return !(p.kind === card.kind && p.team === card.team); });
          s.penalties.push({ id: card.id, kind: card.kind, team: card.team, from: s.drawn.length });
        }
        s.screen = 'bingo';
        emit(card.kind, { team: card.team, other: card.other });
        break;

      case 'confirm':
        playing();
        var waiting = s.cards.filter(function(c){ return c.id === action.card; })[0];
        need(waiting && waiting.status === 'announced', "Annonce d'abord ce bonus.");
        waiting.status = 'done';
        break;

      case 'lift':
        playing();
        s.penalties = s.penalties.filter(function(p){ return p.id !== action.penalty; });
        break;

      case 'nextRotation':
        playing();
        need(s.rotation < ROTATIONS, "C'était la dernière rotation.");
        s.rotation += 1; s.challenge = 'idle'; s.screen = 'bingo';
        break;

      case 'finish':
        playing();
        need(isFullOrder(action.order), 'Classe les cinq équipes.');
        need(action.order.every(function(id, i){ return !i || s.scores[action.order[i - 1]] >= s.scores[id]; }), 'Le classement ne respecte pas les scores.');
        s.order = action.order.slice(); s.phase = 'final';
        emit('final', {});
        break;

      case 'resume':
        need(s.phase === 'final', "La partie n'est pas terminée.");
        s.phase = 'play'; s.screen = 'bingo'; s.order = [];
        break;

      case 'sound':
        s.sound = !s.sound;
        break;

      case 'reset':
        var sound = s.sound;
        s = fresh(s.rev, s.seq);
        s.sound = sound;
        break;

      default:
        throw new Error('Action inconnue.');
    }
    s.rev = previous.rev + 1;
    return s;
  }

  var api = {
    SYMBOLS: SYMBOLS, TEAMS: TEAMS, ROTATIONS: ROTATIONS, FINAL_POINTS: FINAL_POINTS,
    fresh: fresh, act: act, team: team, symbol: symbol, activePenalties: activePenalties,
    isLocked: isLocked, quizTeams: quizTeams, addToEvening: addToEvening, ranking: ranking, hasTies: hasTies
  };
  if(typeof module !== 'undefined' && module.exports) module.exports = api; else root.Bingo = api;
})(this);
