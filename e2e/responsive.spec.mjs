import { test, expect } from '@playwright/test';

// Every screen has to fit phones (both ways up), tablets, desktops and the Pi kiosk:
// nothing cut off sideways, and the game's main buttons always on screen.
const SIZES = [
  { name: 'phone portrait', width: 360, height: 740, touch: true },
  { name: 'phone landscape', width: 740, height: 360, touch: true },
  { name: 'tablet', width: 820, height: 1180, touch: true },
  { name: 'Pi kiosk 720p', width: 1280, height: 720, touch: false },
  { name: 'desktop 1080p', width: 1920, height: 1080, touch: false },
];

/** Elements of the visible screen (and header / open dialogs) that stick out sideways. */
async function sticksOut(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    const roots = [...document.querySelectorAll('header, .screen.active, #conn:not([hidden]), #picker:not([hidden])')];
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) {
          bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className)} ${Math.round(r.left)}..${Math.round(r.right)}/${vw}`);
        }
      }
    }
    return bad.slice(0, 5);
  });
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch });

    test('menu, setup, game, connection settings and leaderboard fit the screen', async ({ page }) => {
      await page.goto('/');
      expect(await sticksOut(page), 'menu').toEqual([]);

      await page.click('#conn-open');
      await expect(page.locator('.conn-box')).toBeInViewport({ ratio: 0.9 });
      expect(await sticksOut(page), 'connection settings').toEqual([]);
      await page.click('#conn-close');

      await page.click('button.game-card[data-game="cricket"]');
      await page.click('#player-count button[data-count="4"]');
      expect(await sticksOut(page), 'setup').toEqual([]);
      await page.click('#setup-start');
      await expect(page.locator('#screen-game')).toHaveClass(/active/);
      expect(await sticksOut(page), 'game').toEqual([]);
      for (const id of ['#btn-miss', '#btn-undo', '#btn-change']) {
        await expect(page.locator(id), `${id} without scrolling`).toBeInViewport();
      }
      await page.locator('#sim-board svg').scrollIntoViewIfNeeded();
      const board = await page.locator('#sim-board svg').boundingBox();
      expect(board && board.x >= 0 && board.x + board.width <= size.width + 1, 'sim board fits').toBeTruthy();

      await page.click('#game-quit');
      await page.click('#open-board');
      expect(await sticksOut(page), 'leaderboard').toEqual([]);
    });

    test('a full Count Up game ends on a result screen that fits', async ({ page }) => {
      await page.goto('/');
      await page.click('button.game-card[data-game="countup"]');
      await page.click('#player-count button[data-count="6"]');
      await page.click('#rounds button[data-rounds="4"]');
      await page.click('#setup-start');
      expect(await sticksOut(page), '6 player cards').toEqual([]);
      // every turn: three misses, then next player (6 players x 4 rounds, plus the all-tied extra round)
      for (let i = 0; i < 6 * 5 && !(await page.locator('#screen-result').evaluate((el) => el.classList.contains('active'))); i++) {
        for (let d = 0; d < 3; d++) await page.click('#btn-miss');
        await page.click('#btn-change');
      }
      await expect(page.locator('#screen-result')).toHaveClass(/active/);
      expect(await sticksOut(page), 'result').toEqual([]);
      await expect(page.locator('#result-menu')).toBeInViewport();
    });
  });
}
