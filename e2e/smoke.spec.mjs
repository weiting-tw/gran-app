import { test, expect } from '@playwright/test';

// Sim board paths per number (BOARD_ORDER, 20 first): double, outer single, triple, inner single.
const T20 = 2;

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.errors = errors;
  await page.goto('/');
});

test.afterEach(async ({ page }) => {
  expect(page.errors, 'uncaught page errors').toEqual([]);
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
  await page.click('#btn-undo');
  await expect(remaining).toHaveText('121');
});

test('quitting right after the game ends does not crash', async ({ page }) => {
  await page.click('button.game-card[data-game="countup"]');
  await page.click('#player-count button[data-count="1"]');
  await page.click('#rounds button[data-rounds="4"]');
  await page.click('#setup-start');
  for (let round = 1; round <= 4; round++) {
    for (let i = 0; i < 3; i++) await page.click('#btn-miss');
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

  await page.click('#game-quit');
  await expect(page.locator('#resume-bar')).toBeHidden();
});
