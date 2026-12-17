// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const G = require('../game-show.js');
const B = require('../bingo-engine.js');

const IDS = ['lutins', 'rennes', 'bonhommes', 'epices', 'casse'];
const fresh = () => G.normalize({ teams: B.quizTeams() });
const pending = d => d.teams.map(t => t.pending);
const scores = d => d.teams.map(t => t.score);

test('The Missing Piece gives 50, 40, 30, 20 and 0 by place', () => {
  const d = fresh();
  assert.equal(G.transfer(d, 'missing', ['casse', 'epices', 'bonhommes', 'rennes', 'lutins']), undefined);
  assert.deepEqual(pending(d), [0, 20, 30, 40, 50]);
  assert.match(G.transfer(d, 'missing', IDS), /déjà/);
  assert.match(G.transfer(fresh(), 'missing', IDS.slice(0, 4)), /Classe/);
});

test('Qui suis-je adds its three rounds before ranking the teams', () => {
  const d = fresh();
  G.tap(d, 'qui', 0, 'rennes', 40); G.tap(d, 'qui', 1, 'rennes', -10); G.tap(d, 'qui', 2, 'lutins', 20);
  G.tap(d, 'qui', 2, 'epices', 10);
  assert.deepEqual(G.totals(d, 'qui'), { lutins: 20, rennes: 30, bonhommes: 0, epices: 10, casse: 0 });
  assert.deepEqual(G.rankingFor(d, 'qui').slice(0, 3), ['rennes', 'lutins', 'epices']);
  assert.ok(G.hasTies(d, 'qui'));
  assert.match(G.transfer(d, 'qui', ['lutins', 'rennes', 'epices', 'bonhommes', 'casse']), /totaux/);
  assert.equal(G.transfer(d, 'qui', ['rennes', 'lutins', 'epices', 'casse', 'bonhommes']), undefined);
  assert.deepEqual(pending(d), [40, 50, 0, 30, 20]);
  assert.match(G.tap(d, 'qui', 0, 'rennes', 10), /transférés/);
});

test('Memory Faster counts half points and can be corrected by hand', () => {
  const d = fresh();
  G.tap(d, 'memory', 0, 'casse', 2); G.tap(d, 'memory', 0, 'casse', -0.5);
  G.tap(d, 'memory', 1, 'casse', -1); G.tap(d, 'memory', 2, 'casse', 4);
  assert.equal(G.totals(d, 'memory').casse, 4.5);
  G.setCounter(d, 'memory', 2, 'casse', 8);
  assert.equal(G.totals(d, 'memory').casse, 8.5);
  assert.equal(G.formatPoints(8.5), '8,5');
  assert.ok(G.setCounter(d, 'memory', 2, 'casse', NaN));
});

test('transfers wait for the screen and can be cancelled until then', () => {
  const d = fresh();
  G.transfer(d, 'missing', IDS);
  G.cancelTransfer(d, 'missing');
  assert.deepEqual(pending(d), [0, 0, 0, 0, 0]);
  assert.equal(d.games.missing.done, false);
  G.transfer(d, 'missing', IDS);
  G.send(d);
  assert.deepEqual(scores(d), [50, 40, 30, 20, 0]);
  assert.match(G.cancelTransfer(d, 'missing'), /déjà à l'écran/);
  assert.deepEqual(d.history.at(-1).games, ['missing']);
  G.undo(d);
  assert.deepEqual(scores(d), [0, 0, 0, 0, 0]);
  assert.equal(d.games.missing.done, false, 'undoing the send frees the game again');
});

test('clearing waiting points by hand keeps a later cancel right', () => {
  const d = fresh();
  G.transfer(d, 'missing', IDS); G.addPending(d, 'rennes', 10);
  G.clearPending(d, 'lutins');
  G.cancelTransfer(d, 'missing');
  assert.deepEqual(pending(d), [0, 10, 0, 0, 0]);
});

test('The Million Points writes straight to the ranking and may go negative', () => {
  const d = fresh();
  G.addPending(d, 'lutins', -50); G.addPending(d, 'lutins', 10);
  G.send(d);
  assert.equal(d.teams[0].score, -40);
  assert.equal(G.send(d), 'Aucun point en attente.');
});

test('game data survives a save and a reload', () => {
  const d = fresh();
  G.tap(d, 'qui', 1, 'epices', 30); G.transfer(d, 'missing', IDS); d.hidden = true;
  const back = G.normalize(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(back, d);
});

test('the old bingo marker still counts as sent', () => {
  assert.equal(G.normalize({ teams: [], history: [{ deltas: {}, bingo: true }] }).games.bingo.done, true);
});

test('intermediate scores are a frozen copy, the ranking does not move', () => {
  const d = fresh();
  G.tap(d, 'qui', 0, 'casse', 40);
  G.showGame(d, 'qui');
  G.tap(d, 'qui', 0, 'casse', 40);
  assert.equal(d.display.rows[0].total, 40);
  assert.deepEqual(scores(d), [0, 0, 0, 0, 0]);
  assert.ok(G.showGame(d, 'missing'));
});

test('a reset clears every game', () => {
  const d = fresh();
  G.tap(d, 'qui', 0, 'casse', 40); G.transfer(d, 'missing', IDS); G.send(d); d.teams[0].allIn = true;
  G.reset(d);
  assert.deepEqual(G.normalize(d), G.normalize({ teams: B.quizTeams() }));
});
