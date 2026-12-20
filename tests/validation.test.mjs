// Issue #29: configs the games can't play, corrupt saves, and coverage gaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, createGameWithEffects, applyEvent, checkoutHint } from '../web/engine.js';
import { saveGame, loadGame, SAVE_KEY } from '../web/session.js';
import { loadHistory, mergeHistory, isRecord, STATS_KEY, MAX_LOCAL } from '../web/stats.js';
import { createQueue, recordResult, isQueue } from '../web/queue.js';
import { hit, play, turn, MISS_EV } from './helpers.mjs';

function memoryStore(/** @type {Record<string, string>} */ init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (/** @type {string} */ k) => m.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, v),
    removeItem: (/** @type {string} */ k) => void m.delete(k),
    m,
  };
}

test('player count outside a game\'s range is refused with a clear message', () => {
  assert.throws(() => createGame({ game: 'countup', players: [] }), /1–6 人/);
  assert.throws(() => createGame({ game: 'countup', players: ['1', '2', '3', '4', '5', '6', '7'] }), /1–6 人/);
  assert.throws(() => createGame({ game: 'balloon', players: ['solo'] }), /2–4 人/);
  assert.throws(() => createGame({ game: 'steal', players: ['solo'] }), /2–4 人/);
  assert.throws(() => createGame({ game: 'hotpotato', players: ['A', 'B'] }), /3–6 人/);
  assert.doesNotThrow(() => createGame({ game: 'balloon', players: ['A', 'B'] }));
});

test('impossible round counts and options are refused', () => {
  assert.throws(() => createGame({ game: 'chaos', players: ['A', 'B'], options: { rounds: 20 } }), /規則卡/);
  assert.throws(() => createGame({ game: 'chaos', players: ['A', 'B'], options: { rounds: 0 } }), /rounds/);
  assert.throws(() => createGame({ game: 'countup', players: ['A'], options: { rounds: 2.5 } }), /rounds/);
  assert.throws(() => createGame({ game: 'cricket', players: ['A', 'B'], options: { maxRounds: -1 } }), /maxRounds/);
  assert.throws(() => createGame({ game: '501', players: ['A'], options: { startScore: 'x' } }), /起始分/);
  assert.doesNotThrow(() => createGame({ game: 'chaos', players: ['A', 'B'], options: { rounds: 12 } }));
});

test('a save that no longer makes a valid game is thrown away on load', () => {
  const store = memoryStore({
    [SAVE_KEY]: JSON.stringify({ v: 1, config: { game: 'balloon', players: ['solo'], options: { seed: 3 } }, history: [], savedAt: 1 }),
  });
  assert.equal(loadGame(store), null);
  assert.equal(store.getItem(SAVE_KEY), null);
});

test('Chaos announces its first rule card when the game starts', () => {
  const { effects } = createGameWithEffects({ game: 'chaos', players: ['A', 'B'], options: { seed: 9 } });
  assert.ok(effects.some((fx) => fx.kind === 'announce' && fx.text.startsWith('🃏')));
});

test('a refused selectTarget does not enter the history (no wasted undo)', () => {
  let s = createGame({ game: 'balloon', players: ['A', 'B', 'C'], options: { seed: 1 } });
  s = play(s, [hit(25)]);
  assert.equal(s.phase, 'selectTarget'); // Bull with two opponents asks whom to attack
  const r = applyEvent(s, { kind: 'selectTarget', playerId: s.players[s.current].id }); // can't pick yourself
  assert.equal(r.state, s);
  assert.equal(r.state.history.length, s.history.length);
});

test('corrupt history records are dropped instead of breaking the leaderboard', () => {
  const good = { id: 'a', game: 'countup', board: 'countup-4', title: 'Count Up 4 回合', playedAt: 1,
    players: [{ name: 'A', rank: 1, won: true, score: 60, label: '60' }] };
  const bad = { ...good, id: 'b', players: [{ name: 'B', score: 1 }] };
  assert.equal(isRecord(good), true);
  assert.equal(isRecord(bad), false);
  const store = memoryStore({ [STATS_KEY]: JSON.stringify([good, bad, null, 'x']) });
  assert.deepEqual(loadHistory(store).map((r) => r.id), ['a']);
});

