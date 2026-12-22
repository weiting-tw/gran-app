import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pressMiss, pressUndo } from './game-helpers.mjs';

// Animations can't be judged from a screenshot: each scene here is played at 720p (the Pi
// baseline) and saved as a video in the CI artifact "ui-screenshots" (motion-*.webm), for the
// before / after clips the PR template asks for. The checks only cover what must never break:
// no error, no lost dart, nothing left behind.

const OUT = 'e2e-screenshots';
const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const SIZE = { width: 1280, height: 720 };

/** throw at a number: ring 0 double, 1 outer single, 2 triple; 25 is the bull @param {any} page */
const throwAt = (page, n, ring = 1) => (n === 25
  ? page.locator('#sim-board circle').first().dispatchEvent('click')
  : page.locator('#sim-board path').nth(BOARD_ORDER.indexOf(n) * 4 + ring).dispatchEvent('click'));
/** long enough to see the last effect @param {any} page */
const look = (page, ms = 1100) => page.waitForTimeout(ms);
const change = async (/** @type {any} */ page) => { await page.click('#btn-change'); await look(page, 500); };
const missTurn = async (/** @type {any} */ page) => { for (let i = 0; i < 3; i++) await pressMiss(page); await change(page); };
const start = async (/** @type {any} */ page, /** @type {string} */ game, /** @type {number} */ players) => {
  await page.click(`button.game-card[data-game="${game}"]`);
  await page.click(`#player-count button[data-count="${players}"]`);
};

