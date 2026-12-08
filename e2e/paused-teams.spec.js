// Pausing a team through the Teams list: it keeps its place on the roster but sits out scoring.
const { test, expect } = require("./helpers/fixtures");
const { startGame, row } = require("./helpers/game");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("pausing a team removes its answer rows; resuming brings them back", async ({ page }) => {
  await startGame(page);
  await expect(row(page, "0-0-2")).toHaveCount(1);
  await page.getByRole("button", { name: "Pause team 3" }).click();
  await expect(page.locator(".team-entry.is-paused")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Resume team 3" })).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "0-0-2")).toHaveCount(0);
  await expect(row(page, "0-0-0")).toHaveCount(1);
  await page.getByRole("button", { name: "Resume team 3" }).click();
  await expect(row(page, "0-0-2")).toHaveCount(1);
});

test("a paused team with no score guess does not lock the first score", async ({ page }) => {
  // gameStarted false: the "every team needs a guess" lock only applies before the first score.
  await startGame(page, { started: false });
  await page.evaluate(() => {
    gameState.teams[2].scoreGuess = "";
    renderAll();
  });
  const wager3 = (ti) => row(page, `0-0-${ti}`).locator(".wager-btn", { hasText: /^3$/ });
  await wager3(0).click();
  await expect(page.locator("#appToast").first()).toContainText("every team has a score guess");
  expect(await page.evaluate(() => gameState.rounds[0].questions[0][0])).toBeUndefined();
  await page.getByRole("button", { name: "Pause team 3" }).click();
  await wager3(0).click();
  expect(await page.evaluate(() => gameState.rounds[0].questions[0][0])).toMatchObject({ wager: 3, correct: true });
});

test("a paused team stays paused after a reload and resume", async ({ page }) => {
  await startGame(page);
  await page.getByRole("button", { name: "Pause team 2" }).click();
  await page.reload();
  await page.locator("#resumeBanner").getByRole("button", { name: /resume/i }).click();
  expect(await page.evaluate(() => gameState.teams.map((t) => t.paused))).toEqual([false, true, false]);
  await expect(row(page, "0-0-1")).toHaveCount(0);
});
