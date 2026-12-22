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
  await expect(page.locator('.fx-call.triple'), 'with the on-screen board away, the call is made at the dart').toBeInViewport();
  await expect(page.locator('.fx-lit')).toHaveCount(0);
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

test('board test mode: every signal shows the area it was read as, unknown ones show their raw value, nothing scores', async ({ page }) => {
  /** @type {WebSocketRoute[]} */
  const links = [];
  await page.routeWebSocket(/:8765/, (ws) => {
    links.push(ws);
    ws.onMessage(() => {});
    ws.send(JSON.stringify({ type: 'board', connected: true }));
  });
  const bridge = () => links[links.length - 1];
  await page.goto('/');
  await expect(page.locator('#board-status')).toHaveText('鏢板已連線（Pi 橋接）');
  await page.tap('#conn-open');
  await page.tap('#conn-test');
  await expect(page.locator('#screen-boardtest')).toHaveClass(/active/);
  await expect(page.locator('#bt-progress')).toContainText('已測 0 / 82 格');

  // inner and outer single of 20 are told apart and light up their own area
  bridge().send(JSON.stringify({ type: 'hit', section: 20, segType: 'single', raw: '51-46-51-64' }));
  await expect(page.locator('#bt-last')).toHaveText('內圈單倍 20');
  await expect(page.locator('#bt-raw')).toHaveText('原始值 51-46-51-64');
  await expect(page.locator('#bt-board [data-key="20-single-inner"]')).toHaveClass(/lit/);
  bridge().send(JSON.stringify({ type: 'hit', section: 20, segType: 'single', raw: '51-46-53-64' }));
  await expect(page.locator('#bt-last')).toHaveText('外圈單倍 20');
  await expect(page.locator('#bt-board [data-key="20-single-outer"]')).toHaveClass(/lit/);
  await expect(page.locator('#bt-board [data-key="20-single-inner"]')).toHaveClass(/tested/);
  await expect(page.locator('#bt-progress')).toContainText('已測 2 / 82 格');

  // a signal the table doesn't know: shown with its raw value, logged in red
  bridge().send(JSON.stringify({ type: 'unknown', raw: '1-2-3-4' }));
  await expect(page.locator('#bt-last')).toHaveText('不認識的訊號：1-2-3-4');
  await expect(page.locator('#bt-log li.unknown')).toContainText('1-2-3-4');

  // RESET key is only logged
  bridge().send(JSON.stringify({ type: 'changePlayer', raw: '66-84-78-64' }));
  await expect(page.locator('#bt-last')).toHaveText('RESET 鍵');
  await expect(page.locator('#bt-log li')).toHaveCount(4);

  await page.tap('#bt-clear');
  await expect(page.locator('#bt-progress')).toContainText('已測 0 / 82 格');
  await page.tap('#bt-exit');
  await expect(page.locator('#screen-menu')).toHaveClass(/active/);
  await expect(page.locator('#resume-bar'), 'test hits never started or scored a game').toBeHidden();
});
