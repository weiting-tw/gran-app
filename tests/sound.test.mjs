import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSound, MUTE_KEY } from '../web/ui/sound.js';
import { ARCADE_KIT, CUES, cue } from '../web/ui/cues.js';

/** @typedef {import('../web/ui/cues.js').CueInfo} CueInfo */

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
  for (const id of [...Object.keys(CUES), 'no-such-sound', 'constructor']) assert.doesNotThrow(() => s.play(id));
  assert.doesNotThrow(() => { s.say('連續紅心'); s.stop(); });
});

/** every cue in every variation the game asks for @type {[string, CueInfo][]} */
const ALL = [
  .../** @type {const} */ (['single', 'double', 'triple', 'bull', 'dbull']).flatMap((tier) => [0, 1, 2].map((nth) => /** @type {[string, CueInfo]} */ (['hit', { tier, nth }]))),
  ...[0, 1, 2, 3, 4].map((turn) => /** @type {[string, CueInfo]} */ (['turnEnd', { turn }])),
  ...[0, 5].flatMap((seat) => /** @type {const} */ (['', 'new', 'last']).map((round) => /** @type {[string, CueInfo]} */ (['change', { seat, round }]))),
  ['results', { rows: 6, step: 0.15, dur: 0.9 }], ['champion', { party: true }], ['champion', { party: false }],
  ...['miss', 'undo', 'start', 'bullStreak', 'bust', 'heartbeat', 'win'].map((id) => /** @type {[string, CueInfo]} */ ([id, {}])),
];

test('every cue is made of notes a Pi can play: sane pitch, length and loudness, not too many at once', () => {
  assert.deepEqual(new Set(ALL.map(([id]) => id)), new Set(Object.keys(CUES)), 'this list covers every cue');
  for (const [id, info] of ALL) {
    const notes = cue(id, ARCADE_KIT, info);
    const name = `${id} ${JSON.stringify(info)}`;
    assert.ok(notes.length > 0 && notes.length <= 32, `${name}: ${notes.length} notes`);
    for (const n of notes) {
      assert.ok(n.freq >= 20 && n.freq <= 8000, `${name}: ${n.freq} Hz`);
      assert.ok((n.gain ?? 0) > 0 && (n.gain ?? 0) <= 0.7, `${name}: gain ${n.gain}`);
      assert.ok((n.dur ?? 0) > 0 && (n.delay ?? 0) >= 0 && (n.delay ?? 0) + (n.dur ?? 0) <= 3.2, `${name}: too long`);
    }
  }
});

test('a better dart and a better turn sound like more', () => {
  const size = (/** @type {string} */ id, /** @type {CueInfo} */ info) => cue(id, ARCADE_KIT, info).length;
  assert.ok(size('hit', { tier: 'single' }) < size('hit', { tier: 'double' }));
  assert.ok(size('hit', { tier: 'double' }) < size('hit', { tier: 'triple' }));
  assert.ok(size('hit', { tier: 'bull' }) < size('hit', { tier: 'dbull' }));
  for (const turn of [1, 2, 3, 4]) assert.ok(size('turnEnd', { turn }) > size('turnEnd', { turn: turn - 1 }));
});

test('each seat has its own call', () => {
  const calls = [0, 1, 2, 3, 4, 5].map((seat) => JSON.stringify(cue('change', ARCADE_KIT, { seat })));
  assert.equal(new Set(calls).size, 6);
});

test('a theme can change key and waves without touching the cues', () => {
  const kit = { ...ARCADE_KIT, key: 12, spark: /** @type {OscillatorType} */ ('sine'), noise: 0.5 };
  const [normal, themed] = [ARCADE_KIT, kit].map((k) => cue('hit', k, { tier: 'triple' }));
  assert.equal(themed.length, normal.length);
  const sparks = (/** @type {import('../web/ui/cues.js').Note[]} */ l, /** @type {string} */ type) => l.filter((n) => n.type === type && n.freq > 600);
  assert.ok(Math.abs(sparks(themed, 'sine')[0].freq - sparks(normal, 'square')[0].freq * 2) < 0.01, 'an octave up');
});
