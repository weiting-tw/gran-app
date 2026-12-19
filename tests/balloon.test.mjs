import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, replay, ranking } from '../web/engine.js';
import { hit, play, turn, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

/** @param {string[]} players @param {Record<string, any>} [options] */
const newGame = (players, options = {}) => createGame({ game: 'balloon', players, options: { seed: 42, ...options } });

test('balloons start at 10; fill number is seeded and stable on replay', () => {
  const s = newGame(['A', 'B']);
  assert.deepEqual(s.players.map((p) => p.score), [10, 10]);
  assert.ok(s.g.fill >= 1 && s.g.fill <= 20);
  assert.equal(newGame(['A', 'B']).g.fill, s.g.fill);
  assert.equal(replay(s.config, []).g.fill, s.g.fill);
});

test('fill number: single/double/triple add 10/20/30, other numbers add their last digit', () => {
  let s = newGame(['A', 'B']);
  const f = s.g.fill;
  const other = f === 17 ? 16 : 17;
  s = play(s, [hit(f), hit(f, 'double'), hit(other)]);
  assert.equal(s.players[0].score, 10 + 10 + 20 + (other % 10));
});

test('three darts on the fill number give the big-fill bonus', () => {
  let s = newGame(['A', 'B']);
  const f = s.g.fill;
  s = play(s, [hit(f), hit(f), hit(f)]);
  assert.equal(s.players[0].score, 10 + 30 + 10);
  assert.equal(s.phase, 'turnEnd');
});

test('reaching 100 wins immediately', () => {
  let s = newGame(['A', 'B']);
  const f = s.g.fill;
  s = play(s, [hit(f, 'triple'), hit(f, 'triple'), hit(f, 'triple')]); // 10+90 = 100
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(s.decidedBy, 'filled');
});

test('bull with one opponent hits them directly; popping the last opponent wins', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(25)]); // B: 10 - 25 -> popped
  assert.equal(s.players[1].eliminated, true);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(s.decidedBy, 'lastStanding');
});

test('bull with several opponents asks for a target', () => {
  let s = newGame(['A', 'B', 'C']);
  s = play(s, [hit(25, 'double')]);
  assert.equal(s.phase, 'selectTarget');
  assert.equal(applyEvent(s, { kind: 'selectTarget', playerId: 'p1' }).state.phase, 'selectTarget'); // can't pick yourself
  s = play(s, [{ kind: 'selectTarget', playerId: 'p3' }]);
  assert.equal(s.phase, 'aiming');
  assert.equal(s.players[2].score, 0);
  assert.equal(s.players[2].eliminated, true);
  // C is skipped from now on
  s = play(s, [MISS_EV, MISS_EV, CHANGE]); // A done
  s = play(s, turn([MISS_EV, MISS_EV, MISS_EV])); // B
  assert.equal(s.current, 0);
  assert.equal(s.round, 2);
});

test('undo restores a popped balloon', () => {
  let s = newGame(['A', 'B', 'C']);
  s = play(s, [hit(25, 'double'), { kind: 'selectTarget', playerId: 'p2' }, UNDO]);
  assert.equal(s.phase, 'selectTarget');
  assert.equal(s.players[1].eliminated, false);
  assert.equal(s.players[1].score, 10);
});

test('fill number changes each round and never repeats back to back', () => {
  let s = newGame(['A', 'B'], { maxRounds: 30 });
  let prev = s.g.fill;
  for (let r = 1; r < 25; r++) {
    s = play(s, [...turn([MISS_EV, MISS_EV, MISS_EV]), ...turn([MISS_EV, MISS_EV, MISS_EV])]);
    assert.notEqual(s.g.fill, prev);
    prev = s.g.fill;
  }
});

test('round limit: biggest balloon wins', () => {
  let s = newGame(['A', 'B'], { maxRounds: 1 });
  const other = s.g.fill === 9 ? 8 : 9;
  s = play(s, [...turn([hit(other), MISS_EV, MISS_EV]), ...turn([MISS_EV, MISS_EV, MISS_EV])]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(ranking(s)[0].id, 'p1');
});
