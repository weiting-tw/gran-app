import { test, expect } from '@playwright/test';
import { pressMiss, pressUndo } from './game-helpers.mjs';

// Sim board paths per number (BOARD_ORDER, 20 first): double, outer single, triple, inner single.
const T20 = 2;

/** uncaught page errors per test page */
const pageErrors = new WeakMap();

test.beforeEach(async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  pageErrors.set(page, errors);
  await page.goto('/');
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page), 'uncaught page errors').toEqual([]);
});

/** @param {import('@playwright/test').Page} page @param {number} index */
const simHit = (page, index) => page.locator('#sim-board path').nth(index).dispatchEvent('click');

test('Count Up solo: 180 then finish 4 rounds to the result screen', async ({ page }) => {
  await page.click('button.game-card[data-game="countup"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#rounds button[data-rounds="4"]');
  await page.click('#setup-start');
  await expect(page.locator('#screen-game')).toHaveClass(/active/);

  for (let i = 0; i < 3; i++) await simHit(page, T20);
  await expect(page.locator('#players .pscore').first()).toHaveText('180');
  await expect(page.locator('#hint')).toContainText('180 分');
  await page.click('#btn-change');

  for (let round = 2; round <= 4; round++) {
    await expect(page.locator('#round-label')).toHaveText(`ROUND ${round} / 4`);
    await page.click('#btn-change'); // early change asks for confirmation
    await expect(page.locator('#hint')).toContainText('再按一次換人');
    await page.waitForTimeout(450); // a double tap within 400ms counts as one press
    await page.click('#btn-change'); // confirmed: fills 3 misses, ends turn
    await page.click('#btn-change'); // next player
  }

  await expect(page.locator('#screen-result')).toHaveClass(/active/);
  await expect(page.locator('#result-list')).toContainText('180');
});

test('301: deduct, checkout hint, undo restores', async ({ page }) => {
  await page.click('button.game-card[data-game="501"]');
  await page.click('#start-score button[data-score="301"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#setup-start');

  const remaining = page.locator('#players .pscore').first();
  for (let i = 0; i < 3; i++) await simHit(page, T20);
  await expect(remaining).toHaveText('121');
  await page.click('#btn-change'); // round 2, 121 left: inside checkout range
  await expect(page.locator('#hint')).toContainText('Checkout 路線');

  await simHit(page, T20);
  await expect(remaining).toHaveText('61');
  await pressUndo(page);
  await expect(remaining).toHaveText('121');
});

test('quitting right after the game ends does not crash', async ({ page }) => {
  await page.click('button.game-card[data-game="countup"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#rounds button[data-rounds="4"]');
  await page.click('#setup-start');
  for (let round = 1; round <= 4; round++) {
    for (let i = 0; i < 3; i++) await pressMiss(page);
    await page.click('#btn-change');
  }
  await page.click('#game-quit');
  await page.waitForTimeout(1200); // past the 900ms result delay
  await expect(page.locator('#screen-menu')).toHaveClass(/active/);
});

test('a reload mid-game offers to resume with the same scores', async ({ page }) => {
  await page.click('button.game-card[data-game="501"]');
  await page.click('#start-score button[data-score="301"]');
  await page.click('#player-count button[data-count="2"]');
  await page.click('#setup-start');
  await simHit(page, T20);
  await simHit(page, T20);
  await expect(page.locator('#players .pscore').first()).toHaveText('181');

  await page.reload();
  await expect(page.locator('#resume-bar')).toBeVisible();
  await expect(page.locator('#resume-text')).toContainText('301');
  await page.click('#resume-go');
  await expect(page.locator('#players .pscore').first()).toHaveText('181');
  await expect(page.locator('#darts .dart.filled')).toHaveCount(2);

  // 結束 keeps the game: a toast says so, and the menu offers it again
  await page.click('#game-quit');
  await expect(page.locator('#toast')).toContainText('自動暫存');
  await expect(page.locator('#resume-bar')).toBeVisible();
  await page.click('#resume-drop');
  await expect(page.locator('#resume-bar')).toBeHidden();
});

const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** sim board path index for a number and ring (0 double, 1 outer single, 2 triple, 3 inner single) */
const pathFor = (n, ring) => BOARD_ORDER.indexOf(n) * 4 + ring;

