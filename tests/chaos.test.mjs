import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, makeSegment, MISS } from '../web/engine.js';
import { CARDS, drawDeck } from '../web/games/chaos.js';
import { hit, play, turn, MISS_EV, UNDO } from './helpers.mjs';

/** @param {string[]} players @param {number} seed */
const newGame = (players, seed = 11) => createGame({ game: 'chaos', players, options: { seed } });
const cardById = (/** @type {string} */ id) => /** @type {any} */ (CARDS.find((c) => c.id === id));

test('pool has at least 12 cards with unique ids', () => {
  assert.ok(CARDS.length >= 12);
  assert.equal(new Set(CARDS.map((c) => c.id)).size, CARDS.length);
});

test('deck: no repeats, seeded, golden card is rare', () => {
  let golden = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const deck = drawDeck(seed, 6);
    assert.equal(deck.length, 6);
    assert.equal(new Set(deck).size, 6);
    if (deck.includes('golden')) golden++;
  }
  assert.deepEqual(drawDeck(9, 6), drawDeck(9, 6));
  assert.ok(golden > 0 && golden < 120, `golden appeared ${golden} times`);
});

test('every card is a pure function of the dart', () => {
  const T20 = makeSegment(20, 'triple');
  const D5 = makeSegment(5, 'double');
  const S3 = makeSegment(3);
  const BULL = makeSegment(25);
  const miss = { ...MISS };
  /** @type {[string, import('../web/engine/types.js').Segment, number, number][]} */
  const cases = [
    ['doubles', T20, 0, 0], ['doubles', D5, 0, 10],
    ['singles', D5, 0, 0], ['singles', S3, 0, 3],
    ['bull-zero', BULL, 0, 0],
    ['reverse', S3, 0, 18], ['reverse', T20, 0, 3], ['reverse', BULL, 0, 25],
    ['triple-minus', T20, 0, -60],
    ['double-all', S3, 0, 6],
    ['even-odd', T20, 0, 120], ['even-odd', S3, 0, 1], ['even-odd', BULL, 0, 12],
    ['miss-penalty', miss, 0, -20],
    ['big-ban', T20, 0, 0], ['big-ban', S3, 0, 3],
    ['bull-x3', BULL, 0, 75],
    ['small-x2', D5, 0, 20],
    ['last-x2', S3, 2, 6], ['last-x2', S3, 1, 3],
    ['golden', S3, 0, 9],
  ];
  for (const [id, seg, k, expected] of cases) assert.equal(cardById(id).score(seg, k, 7), expected, id);
  assert.equal(cardById('lucky').score(makeSegment(7), 0, 7), 57);
});

test('the round card applies to every dart that round, then the next card takes over', () => {
  let s = newGame(['A', 'B']);
  const [c1, c2] = s.g.deck;
  const d = makeSegment(20, 'triple');
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV]));
  const expectA = cardById(c1).score(d, 0, s.g.lucky) + 2 * cardById(c1).score({ ...MISS }, 1, s.g.lucky);
  assert.equal(s.players[0].score, expectA);
  s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  assert.equal(s.round, 2);
  assert.equal(s.g.deck[s.round - 1], c2);
});

test('undo and 6-round finish', () => {
  let s = newGame(['A', 'B']);
  s = play(s, [hit(20), UNDO]);
  assert.equal(s.players[0].score, 0);
  for (let r = 0; r < 6; r++) s = play(s, [...turn([MISS_EV, MISS_EV, MISS_EV]), ...turn([MISS_EV, MISS_EV, MISS_EV])]);
  assert.equal(s.phase, 'gameEnd');
});
