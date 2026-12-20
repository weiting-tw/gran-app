import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, checkoutHint, ranking } from '../web/engine.js';
import { hit, play, turn, MISS_EV, CHANGE, UNDO } from './helpers.mjs';

test('count-up: scoring, turn rotation, round counting', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 2 } });
  s = play(s, turn([hit(20, 'triple'), hit(20), MISS_EV])); // A: 80
  assert.equal(s.players[0].score, 80);
  assert.equal(s.current, 1);
  assert.equal(s.round, 1);
  s = play(s, turn([hit(25, 'double'), hit(25), hit(1)])); // B: 76
  assert.equal(s.players[1].score, 76);
  assert.equal(s.round, 2);
  assert.equal(s.current, 0);
});

test('count-up: finishes after configured rounds, winner + ranking', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 1 } });
  s = play(s, turn([hit(20), hit(20), hit(20)]));
  s = play(s, [hit(1), hit(1), hit(1), CHANGE]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(ranking(s)[0].name, 'A');
});

test('count-up: tie goes to one extra round, then best dart decides', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 1 } });
  // A: 30 (best dart 20), B: 30 (best dart 10) -> tied
  s = play(s, turn([hit(20), hit(10), MISS_EV]));
  s = play(s, turn([hit(10), hit(10), hit(10)]));
  assert.equal(s.phase, 'aiming');
  assert.equal(s.g.tiebreak, true);
  assert.equal(s.round, 2);
  // extra round: both score 15, still tied on total -> A wins on best dart 20 vs 15
  s = play(s, turn([hit(15), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(15), MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(s.decidedBy, 'bestDart');
});

test('count-up: extra round can decide on score', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 1 } });
  s = play(s, turn([hit(10), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(10), MISS_EV, MISS_EV]));
  assert.equal(s.g.tiebreak, true);
  s = play(s, turn([hit(5), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(20), MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p2']);
  assert.equal(s.decidedBy, 'score');
});

test('count-up: still tied after best dart -> joint winners, game ends', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 1 } });
  s = play(s, turn([hit(10), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(10), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(10), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(10), MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1', 'p2']);
  assert.equal(s.decidedBy, 'joint');
});

test('count-up: 6 players rotate through a round', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B', 'C', 'D', 'E', 'F'], options: { rounds: 1 } });
  for (let i = 0; i < 6; i++) {
    assert.equal(s.current, i);
    s = play(s, turn([hit(i + 1), MISS_EV, MISS_EV]));
  }
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p6']);
  assert.equal(new Set(s.players.map((p) => p.color)).size, 6);
});

test('count-up: 4-round short game ends after round 4', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 4 } });
  for (let r = 0; r < 4; r++) {
    s = play(s, turn([hit(20), MISS_EV, MISS_EV]));
    s = play(s, turn([hit(1), MISS_EV, MISS_EV]));
    if (r < 3) assert.equal(s.phase, 'aiming');
  }
  assert.equal(s.phase, 'gameEnd');
  assert.equal(s.players[0].score, 80);
  assert.deepEqual(s.winnerIds, ['p1']);
});

test('301 / 701: start score and checkout', () => {
  let s301 = createGame({ game: '501', players: ['A'], options: { startScore: 301 } });
  assert.equal(s301.players[0].remaining, 301);
  s301 = play(s301, turn([hit(20, 'triple'), hit(20, 'triple'), hit(20, 'triple')])); // 301-180=121
  assert.equal(s301.players[0].remaining, 121);
  s301 = play(s301, [hit(20, 'triple'), hit(17, 'triple'), hit(10)]); // 121-(60+51+10)=0 checkout
  assert.equal(s301.phase, 'gameEnd');
  assert.deepEqual(s301.winnerIds, ['p1']);

  let s701 = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 701, doubleOut: true } });
  assert.equal(s701.players[0].remaining, 701);
  // burn down: A scores 180 x3 rounds = 540, then 161 = T20 T17 DBULL checkout
  for (let r = 0; r < 3; r++) {
    s701 = play(s701, turn([hit(20, 'triple'), hit(20, 'triple'), hit(20, 'triple')]));
    s701 = play(s701, turn([MISS_EV, MISS_EV, MISS_EV]));
  }
  assert.equal(s701.players[0].remaining, 161);
  s701 = play(s701, [hit(20, 'triple'), hit(17, 'triple'), hit(25, 'double')]);
  assert.equal(s701.phase, 'gameEnd');
  assert.deepEqual(s701.winnerIds, ['p1']);
});

test('count-up: TON announcement at >=100', () => {
  let s = createGame({ game: 'countup', players: ['A'] });
  const r1 = applyEvent(s, hit(20, 'triple'));
  const r2 = applyEvent(r1.state, hit(20, 'triple'));
  const r3 = applyEvent(r2.state, hit(20, 'triple'));
  assert.ok(r3.effects.some((e) => e.kind === 'announce' && e.text === '180!'));
  assert.equal(r3.state.players[0].tonCount, 1);
});

test('501: deduct, bust below zero reverts whole turn', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 100 } });
  s = play(s, [hit(20, 'triple'), hit(20, 'triple')]); // 100-120 <0 bust on 2nd
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.bust, true);
  assert.equal(s.players[0].remaining, 100);
  s = play(s, [CHANGE]);
  assert.equal(s.current, 1);
});

test('501 double-out: leaving 1 is bust', () => {
  let s = createGame({ game: '501', players: ['A'], options: { startScore: 41, doubleOut: true } });
  s = play(s, [hit(20, 'double')]); // 41-40=1 bust
  assert.equal(s.bust, true);
  assert.equal(s.players[0].remaining, 41);
});

