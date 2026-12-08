// Functional end-to-end checks in a real browser.
const { test, expect } = require("./helpers/fixtures");

// Loads the built-in sample game straight into state, skipping the confirm dialog.
async function loadSample(page) {
  await page.evaluate(() => {
    gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
    autosave();
    renderAll();
  });
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("loads with no console errors and renders the shell", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/index.html");
  await expect(page.locator("#mainContent")).toBeAttached();
  await expect(page.locator("#sidebarBody")).toBeAttached();
  expect(errors.filter((e) => !/favicon|fonts\.g/.test(e))).toEqual([]);
});

test("the sample game ranks every team and the sidebar totals match Final Results", async ({ page }) => {
  await page.goto("/index.html");
  await loadSample(page);
  const { ranked, finals } = await page.evaluate(() => ({
    ranked: ranked().map((r) => r.total),
    finals: finalResultsRows().map((r) => r.score).reverse(),
  }));
  expect(ranked.length).toBeGreaterThan(3);
  expect(finals).toEqual(ranked);
});

test("a session survives a reload: the resume banner offers it and Resume restores it", async ({ page }) => {
  await page.goto("/index.html");
  await loadSample(page);
  const before = await page.evaluate(() => gameState.teams.map((t) => t.name));
  await page.reload();
  await expect(page.locator("#resumeBanner")).toHaveClass(/show/);
  await page.evaluate(() => resumeSession());
  const after = await page.evaluate(() => gameState.teams.map((t) => t.name));
  expect(after).toEqual(before);
});

test("hostile text in a team name renders as text, not markup", async ({ page }) => {
  await page.goto("/index.html");
  await page.evaluate(() => {
    gameState = freshState();
    gameState.teams = [freshTeam('<img src=x onerror="window.__pwned=1">')];
    renderAll();
  });
  await expect(page.locator("#mainContent img[src='x']")).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
});

test("Save downloads a .json that Load accepts back", async ({ page }) => {
  await page.goto("/index.html");
  await loadSample(page);
  const downloadPromise = page.waitForEvent("download");
  await page.evaluate(() => saveToFile());
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const path = await download.path();
  await page.evaluate(() => {
    gameState = freshState();
    renderAll();
  });
  await page.setInputFiles("#fileLoadInput", path);
  await expect.poll(() => page.evaluate(() => gameState.teams.length)).toBeGreaterThan(3);
});

test("an oversized file is refused and leaves the game untouched", async ({ page }) => {
  await page.goto("/index.html");
  await loadSample(page);
  const n = await page.evaluate(() => gameState.teams.length);
  await page.setInputFiles("#fileLoadInput", {
    name: "huge.json",
    mimeType: "application/json",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 32),
  });
  await expect(page.getByText(/too large/i)).toBeVisible();
  expect(await page.evaluate(() => gameState.teams.length)).toBe(n);
});

test("the service worker installs and the app shell loads offline", async ({ page, context }) => {
  await page.goto("/index.html");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the worker
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#mainContent")).toBeAttached();
  expect(await page.evaluate(() => typeof renderAll)).toBe("function");
  await context.setOffline(false);
});

test("no horizontal scrolling at this viewport", async ({ page }) => {
  await page.goto("/index.html");
  await loadSample(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("Download PDF loads jsPDF on first use and saves a real, readable scoresheet", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/index.html");
  await loadSample(page);
  // jsPDF is lazy-loaded, so it must not be on the page until someone actually exports.
  expect(await page.evaluate(() => typeof window.jspdf)).toBe("undefined");
  // The real button in the Game Submission list, expanded if the section starts collapsed.
  await page.evaluate(() => collapsedSections.delete("sec-export") && renderAll());
  const button = page.getByRole("button", { name: "Download PDF" });
  await button.scrollIntoViewIfNeeded();
  const downloadPromise = page.waitForEvent("download");
  await button.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/[ _]-[ _]\d{2}-\d{2}-\d{4}[ _]-[ _]Regular[ _]Trivia\.pdf$/);
  const fs = require("fs");
  const bytes = fs.readFileSync(await download.path());
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(5000);
  const text = bytes.toString("latin1");
  expect(text).toContain("(STANDINGS - ");
  const firstTeam = await page.evaluate(() => ranked()[0] && gameState.teams[ranked()[0].index].name);
  expect(text).toContain("(" + firstTeam.replace(/([()\\])/g, "\\$1") + ")");
  expect(await page.evaluate(() => typeof window.jspdf)).toBe("object");
  expect(errors.filter((e) => !/favicon|fonts\.g/.test(e))).toEqual([]);
});
