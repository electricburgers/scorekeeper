// A host's first game, driven only through the real controls: add teams, name them, score a
// question, and check the standings, the autosave and the resume after a reload.
const { test, expect } = require("./helpers/fixtures");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("add teams, score Q1, see the standings, then reload and resume", async ({ page }) => {
  await page.goto("/index.html");
  // Skip the first-run tour card so it can't sit over anything.
  await page.locator("#tutorialFirstRun").getByRole("button", { name: "Skip" }).click();

  await page.locator("#addTeamBtn").click();
  await page.keyboard.type("Quizzy Rascals");
  await page.locator("#addTeamBtn").click();
  await page.keyboard.type("Brain Trust");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => gameState.teams.map((t) => t.name))).toEqual(["Quizzy Rascals", "Brain Trust"]);

  // Scoring is locked until Event Details and every team's score guess are in.
  const round = page.locator("#sec-r1");
  if (await round.evaluate((el) => el.classList.contains("collapsed"))) await round.locator(".section-header").click();
  await page.locator('.team-answer[data-ta="0-0-1"] .wager-btn', { hasText: /^3$/ }).click();
  await expect(page.locator("#appToast").first()).toContainText("Scoring is locked");
  expect(await page.evaluate(() => gameState.rounds[0].questions[0][1])).toBeUndefined();

  const meta = page.locator("#sec-meta");
  if (await meta.evaluate((el) => el.classList.contains("collapsed"))) await meta.locator(".section-header").click();
  // Each field saves on change and the page re-renders, so commit them one at a time.
  const enter = async (label, value) => {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press("Tab");
  };
  await enter("Quiz ID", "AB-123");
  await enter("Host Name", "Pat");
  await enter("Location", "The Pub");
  await enter(/Team 1 final score guess/, "40");
  await enter(/Team 2 final score guess/, "50");

  const row = (ti) => page.locator(`.team-answer[data-ta="0-0-${ti}"]`);
  const wager = (ti, w) => row(ti).locator(".wager-btn", { hasText: new RegExp(`^${w}$`) }).first();

  // Brain Trust wagers 3 and gets it right (one click); Quizzy Rascals wagers 1 and gets it
  // wrong (two clicks: correct, then incorrect).
  await wager(1, 3).click();
  await wager(0, 1).click();
  await wager(0, 1).click();
  await expect(row(1).locator(".ta-pts")).toHaveText("+3");
  await expect(row(0).locator(".ta-pts")).toHaveText("0");

  const q1 = await page.evaluate(() => gameState.rounds[0].questions[0]);
  expect(q1[1]).toMatchObject({ wager: 3, correct: true });
  expect(q1[0]).toMatchObject({ wager: 1, correct: false });

  // The standings put the 3-point team first, and the sidebar shows both.
  const order = await page.evaluate(() => ranked().map((r) => [r.name, r.total]));
  expect(order[0]).toEqual(["Brain Trust", 3]);
  expect(order[1]).toEqual(["Quizzy Rascals", 0]);
  await expect(page.locator("#sidebarBody")).toContainText("Brain Trust");

  // A wager already spent in this round can't be reused on another question for that team.
  await expect(page.locator('.team-answer[data-ta="0-1-1"] .wager-btn:disabled', { hasText: /^3$/ })).toHaveCount(1);

  // Autosave wrote it, and a reload offers it back.
  await page.reload();
  await expect(page.locator("#resumeBanner")).toHaveClass(/show/);
  await page.locator("#resumeBanner").getByRole("button", { name: /resume/i }).click();
  expect(await page.evaluate(() => gameState.teams.map((t) => t.name))).toEqual(["Quizzy Rascals", "Brain Trust"]);
  expect(await page.evaluate(() => gameState.rounds[0].questions[0][1].wager)).toBe(3);
});
