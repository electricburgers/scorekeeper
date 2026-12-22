// Keyboard shortcuts in a real browser (desktop only: a phone has no keyboard): selecting a row
// with N, scoring with digits / X / C, moving with the arrows, and the section and sort keys.
const { test, expect } = require("./helpers/fixtures");
const { startGame, row, answer } = require("./helpers/game");

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith("desktop"), "keyboard shortcuts are desktop-only");
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("N selects the first unscored row; a digit scores it correct, X flips it wrong, Backspace clears", async ({ page }) => {
  await startGame(page);
  await page.keyboard.press("n");
  await expect(row(page, "0-0-0")).toHaveClass(/kb-row/);
  await expect(row(page, "0-0-0")).toBeInViewport({ ratio: 1 }); // a key waits for the whole row, so for the smooth scroll to land
  await page.keyboard.press("3");
  expect(await answer(page, 0, 0, 0)).toMatchObject({ wager: 3, correct: true });
  await page.keyboard.press("x");
  expect(await answer(page, 0, 0, 0)).toMatchObject({ wager: 3, correct: false });
  await page.keyboard.press("c");
  expect(await answer(page, 0, 0, 0)).toMatchObject({ wager: 3, correct: true });
  await page.keyboard.press("Backspace");
  expect(await answer(page, 0, 0, 0)).toBeNull();
});

test("arrow keys move the selection and Escape drops it", async ({ page }) => {
  await startGame(page);
  await page.keyboard.press("n");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "0-0-1")).toHaveClass(/kb-row/);
  await expect(row(page, "0-0-0")).not.toHaveClass(/kb-row/);
  await page.keyboard.press("ArrowUp");
  await expect(row(page, "0-0-0")).toHaveClass(/kb-row/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".kb-row")).toHaveCount(0);
});

test("a wager already used in the round is refused from the keyboard too", async ({ page }) => {
  await startGame(page);
  await page.keyboard.press("n");
  await expect(row(page, "0-0-0")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("4");
  expect(await answer(page, 0, 0, 0)).toMatchObject({ wager: 4 });
  // Alpha already spent the 4 on Q1, so the same digit on Alpha's Q2 changes nothing.
  await row(page, "0-1-0").locator(".ta-name").click();
  await page.keyboard.press("4");
  expect(await answer(page, 0, 1, 0)).toBeNull();
});

test("? opens the shortcut list and a second ? closes it", async ({ page }) => {
  await startGame(page);
  await page.keyboard.press("?");
  await expect(page.locator("#shortcutsOverlay")).toHaveClass(/show/);
  await page.keyboard.press("?");
  await expect(page.locator("#shortcutsOverlay")).not.toHaveClass(/show/);
  await page.keyboard.press("?");
  await page.keyboard.press("Escape");
  await expect(page.locator("#shortcutsOverlay")).not.toHaveClass(/show/);
});

test("shortcuts stay quiet while typing in a field", async ({ page }) => {
  await startGame(page, { started: false }); // Event Details lock once scoring starts
  await page.getByLabel("Host Name").focus();
  await page.keyboard.type("nnn?");
  await expect(page.locator("#shortcutsOverlay.show")).toHaveCount(0);
  await expect(page.locator(".kb-row")).toHaveCount(0);
  expect(await page.getByLabel("Host Name").inputValue()).toContain("nnn?");
});

test("A and D sort the questions' teams A-Z and Z-A; 2 jumps to Round 2; G opens the chart", async ({ page }) => {
  await startGame(page);
  await page.keyboard.press("d");
  expect(await page.evaluate(() => scoreSortMode)).toBe("desc");
  await page.keyboard.press("a");
  expect(await page.evaluate(() => scoreSortMode)).toBe("asc");
  await page.keyboard.press("2");
  await expect(page.locator("#sec-r2")).toBeInViewport();
  await page.keyboard.press("g");
  await expect(page.locator("#chartOverlay")).toHaveClass(/show/);
  await page.keyboard.press("Escape");
  await expect(page.locator("#chartOverlay")).not.toHaveClass(/show/);
});
