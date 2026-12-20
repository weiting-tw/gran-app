// Game screen helpers: MISS and UNDO sit behind the "⋯" button.

/** @param {import('@playwright/test').Page} page @param {'#btn-miss' | '#btn-undo'} id */
async function pressFolded(page, id) {
  if (await page.locator(id).isHidden()) await page.click('#btn-more');
  await page.click(id);
}

/** @param {import('@playwright/test').Page} page */
export const pressMiss = (page) => pressFolded(page, '#btn-miss');
/** @param {import('@playwright/test').Page} page */
export const pressUndo = (page) => pressFolded(page, '#btn-undo');
