import { test, expect } from '@playwright/test';
import { pressMiss } from './game-helpers.mjs';

// Issue #31: every option on the setup screen reaches the game it belongs to.

const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** throw at a number: ring 0 double, 1 outer single, 2 triple */
const throwAt = (page, n, ring) => page.locator('#sim-board path').nth(BOARD_ORDER.indexOf(n) * 4 + ring).dispatchEvent('click');

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('each game shows only its own options', async ({ page }) => {
  const rows = ['#rounds-row', '#start-score-row', '#legs-row', '#double-out-row', '#teams-row', '#lenient-row', '#advanced-row'];
  /** @type {Record<string, string[]>} */
  const expected = {
    countup: ['#rounds-row'],
    501: ['#start-score-row', '#legs-row', '#double-out-row'],
    cricket: [], // 2v2 appears with 4 players
    random3: ['#lenient-row'],
    targetrush: ['#advanced-row'],
    steal: [],
  };
  for (const [game, shown] of Object.entries(expected)) {
    await page.click(`button.game-card[data-game="${game}"]`);
    await page.click('#player-count button[data-count="2"]');
    for (const row of rows) {
      if (shown.includes(row)) await expect(page.locator(row), `${game} ${row}`).toBeVisible();
      else await expect(page.locator(row), `${game} ${row}`).toBeHidden();
    }
    await page.click('#setup-back');
  }
});

test('01 first to 2 legs: the first checkout starts leg 2 with the other player', async ({ page }) => {
  await page.click('button.game-card[data-game="501"]');
  await page.click('#start-score button[data-score="301"]');
  await page.click('#legs button[data-legs="2"]');
  await page.click('#player-count button[data-count="2"]');
  await page.click('#setup-start');
  await expect(page.locator('#round-label')).toContainText('第 1 局');
  for (let i = 0; i < 3; i++) await throwAt(page, 20, 2); // 301 - 180 = 121
  await page.click('#btn-change');
  for (let i = 0; i < 3; i++) await pressMiss(page);
  await page.click('#btn-change');
  await throwAt(page, 20, 2); // 61
  await throwAt(page, 19, 2); // 4
  await throwAt(page, 2, 0); // 0: leg 1
  await expect(page.locator('#hint')).toContainText('P1 拿下第 1 局');
  await page.click('#btn-change');
  await expect(page.locator('#round-label')).toContainText('第 2 局');
  await expect(page.locator('#players .pscore')).toHaveText(['301', '301']);
  await expect(page.locator('#players .player').nth(1)).toHaveClass(/current/);
});

test('Cricket 2v2: offered with 4 players, two columns, shared points', async ({ page }) => {
  await page.click('button.game-card[data-game="cricket"]');
  await page.click('#player-count button[data-count="4"]');
  await page.click('#teams button[data-teams="1"]');
  await expect(page.locator('#teams-note')).toBeVisible();
  await page.click('#setup-start');
  await expect(page.locator('#game-table tr').first().locator('th')).toHaveText(['', 'P1＋P3', 'P2＋P4']);
  await throwAt(page, 20, 2);
  await throwAt(page, 20, 1);
  await expect(page.locator('#players .pscore')).toHaveText(['20', '0', '20', '0']);
  await expect(page.locator('#players .badge').first()).toContainText('A 隊');
});

test('Random 3 strict and Target Rush advanced say so in the rules line', async ({ page }) => {
  await page.click('button.game-card[data-game="random3"]');
  await page.uncheck('#lenient');
  await page.click('#setup-start');
  await expect(page.locator('#hint')).not.toContainText('相鄰');
  await page.click('#game-quit');

  await page.click('button.game-card[data-game="targetrush"]');
  await page.check('#advanced');
  await page.click('#setup-start');
  await expect(page.locator('#hint')).toContainText('BULL 25/50');
});

test('Queue King can play Balloon Pop bouts', async ({ page }) => {
  await page.click('#open-queue');
  await page.click('#queue-game button[data-game="balloon"]');
  for (const name of ['Amy', 'Ben', 'Cat']) {
    await page.fill('#queue-name', name);
    await page.click('#queue-add');
  }
  await page.click('#queue-start');
  await expect(page.locator('#queue-strip')).toContainText('擂台第 1 場');
  await expect(page.locator('#banner')).toContainText('灌氣區');
  await expect(page.locator('#players .meter-fill')).toHaveCount(2);
  // DBULL (-50) on the only opponent pops them: Amy holds the stage
  await page.locator('#sim-board circle').nth(1).dispatchEvent('click');
  await expect(page.locator('#screen-result')).toHaveClass(/active/);
  await expect(page.locator('#queue-next-text')).toContainText('Amy 守住擂台');
});
