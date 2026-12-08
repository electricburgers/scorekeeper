// Each of the four game modes, driven through the real controls: how many rounds it has, the
// score-guess limit, and that one scored question lands in the standings and the sidebar.
const { test, expect } = require("./helpers/fixtures");
const { startGame, row, answer } = require("./helpers/game");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

const MODES = [
  { mode: "regular", name: "Regular Trivia", rounds: 4, guessMax: 146 },
  { mode: "theme", name: "Theme Night", rounds: 3, guessMax: 95 },
  { mode: "tune", name: "Name That Tune", rounds: 4, guessMax: 126 },
  { mode: "rivals", name: "Revolution Rivals", rounds: 4, guessMax: 210 },
];

for (const m of MODES) {
  test(`${m.name}: ${m.rounds} rounds, guess limit ${m.guessMax}, one scored question reaches the standings`, async ({ page }) => {
    await startGame(page, { mode: m.mode });
    await expect(page.locator("#sec-meta .section-header")).toContainText(m.name);
    await expect(page.locator("#mainContent .section[id^='sec-r']")).toHaveCount(m.rounds);
    await expect(page.getByLabel("Team 1 final score guess")).toHaveAttribute("max", String(m.guessMax));
    await expect(page.getByLabel("Team 1 final score guess")).toHaveAttribute("aria-label", new RegExp(`1 to ${m.guessMax}$`));

    let expected;
    if (m.mode === "rivals") {
      // Rivals scores by finishing place: #1 is worth 10.
      await row(page, "0-0-0").getByRole("button", { name: /number 1, 10 points/ }).click();
      expect(await answer(page, 0, 0, 0)).toMatchObject({ place: 1 });
      expected = 10;
    } else {
      // The first wager offered for Q1 in this mode, one click = correct.
      const wager = await page.evaluate(() => roundWagers(0)[0]);
      await row(page, "0-0-0").locator(".wager-btn", { hasText: new RegExp(`^${wager}$`) }).click();
      expect(await answer(page, 0, 0, 0)).toMatchObject({ wager, correct: true });
      expected = wager;
    }
    await expect(row(page, "0-0-0").locator(".ta-pts")).toHaveText("+" + expected);
    const top = await page.evaluate(() => ranked()[0]);
    expect(top).toMatchObject({ name: "Alpha", total: expected });
    await expect(page.locator("#sidebarBody")).toContainText("Alpha");
  });
}

test("Name That Tune names what each round asks for; Regular does not", async ({ page }) => {
  await startGame(page, { mode: "tune" });
  await expect(page.locator("#sec-r1 .section-header")).toContainText("Song Title");
  await expect(page.locator("#sec-r2 .section-header")).toContainText("Artist");
  await startGame(page, { mode: "regular" });
  await expect(page.locator("#sec-r2 .section-header")).not.toContainText("Artist");
});

test("a guess above the mode's limit is refused", async ({ page }) => {
  await startGame(page, { mode: "theme" });
  const input = page.getByLabel("Team 1 final score guess");
  await input.fill("96");
  await input.press("Tab");
  expect(await page.evaluate(() => Number(gameState.teams[0].scoreGuess) || 0)).toBeLessThanOrEqual(95);
});
