import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, makeSegment } from '../web/engine.js';
import { MISS } from '../web/engine/segments.js';
import { dartTier, isLastRound, shownScore, turnGain, turnTier } from '../web/ui/moments.js';
import { savedTheme, saveTheme, themeById, THEMES } from '../web/ui/themes.js';
import { readFileSync } from 'node:fs';
import { hit, play, MISS_EV } from './helpers.mjs';

test('a dart is as big a moment as the area it hit', () => {
  assert.equal(dartTier(makeSegment(20)), 'single');
  assert.equal(dartTier(makeSegment(16, 'double')), 'double');
  assert.equal(dartTier(makeSegment(20, 'triple')), 'triple');
  assert.equal(dartTier(makeSegment(25)), 'bull');
  assert.equal(dartTier(makeSegment(25, 'double')), 'dbull');
  assert.equal(dartTier(MISS), 'miss');
});

test('turn totals: 60, 100, 140 and 180 are the steps', () => {
  assert.deepEqual([0, 59, 60, 99, 100, 139, 140, 179, 180].map(turnTier), [0, 0, 1, 1, 2, 2, 3, 3, 4]);
});

test('what a turn brought: points up in Count Up, points off in 01, nothing for a bust or three misses', () => {
  const count = createGame({ game: 'countup', players: ['A', 'B'] });
  assert.equal(turnGain(play(count, [hit(20, 'triple'), hit(5), MISS_EV]), shownScore(count)), 65);
  assert.equal(turnGain(play(count, [MISS_EV, MISS_EV, MISS_EV]), 0), null);
  assert.equal(turnGain(play(count, [hit(20)]), 0), null, 'the turn is still going');
  const x01 = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 301 } });
  assert.equal(turnGain(play(x01, [hit(20, 'triple'), hit(20), hit(20)]), 301), 100);
  const low = createGame({ game: '501', players: ['A', 'B'], options: { startScore: 40 } });
  assert.equal(turnGain(play(low, [hit(20, 'triple')]), 40), null, 'bust');
  assert.equal(turnGain(play(count, [hit(20), hit(20), hit(20)]), null), null, 'resumed mid-turn: unknown');
});

test('Chaos keeps the turn secret until the card turns over', () => {
  const s = createGame({ game: 'chaos', players: ['A', 'B'], options: { seed: 3 } });
  assert.equal(turnGain(play(s, [hit(20), hit(20), hit(20)]), shownScore(s)), null);
});

test('the last round is the one whose label says n / n', () => {
  assert.equal(isLastRound('ROUND 8 / 8'), true);
  assert.equal(isLastRound('501 · ROUND 20 / 20'), true);
  assert.equal(isLastRound('ROUND 1 / 8'), false);
  assert.equal(isLastRound('ROUND 1 / 10'), false);
  assert.equal(isLastRound('第 2 顆炸彈'), false);
});

test('themes: the choice is remembered, an unknown one falls back to the default', () => {
  /** @type {Record<string, string>} */
  const data = {};
  const store = { getItem: (/** @type {string} */ k) => data[k] ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { data[k] = v; } };
  assert.equal(savedTheme(store), THEMES[0]);
  const last = THEMES[THEMES.length - 1];
  saveTheme(store, last);
  assert.equal(savedTheme(store), last);
  assert.equal(themeById('gone'), THEMES[0]);
  assert.equal(savedTheme({ getItem() { throw new Error('blocked'); } }), THEMES[0]);
});

test('every theme has its colours in style.css, and its bar colour is its background', () => {
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  for (const t of THEMES) {
    const block = new RegExp(`\\[data-theme="${t.id}"\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    assert.match(block, /--bg-base:/, `${t.id} has a colour block`);
    assert.equal(/--bg-base: (#\w+)/.exec(block)?.[1].toLowerCase(), t.chrome.toLowerCase(), t.id);
    const ink = /--ink: (\d+) (\d+) (\d+)/.exec(block)?.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    assert.equal(`#${ink}`, t.chrome.toLowerCase(), `${t.id}: --ink is --bg-base as channels`);
  }
});

test('every theme stays readable: text on its surfaces has enough contrast', () => {
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  const tokens = (/** @type {string} */ id) => Object.fromEntries([...(new RegExp(`\\[data-theme="${id}"\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '').matchAll(/(--[\w-]+): (#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
  const light = (/** @type {string} */ hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (/** @type {string} */ a, /** @type {string} */ b) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const base = tokens(THEMES[0].id);
  for (const t of THEMES) {
    const c = { ...base, ...tokens(t.id) };
    for (const [text, surfaces, min] of /** @type {[string, string[], number][]} */ ([
      ['--text-primary', ['--bg-base', '--bg-glow', '--surface-solid', '--surface-raised', '--surface-button', '--surface-field', '--surface-selected', '--action'], 4.5],
      ['--text-muted', ['--bg-base', '--surface-solid', '--surface-raised'], 4.5],
      ['--text-soft', ['--bg-base', '--surface-solid', '--surface-button'], 4.5],
      ['--accent-gold', ['--bg-base', '--surface-solid', '--surface-button'], 4.5],
      ['--accent-primary', ['--bg-base', '--surface-solid'], 3], // big text and borders only
    ])) {
      for (const on of surfaces) assert.ok(contrast(c[text], c[on]) >= min, `${t.id}: ${text} on ${on} is ${contrast(c[text], c[on]).toFixed(2)}`);
    }
  }
});
