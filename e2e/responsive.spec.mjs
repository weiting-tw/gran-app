import { test, expect } from '@playwright/test';
import { pressMiss } from './game-helpers.mjs';

// Every screen has to fit phones (both ways up), tablets, desktops and the Pi kiosk:
// nothing cut off sideways, and the game's main buttons always on screen.
// Sizes follow the UI spec's checklist (docs/DESIGN_GUIDELINES.md), plus the Pi and a small phone.
const SIZES = [
  { name: 'desktop 1280x937', width: 1280, height: 937, touch: false, cols: 3 },
  { name: 'desktop 1440x900', width: 1440, height: 900, touch: false, cols: 3 },
  { name: 'Pi kiosk 720p', width: 1280, height: 720, touch: false, cols: 3 },
  { name: 'tablet portrait', width: 768, height: 1024, touch: true, cols: 2 },
  { name: 'phone portrait', width: 390, height: 844, touch: true, cols: 1 },
  { name: 'small phone', width: 360, height: 740, touch: true, cols: 1 },
  { name: 'phone landscape', width: 844, height: 390, touch: true, cols: 2 },
];

/** Elements of the visible screen (and header / open dialogs) that stick out sideways. */
async function sticksOut(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    const roots = [...document.querySelectorAll('header, .screen.active, #conn:not([hidden]), #theme:not([hidden]), #picker:not([hidden])')];
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) {
          bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className)} ${Math.round(r.left)}..${Math.round(r.right)}/${vw}`);
        }
      }
    }
    const screen = document.querySelector('.screen.active');
    if (document.documentElement.scrollWidth > vw + 1) bad.push(`page scrolls sideways ${document.documentElement.scrollWidth}/${vw}`);
    if (screen && screen.scrollWidth > screen.clientWidth + 1) bad.push(`screen scrolls sideways ${screen.scrollWidth}/${screen.clientWidth}`);
    return bad.slice(0, 5);
  });
}

/** Buttons you can see in the header and the current screen that are shorter than a fingertip. */
async function smallTargets(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('header button, .screen.active button')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height < 44) bad.push(`${el.id || el.textContent.trim().slice(0, 12)} ${Math.round(r.height)}px`);
    }
    return bad;
  });
}

/** For each menu category: how many columns its cards use, and how many cards sit on the last row. */
async function cardRows(page) {
  return page.evaluate(() => [...document.querySelectorAll('#screen-menu .game-cards')].map((box) => {
    const tops = [...box.children].map((c) => Math.round(c.getBoundingClientRect().top));
    const lefts = new Set([...box.children].map((c) => Math.round(c.getBoundingClientRect().left)));
    const last = Math.max(...tops);
    return { cards: tops.length, cols: lefts.size, lastRow: tops.filter((t) => t === last).length };
  }));
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch });

    test('menu, setup, game, connection settings and leaderboard fit the screen', async ({ page }) => {
      await page.goto('/');
      expect(await sticksOut(page), 'menu').toEqual([]);

      // cards: 3 / 2 / 1 per row, and a category of three never ends with one card on its own row
      const rows = await cardRows(page);
      const classic = rows[0];
      expect(classic.cards, 'classic has 3 games').toBe(3);
      expect(classic.cols, 'cards per row').toBe(Math.min(size.cols, classic.cards));
      for (const r of rows.filter((x) => x.cards === 3 && size.cols === 3)) expect(r.lastRow, 'no 2+1').toBe(3);
      if (size.width <= 520) expect(await smallTargets(page), 'menu buttons at least 44px').toEqual([]);
      await page.screenshot({ path: `e2e-screenshots/rwd-${size.width}x${size.height}-menu.png` });

      await page.click('#conn-open');
      await expect(page.locator('#conn .conn-box')).toBeInViewport({ ratio: 0.9 });
      expect(await sticksOut(page), 'connection settings').toEqual([]);
      await page.click('#conn-close');

      await page.click('#theme-open');
      await expect(page.locator('#theme .conn-box')).toBeInViewport({ ratio: 0.9 });
      expect(await sticksOut(page), 'theme picker').toEqual([]);
      await page.click('#theme-close');

      await page.click('button.game-card[data-game="cricket"]');
      await page.click('#player-count button[data-count="4"]');
      expect(await sticksOut(page), 'setup').toEqual([]);
      await page.click('#setup-start');
      await expect(page.locator('#screen-game')).toHaveClass(/active/);
      expect(await sticksOut(page), 'game').toEqual([]);
      // MISS / UNDO are folded behind "⋯"; 換人 is the main button
      await expect(page.locator('#btn-miss')).toBeHidden();
      for (const id of ['#btn-more', '#btn-change']) {
        await expect(page.locator(id), `${id} without scrolling`).toBeInViewport();
      }
      await page.click('#btn-more');
      for (const id of ['#btn-miss', '#btn-undo', '#btn-more', '#btn-change']) {
        await expect(page.locator(id), `${id} unfolded, without scrolling`).toBeInViewport();
      }
      expect(await sticksOut(page), 'game with MISS / UNDO unfolded').toEqual([]);
      if (size.width <= 520) expect(await smallTargets(page), 'game buttons at least 44px').toEqual([]);
      await page.screenshot({ path: `e2e-screenshots/rwd-${size.width}x${size.height}-game.png` });

      if (size.width >= 901 || size.height <= 520) {
        // side by side: scores on the left, the on-screen board on the right, both fully visible
        await expect(page.locator('#players')).toBeInViewport();
        await expect(page.locator('#sim-board svg')).toBeInViewport({ ratio: 0.95 });
        const players = await page.locator('#players').boundingBox();
        const board = await page.locator('#sim-board svg').boundingBox();
        expect(players && board && board.x >= players.x + players.width - 1, 'board right of the scores').toBeTruthy();
      } else {
        await page.locator('#sim-board svg').scrollIntoViewIfNeeded();
      }
      const b = await page.locator('#sim-board svg').boundingBox();
      expect(b && b.x >= 0 && b.x + b.width <= size.width + 1, 'sim board fits').toBeTruthy();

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
        for (let d = 0; d < 3; d++) await pressMiss(page);
        await page.click('#btn-change');
      }
      await expect(page.locator('#screen-result')).toHaveClass(/active/);
      expect(await sticksOut(page), 'result').toEqual([]);
      await expect(page.locator('#result-menu')).toBeInViewport();
      await page.screenshot({ path: `e2e-screenshots/rwd-${size.width}x${size.height}-result.png`, animations: 'disabled' });
    });
  });
}

test.describe('connection hint', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('addresses in the hint stay on one line', async ({ page }) => {
    await page.goto('/');
    await page.click('#conn-open');
    await page.click('#conn-modes button[data-mode="bridge"]');
    await page.fill('#conn-url', 'not a url');
    await page.click('#conn-url-save');
    await expect(page.locator('#conn-hint code')).toHaveText('ws://192.168.1.20:8765');
    await page.fill('#conn-url', 'ws://192.168.1.20:8765');
    await page.click('#conn-url-save');
    await expect(page.locator('#conn-hint code.cmd')).toContainText('bridge.py');
    const lines = await page.locator('#conn-hint code:not(.cmd)').evaluateAll((els) => els.map((el) => [el.textContent, el.getClientRects().length]));
    expect(lines.length, 'origin shown as code').toBeGreaterThan(0);
    for (const [text, n] of lines) expect(n, `${text} on one line`).toBe(1);
    expect(await sticksOut(page), 'connection settings').toEqual([]);
  });
});
