const test = require('node:test');
const assert = require('node:assert');
const Chrono = require('../chrono.js');

test('durations are read in seconds or minutes', () => {
  assert.strictEqual(Chrono.parse('45'), 45);
  assert.strictEqual(Chrono.parse('20 s'), 20);
  assert.strictEqual(Chrono.parse('1:30'), 90);
  assert.strictEqual(Chrono.parse('2m'), 120);
  assert.strictEqual(Chrono.parse('1,5 min'), 90);
  for (const bad of ['', 'abc', '0', '-5', '1:75', '61:00']) assert.strictEqual(Chrono.parse(bad), 0, bad);
});

test('time is shown rounded up, so 0:00 only appears at the end', () => {
  assert.strictEqual(Chrono.format(90000), '1:30');
  assert.strictEqual(Chrono.format(4001), '0:05');
  assert.strictEqual(Chrono.format(1), '0:01');
  assert.strictEqual(Chrono.format(0), '0:00');
  assert.strictEqual(Chrono.format(-50), '0:00');
});

test('start, pause, resume and reset', () => {
  let s = Chrono.setDuration(Chrono.normalize({}), 45);
  assert.deepStrictEqual([s.duration, s.left, s.running, s.visible], [45, 45000, false, false]);
  s = Chrono.start(s);
  assert.ok(s.running && s.visible, 'starting shows the chrono');
  assert.strictEqual(Chrono.leftAt(s, 1000, 11000), 35000);
  s = Chrono.pause(s, 35000);
  assert.strictEqual(Chrono.leftAt(s, 0, 999999), 35000, 'paused time does not move');
  s = Chrono.start(s);
  assert.strictEqual(s.left, 35000, 'resume keeps the time left');
  assert.strictEqual(Chrono.leftAt(s, 0, 60000), 0, 'never below zero');
  s = Chrono.reset(s);
  assert.deepStrictEqual([s.left, s.running, s.visible], [45000, false, true]);
  assert.ok(s.rev > 4, 'every change gets a new number');
});

test('a finished chrono starts again from its full duration', () => {
  const s = Chrono.start(Object.assign(Chrono.setDuration(Chrono.normalize({}), 10), { left: 0 }));
  assert.strictEqual(s.left, 10000);
});

test('red only in the last five seconds of a started countdown', () => {
  const s = Chrono.start(Chrono.setDuration(Chrono.normalize({}), 5));
  assert.strictEqual(Chrono.view(s, 5000).low, false, 'a 5 s chrono is not red before it starts');
  assert.strictEqual(Chrono.view(s, 4900).low, true);
  const long = Chrono.start(Chrono.setDuration(Chrono.normalize({}), 30));
  assert.strictEqual(Chrono.view(long, 5200).low, false);
  assert.strictEqual(Chrono.view(long, 5000).low, true);
  const end = Chrono.view(long, 0);
  assert.ok(end.done && end.low && !end.running);
});

test('hide and show at any time without stopping it', () => {
  let s = Chrono.start(Chrono.normalize({ duration: 60 }));
  s = Chrono.setVisible(s, false);
  assert.deepStrictEqual([s.running, s.visible], [true, false]);
  s = Chrono.setVisible(s, true);
  assert.strictEqual(s.visible, true);
});

test('broken saved data falls back to safe values', () => {
  const s = Chrono.normalize({ duration: 'x', left: -3, running: 'yes', visible: 1 });
  assert.deepStrictEqual([s.duration, s.left, s.running, s.visible], [30, 30000, false, false]);
  assert.strictEqual(Chrono.normalize({ duration: 10, left: 99999 }).left, 10000);
});

test('only a start opens a new run, so hiding never restarts the countdown', () => {
  let s = Chrono.start(Chrono.normalize({ duration: 30 }));
  assert.deepStrictEqual([s.run, s.startedAt], [1, 'now']);
  const hidden = Chrono.setVisible(s, false);
  assert.strictEqual(hidden.run, 1);
  s = Chrono.start(Chrono.pause(hidden, 12000));
  assert.deepStrictEqual([s.run, s.left], [2, 12000]);
});
