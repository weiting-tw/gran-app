// Issue #31: options the GDD describes that the setup screen didn't offer, and small rule gaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, getGame, ranking, replay, neighbours } from '../web/engine.js';
import { matchRecord } from '../web/stats.js';
import { hit, play, turn, MISS_EV, UNDO, CHANGE } from './helpers.mjs';

/** @typedef {import('../web/engine/types.js').GameState} GameState */
/** @typedef {import('../web/engine/types.js').GameEvent} GameEvent */

const pass = turn([MISS_EV, MISS_EV, MISS_EV]);
/** texts announced by one event @param {GameState} s @param {GameEvent} ev */
const announced = (s, ev) => applyEvent(s, ev).effects.flatMap((fx) => (fx.kind === 'announce' ? [fx.text] : []));

// ---------- 01 over several legs
const legsGame = (/** @type {string[]} */ players, options = {}) =>
  createGame({ game: '501', players, options: { startScore: 40, legs: 2, ...options } });

test('01 first to 2: a checkout wins the leg, the next leg starts fresh with the other player first', () => {
  let s = legsGame(['A', 'B']);
  s = play(s, [hit(20, 'double')]); // A checks out
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.players[0].legs, 1);
  assert.match(getGame('501').view.turnEndText?.(s) ?? '', /A 拿下第 1 局/);
  s = play(s, [CHANGE]);
  assert.equal(s.phase, 'aiming');
  assert.equal(s.round, 1);
  assert.equal(s.g.leg, 2);
  assert.deepEqual(s.players.map((p) => p.remaining), [40, 40]);
  assert.equal(s.players[s.current].name, 'B', 'the first throw alternates');
  s = play(s, pass);
  s = play(s, [hit(20, 'double')]); // A again: 2 legs
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(ranking(s)[0].name, 'A');
});

test('01 legs: a round still takes everyone once when the second player starts', () => {
  let s = legsGame(['A', 'B', 'C']);
  s = play(s, [hit(20, 'double'), CHANGE]);
  const order = [];
  for (let i = 0; i < 4; i++) {
    order.push(`${s.players[s.current].name}${s.round}`);
    s = play(s, pass);
  }
  assert.deepEqual(order, ['B1', 'C1', 'A1', 'B2']);
});

test('01 legs: the round limit decides a leg too; a tie there gives both a leg and can share the game', () => {
  let s = legsGame(['A', 'B'], { maxRounds: 1 });
  s = play(s, [...turn([hit(1), MISS_EV, MISS_EV]), ...pass]); // A 39, B 40
  assert.equal(s.phase, 'aiming');
  assert.deepEqual(s.players.map((p) => p.legs), [1, 0]);
  assert.equal(s.g.leg, 2);
  s = play(s, [...turn([hit(1), MISS_EV, MISS_EV]), ...pass]); // B 39 (B starts leg 2), A 40
  assert.deepEqual(s.players.map((p) => p.legs), [1, 1]);
  s = play(s, [...pass, ...pass]); // level: a leg each
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1', 'p2']);
});

test('01 legs: undo goes back into the previous leg; replay gives the same game', () => {
  let s = legsGame(['A', 'B']);
  s = play(s, [hit(20, 'double'), CHANGE, hit(5)]);
  assert.deepEqual(replay(s.config, s.history), s);
  s = play(s, [UNDO, UNDO]); // the 5, then the change of player
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.g.leg, 1);
  s = play(s, [UNDO]); // the checkout
  assert.equal(s.players[0].remaining, 40);
  assert.equal(s.players[0].legs, 0);
});

test('01 single game is the default and works as before; bad leg counts are refused', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 40 } });
  s = play(s, [hit(20, 'double')]);
  assert.equal(s.phase, 'gameEnd');
  assert.throws(() => legsGame(['A'], { legs: 0 }), /局數/);
  assert.throws(() => legsGame(['A'], { legs: 1.5 }), /局數/);
});

// ---------- Cricket 2v2
const teamGame = (options = {}) => createGame({ game: 'cricket', players: ['A', 'B', 'C', 'D'], options: { teams: true, ...options } });

test('Cricket 2v2: teammates share marks and points; the table has a column per team', () => {
  let s = teamGame();
  s = play(s, turn([hit(20, 'double'), MISS_EV, MISS_EV])); // A: 2 marks
  s = play(s, pass);
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV])); // C: opens with 1, 2 over = 40
  assert.deepEqual(s.players.map((p) => p.marks[20]), [3, 0, 3, 0]);
  assert.deepEqual(s.players.map((p) => p.score), [40, 0, 40, 0]);
  const table = getGame('cricket').view.table?.(s);
  assert.deepEqual(table?.columns, ['', 'A＋C', 'B＋D']);
  assert.equal(table?.current, 1, "D's team");
  assert.deepEqual(table?.rows[0].cells, ['Ⓧ', '']);
});

test('Cricket 2v2: a number closes when both teams have it, and the winning team wins together', () => {
  let s = teamGame();
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(20), hit(19, 'triple'), hit(18, 'triple')])); // closed: no points for C
  assert.equal(s.players[2].score, 0);
  s = play(s, pass);
  s = play(s, turn([hit(17, 'triple'), hit(16, 'triple'), hit(15, 'triple')])); // A
  s = play(s, pass);
  s = play(s, [hit(25, 'double'), hit(25)]); // C finishes what A started
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1', 'p3']);
  const rec = matchRecord(s, 1);
  assert.deepEqual(rec.players.filter((p) => p.won).map((p) => p.name).sort(), ['A', 'C']);
});

