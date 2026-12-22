import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, makeSegment } from '../web/engine.js';
import { play, turn, MISS_EV, UNDO } from './helpers.mjs';

/** @param {string[]} players @param {Record<string, any>} [options] */
const newGame = (players, options = {}) => createGame({ game: 'targetrush', players, options: { seed: 3, ...options } });

/** Event that hits a target exactly (single for plain number targets). */
const onTarget = (/** @type {{kind: string, n: number}} */ t) => ({
  kind: /** @type {const} */ ('hit'),
  segment: makeSegment(t.n, t.kind === 'double' ? 'double' : t.kind === 'triple' ? 'triple' : 'single'),
});
/** A hit that is never on target: number next to it, no doubles. */
const offTarget = (/** @type {{kind: string, n: number}} */ t) => ({
  kind: /** @type {const} */ ('hit'),
  segment: makeSegment(t.kind === 'bull' ? 7 : (t.n % 20) + 1),
});

test('advanced: three targets per turn, harder kinds appear in later rounds', () => {
  let s = newGame(['A'], { rounds: 40, advanced: true });
  const kinds = { early: new Set(), late: new Set() };
  for (let r = 1; r <= 40; r++) {
    for (const t of s.g.targets) (r <= 2 ? kinds.early : kinds.late).add(t.kind);
    s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  }
  assert.ok(kinds.late.has('double') && kinds.late.has('bull'));
});

test('on-target scores by multiplier, combo bonus is streak x 5 (GDD), perfect turn +30', () => {
  let s = newGame(['A'], { rounds: 9, advanced: true });
  const plain = (/** @type {any} */ t) => t.kind === 'number' ? 10 : t.kind === 'bull' ? 25 : t.kind === 'double' ? 20 : 30;
  const [a, b, c] = s.g.targets;
  s = play(s, turn([onTarget(a), onTarget(b), onTarget(c)]));
  assert.equal(s.players[0].score, plain(a) + 5 + plain(b) + 10 + plain(c) + 15 + 30);
  assert.equal(s.players[0].combo, 3);
});

test('a miss or an off-target hit breaks the combo; off-target gives the last digit', () => {
  let s = newGame(['A']);
  const [a, b] = s.g.targets;
  s = play(s, [onTarget(a), offTarget(b)]);
  assert.equal(s.players[0].combo, 0);
  assert.equal(s.g.results.join(','), 'hit,miss');
  const off = offTarget(b).segment.section % 10;
  assert.equal(s.players[0].score, (a.kind === 'bull' ? 25 : a.kind === 'number' ? 10 : a.kind === 'double' ? 20 : 30) + 5 + off);
});

test('combo carries over to the next turn', () => {
  let s = newGame(['A'], { rounds: 9 });
  const t1 = s.g.targets;
  s = play(s, turn([MISS_EV, MISS_EV, onTarget(t1[2])]));
  assert.equal(s.players[0].combo, 1);
  s = play(s, [onTarget(s.g.targets[0])]);
  assert.equal(s.players[0].combo, 2);
});

test('undo restores combo and targets', () => {
  let s = newGame(['A']);
  const t = s.g.targets;
  s = play(s, [onTarget(t[0]), onTarget(t[1]), UNDO]);
  assert.equal(s.players[0].combo, 1);
  assert.deepEqual(s.g.targets, t);
});

test('ends after 4 rounds by default', () => {
  let s = newGame(['A']);
  for (let r = 0; r < 4; r++) s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
});