test('Balloon Pop: fill the balloon, bull opens the target picker', async ({ page }) => {
  await page.click('button.game-card[data-game="balloon"]');
  await expect(page.locator('#player-count button[data-count="1"]')).toBeHidden(); // min 2 players
  await page.click('#player-count button[data-count="3"]');
  await page.click('#setup-start');

  const banner = await page.locator('#banner').textContent();
  const fill = Number(/(\d+)\s*$/.exec(banner ?? '')?.[1]);
  await simHit(page, pathFor(fill, 2)); // triple: +30
  await expect(page.locator('#players .pscore').first()).toHaveText('40');
  await expect(page.locator('#players .meter-fill')).toHaveCount(3);

  await page.locator('#sim-board circle').first().dispatchEvent('click'); // BULL
  await expect(page.locator('#picker')).toBeVisible();
  await page.locator('#picker-options button').nth(1).click(); // P3 (10 - 25 -> popped)
  await expect(page.locator('#picker')).toBeHidden();
  await expect(page.locator('#players .player').nth(2)).toHaveClass(/out/);
});

test('Queue King: register, play a bout, loser goes to the back of the line', async ({ page }) => {
  await page.click('#open-queue');
  for (const name of ['Amy', 'Ben', 'Cat']) {
    await page.fill('#queue-name', name);
    await page.click('#queue-add');
  }
  await expect(page.locator('#queue-roster .queue-row')).toHaveCount(3);
  await page.click('#queue-start');
  await expect(page.locator('#queue-strip')).toContainText('擂台第 1 場');

  // Count Up 4 rounds: Amy hits T20 once, everyone else misses
  await simHit(page, T20);
  for (let i = 0; i < 2; i++) await pressMiss(page);
  await page.click('#btn-change');
  for (let i = 0; i < 7; i++) {
    for (let d = 0; d < 3; d++) await pressMiss(page);
    await page.click('#btn-change');
  }
  await expect(page.locator('#screen-result')).toHaveClass(/active/);
  await expect(page.locator('#queue-next-text')).toContainText('Amy 守住擂台');
  await expect(page.locator('#queue-next-text')).toContainText('Amy vs Cat');

  await page.click('#queue-roster-btn');
  await expect(page.locator('#queue-roster .queue-row').nth(2)).toContainText('Ben');
  await page.click('#queue-end');
  await expect(page.locator('#result-title')).toHaveText('👑 擂台總結');
  await expect(page.locator('#result-list .result-row').first()).toContainText('Amy');
});

test('Cricket: marks table, triple opens and overflow scores', async ({ page }) => {
  await page.click('button.game-card[data-game="cricket"]');
  await page.click('#player-count button[data-count="2"]');
  await page.click('#setup-start');
  await expect(page.locator('#game-table tr')).toHaveCount(8); // header + 7 targets
  await simHit(page, pathFor(20, 2)); // T20: open
  await expect(page.locator('#game-table tr').nth(1).locator('td').first()).toHaveText('Ⓧ');
  await simHit(page, pathFor(20, 1)); // S20: +20
  await expect(page.locator('#players .pscore').first()).toHaveText('20');
});

test('Random 3: banner shows three targets and marks the first throw', async ({ page }) => {
  await page.click('button.game-card[data-game="random3"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#setup-start');
  await expect(page.locator('#banner')).toContainText('目標：▶');
  await expect(page.locator('#round-label')).toHaveText('ROUND 1 / 6'); // game default, not Count Up's 8
  await pressMiss(page);
  await expect(page.locator('#banner')).toContainText('✗');
});

test('Target Rush: banner shows the three targets of the turn', async ({ page }) => {
  await page.click('button.game-card[data-game="targetrush"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#setup-start');
  await expect(page.locator('#banner')).toContainText('目標：▶');
  await expect(page.locator('#round-label')).toHaveText('ROUND 1 / 4');
});

test('Steal: a triple robs the richest opponent', async ({ page }) => {
  await page.click('button.game-card[data-game="steal"]');
  await page.click('#player-count button[data-count="2"]');
  await page.click('#setup-start');
  await simHit(page, T20);
  await expect(page.locator('#players .pscore').nth(0)).toHaveText('320');
  await expect(page.locator('#players .pscore').nth(1)).toHaveText('140');
});

test('Hot Potato: the bomb counts turns, not seconds; nothing shows how many are left', async ({ page }) => {
  await page.click('button.game-card[data-game="hotpotato"]');
  await expect(page.locator('#player-count button[data-count="2"]')).toBeHidden(); // min 3
  await page.click('#player-count button[data-count="3"]');
  await page.click('#setup-start');
  await expect(page.locator('#banner')).toContainText('指定區');
  await expect(page.locator('#banner')).not.toContainText('秒');
  await expect(page.locator('#btn-pause'), 'no clock, so nothing to pause').toBeHidden();
  // play turns of misses until somebody blows up
  for (let i = 0; i < 8 && (await page.locator('.player.out').count()) === 0; i++) {
    for (let d = 0; d < 3; d++) await pressMiss(page);
    await page.click('#btn-change');
  }
  await expect(page.locator('.player.out')).toHaveCount(1);
});

