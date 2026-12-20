import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../web/engine.js';
import { createMatchLog } from '../web/match-log.js';
import { STATS_KEY } from '../web/stats.js';
import { hit, play, turn } from './helpers.mjs';

function memStore() {
  const m = new Map();
  return {
    /** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
    /** @param {string} k @param {string} v */ setItem: (k, v) => { m.set(k, v); },
  };
}

function finished(seed = 1) {
  const s = play(createGame({ game: 'countup', players: ['A', 'B'], options: { rounds: 1, seed } }),
    [...turn([hit(20), hit(20), hit(20)]), ...turn([hit(1), hit(1), hit(1)])]);
  assert.equal(s.phase, 'gameEnd');
  return s;
}

test('record keeps a finished game once, saves it and sends it without the sync flag', () => {
  const store = memStore();
  /** @type {any[]} */
  const sent = [];
  const log = createMatchLog(store, (m) => sent.push(m));
  const s = finished();
  log.record(s, 1000);
  log.record(s, 2000); // the result screen drawn twice
  assert.equal(log.records().length, 1);
  assert.equal(log.records()[0].synced, false);
  assert.equal(JSON.parse(/** @type {string} */ (store.getItem(STATS_KEY))).length, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, 'saveMatch');
  assert.equal('synced' in sent[0].match, false);
});

test('sync resends what the bridge has not confirmed, then asks for its history', () => {
  /** @type {any[]} */
  const sent = [];
  const log = createMatchLog(memStore(), (m) => sent.push(m));
  log.record(finished(1), 1000);
  log.record(finished(2), 2000);
  log.onBridgeMessage({ type: 'matchSaved', id: log.records()[0].id });
  sent.length = 0;
  log.sync();
  assert.deepEqual(sent.map((m) => m.type), ['saveMatch', 'history']);
  assert.equal(sent[0].match.id, log.records().find((r) => !r.synced)?.id);
});

test('bridge history merges in and asks for a redraw; other messages do not', () => {
  const store = memStore();
  const a = createMatchLog(store, () => {});
  a.record(finished(1), 1000);
  const remote = createMatchLog(memStore(), () => {});
  remote.record(finished(2), 2000);
  assert.equal(a.onBridgeMessage({ type: 'hit' }), false);
  assert.equal(a.onBridgeMessage({ type: 'matchSaved', id: 'nope' }), false);
  assert.equal(a.onBridgeMessage({ type: 'history', records: remote.records() }), true);
  assert.equal(a.records().length, 2);
  assert.equal(createMatchLog(store, () => {}).records().length, 2); // saved
});
