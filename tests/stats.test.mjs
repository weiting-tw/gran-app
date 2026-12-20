import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../web/engine.js';
import { matchRecord, leaderboards, upsert, mergeHistory, loadHistory, saveHistory, MAX_LOCAL } from '../web/stats.js';
import { hit, play, turn, MISS_EV } from './helpers.mjs';

/** Finished Count Up (1 round): A scores `a`, B scores `b` with single 20s. */
function countUp(/** @type {number} */ a20, /** @type {number} */ b20, rounds = 1) {
  let s = createGame({ game: 'countup', players: ['A', 'B'], options: { rounds, seed: a20 * 10 + b20 } });
  const darts = (/** @type {number} */ n) => [0, 1, 2].map((i) => (i < n ? hit(20) : MISS_EV));
  s = play(s, [...turn(darts(a20)), ...turn(darts(b20))]);
  assert.equal(s.phase, 'gameEnd');
  return s;
}

test('matchRecord: ranked players with won flag, score and label', () => {
  const rec = matchRecord(countUp(2, 1), 1000);
  assert.equal(rec.board, 'countup-1');
  assert.equal(rec.title, 'Count Up 1 回合');
  assert.deepEqual(rec.players.map((p) => [p.name, p.rank, p.won, p.score]), [['A', 1, true, 40], ['B', 2, false, 20]]);
});

test('games without a board record wins only', () => {
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 60, seed: 1 } });
  s = play(s, [hit(20, 'triple')]);
  const rec = matchRecord(s, 5);
  assert.equal(rec.players[0].score, null);
  assert.equal(rec.players[0].won, true);
});

test('leaderboards: wins across games, top scores per board, solo games are not wins', () => {
  /** @type {import('../web/stats.js').MatchRecord[]} */
  let list = [];
  list = upsert(list, matchRecord(countUp(3, 1), 1));
  list = upsert(list, matchRecord(countUp(1, 2), 2));
  list = upsert(list, matchRecord(countUp(2, 0), 3));
  let solo = createGame({ game: 'countup', players: ['C'], options: { rounds: 1, seed: 9 } });
  solo = play(solo, turn([hit(20, 'triple'), hit(20, 'triple'), hit(20, 'triple')]));
  list = upsert(list, matchRecord(solo, 4));
  const lb = leaderboards(list);
  assert.deepEqual(lb.wins.map((w) => [w.name, w.wins, w.games]), [['A', 2, 3], ['B', 1, 3]]);
  const board = lb.top.find((t) => t.board === 'countup-1');
  assert.deepEqual(board?.rows.slice(0, 3).map((r) => [r.name, r.score]), [['C', 180], ['A', 60], ['B', 40]]);
});

test('upsert is idempotent by id; merge marks bridge copies as synced', () => {
  const rec = matchRecord(countUp(1, 0), 7);
  let list = upsert(upsert([], rec), rec);
  assert.equal(list.length, 1);
  list = mergeHistory([{ ...rec, synced: false }], [rec]);
  assert.equal(list.length, 1);
  assert.equal(list[0].synced, true);
});

test('local history keeps the newest records and survives bad data', () => {
  const m = new Map();
  const store = { getItem: (/** @type {string} */ k) => m.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, v) };
  const rec = matchRecord(countUp(1, 0), 1);
  saveHistory(store, Array.from({ length: MAX_LOCAL + 5 }, (_, i) => ({ ...rec, id: 'r' + i, playedAt: i })));
  const back = loadHistory(store);
  assert.equal(back.length, MAX_LOCAL);
  assert.equal(back[0].id, 'r5');
  m.set('granboard.stats.v1', '{oops');
  assert.deepEqual(loadHistory(store), []);
});

test('records from outside are shape-checked before use', async () => {
  const { isRecord } = await import('../web/stats.js');
  const good = matchRecord(countUp(1, 0), 9);
  assert.equal(isRecord(good), true);
  for (const bad of [null, {}, { ...good, players: 'x' }, { ...good, playedAt: 'now' },
    { ...good, players: [{ name: 1 }] }, { ...good, players: [{ name: 'A', score: 'NaN' }] }]) {
    assert.equal(isRecord(bad), false);
  }
  assert.equal(mergeHistory([], [/** @type {any} */ ({ junk: true }), good]).length, 1);
});