test('501 straight-out: leaving 1 is not bust and finishes on single 1', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 41 } });
  s = play(s, [hit(20, 'double')]);
  assert.equal(s.bust, false);
  assert.equal(s.players[0].remaining, 1);
  assert.deepEqual(checkoutHint(1, 2, false), ['1']);
  s = play(s, [hit(1)]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});

test('checkout hint never routes through 1 under double-out', () => {
  assert.equal(checkoutHint(1, 3, true), null);
  assert.deepEqual(checkoutHint(3, 2, true), ['1', 'D1']);
  assert.deepEqual(checkoutHint(3, 2, false), ['T1']);
});

test('501: straight-out checkout wins immediately', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 60 } });
  s = play(s, [hit(20, 'triple')]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});

test('501: double-out requires double finish', () => {
  let s = createGame({ game: '501', players: ['A'], options: { startScore: 40, doubleOut: true } });
  s = play(s, [hit(20), hit(20)]); // reaches 0 on single -> bust
  assert.equal(s.bust, true);
  assert.equal(s.players[0].remaining, 40);

  let s2 = createGame({ game: '501', players: ['A'], options: { startScore: 40, doubleOut: true } });
  s2 = play(s2, [hit(20, 'double')]);
  assert.equal(s2.phase, 'gameEnd');
});

test('changePlayer mid-turn fills misses and ends turn', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'] });
  s = play(s, [hit(5), CHANGE]);
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.darts.length, 3);
  assert.equal(s.players[0].score, 5);
  s = play(s, [CHANGE]);
  assert.equal(s.current, 1);
  assert.equal(s.phase, 'aiming');
});

test('undo replays history, including across turn boundary', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 501 } });
  s = play(s, turn([hit(20, 'triple'), hit(20, 'triple'), hit(20, 'triple')])); // A 321, B to throw
  assert.equal(s.players[0].remaining, 321);
  assert.equal(s.current, 1);
  s = play(s, [UNDO]); // undo changePlayer -> back to A turnEnd
  assert.equal(s.current, 0);
  assert.equal(s.phase, 'turnEnd');
  s = play(s, [UNDO]); // undo 3rd dart
  assert.equal(s.phase, 'aiming');
  assert.equal(s.darts.length, 2);
  assert.equal(s.players[0].remaining, 381);
});

test('undo on empty history is a no-op', () => {
  const s = createGame({ game: 'countup', players: ['A'] });
  assert.equal(applyEvent(s, UNDO).state, s);
});

test('checkout hints', () => {
  assert.deepEqual(checkoutHint(170, 3, true), ['T20', 'T20', 'DBULL']);
  assert.deepEqual(checkoutHint(40, 3, true), ['D20']);
  assert.deepEqual(checkoutHint(50, 1, true), ['DBULL']);
  assert.equal(checkoutHint(169, 3, true), null);
  assert.equal(checkoutHint(2, 3, true)?.[0], 'D1');
  assert.equal(checkoutHint(501, 3, false), null);
});

test('501: round limit ends game, lowest remaining wins', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 501, maxRounds: 1 } });
  s = play(s, turn([hit(20), hit(20), hit(20)]));
  s = play(s, turn([MISS_EV, MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
});

test('hits ignored outside aiming phase', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'] });
  s = play(s, [hit(1), hit(1), hit(1)]); // turnEnd
  const after = applyEvent(s, hit(20, 'triple')).state;
  assert.equal(after.players[0].score, 3);
  assert.equal(after, s);
});

test('checkout hints are cached but callers get their own copy', () => {
  const a = checkoutHint(170, 3, true);
  a?.push('X');
  assert.deepEqual(checkoutHint(170, 3, true), ['T20', 'T20', 'DBULL']);
  assert.equal(checkoutHint(169, 3, true), null);
});

test('count-up: only the tied players throw the tiebreak; a close third cannot win it', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B', 'C'], options: { rounds: 1 } });
  s = play(s, turn([hit(20), MISS_EV, MISS_EV])); // A 20
  s = play(s, turn([hit(20), MISS_EV, MISS_EV])); // B 20
  s = play(s, turn([hit(19), MISS_EV, MISS_EV])); // C 19
  assert.equal(s.g.tiebreak, true);
  assert.deepEqual(s.players.map((p) => !!p.benched), [false, false, true]);
  assert.equal(s.players[s.current].name, 'A');
  s = play(s, turn([hit(1), MISS_EV, MISS_EV]));
  assert.equal(s.players[s.current].name, 'B', 'C sits the tiebreak out');
  s = play(s, turn([hit(2), MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p2']);
});

test('count-up: when the tied players sit later in the order, the tiebreak starts with them', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B', 'C'], options: { rounds: 1 } });
  s = play(s, turn([hit(5), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(20), MISS_EV, MISS_EV]));
  s = play(s, turn([hit(20), MISS_EV, MISS_EV]));
  assert.equal(s.players[s.current].name, 'B');
  s = play(s, turn([hit(3), MISS_EV, MISS_EV]));
  assert.equal(s.players[s.current].name, 'C');
  s = play(s, turn([hit(1), MISS_EV, MISS_EV]));
  assert.deepEqual(s.winnerIds, ['p2']);
});

test('a finished game ignores further darts and RESET', () => {
  let s = createGame({ game: 'countup', players: ['A'], options: { rounds: 1 } });
  s = play(s, turn([hit(20), MISS_EV, MISS_EV]));
  assert.equal(s.phase, 'gameEnd');
  assert.equal(applyEvent(s, hit(20)).state, s);
  assert.equal(applyEvent(s, CHANGE).state, s);
});
