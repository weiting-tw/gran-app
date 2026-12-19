import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyEvent, makeSegment, checkoutHint, ranking } from '../web/engine.js';

const hit = (section, segType = 'single') => ({ kind: 'hit', segment: makeSegment(section, segType) });
const play = (state, events) => events.reduce((s, e) => applyEvent(s, e).state, state);
const turn = (darts) => [...darts, { kind: 'changePlayer' }];

test('count-up: scoring, turn rotation, round counting', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 2 } });
  s = play(s, turn([hit(20, 'triple'), hit(20), { kind: 'miss' }])); // A: 80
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
  s = play(s, [hit(1), hit(1), hit(1), { kind: 'changePlayer' }]);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(s.winnerIds, ['p1']);
  assert.equal(ranking(s)[0].name, 'A');
});

test('count-up: tie goes to extra round', () => {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 1 } });
  s = play(s, turn([hit(10), { kind: 'miss' }, { kind: 'miss' }]));
  s = play(s, turn([hit(10), { kind: 'miss' }, { kind: 'miss' }]));
  assert.equal(s.phase, 'aiming');
  assert.equal(s.round, 2);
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
  s = play(s, [{ kind: 'changePlayer' }]);
  assert.equal(s.current, 1);
});

test('501: leaving 1 is bust', () => {
  let s = createGame({ game: '501', players: ['A'], options: { startScore: 41 } });
  s = play(s, [hit(20, 'double')]); // 41-40=1 bust
  assert.equal(s.bust, true);
  assert.equal(s.players[0].remaining, 41);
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
  s = play(s, [hit(5), { kind: 'changePlayer' }]);
  assert.equal(s.phase, 'turnEnd');
  assert.equal(s.darts.length, 3);
  assert.equal(s.players[0].score, 5);
  s = play(s, [{ kind: 'changePlayer' }]);
  assert.equal(s.current, 1);
  assert.equal(s.phase, 'aiming');
});

test('undo replays history, including across turn boundary', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 501 } });
  s = play(s, turn([hit(20, 'triple'), hit(20, 'triple'), hit(20, 'triple')])); // A 321, B to throw
  assert.equal(s.players[0].remaining, 321);
  assert.equal(s.current, 1);
  s = play(s, [{ kind: 'undo' }]); // undo changePlayer -> back to A turnEnd
  assert.equal(s.current, 0);
  assert.equal(s.phase, 'turnEnd');
  s = play(s, [{ kind: 'undo' }]); // undo 3rd dart
  assert.equal(s.phase, 'aiming');
  assert.equal(s.darts.length, 2);
  assert.equal(s.players[0].remaining, 381);
});

test('undo on empty history is a no-op', () => {
  const s = createGame({ game: 'countup', players: ['A'] });
  assert.equal(applyEvent(s, { kind: 'undo' }).state, s);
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
  s = play(s, turn([{ kind: 'miss' }, { kind: 'miss' }, { kind: 'miss' }]));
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
