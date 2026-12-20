import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, makeSegment, MISS, getGame } from '../web/engine.js';
import { CARDS, drawDeck, hintsFor } from '../web/games/chaos.js';
import { hit, play, turn, MISS_EV, UNDO, CHANGE } from './helpers.mjs';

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

test('every card has three hints, vague to clear; the lucky card names its number last', () => {
  for (const c of CARDS) {
    assert.equal(c.hints.length, 3, c.id);
    assert.equal(hintsFor(c, 7, 0).length, 0);
    assert.equal(hintsFor(c, 7, 2).length, 2);
    assert.equal(hintsFor(c, 7, 9).length, 3);
  }
  assert.equal(hintsFor(cardById('lucky'), 13, 3)[2], '幸運數字是 13');
});

test('the card stays face down: hints unlock dart by dart, scores of the round stay hidden until everyone threw', () => {
  const view = getGame('chaos').view;
  let s = newGame(['A', 'B']);
  assert.match(view.banner?.(s) ?? '', /本回合規則：？/);
  s = play(s, [hit(20, 'triple')]);
  assert.match(view.banner?.(s) ?? '', /提示：/);
  assert.doesNotMatch(view.banner?.(s) ?? '', new RegExp(cardById(s.g.deck[0]).name));
  assert.equal(view.score(s.players[0], s), 0, 'A sees 0 until the reveal');
  s = play(s, [MISS_EV, MISS_EV, CHANGE]);
  assert.equal(view.score(s.players[0], s), 0, 'still hidden while B throws');
  s = play(s, [hit(5), MISS_EV, MISS_EV]); // B's turn ends: everyone threw round 1
  assert.equal(s.g.revealedRound, 1);
  assert.match(view.banner?.(s) ?? '', new RegExp(cardById(s.g.deck[0]).name), 'card turned over');
  assert.equal(view.score(s.players[0], s), s.players[0].score);
  assert.equal(view.score(s.players[1], s), s.players[1].score);
});

test('who throws first rotates every round', () => {
  let s = newGame(['A', 'B', 'C']);
  const firsts = [];
  for (let r = 0; r < 4; r++) {
    firsts.push(s.players[s.current].name);
    for (let t = 0; t < 3; t++) s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  }
  assert.deepEqual(firsts, ['A', 'B', 'C', 'A']);
});
