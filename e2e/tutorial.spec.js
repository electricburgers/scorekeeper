// The guided tour in a real browser: the spotlight and callout are positioned from measured layout,
// which jsdom can't do. Steps that wait on a real tap are moved past with Tutorial.next(), so this
// checks that every step lands on screen, not that each tap is detected (the jsdom tests do that).
const { test, expect } = require("./helpers/fixtures");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

const callout = (page) => page.locator(".tutorial-callout");

test("a first-time visitor sees the tour card, and Take the Tour starts the tour", async ({ page }) => {
  await page.goto("/index.html");
  const card = page.locator("#tutorialFirstRun");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Take the Tour" }).click();
  await expect(card).toHaveCount(0);
  await expect(callout(page)).toBeVisible();
  await expect(callout(page)).toContainText("Step 1 of");
  expect(await page.evaluate(() => Tutorial.isActive())).toBe(true);
});

test("Skip Tutorial removes the overlay, brings the real game back, and the card stays gone after a reload", async ({ page }) => {
  await page.goto("/index.html");
  await page.evaluate(() => {
    gameState.teams = [freshTeam("Real Team")];
    renderAll();
    flushAutosave();
  });
  await page.evaluate(() => {
    startTutorial(); // resolves only after the confirm is answered, so don't await it
  });
  // The "start over a game in progress" confirm
  await page.getByRole("button", { name: "Start Tutorial" }).click();
  await expect(callout(page)).toBeVisible();
  expect(await page.evaluate(() => gameState.teams.map((t) => t.name))).not.toEqual(["Real Team"]);
  await callout(page).getByRole("button", { name: "Skip Tutorial" }).click();
  await expect(callout(page)).toHaveCount(0);
  await expect(page.locator(".tutorial-ring")).toHaveCount(0);
  expect(await page.evaluate(() => gameState.teams.map((t) => t.name))).toEqual(["Real Team"]);
  await page.reload();
  await expect(page.locator("#tutorialFirstRun")).toHaveCount(0);
});

test("every step puts the callout fully on screen and the spotlight around a visible target", async ({ page }) => {
  test.setTimeout(90000); // one pause per step, and the tour has dozens
  await page.goto("/index.html");
  await page.locator("#tutorialFirstRun").getByRole("button", { name: "Take the Tour" }).click();
  await expect(callout(page)).toContainText("Step 1 of");
  const vp = page.viewportSize();
  const total = Number((await callout(page).locator(".tutorial-callout-step").textContent()).match(/of (\d+)/)[1]);
  expect(total).toBeGreaterThan(10);
  for (let i = 1; i <= total; i++) {
    await expect(callout(page).locator(".tutorial-callout-step")).toHaveText(`Step ${i} of ${total}`);
    await page.waitForTimeout(450); // the phone waits a beat before measuring, and the ring eases in
    const c = await callout(page).boundingBox();
    expect(c, `step ${i} callout`).not.toBeNull();
    expect(c.x, `step ${i} callout left`).toBeGreaterThanOrEqual(-1);
    expect(c.x + c.width, `step ${i} callout right`).toBeLessThanOrEqual(vp.width + 1);
    expect(c.y, `step ${i} callout top`).toBeGreaterThanOrEqual(-1);
    expect(c.y + c.height, `step ${i} callout bottom`).toBeLessThanOrEqual(vp.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `step ${i} sideways scroll`).toBe(true);
    const ring = await page.locator(".tutorial-ring").boundingBox();
    if (ring) {
      expect(ring.width, `step ${i} ring`).toBeGreaterThan(0);
      expect(ring.height, `step ${i} ring`).toBeGreaterThan(0);
    }
    await page.evaluate(() => Tutorial.next());
  }
});

test("Back returns to the previous step", async ({ page }) => {
  await page.goto("/index.html");
  await page.locator("#tutorialFirstRun").getByRole("button", { name: "Take the Tour" }).click();
  await expect(callout(page)).toContainText("Step 1 of");
  await page.evaluate(() => Tutorial.next());
  await expect(callout(page)).toContainText("Step 2 of");
  await callout(page).getByRole("button", { name: /Back/ }).click();
  await expect(callout(page)).toContainText("Step 1 of");
});

for (const mode of ["regular", "theme", "tune"]) {
  test(`${mode}: the auto-fill scores every question, with no lock message over the tour`, async ({ page }) => {
    await page.goto("/index.html");
    await page.evaluate((m) => {
      gameState.meta.mode = m;
      renderAll();
      startTutorial();
    }, mode);
    await expect(callout(page)).toContainText("Step 1 of");
    const run = await page.evaluate(async () => {
      const seen = [];
      const text = () => document.querySelector(".tutorial-callout-text")?.textContent || "";
      for (let i = 0; i < 60 && !/That's a full game/.test(text()); i++) {
        // The two things only the host fills in, without which nothing can be scored.
        if (/Type the Quiz ID/.test(text())) gameState.meta.quizId = "ABC-012";
        if (/Type your name in Host Name/.test(text())) gameState.meta.hostName = "Sam";
        if (/Theme Name, like/.test(text())) gameState.meta.themeName = "80s";
        if (/Type a name for your team/.test(text())) {
          if (!gameState.teams.length) addTeam();
          gameState.teams[0].name = "Hosts";
          gameState.teams[0].scoreGuess = 80;
          renderAll();
        }
        if (/adds four more teams/.test(text())) await new Promise((r) => setTimeout(r, 1300));
        if (/one of .* four amounts/.test(text())) cycleW(0, 0, 0, 1);
        if (/before this question unlocks/.test(document.body.innerText)) seen.push(text());
        Tutorial.next();
      }
      const gaps = [];
      gameState.rounds.slice(0, roundCount()).forEach((r, ri) =>
        r.questions.forEach((q, qi) =>
          gameState.teams.forEach((_, ti) => {
            if (q[ti]?.wager == null && !q[ti]?.noAnswer) gaps.push(`R${ri + 1} Q${qi + 1} team ${ti + 1}`);
          }),
        ),
      );
      return { seen, gaps, teams: gameState.teams.length, ended: /That's a full game/.test(text()) };
    });
    expect(run).toEqual({ seen: [], gaps: [], teams: 5, ended: true });
  });
}

test("once Settings opens, the ring sits on the Theme buttons", async ({ page }) => {
  await page.goto("/index.html");
  await page.evaluate(() => {
    startTutorial();
  });
  await expect(callout(page)).toContainText("Step 1 of");
  while (!/gear icon/.test(await callout(page).textContent())) await page.evaluate(() => Tutorial.next());
  await page.locator("#settingsToggleBtn").click();
  await expect(async () => {
    const ring = await page.locator(".tutorial-ring").boundingBox();
    const box = await page.locator("#themeToggle").boundingBox();
    expect(Math.abs(ring.y + ring.height / 2 - (box.y + box.height / 2))).toBeLessThanOrEqual(2);
  }).toPass({ timeout: 3000 });
});