/** @type {Record<string, (page: any) => Promise<void>>} */
const SCENES = {
  // the three moments every game has: a dart lands, a turn ends and the next begins, the results
  async moments(page) {
    await start(page, 'countup', 3);
    await page.click('#rounds button[data-rounds="4"]');
    await page.click('#setup-start');
    await look(page, 1200);
    await throwAt(page, 20, 1); await look(page, 900);
    await throwAt(page, 16, 0); await look(page);
    await throwAt(page, 19, 2); await look(page, 2000);
    await change(page); await look(page, 700);
    await throwAt(page, 25); await look(page);
    await page.locator('#sim-board circle').nth(1).dispatchEvent('click'); await look(page);
    await pressMiss(page); await look(page, 1800);
    await change(page); await look(page, 700);
    for (let i = 0; i < 3; i++) { await throwAt(page, 20, 2); await look(page, 700); }
    await look(page, 1600);
    await change(page);
    for (let i = 0; i < 6; i++) await missTurn(page); // into the last round
    await look(page, 900);
    await missTurn(page); await missTurn(page); await missTurn(page);
    await expect(page.locator('#screen-result')).toHaveClass(/active/);
    await look(page, 5000);
  },
  async cricket(page) {
    await start(page, 'cricket', 2);
    await page.click('#setup-start');
    await look(page, 600);
    await throwAt(page, 20, 2); await look(page);
    await throwAt(page, 20, 1); await look(page);
    await throwAt(page, 19, 0); await look(page);
    await change(page);
    await throwAt(page, 20, 2); await look(page); // closes 20
  },
  async checkout(page) {
    await start(page, '501', 2);
    await page.click('#start-score button[data-score="301"]');
    await page.click('#setup-start');
    for (let i = 0; i < 3; i++) await throwAt(page, 20, 2); // 121 left
    await change(page);
    await missTurn(page);
    await throwAt(page, 20, 2); await look(page, 700); // 61
    await throwAt(page, 20, 2); await look(page, 700); // 1
    await throwAt(page, 20, 2); await look(page); // bust
    await change(page);
    await missTurn(page);
    await throwAt(page, 20, 2); await look(page, 700);
    await throwAt(page, 19, 2); await look(page, 700); // 4
    await throwAt(page, 2, 0); // checkout
    await expect(page.locator('#screen-result')).toHaveClass(/active/);
    await look(page, 3000);
    await expect(page.locator('#result-list .result-row')).toHaveCount(2);
  },
  async chaos(page) {
    await start(page, 'chaos', 2);
    await page.click('#setup-start');
    await look(page, 800);
    for (const n of [20, 5, 11]) { await throwAt(page, n); await look(page, 600); }
    await change(page);
    for (const n of [19, 7]) { await throwAt(page, n); await look(page, 400); }
    await throwAt(page, 3); await look(page, 1800); // everyone threw: the card turns over
    await change(page); await look(page);
  },
  async hotpotato(page) {
    await start(page, 'hotpotato', 3);
    await page.click('#setup-start');
    await look(page, 600);
    for (let i = 0; i < 9 && (await page.locator('.player.out').count()) === 0; i++) {
      const banner = (await page.locator('#banner').textContent()) ?? '';
      const target = /指定區 (\d+|BULL)/.exec(banner)?.[1];
      await throwAt(page, target === 'BULL' ? 25 : Number(target)); // the holder passes; for anyone else it does nothing
      await look(page, 900);
      if ((await page.locator('#darts .dart.filled').count()) < 3 && (await page.locator('#btn-change').textContent())?.startsWith('換人')) {
        while ((await page.locator('#btn-change').textContent())?.startsWith('換人')) await pressMiss(page);
        await look(page, 500);
      }
      await change(page);
    }
    await look(page);
    await expect(page.locator('.player.out')).toHaveCount(1);
  },
  async steal(page) {
    await start(page, 'steal', 3);
    await page.click('#setup-start');
    await look(page, 600);
    await throwAt(page, 20, 1); await look(page, 700);
    await throwAt(page, 20, 1); await look(page, 700);
    await throwAt(page, 20, 1); await look(page, 700);
    await change(page);
    for (let i = 0; i < 3; i++) { await throwAt(page, 20, 2); await look(page, 900); }
    await look(page);
  },
  async balloon(page) {
    await start(page, 'balloon', 2);
    await page.click('#setup-start');
    await look(page, 600);
    const fill = Number(/(\d+)\s*$/.exec((await page.locator('#banner').textContent()) ?? '')?.[1]);
    for (let i = 0; i < 2; i++) { await throwAt(page, fill, 2); await look(page, 800); }
    await throwAt(page, fill, 1); await look(page, 1600); // 10 + 30 + 30 + 10, and 10 for three in a row: nearly full
    await change(page);
    await throwAt(page, 25); // −25 on the first balloon
    await look(page);
    await throwAt(page, 25);
    await look(page);
  },
  async random3(page) {
    await start(page, 'random3', 1);
    await page.click('#setup-start');
    await look(page, 800);
    /** @type {string[]} */
    let names = await page.locator('.target .tname').allTextContents();
    if (!names.length) names = ((await page.locator('#banner').textContent()) ?? '').replace(/目標：|[▶✓✗]/g, '').split('→').map((/** @type {string} */ t) => t.trim());
    for (const n of names) { await throwAt(page, n === 'BULL' ? 25 : Number(n)); await look(page, 700); }
    await look(page);
    await change(page); await look(page);
  },
};

for (const [name, play] of Object.entries(SCENES)) {
  test(`motion: ${name}`, async ({ browser, baseURL }) => {
    test.setTimeout(60_000);
    mkdirSync(OUT, { recursive: true });
    const context = await browser.newContext({ baseURL, viewport: SIZE, recordVideo: { dir: `${OUT}/video`, size: SIZE } });
    await context.addInitScript(() => { Math.random = () => 0.4242; }); // the same game every time
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await play(page);
    expect(errors, 'uncaught page errors').toEqual([]);
    const video = page.video();
    await context.close();
    await video?.saveAs(`${OUT}/motion-${name}.webm`);
    await video?.delete();
  });
}

