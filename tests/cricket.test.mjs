import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, getGame } from '../web/engine.js';
import { hit, play, turn, MISS_EV, UNDO, CHANGE } from './helpers.mjs';

/** @param {string[]} players @param {Record<string, any>} [options] */
const newGame = (players, options = {}) => createGame({ game: 'cricket', players, options });
const pass = turn([MISS_EV, MISS_EV, MISS_EV]);

test('marks: single 1, double 2, triple 3; non-targets do nothing', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(20), hit(19, 'double'), hit(14, 'triple')]);
  assert.equal(s.players[0].marks[20], 1);
  assert.equal(s.players[0].marks[19], 2);
  assert.equal(s.players[0].score, 0);
});

test('triple opens in one dart; overflow marks score face value', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(20, 'double'), hit(20, 'triple')]); // 2 + 3: opens with 1, 2 extra = 40
  assert.equal(s.players[0].marks[20], 3);
  assert.equal(s.players[0].score, 40);
});

test('bull: 25 is one mark, 50 is two; scores 25 per extra mark', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(25, 'double'), hit(25, 'double')]); // 2 + 2 -> open + 1 extra
  assert.equal(s.players[0].marks[25], 3);
  assert.equal(s.players[0].score, 25);
});

test('a number every player opened is closed: no more scoring there', () => {
  let s = newGame(['A', 'B']);
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV])); // B opens 20 too -> closed
  s = play(s, [hit(20, 'triple')]);
  assert.equal(s.players[0].score, 0);
  const row = getGame('cricket').view.table?.(s).rows.find((r) => r.label === '20');
  assert.equal(row?.closed, true);
});

test('all seven open while not behind wins immediately', () => {
  let s = newGame(['A', 'B']);
  const openAll = [20, 19, 18, 17, 16, 15];
  for (let i = 0; i < 6; i += 3) {
    s = play(s, turn(openAll.slice(i, i + 3).map((n) => hit(n, 'triple'))));
    s = play(s, pass);
  }
  assert.equal(s.phase, 'aiming');
  s = play(s, [hit(25, 'double'), hit(25)]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});

test('all open but behind on points: keep playing until ahead', () => {
  let s = newGame(['A', 'B']);
  s = play(s, pass);
  s = play(s, turn([hit(20, 'triple'), hit(20, 'triple'), MISS_EV])); // B 60
  for (const group of [[20, 19, 18], [17, 16, 15]]) {
    s = play(s, turn(group.map((n) => hit(n, 'triple'))));
    s = play(s, pass);
  }
  s = play(s, [hit(25, 'double'), hit(25)]); // A all open, 0 vs 60
  assert.equal(s.phase, 'aiming');
  s = play(s, [hit(19, 'triple'), CHANGE]); // 19 not closed (B hasn't opened): +57, still behind
  assert.equal(s.players[0].score, 57);
  s = play(s, pass); // B
  s = play(s, [hit(18)]); // A: +18 -> 75 > 60
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});

test('undo restores marks and score', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(20, 'triple'), hit(20, 'triple'), UNDO]);
  assert.equal(s.players[0].score, 0);
  assert.equal(s.players[0].marks[20], 3);
});

test('round limit: most numbers opened, then score', () => {
  let s = newGame(['A', 'B'], { maxRounds: 1 });
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(19, 'triple'), hit(19), MISS_EV])); // B: 1 open + 19 pts
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p2']);
});