test('merged history stays bounded', () => {
  const rec = (/** @type {number} */ i) => ({ id: 'r' + i, game: 'countup', board: 'b', title: 't', playedAt: i,
    players: [{ name: 'A', rank: 1, won: true, score: i, label: '' }] });
  const remote = Array.from({ length: MAX_LOCAL + 50 }, (_, i) => rec(i));
  const merged = mergeHistory([], remote);
  assert.equal(merged.length, MAX_LOCAL);
  assert.equal(merged[merged.length - 1].id, 'r' + (MAX_LOCAL + 49), 'keeps the newest');
});

test('a corrupt queue save is recognised; bad winner indexes are ignored', () => {
  const q = createQueue(['A', 'B', 'C'], { game: 'countup', options: { rounds: 4 } });
  assert.equal(isQueue(q), true);
  assert.equal(isQueue(null), false);
  assert.equal(isQueue({ ...q, stage: ['q1', 'q9'] }), false);
  assert.equal(isQueue({ ...q, roster: [{ id: 'q1' }] }), false);
  assert.equal(isQueue(JSON.parse(JSON.stringify(q))), true);
  assert.equal(recordResult(q, [5]), q);
  assert.equal(recordResult(q, /** @type {any} */ ('x')), q);
});

test('checkout hints: every hint for 2–170 adds up and ends legally', () => {
  const value = (/** @type {string} */ name) => {
    if (name === 'DBULL') return 50;
    if (name === 'BULL') return 25;
    const m = /^([TD]?)(\d+)$/.exec(name);
    assert.ok(m, name);
    return Number(m[2]) * (m[1] === 'T' ? 3 : m[1] === 'D' ? 2 : 1);
  };
  const noFinish = new Set([159, 162, 163, 165, 166, 168, 169]);
  for (let n = 2; n <= 170; n++) {
    const route = checkoutHint(n, 3, true);
    if (noFinish.has(n)) { assert.equal(route, null, String(n)); continue; }
    assert.ok(route, `${n} should have a double-out route`);
    assert.equal(route.reduce((a, d) => a + value(d), 0), n, String(n));
    const last = route[route.length - 1];
    assert.ok(last === 'DBULL' || last.startsWith('D'), `${n} ends on a double`);
  }
  assert.equal(checkoutHint(171, 3, true), null);
  assert.equal(checkoutHint(1, 3, true), null);
});

test('cricket with 3 players: a number is closed only when everyone has opened it', () => {
  let s = createGame({ game: 'cricket', players: ['A', 'B', 'C'] });
  const pass = turn([MISS_EV, MISS_EV, MISS_EV]);
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV])); // A opens 20
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV])); // B opens 20
  s = play(s, pass);                                       // C has not
  s = play(s, turn([hit(20), MISS_EV, MISS_EV]));          // A still scores: C is open to it
  assert.equal(s.players[0].score, 20);
  s = play(s, pass);
  s = play(s, turn([hit(20, 'triple'), MISS_EV, MISS_EV])); // C opens: 20 closed for all
  s = play(s, turn([hit(20), MISS_EV, MISS_EV]));
  assert.equal(s.players[0].score, 20, 'no points on a closed number');
});

test('resume keeps a Hot Potato countdown and a pending target pick', () => {
  const store = memoryStore();
  let s = createGame({ game: 'hotpotato', players: ['A', 'B', 'C'], options: { seed: 4 } });
  s = play(s, [{ kind: 'tick', ms: 1000 }, { kind: 'tick', ms: 1000 }]);
  saveGame(store, s);
  assert.deepEqual(loadGame(store)?.state, s);

  let b = createGame({ game: 'balloon', players: ['A', 'B', 'C'], options: { seed: 1 } });
  b = play(b, [hit(25)]);
  saveGame(store, b);
  assert.deepEqual(loadGame(store)?.state, b);
  assert.equal(loadGame(store)?.state.phase, b.phase);
});
