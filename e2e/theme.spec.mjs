import { test, expect } from '@playwright/test';

const THEMES = ['arcade', 'neon', 'pixel', 'pub'];
const T20 = 2;

test('picking a theme changes the look at once and is remembered', async ({ page }) => {
  await page.goto('/');
  const base = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg-base').trim());
  const before = await base();
  await page.click('#theme-open');
  await expect(page.locator('#theme-list button')).toHaveCount(THEMES.length);
  await expect(page.locator('#theme-list button[data-theme="arcade"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#theme-list button[data-theme="pub"]');
  await expect(page.locator('#theme-list button[data-theme="pub"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await base()).not.toBe(before);
  await page.click('#theme-close');
  await expect(page.locator('#theme')).toBeHidden();
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('pub');
});

for (const theme of THEMES) {
  test(`theme ${theme}: menu, picker, a game and the results`, async ({ page }) => {
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((id) => localStorage.setItem('granboard.theme', id), theme);
    await page.goto('/');
    const shot = (/** @type {string} */ name) => page.screenshot({ path: `e2e-screenshots/theme-${theme}-${name}.png` });
    await shot('menu');
    await page.click('#theme-open');
    await expect(page.locator('#theme .conn-box')).toBeInViewport({ ratio: 1 });
    await shot('picker');
    await page.click('#theme-close');
    await page.click('button.game-card[data-game="countup"]');
    await page.click('#player-count button[data-count="2"]');
    await page.click('#rounds button[data-rounds="4"]');
    await page.click('#setup-start');
    for (let i = 0; i < 3; i++) await page.locator('#sim-board path').nth(T20).dispatchEvent('click');
    await expect(page.locator('.fx-total')).toHaveText('本回合 +180');
    await page.waitForTimeout(700);
    await shot('game');
    await page.click('#btn-change');
    for (let turn = 0; turn < 7; turn++) {
      await page.waitForTimeout(450);
      await page.click('#btn-change');
      await page.waitForTimeout(450);
      await page.click('#btn-change');
      await page.click('#btn-change');
    }
    await expect(page.locator('#screen-result')).toHaveClass(/active/);
    await page.waitForTimeout(2200);
    await shot('result');
    expect(errors).toEqual([]);
  });
}