test('darts and undo in the middle of the effects all count, and the effects clean up', async ({ page }) => {
  await page.goto('/');
  await start(page, 'countup', 2);
  await page.click('#setup-start');
  // three triples in one go, while the first one's effects have only just begun
  await page.evaluate(() => {
    const t20 = document.querySelectorAll('#sim-board path')[2];
    for (let i = 0; i < 3; i++) t20.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await expect(page.locator('#players .pscore').first()).toHaveText('180');
  await pressUndo(page);
  await expect(page.locator('#players .pscore').first()).toHaveText('120');
  await throwAt(page, 20, 2);
  await page.click('#btn-change'); // taps go straight through the effect layer
  await expect(page.locator('#players .player').nth(1)).toHaveClass(/current/);
  await throwAt(page, 20, 1);
  await expect(page.locator('#players .pscore').nth(1)).toHaveText('20');
  await expect(page.locator('#fx > *')).toHaveCount(0, { timeout: 6000 });
});

test('each dart lights its own area and calls its name; the turn ends with its total, then the next player is called', async ({ page }) => {
  await page.setViewportSize(SIZE);
  await page.goto('/');
  await start(page, 'countup', 2);
  await page.click('#setup-start');
  await expect(page.locator('.fx-band')).toContainText('P1 上場');
  await throwAt(page, 20, 2);
  await expect(page.locator('.fx-call.triple')).toHaveText(/TRIPLE\s*T20/);
  await expect(page.locator('.fx-lit .seg[data-key="20-triple"]')).toHaveCount(1);
  await throwAt(page, 16, 3);
  await expect(page.locator('.fx-lit .seg[data-key="16-single-inner"]')).toHaveCount(1);
  await throwAt(page, 1, 1);
  await expect(page.locator('.fx-total')).toHaveText('本回合 +77');
  await page.click('#btn-change');
  await expect(page.locator('.fx-band')).toContainText('P2 上場');
  await expect(page.locator('.fx-band')).not.toContainText('ROUND'); // still the same round
  // undo back into P1's turn, then finish it again: the total still counts from where P1 began
  await pressUndo(page); await pressUndo(page);
  await throwAt(page, 5, 1);
  await expect(page.locator('.fx-total')).toHaveText('本回合 +81');
});

test('a piece that starts later is not on screen before its turn', async ({ page }) => {
  await page.setViewportSize(SIZE);
  await page.goto('/');
  await start(page, 'countup', 2);
  await page.click('#setup-start');
  const waiting = await page.evaluate(() => {
    const t20 = document.querySelectorAll('#sim-board path')[2];
    for (let i = 0; i < 3; i++) t20.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return [...document.querySelectorAll('#fx > *')]
      .filter((el) => el.getAnimations()[0]?.effect?.getComputedTiming().progress === null)
      .map((el) => `${el.className} ${getComputedStyle(el).opacity}`);
  });
  expect(waiting.some((w) => w.startsWith('fx-total')), 'the turn total waits for the last dart').toBeTruthy();
  expect(waiting.filter((w) => !w.endsWith(' 0'))).toEqual([]);
});

test('Chaos: hints and calls never move the on-screen board while someone is aiming at it', async ({ page }) => {
  await page.setViewportSize(SIZE);
  await page.goto('/');
  await start(page, 'chaos', 2);
  await page.click('#setup-start');
  const board = () => page.locator('#sim-board svg').boundingBox();
  const before = await board();
  for (const n of [20, 5, 11]) {
    await throwAt(page, n);
    expect(await board(), `after a dart at ${n}`).toEqual(before);
  }
  await expect(page.locator('#hint'), 'the line under the darts is not behind the buttons').toBeInViewport({ ratio: 1 });
  const hint = await page.locator('#hint').boundingBox();
  const buttons = await page.locator('#btn-change').boundingBox();
  expect(hint && buttons && hint.y + hint.height <= buttons.y + 1).toBeTruthy();
});

test('Balloon Pop at 720p: darts and rules stay clear of the bottom buttons', async ({ page }) => {
  await page.setViewportSize(SIZE);
  await page.goto('/');
  await start(page, 'balloon', 2);
  await page.click('#setup-start');
  await expect(page.locator('#hint')).not.toBeEmpty();
  const hint = await page.locator('#hint').boundingBox();
  const buttons = await page.locator('#btn-change').boundingBox();
  expect(hint && buttons && hint.y + hint.height <= buttons.y + 1, `hint ${JSON.stringify(hint)} buttons ${JSON.stringify(buttons)}`).toBeTruthy();
});

test('leaving during the confetti: the buttons work at once and nothing falls on the menu', async ({ page }) => {
  await page.goto('/');
  await start(page, '501', 2);
  await page.click('#start-score button[data-score="301"]');
  await page.click('#setup-start');
  for (let i = 0; i < 3; i++) await throwAt(page, 20, 2);
  await page.click('#btn-change');
  for (let i = 0; i < 3; i++) await pressMiss(page);
  await page.click('#btn-change');
  await throwAt(page, 20, 2); await throwAt(page, 19, 2); await throwAt(page, 2, 0);
  await expect(page.locator('#screen-result')).toHaveClass(/active/);
  await expect(page.locator('#champion-name')).toHaveText('P1');
  await expect(page.locator('#fx .fx-confetti')).not.toHaveCount(0);
  await page.click('#result-again');
  await expect(page.locator('#screen-game')).toHaveClass(/active/);
  await expect(page.locator('#fx > *')).toHaveCount(0);
});

test('less motion asked for: no effects, everything still readable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await start(page, 'countup', 1);
  await page.click('#setup-start');
  for (let i = 0; i < 3; i++) await throwAt(page, 20, 2);
  await expect(page.locator('#players .pscore').first()).toHaveText('180');
  await expect(page.locator('#announce')).toHaveText('180!');
  await expect(page.locator('#fx > *')).toHaveCount(0);
});

for (const [width, height, label] of [[1280, 720, '720p'], [1920, 1080, '1080p']]) {
  test(`screenshots ${label}: targets, rule card, marks and the champion`, async ({ page }) => {
    await page.setViewportSize({ width: Number(width), height: Number(height) });
    await page.addInitScript(() => { Math.random = () => 0.4242; });
    await page.goto('/');
    const shot = (/** @type {string} */ name) => page.screenshot({ path: `${OUT}/look-${name}-${label}.png`, animations: 'disabled' });
    for (const [game, players] of /** @type {[string, number][]} */ ([['targetrush', 4], ['chaos', 6], ['hotpotato', 6], ['balloon', 4]])) {
      await start(page, game, players);
      await page.click('#setup-start');
      await throwAt(page, 20, 1);
      await throwAt(page, 5, 1);
      await shot(game);
      await page.click('#game-quit');
      await page.click('#resume-drop');
    }
    await start(page, 'cricket', 4);
    await page.click('#teams button[data-teams="1"]');
    await page.click('#setup-start');
    await throwAt(page, 20, 2);
    await throwAt(page, 19, 0);
    await shot('cricket-2v2');
    await page.click('#game-quit');
    await page.click('#resume-drop');
    await start(page, '501', 4);
    await page.click('#start-score button[data-score="301"]');
    await page.click('#setup-start');
    for (let i = 0; i < 3; i++) await throwAt(page, 20, 2);
    await page.click('#btn-change');
    for (let p = 0; p < 3; p++) {
      for (let i = 0; i < 3; i++) await pressMiss(page);
      await page.click('#btn-change');
    }
    await shot('checkout-range');
    await throwAt(page, 20, 2); await throwAt(page, 19, 2); await throwAt(page, 2, 0);
    await expect(page.locator('#screen-result')).toHaveClass(/active/);
    await shot('result');
  });
}

// Not a pass / fail: CI machines vary too much. The numbers go into the artifact, to compare
// one version with the next. The CPU is slowed down 6x, roughly towards a Pi 3B.
test('frame times during the busiest moments, with a slowed-down CPU', async ({ page }) => {
  await page.setViewportSize(SIZE);
  await page.goto('/');
  await start(page, 'countup', 4);
  await page.click('#setup-start');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const frames = await page.evaluate(async () => {
    /** @type {number[]} */
    const gaps = [];
    let last = performance.now();
    let running = true;
    const loop = (/** @type {number} */ t) => { gaps.push(t - last); last = t; if (running) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    const t20 = document.querySelectorAll('#sim-board path')[2];
    for (let i = 0; i < 3; i++) {
      t20.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
    }
    await new Promise((r) => setTimeout(r, 2500));
    running = false;
    return gaps.slice(1).sort((a, b) => a - b);
  });
  const at = (/** @type {number} */ q) => Math.round(frames[Math.min(frames.length - 1, Math.floor(frames.length * q))] * 10) / 10;
  const report = { frames: frames.length, medianMs: at(0.5), p95Ms: at(0.95), worstMs: at(1), over50ms: frames.filter((g) => g > 50).length };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/motion-frames.json`, JSON.stringify(report, null, 2));
  console.log('frame times (CPU 6x slower):', JSON.stringify(report));
  await expect(page.locator('#players .pscore').first()).toHaveText('180');
});