test('Chaos: the rule card stays face down, hints come dart by dart, the card turns over after everyone threw', async ({ page }) => {
  await page.click('button.game-card[data-game="chaos"]');
  await page.click('#player-count button[data-count="2"]');
  await page.click('#setup-start');
  await expect(page.locator('#banner')).toContainText('本回合規則：？');
  await pressMiss(page);
  await expect(page.locator('#banner')).toContainText('提示：');
  await pressMiss(page);
  await pressMiss(page);
  await expect(page.locator('#hint')).toContainText('翻牌後公布');
  await page.click('#btn-change');
  for (let d = 0; d < 3; d++) await pressMiss(page);
  await expect(page.locator('#banner')).not.toContainText('？');
});



test('finished games land on the leaderboard (no bridge: local history)', async ({ page }) => {
  await page.click('button.game-card[data-game="countup"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#rounds button[data-rounds="4"]');
  await page.click('#setup-start');
  for (let i = 0; i < 3; i++) await simHit(page, T20);
  await page.click('#btn-change');
  for (let round = 2; round <= 4; round++) {
    for (let d = 0; d < 3; d++) await pressMiss(page);
    await page.click('#btn-change');
  }
  await expect(page.locator('#screen-result')).toHaveClass(/active/);
  await page.click('#result-menu');
  await page.click('#open-board');
  await expect(page.locator('#board-content')).toContainText('Count Up 4 回合');
  await expect(page.locator('#board-content')).toContainText('180');
  await page.reload();
  await page.click('#open-board');
  await expect(page.locator('#board-content')).toContainText('180'); // kept across reloads
});

/** Stand-in for the browser's Web Bluetooth: one fake GranBoard; window.__boardSend('3.4@') fires a hit. */
async function fakeBluetooth(page) {
  await page.addInitScript(() => {
    /** @type {Function[]} */
    const listeners = [];
    const notify = {
      properties: { notify: true }, value: /** @type {DataView | null} */ (null),
      addEventListener: (/** @type {string} */ _t, /** @type {Function} */ f) => listeners.push(f),
      startNotifications: async () => {},
    };
    const gatt = {
      connected: false,
      async connect() {
        gatt.connected = true;
        return { getPrimaryService: async () => ({ getCharacteristics: async () => [notify] }) };
      },
      disconnect() { gatt.connected = false; },
    };
    const device = { name: 'Fake GranBoard', gatt, addEventListener() {} };
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => device } });
    /** @type {any} */ (window).__boardSend = (/** @type {string} */ s) => {
      notify.value = new DataView(new Uint8Array([...s].map((c) => c.charCodeAt(0))).buffer);
      listeners.forEach((f) => f());
    };
  });
  await page.reload();
}

test('connection settings: Bluetooth straight to the board scores real hits', async ({ page }) => {
  await fakeBluetooth(page);
  await page.click('#conn-open');
  await expect(page.locator('#conn')).toBeVisible();
  await page.click('#conn-modes button[data-mode="bluetooth"]');
  await page.click('#conn-bt-connect');
  await expect(page.locator('#board-status')).toHaveText('鏢板已連線（藍牙：Fake GranBoard）');
  await page.click('#conn-close');

  await page.click('button.game-card[data-game="countup"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#rounds button[data-rounds="4"]');
  await page.click('#setup-start');
  await page.evaluate(() => /** @type {any} */ (window).__boardSend('3.4@')); // T20
  await page.evaluate(() => /** @type {any} */ (window).__boardSend('4.0@')); // double bull
  await expect(page.locator('#players .pscore').first()).toHaveText('110');

  await page.reload(); // the choice is remembered
  await page.click('#conn-open');
  await expect(page.locator('#conn-modes button[data-mode="bluetooth"]')).toHaveClass(/selected/);
});

test('connection settings: bad bridge address gets a clear hint, sim mode needs no board', async ({ page }) => {
  await page.click('#conn-open');
  await page.click('#conn-modes button[data-mode="bridge"]');
  await page.fill('#conn-url', 'http://not-a-socket');
  await page.click('#conn-url-save');
  await expect(page.locator('#conn-hint')).toContainText('ws://192.168.1.20:8765');
  await page.fill('#conn-url', 'ws://192.168.1.20:8765');
  await page.click('#conn-url-save');
  await expect(page.locator('#conn-hint')).toContainText('--allow-origin http://127.0.0.1:4173');
  await page.click('#conn-modes button[data-mode="sim"]');
  await expect(page.locator('#board-status')).toHaveText('模擬模式');
});

