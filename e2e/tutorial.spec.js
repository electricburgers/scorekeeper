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
