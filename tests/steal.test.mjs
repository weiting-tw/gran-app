import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../web/engine.js';
import { hit, play, turn, MISS_EV, UNDO, CHANGE } from './helpers.mjs';

/** @param {string[]} players @param {Record<string, any>} [options] */
const newGame = (players, options = {}) => createGame({ game: 'steal', players, options });
const scores = (/** @type {any} */ s) => s.players.map((/** @type {any} */ p) => p.score);
const pass = turn([MISS_EV, MISS_EV, MISS_EV]);

test('everyone starts at 200; singles only add', () => {
  let s = newGame(['A', 'B']);
  assert.deepEqual(scores(s), [200, 200]);
  s = play(s, [hit(20), hit(25)]);
  assert.deepEqual(scores(s), [245, 200]);
});

test('double / triple steal the same amount from the richest opponent', () => {
  let s = newGame(['A', 'B', 'C']);
  s = play(s, pass);
  s = play(s, turn([hit(10), MISS_EV, MISS_EV])); // B 210 is now richest
  s = play(s, pass);
  s = play(s, [hit(20, 'triple')]); // A +60 and steals 60 from B
  assert.deepEqual(scores(s), [320, 150, 200]);
  assert.equal(s.players[0].stolen, 60);
});

test('tie for richest: the next player in turn order is robbed', () => {
  let s = newGame(['A', 'B', 'C']);
  s = play(s, [hit(5, 'double')]); // B and C tied at 200: B is next after A
  assert.deepEqual(scores(s), [220, 190, 200]);
});

test('if the thrower is the richest they still rob the richest opponent', () => {
  let s = newGame(['A', 'B', 'C']);
  s = play(s, [hit(20), hit(20)]); // A 240
  s = play(s, [hit(1, 'double')]);
  assert.deepEqual(scores(s), [244, 198, 200]);
});

test('DBULL: +50 and 10 from every opponent; scores can go negative', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(25, 'double')]);
  assert.deepEqual(scores(s), [260, 190]);
  s = play(s, [hit(20, 'triple'), hit(20, 'triple'), CHANGE]); // 3rd dart of A's turn: B 190 - 120 = 70, A 500
  s = play(s, pass);
  s = play(s, [hit(20, 'triple'), hit(20, 'triple')]); // B 70 - 120 = -50
  assert.equal(s.players[1].score, -50);
  assert.equal(s.players[0].score, 260 + 4 * 120); // each T20: +60 own, +60 stolen
});

test('undo returns stolen points', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(20, 'triple'), UNDO]);
  assert.deepEqual(scores(s), [200, 200]);
  assert.equal(s.players[0].stolen, 0);
});

test('6 rounds; a tie plays one extra round then shares the win', () => {
  let s = newGame(['A', 'B'], { rounds: 1 });
  s = play(s, [...pass, ...pass]);
  assert.equal(s.phase, 'aiming');
  assert.equal(s.g.tiebreak, true);
  s = play(s, [...pass, ...pass]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1', 'p2']);
  assert.equal(s.decidedBy, 'joint');
});

test('tiebreak: only the tied players throw, and the player sitting out is not robbed', () => {
  let s = newGame(['A', 'B', 'C'], { rounds: 1 });
  s = play(s, [...turn([hit(1), MISS_EV, MISS_EV]), ...turn([hit(1), MISS_EV, MISS_EV]), ...pass]);
  assert.deepEqual(scores(s), [201, 201, 200]);
  assert.equal(s.g.tiebreak, true);
  assert.equal(s.players[2].benched, true);
  s = play(s, [hit(25, 'double')]); // DBULL taxes opponents still in play only
  assert.deepEqual(scores(s), [261, 191, 200]);
  s = play(s, [MISS_EV, MISS_EV, CHANGE]);
  assert.equal(s.players[s.current].name, 'B');
  s = play(s, pass);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});