test('Cricket 2v2 needs exactly 4 players; without it everyone plays alone', () => {
  assert.throws(() => createGame({ game: 'cricket', players: ['A', 'B', 'C'], options: { teams: true } }), /4 人/);
  let s = createGame({ game: 'cricket', players: ['A', 'B', 'C', 'D'] });
  s = play(s, [hit(20)]);
  assert.deepEqual(s.players.map((p) => p.marks[20]), [1, 0, 0, 0]);
});

// ---------- Random 3 lenient / strict
test('Random 3: neighbours score 3 only in lenient mode; strict scores have their own leaderboard', () => {
  for (const lenient of [true, false]) {
    // a seed whose first target is a number with a neighbour that is not itself a target
    let s = createGame({ game: 'random3', players: ['A'], options: { seed: 7, lenient } });
    const near = neighbours(s.g.targets[0]).find((n) => !s.g.targets.includes(n));
    assert.ok(near);
    s = play(s, [hit(near)]);
    assert.equal(s.players[0].score, lenient ? 3 : 0);
    assert.equal(matchRecord(s, 1).board, lenient ? 'random3' : 'random3-strict');
  }
});

// ---------- Target Rush normal / advanced
test('Target Rush: normal mode only asks for numbers; advanced brings Double / Triple / Bull', () => {
  const kinds = (/** @type {boolean} */ advanced) => {
    const seen = new Set();
    for (let seed = 1; seed <= 40; seed++) {
      let s = createGame({ game: 'targetrush', players: ['A'], options: { seed, advanced } });
      for (let r = 0; r < 4; r++) {
        for (const t of s.g.targets) seen.add(t.kind);
        s = play(s, pass);
      }
    }
    return [...seen].sort();
  };
  assert.deepEqual(kinds(false), ['number']);
  assert.deepEqual(kinds(true), ['bull', 'double', 'number', 'triple']);
});

test('Target Rush: a bull that is not the target still gives its last digit (5)', () => {
  let s = createGame({ game: 'targetrush', players: ['A'], options: { seed: 3 } });
  s = play(s, [hit(25)]);
  assert.equal(s.players[0].score, 5);
  s = play(s, [hit(25, 'double')]);
  assert.equal(s.players[0].score, 10);
  assert.equal(s.players[0].combo, 0);
});

// ---------- Steal
const crowns = (/** @type {GameState} */ s) => s.players.map((p) => getGame('steal').view.badge?.(p, s));

test('Steal: everyone sharing the lead wears the crown; nobody does while all are level', () => {
  let s = createGame({ game: 'steal', players: ['A', 'B', 'C'] });
  assert.deepEqual(crowns(s), ['', '', '']);
  s = play(s, [...turn([hit(20), MISS_EV, MISS_EV]), ...turn([hit(20), MISS_EV, MISS_EV])]);
  assert.deepEqual(crowns(s), ['👑', '👑', '']);
});

test('Steal: "falls off the top" only when someone is strictly ahead afterwards', () => {
  let s = createGame({ game: 'steal', players: ['A', 'B'] });
  s = play(s, pass);
  s = play(s, turn([hit(20), MISS_EV, MISS_EV])); // A 200, B 220
  // D5: A +10 +10 = 220, B 210 -> B really falls
  assert.ok(announced(s, hit(5, 'double')).some((t) => t.includes('B 跌落榜首')));

  s = createGame({ game: 'steal', players: ['A', 'B'] });
  s = play(s, pass);
  s = play(s, turn([hit(15), hit(15), MISS_EV])); // A 200, B 230
  // D5: A 220, B 220: level, B still shares the lead
  assert.ok(!announced(s, hit(5, 'double')).some((t) => t.includes('跌落榜首')));
  assert.deepEqual(crowns(play(s, [hit(5, 'double')])), ['', '']);
});

test('Steal: the robbed leader falls even when a third player takes the lead', () => {
  let s = createGame({ game: 'steal', players: ['A', 'B', 'C'] });
  s = play(s, pass);
  s = play(s, turn([hit(20), hit(20), MISS_EV])); // B 240
  s = play(s, turn([hit(20), hit(19), MISS_EV])); // C 239
  const texts = announced(s, hit(5, 'double')); // A 220, B 230, C 239
  assert.ok(texts.some((t) => t.includes('B 跌落榜首')));
});

// ---------- Count Up
test('Count Up: bulls in a row get called, a break or a new turn starts the count over', () => {
  let s = createGame({ game: 'countup', players: ['A'] });
  assert.deepEqual(announced(s, hit(25)), []);
  s = play(s, [hit(25)]);
  const second = applyEvent(s, hit(25, 'double'));
  assert.ok(second.effects.some((fx) => fx.kind === 'announce' && fx.text.includes('連續 BULL ×2')));
  assert.ok(second.effects.some((fx) => fx.kind === 'voice'));
  assert.ok(announced(second.state, hit(25)).some((t) => t.includes('×3')));
  s = play(second.state, turn([hit(20)]));
  assert.deepEqual(announced(s, hit(25)), [], 'the next turn counts from one again');
  s = play(s, [hit(25), hit(1)]);
  assert.deepEqual(announced(s, hit(25)), []);
});
