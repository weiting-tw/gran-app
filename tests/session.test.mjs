import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../web/engine.js';
import { saveGame, loadGame, clearGame, SAVE_KEY } from '../web/session.js';
import { hit, play, turn, MISS_EV } from './helpers.mjs';

function memoryStore() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return {
    getItem: (/** @type {string} */ k) => m.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, v),
    removeItem: (/** @type {string} */ k) => void m.delete(k),
    m,
  };
}

test('save then load rebuilds the same game mid-turn', () => {
  const store = memoryStore();
  let s = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 301 } });
  s = play(s, [...turn([hit(20, 'triple'), hit(20, 'triple'), MISS_EV]), hit(19, 'triple')]);
  saveGame(store, s);
  const loaded = loadGame(store);
  assert.ok(loaded);
  assert.deepEqual(loaded.state, s);
});

test('finished games are not kept', () => {
  const store = memoryStore();
  let s = createGame({ game: '501', players: ['A'], options: { startScore: 60 } });
  saveGame(store, s);
  s = play(s, [hit(20, 'triple')]);
  assert.equal(s.phase, 'gameEnd');
  saveGame(store, s);
  assert.equal(store.m.has(SAVE_KEY), false);
  assert.equal(loadGame(store), null);
});

test('corrupt or unknown saves are discarded', () => {
  for (const bad of ['{', '{"v":1}', JSON.stringify({ v: 1, config: { game: 'gone', players: ['A'], options: {} }, history: [] })]) {
    const store = memoryStore();
    store.setItem(SAVE_KEY, bad);
    assert.equal(loadGame(store), null);
    assert.equal(store.m.has(SAVE_KEY), false);
  }
});

test('clearGame removes the save', () => {
  const store = memoryStore();
  saveGame(store, createGame({ game: 'countup', players: ['A'] }));
  clearGame(store);
  assert.equal(loadGame(store), null);
});
