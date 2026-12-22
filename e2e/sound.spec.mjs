import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

// Nobody listens in CI, so every sound is rendered to a file instead: the checks catch silence
// and clipping, and the .wav files are in the artifact "ui-screenshots" (sounds/) for anyone to hear.

const OUT = 'e2e-screenshots/sounds';
const RATE = 22050;

/** 16-bit mono .wav @param {number[]} samples -1..1 */
function wav(samples) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return data;
}

/** @type {[string, [string, object, number?][]][]} name, then the cues in it (id, info, seconds in) */
const CLIPS = [
  ...['single', 'double', 'triple', 'bull', 'dbull'].map((tier) => /** @type {[string, [string, object][]]} */ ([`hit-${tier}`, [['hit', { tier }]]])),
  ['miss', [['miss', {}]]],
  ...[0, 1, 2, 3, 4].map((turn) => /** @type {[string, [string, object][]]} */ ([`turn-${turn}`, [['turnEnd', { turn }]]])),
  ['change-p1', [['change', { seat: 0 }]]],
  ['change-new-round', [['change', { seat: 0, round: 'new' }]]],
  ['change-last-round', [['change', { seat: 1, round: 'last' }]]],
  ['start', [['start', {}]]], ['undo', [['undo', {}]]], ['bust', [['bust', {}]]], ['heartbeat', [['heartbeat', {}]]],
  ['bull-streak', [['bullStreak', {}]]], ['win', [['win', {}]]],
  ['results-4-players', [['results', { rows: 4, step: 0.22, dur: 0.88 }], ['champion', { party: true }, 1.18]]],
  ['results-solo', [['champion', { party: false }]]],
  // the loudest moment of a game: the third triple, the 180 call and the end of the game at once
  ['pile-up', [['hit', { tier: 'triple', nth: 2 }], ['turnEnd', { turn: 4 }], ['win', {}], ['bullStreak', {}]]],
];

test('every sound can be heard and none of them clips', async ({ page }) => {
  test.setTimeout(90_000);
  mkdirSync(OUT, { recursive: true });
  /** @type {Record<string, number>} */
  const levels = {};
  await page.goto('/');
  const themes = await page.evaluate(async () => (await import(/** @type {any} */ ('/ui/themes.js'))).THEMES.map((/** @type {any} */ t) => t.id));
  for (const theme of themes) {
    for (const [name, cues] of CLIPS) {
      const samples = await page.evaluate(async ({ cues, rate, theme }) => {
        const { schedule, createLimiter, WARM_UP } = await import(/** @type {any} */ ('/ui/sound.js'));
        const { cue } = await import(/** @type {any} */ ('/ui/cues.js'));
        const { themeById } = await import(/** @type {any} */ ('/ui/themes.js'));
        const ctx = new OfflineAudioContext(1, rate * 5, rate);
        const out = createLimiter(ctx);
        for (const [id, info, at = 0] of cues) schedule(ctx, out, cue(id, themeById(theme).sound, info), WARM_UP + at);
        return Array.from((await ctx.startRendering()).getChannelData(0), (v) => Math.round(v * 1e4) / 1e4);
      }, { cues, rate: RATE, theme });
      let end = samples.length;
      while (end > 1 && Math.abs(samples[end - 1]) < 0.001) end--;
      writeFileSync(`${OUT}/${theme}-${name}.wav`, wav(samples.slice(0, end)));
      const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      levels[`${theme}-${name}`] = Math.round(peak * 100) / 100;
      expect.soft(peak, `${theme} ${name} is loud enough`).toBeGreaterThan(0.05);
      expect.soft(peak, `${theme} ${name} does not clip`).toBeLessThanOrEqual(1);
      expect.soft(end / RATE, `${theme} ${name} ends`).toBeLessThan(4.9);
    }
  }
  console.log('peak levels:', JSON.stringify(levels));
});
