import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSound, MUTE_KEY } from '../web/ui/sound.js';

/** @param {Record<string, string>} [init] */
const memStore = (init = {}) => {
  const data = { ...init };
  return { data, getItem: (/** @type {string} */ k) => data[k] ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { data[k] = v; } };
};

test('mute is remembered between visits', () => {
  const store = memStore();
  const s = createSound(store);
  assert.equal(s.muted, false);
  s.setMuted(true);
  assert.equal(store.data[MUTE_KEY], '1');
  assert.equal(createSound(store).muted, true, 'a new page load starts muted');
  createSound(store).setMuted(false);
  assert.equal(createSound(store).muted, false);
});

test('every sound can play without a browser (no AudioContext): nothing throws', () => {
  const s = createSound(memStore());
  for (const play of [() => s.hit(1), () => s.hit(2), () => s.hit(3), () => s.bull(false), () => s.bull(true),
    s.miss, s.undo, s.change, s.turnEnd, s.bust, s.heartbeat, s.win, s.bullStreak, () => s.say('連續紅心')]) assert.doesNotThrow(play);
});
