// Scoring of the Christmas Game Show, with no page or network code so it can
// be tested alone. Everything lives in the document of the overall ranking
// (La Course à l'Étoile):
//   teams        [{ id, name, score, pending, createdAt, allIn }]
//   history      sends to the screen, newest last: { deltas, games }
//   games        per game: { counters: [{ teamId: points }], order, done }
//   pendingFrom  game points waiting for "Envoyer à l'écran": { game: deltas }
//   hidden       the projected ranking is covered until the final reveal
//   display      intermediate scores of one game shown instead of the ranking
// Functions change the data they are given and return an error message, or
// nothing when all went well.
(function(root){
  var PLACES = [50, 40, 30, 20, 0];

  var GAMES = [
    { id: 'missing', title: 'The Missing Piece', kind: 'rank', points: PLACES },
    { id: 'qui', title: 'Qui suis-je ?', kind: 'counters', points: PLACES, rounds: [
      { name: 'Personnages bibliques', steps: [40, 30, 20, 10, -10] },
      { name: 'Célébrités', steps: [40, 30, 20, 10, -10] },
      { name: 'Invités présents', steps: [40, 30, 20, 10, -10] }
    ] },
    { id: 'memory', title: 'Memory Faster', kind: 'counters', points: PLACES, rounds: [
      { name: 'The Memory Box', steps: [2, -0.5] },
      { name: 'Find It First', steps: [2, -1] },
      { name: 'Picture Recall', steps: [4] }
    ] },
    { id: 'bingo', title: 'Christmas Bingo Battle', kind: 'bingo', points: [40, 30, 20, 10, 0] },
    { id: 'million', title: 'The Million Points', kind: 'direct', steps: [10, 20, 40, 60, -10, -30, -50] }
  ];

  function game(id){ return GAMES.filter(function(g){ return g.id === id; })[0]; }
  function round2(n){ return Math.round(n * 100) / 100; }

  function normalize(data){
    data = data || {};
    var out = {
      teams: (data.teams || []).map(function(t){
        return Object.assign({ score: 0, pending: 0, createdAt: 0, allIn: false }, t);
      }),
      history: (data.history || []).slice(),
      games: {},
      pendingFrom: Object.assign({}, data.pendingFrom),
      hidden: !!data.hidden,
      display: data.display || null
    };
    GAMES.forEach(function(g){
      var saved = (data.games || {})[g.id] || {};
      out.games[g.id] = {
        counters: (g.rounds || []).map(function(r, i){ return Object.assign({}, (saved.counters || [])[i]); }),
        order: (saved.order || []).slice(),
        done: !!saved.done
      };
    });
    // Before games were tracked, the bingo marked its send in the history.
    if(out.history.some(function(h){ return h.bingo; })) out.games.bingo.done = true;
    return out;
  }

  function findTeam(data, id){ return data.teams.filter(function(t){ return t.id === id; })[0]; }

  // ---------- Counters of a game ----------
  function tap(data, gameId, round, teamId, delta){
    var g = game(gameId), st = data.games[gameId];
    if(!g || !g.rounds || !g.rounds[round]) return 'Manche introuvable.';
    if(!findTeam(data, teamId)) return 'Équipe introuvable.';
    if(st.done) return 'Les points de ce jeu sont déjà transférés.';
    st.counters[round][teamId] = round2((st.counters[round][teamId] || 0) + delta);
  }

  function setCounter(data, gameId, round, teamId, value){
    var st = data.games[gameId];
    if(!st || !st.counters[round]) return 'Manche introuvable.';
    if(!isFinite(value)) return 'Entre un nombre, par exemple 12 ou 7,5.';
    if(st.done) return 'Les points de ce jeu sont déjà transférés.';
    st.counters[round][teamId] = round2(value);
  }

  function clearGame(data, gameId){
    var st = data.games[gameId];
    if(st.done) return 'Annule d\'abord le transfert de ce jeu.';
    st.counters = st.counters.map(function(){ return {}; });
    st.order = [];
  }

  function totals(data, gameId){
    var out = {};
    data.teams.forEach(function(t){
      out[t.id] = round2(data.games[gameId].counters.reduce(function(sum, c){ return sum + (c[t.id] || 0); }, 0));
    });
    return out;
  }

  // Teams from best to worst total. Equal totals keep the order of the
  // teams list, and the host can swap them before the transfer.
  function rankingFor(data, gameId){
    var tot = totals(data, gameId);
    return data.teams.map(function(t){ return t.id; }).sort(function(a, b){ return tot[b] - tot[a]; });
  }

  function hasTies(data, gameId){
    var tot = totals(data, gameId), r = rankingFor(data, gameId);
    return r.some(function(id, i){ return i && tot[id] === tot[r[i - 1]]; });
  }

  // ---------- Transfer to the overall ranking ----------
  // Points go to the waiting points, so "Envoyer à l'écran" still decides when
  // the room sees them. A game can only be transferred once.
  function transfer(data, gameId, order){
    var g = game(gameId), st = data.games[gameId];
    if(!g || !g.points) return 'Ce jeu ne se transfère pas.';
    if(st.done) return 'Les points de ' + g.title + ' sont déjà dans le classement général.';
    if(!Array.isArray(order) || order.length !== g.points.length || new Set(order).size !== order.length
       || !order.every(function(id){ return findTeam(data, id); })) return 'Classe les ' + g.points.length + ' équipes.';
    if(g.kind === 'counters'){
      var tot = totals(data, gameId);
      if(!order.every(function(id, i){ return !i || tot[order[i - 1]] >= tot[id]; })) return 'Le classement ne respecte pas les totaux.';
    }
    var deltas = {};
    order.forEach(function(id, i){
      if(!g.points[i]) return;
      findTeam(data, id).pending += g.points[i];
      deltas[id] = g.points[i];
    });
    st.order = order.slice();
    st.done = true;
    data.pendingFrom[gameId] = deltas;
  }

  // Possible while the points have not been sent to the screen.
  function cancelTransfer(data, gameId){
    var deltas = data.pendingFrom[gameId];
    if(!deltas) return data.games[gameId].done
      ? 'Ces points sont déjà à l\'écran. Utilise « Annuler le dernier envoi ».' : 'Rien à annuler.';
    Object.keys(deltas).forEach(function(id){
      var t = findTeam(data, id);
      if(t) t.pending = round2(t.pending - deltas[id]);
    });
    delete data.pendingFrom[gameId];
    data.games[gameId].done = false;
  }

  // ---------- The projected ranking ----------
  function addPending(data, teamId, delta){
    var t = findTeam(data, teamId);
    if(!t) return 'Équipe introuvable.';
    t.pending = round2(t.pending + delta);
  }

  // Clears a team's waiting points, including those from a game transfer, so
  // that cancelling that transfer later does not take them off twice.
  function clearPending(data, teamId){
    var t = findTeam(data, teamId);
    if(!t) return 'Équipe introuvable.';
    t.pending = 0;
    Object.keys(data.pendingFrom).forEach(function(g){ delete data.pendingFrom[g][teamId]; });
  }

  function send(data){
    var deltas = {};
    data.teams.forEach(function(t){
      if(t.pending){ deltas[t.id] = t.pending; t.score = round2(t.score + t.pending); t.pending = 0; }
    });
    if(!Object.keys(deltas).length) return 'Aucun point en attente.';
    data.history.push({ deltas: deltas, games: Object.keys(data.pendingFrom), at: Date.now() });
    data.history = data.history.slice(-100);
    data.pendingFrom = {};
  }

  // Takes the last send off the screen. Games in it can be transferred again.
  function undo(data){
    var last = data.history.pop();
    if(!last) return 'Rien à annuler.';
    var deltas = last.deltas || {};
    if(last.id) deltas[last.id] = last.delta;
    Object.keys(deltas).forEach(function(id){
      var t = findTeam(data, id);
      if(t) t.score = round2(t.score - deltas[id]);
    });
    (last.games || []).concat(last.bingo ? ['bingo'] : []).forEach(function(g){
      if(data.games[g]) data.games[g].done = false;
    });
  }

  function reset(data){
    data.teams.forEach(function(t){ t.score = 0; t.pending = 0; t.allIn = false; });
    data.history = [];
    data.pendingFrom = {};
    data.hidden = false;
    data.display = null;
    GAMES.forEach(function(g){ data.games[g.id] = { counters: (g.rounds || []).map(function(){ return {}; }), order: [], done: false }; });
  }

  // A frozen copy of a game's counters, shown on the screen on request.
  function showGame(data, gameId){
    var g = game(gameId);
    if(!g || !g.rounds) return 'Pas de scores intermédiaires pour ce jeu.';
    var tot = totals(data, gameId);
    data.display = {
      game: gameId, title: g.title, rounds: g.rounds.map(function(r){ return r.name; }),
      rows: rankingFor(data, gameId).map(function(id){
        return { id: id, name: findTeam(data, id).name, values: data.games[gameId].counters.map(function(c){ return c[id] || 0; }), total: tot[id] };
      })
    };
  }

  function formatPoints(n){ return String(round2(n)).replace('.', ','); }

  var api = {
    GAMES: GAMES, game: game, normalize: normalize, tap: tap, setCounter: setCounter,
    clearGame: clearGame, totals: totals, rankingFor: rankingFor, hasTies: hasTies, transfer: transfer,
    cancelTransfer: cancelTransfer, addPending: addPending, clearPending: clearPending, send: send, undo: undo, reset: reset,
    showGame: showGame, formatPoints: formatPoints
  };
  if(typeof module !== 'undefined' && module.exports) module.exports = api; else root.GameShow = api;
})(this);
