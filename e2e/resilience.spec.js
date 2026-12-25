// Things that go wrong on a real trivia night: storage blocked or full, damaged saves, no network,
// odd team names, big crowds.
const { test, expect } = require("./helpers/fixtures");
const { startGame } = require("./helpers/game");

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

const names = (page) => page.evaluate(() => gameState.teams.map((t) => t.name));

test("storage blocked (private mode, file://): the app still runs and scores", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get: () => { throw new Error("blocked"); } }));
  await startGame(page);
  await page.evaluate(() => autosave());
  expect(await names(page)).toEqual(["Alpha", "Bravo", "Charlie"]);
  expect(await page.evaluate(() => TRStore.persistent)).toBe(false);
});
test("storage full: saving does not crash or lose the game in memory", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    gameState.teams.push(freshTeam("Delta"));
    autosave();
    renderAll();
  });
  expect(await names(page)).toContain("Delta");
});
test("storage full: the host is told the game is no longer being saved", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    autosave();
  });
  await expect(page.locator("body")).toContainText(/couldn.t save|not (being )?saved|storage (is )?full|save failed/i);
});
for (const [label, junk] of [["truncated JSON", '{"teams":['], ["the wrong shape", '{"teams":"nope","rounds":7}']]) {
  test(`a damaged autosave (${label}) still opens a working app`, async ({ page }) => {
    await page.goto("/index.html");
    await page.evaluate((junk) => {
      window.removeEventListener("pagehide", flushAutosave);
      localStorage.setItem(STORAGE_KEY, junk);
    }, junk);
    await page.reload();
    await page.evaluate(() => {
      gameState = freshState();
      addTeam();
      renderAll();
    });
    await expect(page.locator("#mainContent")).not.toBeEmpty();
  });
}
test("damaged preferences fall back to defaults", async ({ page }) => {
  await page.goto("/index.html");
  await page.evaluate(() => localStorage.setItem(PREFS_KEY, "{oops"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light"); // Auto, on a device set to light
});
test("emoji, right-to-left and CJK team names survive a reload unchanged", async ({ page }) => {
  const odd = ["🍺🧠 Team", "فريق الأذكياء", "クイズ王", "O'Brien \"Q\" & <Co>"];
  await startGame(page, { teams: odd });
  await page.evaluate(() => autosave());
  await page.reload();
  await page.evaluate(() => resumeSession());
  expect(await names(page)).toEqual(odd);
});
test("a very long unbroken team name causes no sideways scrolling", async ({ page }) => {
  await startGame(page, { teams: ["W".repeat(60), "Bravo"] });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test("a 60-team night renders and re-ranks without stalling", async ({ page }) => {
  await startGame(page, { teams: Array.from({ length: 60 }, (_, i) => "Team " + i) });
  const ms = await page.evaluate(() => {
    const t = performance.now();
    renderAll();
    document.body.offsetHeight;
    return performance.now() - t;
  });
  expect(ms).toBeLessThan(1500);
  expect(await page.evaluate(() => ranked().length)).toBe(60);
});
test("a full game works from load to score with the network cut", async ({ page, context }) => {
  await page.goto("/index.html");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await startGame(page);
  await page.locator("#mainContent button.wager-btn:visible").first().click();
  expect(await page.evaluate(() => JSON.stringify(gameState.rounds).length)).toBeGreaterThan(2);
  await context.setOffline(false);
});
test("privacy: playing and saving sends nothing to another host", async ({ page }) => {
  const outside = [];
  page.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith("http://localhost:4173") && outside.push(r.url()));
  await startGame(page);
  await page.locator("#mainContent button.wager-btn:visible").first().click();
  await page.evaluate(() => autosave());
  await page.waitForLoadState("networkidle");
  expect(outside).toEqual([]);
});
test("closing the tab mid-typing keeps the last keystrokes (debounced save is flushed)", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    gameState.teams[0].name = "Typed Late";
    autosaveDebounced();
  });
  await page.reload();
  await page.evaluate(() => resumeSession());
  expect((await names(page))[0]).toBe("Typed Late");
});
