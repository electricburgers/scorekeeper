// No Answer menu in a real browser: tap a team's name on a question row and the menu opens inside the
// row. jsdom can't check that it stays on screen, is big enough to tap, or that the row doesn't jump.
const { test, expect } = require("./helpers/fixtures");
const { startGame, row, answer } = require("./helpers/game");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startGame(page);
});

const name = (page, id) => row(page, id).locator(".ta-name");
const menu = (page) => page.locator("#mainContent .ta-menu");

test("tapping a team's name opens the menu with Team Report and No Answer, and a second tap closes it", async ({ page }) => {
  await name(page, "0-0-1").click();
  await expect(menu(page)).toHaveCount(1);
  await expect(menu(page).getByRole("button")).toHaveText([/Team Report/, /No Answer/]);
  await name(page, "0-0-1").click();
  await expect(menu(page)).toHaveCount(0);
});

test("opening the menu on another team moves it: only one menu is open", async ({ page }) => {
  await name(page, "0-0-0").click();
  await name(page, "0-0-2").click();
  await expect(menu(page)).toHaveCount(1);
  await expect(row(page, "0-0-2").locator(".ta-menu")).toHaveCount(1);
});

test("the menu stays inside the screen and its buttons are tappable", async ({ page }) => {
  const r = row(page, "0-0-1");
  await r.scrollIntoViewIfNeeded();
  await name(page, "0-0-1").click();
  const vw = page.viewportSize().width;
  for (const b of await menu(page).getByRole("button").all()) {
    const box = await b.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    expect(box.height).toBeGreaterThanOrEqual(36);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("opening and closing the menu does not move the page", async ({ page }) => {
  const r = row(page, "0-0-1");
  await r.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 40));
  const before = await page.evaluate(() => window.scrollY);
  const top = (await r.boundingBox()).y;
  await name(page, "0-0-1").click();
  await expect(menu(page)).toHaveCount(1);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  expect((await r.boundingBox()).y).toBe(top);
  await name(page, "0-0-1").click();
  await expect(menu(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test("No Answer scores the team 0 with no wager, shows the label, and Clear No Answer undoes it", async ({ page }) => {
  await name(page, "0-0-1").click();
  await menu(page).getByRole("button", { name: /No Answer/ }).click();
  expect(await answer(page, 0, 0, 1)).toEqual({ noAnswer: true });
  await expect(row(page, "0-0-1").locator(".ta-noanswer")).toBeVisible();
  expect(await page.evaluate(() => grandTotal(1))).toBe(0);
  await name(page, "0-0-1").click();
  await menu(page).getByRole("button", { name: /Clear/ }).click();
  expect(await answer(page, 0, 0, 1)).toBeNull();
});

test("No Answer counts as a response, so it unlocks the next question", async ({ page }) => {
  const locked = () => page.evaluate(() => questionLocked(0, 1));
  expect(await locked()).toBe(true);
  for (const ti of [0, 1, 2]) {
    await name(page, `0-0-${ti}`).click();
    await menu(page).getByRole("button", { name: /No Answer/ }).click();
  }
  expect(await locked()).toBe(false);
});

test("Team Report opens from the menu, and Escape closes an open menu", async ({ page }) => {
  await name(page, "0-0-0").click();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await name(page, "0-0-0").click();
  await menu(page).getByRole("button", { name: /Team Report/ }).click();
  await expect(page.locator("#auditOverlay")).toHaveClass(/show/);
});

test("the menu slides in when motion is allowed and still closes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await name(page, "0-0-1").click();
  await expect(menu(page)).toBeVisible();
  await name(page, "0-0-1").click();
  await expect(menu(page)).toHaveCount(0, { timeout: 1000 });
});

test("the name opens the menu from the keyboard", async ({ page }) => {
  await name(page, "0-0-1").focus();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(1);
});
