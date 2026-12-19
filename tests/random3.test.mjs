import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, neighbours, replay } from '../web/engine.js';
import { hit, play, turn, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

/** @param {string[]} players @param {Record<string, any>} [options] */
const newGame = (players, options = {}) => createGame({ game: 'random3', players, options: { seed: 7, ...options } });

test('three distinct targets per turn, drawn from the seed', () => {
  for (let seed = 1; seed < 200; seed++) {
    const s = newGame(['A'], { seed });
    assert.equal(new Set(s.g.targets).size, 3);
    for (const t of s.g.targets) assert.ok((t >= 1 && t <= 20) || t === 25);
  }
  const s = newGame(['A', 'B']);
  assert.deepEqual(replay(s.config, []).g.targets, s.g.targets);
});

test('scoring: in-order hit 10/20/30, other target 5, neighbour 3', () => {
  let s = newGame(['A']);
  const [t1, t2, t3] = s.g.targets;
  const near = neighbours(t3 === 25 ? 20 : t3).find((n) => !s.g.targets.includes(n)) ?? 0;
  s = play(s, [hit(t1 === 25 ? 25 : t1, t1 === 25 ? 'double' : 'triple')]);
  assert.equal(s.players[0].score, t1 === 25 ? 20 : 30);
  s = play(s, [hit(t3 === 25 ? 25 : t3)]); // t3 thrown at slot 2: wrong order
  assert.equal(s.g.results[1], t2 === t3 ? 'hit' : 'near');
  if (t3 !== 25 && near) {
    s = play(s, [hit(near)]);
    assert.equal(s.g.results[2], 'near');
  }
});

test('all three in order: +30, and +20 more when the previous turn was perfect too', () => {
  let s = newGame(['A'], { rounds: 9 });
  const perfect = () => s.g.targets.map((/** @type {number} */ t) => hit(t));
  const before1 = s.players[0].score;
  s = play(s, turn(perfect()));
  assert.equal(s.players[0].score - before1, 30 + 30);
  const before2 = s.players[0].score;
  s = play(s, turn(perfect()));
  assert.equal(s.players[0].score - before2, 30 + 30 + 20);
  s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  assert.equal(s.players[0].lastAllThree, false);
});

test('targets change every turn and undo restores the turn', () => {
  let s = newGame(['A', 'B']);
  const first = s.g.targets;
  s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  assert.notDeepEqual(s.g.targets, first); // B's own draw
  s = play(s, [UNDO]);
  assert.deepEqual(s.g.targets, first);
});

test('game ends after the configured rounds with the top score winning', () => {
  let s = newGame(['A', 'B'], { rounds: 1 });
  s = play(s, turn([hit(s.g.targets[0]), MISS_EV, MISS_EV]));
  s = play(s, [MISS_EV, MISS_EV, MISS_EV, CHANGE]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});
