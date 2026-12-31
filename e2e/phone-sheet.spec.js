// The phone layout: the scores live in a bottom sheet opened from the "Scores" peek strip.
const { test, expect } = require("./helpers/fixtures");
const { startGame } = require("./helpers/game");

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith("phone"), "bottom sheet is phone-only");
  page.on("pageerror", (e) => {
    throw e;
  });
});

const sheet = (page) => page.locator("#sidebar");

test("the peek strip opens the scores sheet and the grab handle closes it", async ({ page }) => {
  await startGame(page);
  await expect(page.locator("#mobileScoresPeek")).toBeVisible();
  await expect(sheet(page)).not.toHaveClass(/open/);
  await page.locator("#mobileScoresPeek").tap();
  await expect(sheet(page)).toHaveClass(/open/);
  await expect(page.locator("#sidebarBackdrop")).toHaveClass(/show/);
  await expect(page.locator("html")).toHaveClass(/sheet-open/);
  await expect(page.locator("#mobileScoresPeek")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#sidebarBody")).toContainText("Alpha");
  // The open sheet fits on the screen.
  await expect.poll(async () => Math.round((await sheet(page).boundingBox()).y + (await sheet(page).boundingBox()).height)).toBeLessThanOrEqual(845);
  const box = await sheet(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390 + 1);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(844 + 1);
  await page.locator(".sidebar-header").tap();
  await expect(sheet(page)).not.toHaveClass(/open/);
  await expect(page.locator("html")).not.toHaveClass(/sheet-open/);
  await expect(page.locator("#mobileScoresPeek")).toHaveAttribute("aria-expanded", "false");
});

test("Escape and the backdrop also close the sheet", async ({ page }) => {
  await startGame(page);
  await page.locator("#mobileScoresPeek").tap();
  await expect(sheet(page)).toHaveClass(/open/);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).not.toHaveClass(/open/);
  await page.locator("#mobileScoresPeek").tap();
  await expect(sheet(page)).toHaveClass(/open/);
  await page.locator("#sidebarBackdrop").tap({ position: { x: 3, y: 400 } }) // the strip beside the sheet; the header covers the top;
  await expect(sheet(page)).not.toHaveClass(/open/);
});

test("scoring a question updates the sheet, and the page does not scroll sideways", async ({ page }) => {
  await startGame(page);
  await page.locator('#mainContent [data-ta="0-0-1"] .wager-btn', { hasText: /^4$/ }).tap();
  await page.locator("#mobileScoresPeek").tap();
  const first = page.locator("#sidebarBody").getByText("Bravo").first();
  await expect(first).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the timer dock sits at the bottom of the phone screen", async ({ page }) => {
  test.skip(!!process.env.LOOK, "the iOS 27 and Android bars float above the edge");
  await startGame(page);
  const box = await page.locator("#mobileBottomDock").boundingBox();
  expect(box.y + box.height).toBeGreaterThan(844 - 4);
  await expect(page.locator(".qtimer-mobile .qtimer-display")).toHaveText(/3:00$/);
});