// Screens attached to the CI run (artifact "ui-screenshots") for the PR template's before/after shots.
/** @type {[number, number, string][]} */
const SHOT_SIZES = [[1280, 720, '720p'], [1920, 1080, '1080p'], [360, 740, 'phone'], [740, 360, 'phone-landscape'], [820, 1180, 'tablet']];
for (const [w, h, name] of SHOT_SIZES) {
  test(`screenshots ${name}: menu, game and connection settings`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: `e2e-screenshots/menu-${name}.png` });
    await page.click('button.game-card[data-game="cricket"]');
    await page.click('#player-count button[data-count="4"]');
    await page.click('#setup-start');
    await page.screenshot({ path: `e2e-screenshots/game-${name}.png` });
    await page.click('#game-quit');
    await page.click('#conn-open');
    await page.click('#conn-modes button[data-mode="bluetooth"]');
    await expect(page.locator('#conn')).toBeVisible();
    await page.screenshot({ path: `e2e-screenshots/connection-${name}.png` });
  });
}

test('the header stays small; the on-screen board is switched in the connection settings', async ({ page }) => {
  await expect(page.locator('header button')).toHaveCount(2); // connection chip + sound
  await page.click('#conn-open');
  await page.uncheck('#sim-show');
  await page.click('#conn-close');
  await page.click('button.game-card[data-game="countup"]');
  await page.click('#setup-start');
  await expect(page.locator('#sim-panel')).toBeHidden();
  await page.click('#conn-open');
  await page.check('#sim-show');
  await page.click('#conn-close');
  await expect(page.locator('#sim-panel')).toBeVisible();
});

test('in a game: game background, mode colour per category, back to the top of the menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  /** how far the page or the visible screen is scrolled */
  const scrolled = () => page.evaluate(() => (document.scrollingElement?.scrollTop ?? 0)
    + (document.querySelector('.screen.active')?.scrollTop ?? 0));
  for (const [game, category] of [['cricket', 'classic'], ['steal', 'battle'], ['balloon', 'arcade'], ['hotpotato', 'party'], ['random3', 'skill']]) {
    await page.locator(`button.game-card[data-game="${game}"]`).scrollIntoViewIfNeeded();
    await page.click(`button.game-card[data-game="${game}"]`);
    await page.click('#setup-start');
    await expect(page.locator('body')).toHaveClass(/in-game/);
    await expect(page.locator('#screen-game')).toHaveAttribute('data-category', category);
    await page.click('#game-quit');
    await expect(page.locator('#screen-menu')).toHaveClass(/active/);
    await expect(page.locator('body')).not.toHaveClass(/in-game/);
    expect(await scrolled(), `menu scrolled back to the top after ${game}`).toBe(0);
    await page.click('#resume-drop');
  }
});

test('sound can be muted, and stays muted after a reload', async ({ page }) => {
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'false');
  await page.click('#mute');
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  // hits with sound muted (and without) never throw
  await page.click('button.game-card[data-game="countup"]');
  await page.click('#setup-start');
  await simHit(page, T20);
  await page.click('#mute');
  await simHit(page, T20);
  await expect(page.locator('#players .pscore').first()).toHaveText('120');
});

test('an empty leaderboard points to the games; connection settings use plain wording', async ({ page }) => {
  await page.click('#open-board');
  await expect(page.locator('#board-empty')).toBeVisible();
  await expect(page.locator('#screen-board h1')).toHaveText('排行榜'); // the trophy picture, no 🏆 too
  await page.click('#board-go');
  await expect(page.locator('#screen-menu')).toHaveClass(/active/);

  await page.click('#conn-open');
  await page.click('#conn-modes button[data-mode="bridge"]');
  await expect(page.locator('#conn-bridge-note')).toContainText('ws://localhost:8765');
  expect(await page.locator('#conn').innerText()).not.toContain('點這裡');
  expect(await page.locator('header').innerText()).not.toContain('點這裡');
});

test('addresses in the connection settings never break in the middle', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#conn-open');
  await page.click('#conn-modes button[data-mode="bridge"]');
  const codes = page.locator('#conn-bridge-note code');
  await expect(codes.first()).toBeVisible();
  for (const code of await codes.all()) {
    const lines = await code.evaluate((el) => el.getClientRects().length);
    expect(lines, `${await code.textContent()} on one line`).toBe(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll').toBe(true);
});

test('a long rule hint is not squeezed into a thin column beside the darts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 937 });
  await page.click('button.game-card[data-game="hotpotato"]');
  await page.click('#setup-start');
  const hint = await page.locator('#hint').boundingBox();
  expect(hint && hint.width >= 300, `hint is ${hint?.width}px wide`).toBeTruthy();
  await expect(page.locator('body')).toHaveCSS('background-size', /cover/);
});
