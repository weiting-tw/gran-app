import { test, expect } from '@playwright/test';

/** @typedef {import('@playwright/test').WebSocketRoute} WebSocketRoute */

test('touch: taps start a game, the bull scores, a quick double tap does not skip the change confirm', async ({ page }) => {
  await page.goto('/?mode=sim');
  if (await page.locator('#conn').isVisible()) await page.tap('#conn-close');
  await page.tap('button.game-card[data-game="countup"]');
  await page.tap('#player-count button[data-count="2"]');
  await page.tap('#rounds button[data-rounds="4"]');
  await page.tap('#setup-start');
  await page.locator('#sim-board circle').nth(1).tap(); // double bull, drawn on top of the bull
  await expect(page.locator('#players .pscore').first()).toHaveText('50');

  await page.tap('#btn-change');
  await page.tap('#btn-change'); // same tap bounced: still asks to confirm
  await expect(page.locator('#hint')).toContainText('再按一次換人');
  await expect(page.locator('.dart.filled')).toHaveCount(1);
  await page.waitForTimeout(450);
  await page.tap('#btn-change'); // a real second press: misses fill in, turn ends
  await expect(page.locator('.dart.filled')).toHaveCount(3);
  await expect(page.locator('.dart.miss')).toHaveCount(2);

  // MISS / UNDO are folded behind "⋯"; one UNDO takes back the change and its two misses
  await expect(page.locator('#btn-undo')).toBeHidden();
  await page.tap('#btn-more');
  await page.tap('#btn-undo');
  await expect(page.locator('.dart.filled')).toHaveCount(1);
  await expect(page.locator('#players .pscore').first()).toHaveText('50');
  await page.tap('#btn-more');
  await expect(page.locator('#btn-undo')).toBeHidden();
});

test('bridge: board hits score; losing the board or the bridge freezes the game until it is back', async ({ page }) => {
  /** @type {WebSocketRoute[]} */
  const links = [];
  let boardUp = true;
  await page.routeWebSocket(/:8765/, (ws) => {
    links.push(ws);
    ws.onMessage(() => {}); // ping / history: nothing to answer in this test
    ws.send(JSON.stringify({ type: 'board', connected: boardUp }));
  });
  const bridge = () => links[links.length - 1];
  await page.goto('/');
  await expect(page.locator('#board-status')).toHaveText('鏢板已連線（Pi 橋接）');
  await expect(page.locator('#sim-panel'), 'the on-screen board steps aside for the real one').toBeHidden();

  await page.tap('button.game-card[data-game="countup"]');
  await page.tap('#player-count button[data-count="1"]');
  await page.tap('#setup-start');
  bridge().send(JSON.stringify({ type: 'hit', section: 20, segType: 'triple' }));
  await expect(page.locator('#players .pscore').first()).toHaveText('60');

  bridge().send(JSON.stringify({ type: 'board', connected: false }));
  await expect(page.locator('#freeze')).toBeVisible();
  await expect(page.locator('#freeze-title')).toHaveText('鏢板斷線');
  bridge().send(JSON.stringify({ type: 'board', connected: true }));
  await expect(page.locator('#freeze')).toBeHidden();

  // the bridge program itself goes away, then comes back on its own
  await bridge().close();
  await expect(page.locator('#freeze')).toBeVisible();
  await expect(page.locator('#freeze-title')).toHaveText('橋接程式斷線');
  await expect(page.locator('#freeze')).toBeHidden({ timeout: 10_000 });
  await expect(page.locator('#players .pscore').first()).toHaveText('60'); // nothing lost
});
