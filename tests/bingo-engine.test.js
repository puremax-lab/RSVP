// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const B = require('../bingo-engine.js');

const ORDER = ['lutins', 'rennes', 'bonhommes', 'epices', 'casse'];
const random = n => Math.floor(Math.random() * n);
const run = (s, ...actions) => actions.reduce((st, a) => B.act(st, typeof a === 'string' ? { type: a } : a, random), s);
const started = (max = 24) => run(B.fresh(), { type: 'start', max });
const ranked = () => run(started(), 'challenge', { type: 'rank', order: ORDER, target: 'lutins' });

test('every symbol comes out exactly once', () => {
  let s = started();
  for(let i = 0; i < 24; i++) s = run(s, 'draw');
  assert.equal(new Set(s.drawn).size, 24);
  assert.throws(() => run(s, 'draw'));
});

test('the number of draws chosen before the game is a limit', () => {
  const s = run(started(2), 'draw', 'draw');
  assert.throws(() => run(s, 'draw'));
  assert.throws(() => run(B.fresh(), { type: 'start', max: 25 }));
  assert.throws(() => run(B.fresh(), 'draw'));
});

test('a cancelled draw goes back in the cage', () => {
  const s = run(started(), 'draw', 'draw', 'undoDraw');
  assert.equal(s.drawn.length, 1);
  assert.throws(() => run(started(), 'undoDraw'));
});

test('a bingo is worth 10 points and can be corrected, never below 0', () => {
  let s = run(started(), { type: 'score', team: 'rennes', delta: 1 });
  assert.equal(s.scores.rennes, 10);
  s = run(s, { type: 'score', team: 'rennes', delta: -1 });
  assert.equal(s.scores.rennes, 0);
  assert.throws(() => run(s, { type: 'score', team: 'rennes', delta: -1 }));
});

test('a locked team cannot call bingo during the next two draws', () => {
  let s = run(ranked(), { type: 'announce', card: '1-lock' });
  assert.ok(B.isLocked(s, 'lutins'));
  s = run(s, 'draw'); assert.ok(B.isLocked(s, 'lutins'));
  s = run(s, 'draw'); assert.ok(B.isLocked(s, 'lutins'));
  s = run(s, 'draw'); assert.ok(!B.isLocked(s, 'lutins'));
  s = run(s, 'undoDraw'); assert.ok(B.isLocked(s, 'lutins'), 'cancelling the draw gives the penalty back');
});

test('a locked team cannot score until the penalty ends or is lifted', () => {
  const s = run(ranked(), { type: 'announce', card: '1-lock' });
  const bingo = { type: 'score', team: 'lutins', delta: 1 };
  assert.throws(() => run(s, bingo), /interdit/);
  assert.equal(run(s, { type: 'lift', penalty: '1-lock' }, bingo).scores.lutins, 10);
  assert.equal(run(s, 'draw', 'draw', 'draw', bingo).scores.lutins, 10);
});

test('the final points join the overall ranking once', () => {
  const quiz = { teams: B.quizTeams().map(t => ({ ...t, id: 'x' + t.id, score: 50, pending: 5 })), history: [] };
  const after = B.addToEvening(quiz, ORDER);
  assert.deepEqual(after.teams.map(t => t.score), [90, 80, 70, 60, 50]);
  assert.ok(after.teams.every(t => t.pending === 5));
  assert.throws(() => B.addToEvening(after, ORDER), /déjà/);
  assert.throws(() => B.addToEvening({ teams: [{ id: 'a', name: 'Autre' }] }, ORDER), /introuvable/);
  assert.equal(B.addToEvening(null, ORDER).teams[0].score, 40);
});

test('the snow storm covers one draw only', () => {
  let s = run(ranked(), { type: 'announce', card: '1-snow' }, 'draw');
  assert.deepEqual(B.activePenalties(s).map(p => [p.kind, p.team]), [['snow', 'epices']]);
  s = run(s, 'draw');
  assert.equal(B.activePenalties(s).length, 0);
});

test('challenge places give the right prizes', () => {
  const c = Object.fromEntries(ranked().cards.map(x => [x.kind, [x.team, x.other]]));
  assert.deepEqual(c, {
    santa: ['lutins', ''], steal: ['rennes', 'casse'], lock: ['lutins', 'bonhommes'],
    snow: ['epices', ''], grinch: ['casse', 'rennes']
  });
  assert.throws(() => run(started(), 'challenge', { type: 'rank', order: ORDER, target: 'bonhommes' }));
});

test('prizes never change the scores, and paper moves wait for the host', () => {
  let s = run(ranked(), { type: 'score', team: 'casse', delta: 1 });
  const before = s.scores;
  for(const c of s.cards) s = run(s, { type: 'announce', card: c.id });
  assert.deepEqual(s.scores, before);
  assert.deepEqual(s.cards.filter(c => c.status === 'announced').map(c => c.kind), ['santa', 'steal']);
  s = run(s, { type: 'confirm', card: '1-santa' });
  assert.equal(s.cards.find(c => c.kind === 'santa').status, 'done');
});

test('a ranking can be corrected until a prize is announced', () => {
  assert.equal(run(ranked(), 'unrank').cards.length, 0);
  assert.throws(() => run(ranked(), { type: 'announce', card: '1-santa' }, 'unrank'));
});

test('a new rotation keeps scores, draws and penalties', () => {
  const a = run(ranked(), 'draw', { type: 'score', team: 'epices', delta: 1 }, { type: 'announce', card: '1-lock' });
  const b = run(a, 'nextRotation');
  assert.equal(b.rotation, 2);
  assert.deepEqual([b.scores, b.drawn, b.penalties], [a.scores, a.drawn, a.penalties]);
  let s = b;
  while(s.rotation < 8) s = run(s, 'nextRotation');
  assert.throws(() => run(s, 'nextRotation'));
});

test('drawing goes on during a challenge', () => {
  const s = run(started(), 'challenge', 'draw');
  assert.equal(s.screen, 'bingo');
  assert.equal(s.challenge, 'running');
});

test('the host settles ties but cannot contradict the scores', () => {
  const s = run(started(), { type: 'score', team: 'casse', delta: 1 });
  assert.ok(B.hasTies(s));
  assert.equal(B.ranking(s)[0], 'casse');
  assert.throws(() => run(s, { type: 'finish', order: ORDER }));
  const end = run(s, { type: 'finish', order: ['casse', 'epices', 'lutins', 'rennes', 'bonhommes'] });
  assert.equal(end.phase, 'final');
  assert.equal(run(end, 'resume').scores.casse, 10);
});

test('a reset clears the game but keeps counting revisions', () => {
  const a = run(started(), 'draw');
  const b = run(a, 'reset');
  assert.equal(b.phase, 'setup');
  assert.equal(b.drawn.length, 0);
  assert.ok(b.rev > a.rev && b.seq >= a.seq);
});
