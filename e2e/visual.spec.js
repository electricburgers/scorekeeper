// Visual regression: the sample game in each theme at desktop and phone size. Baselines live in
// e2e/visual.spec.js-snapshots/ and are per-OS. Create or refresh them with:
//   npm run test:visual -- --update-snapshots
const { test, expect } = require("./helpers/fixtures");

for (const theme of ["dark", "light"]) {
  test(`@visual sample game, ${theme} theme`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
    await page.goto("/index.html");
    await page.evaluate((theme) => {
      gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
      const p = loadPrefs();
      p.theme = theme;
      savePrefs(p);
      applyPrefs();
      renderAll();
    }, theme);
    await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot(`sample-${theme}-${info.project.name}.png`, { fullPage: false });
  });
}

for (const theme of ["dark", "light"]) {
  test(`@visual Final Results with a team menu open, ${theme} theme`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
    await page.goto("/index.html");
    await page.evaluate((theme) => {
      gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
      const p = loadPrefs();
      p.theme = theme;
      savePrefs(p);
      applyPrefs();
      renderAll();
      const sec = document.getElementById("sec-final");
      if (sec.classList.contains("collapsed")) sec.querySelector(".section-header").click();
      window.toggleFrMenu(1);
    }, theme);
    await page.waitForTimeout(300);
    await page.locator("#sec-final .final-table").scrollIntoViewIfNeeded();
    await expect(page.locator("#sec-final .final-table")).toHaveScreenshot(`final-menu-${theme}-${info.project.name}.png`);
  });
}

// Settings with every Advanced group open, a chart, and a round in progress.
async function open(page, theme, prefs = {}) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/index.html");
  await page.evaluate(
    ([theme, prefs]) => {
      gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
      savePrefs({ ...loadPrefs(), theme, ...prefs });
      applyPrefs();
      renderAll();
    },
    [theme, prefs],
  );
}
for (const theme of ["dark", "light"]) {
  test(`@visual Settings, ${theme} theme`, async ({ page }, info) => {
    await page.setViewportSize({ width: info.project.use.viewport.width, height: 2600 });
    await open(page, theme, { settingsOpen: true, advancedOpen: true });
    await page.evaluate(() => {
      document.querySelectorAll(".settings-group:not([hidden])").forEach((d) => (d.open = true));
      document.querySelector(".settings-meta").style.display = "none"; // the version changes every release
    });
    await page.waitForTimeout(300);
    await expect(page.locator("#settingsPanel")).toHaveScreenshot(`settings-${theme}-${info.project.name}.png`);
  });
}
test("@visual score chart", async ({ page }, info) => {
  await open(page, "dark");
  await page.evaluate(() => openProgressChart());
  await page.waitForTimeout(500);
  await expect(page).toHaveScreenshot(`chart-${info.project.name}.png`);
});
test("@visual a round in progress", async ({ page }, info) => {
  await open(page, "dark");
  await page.evaluate(() => {
    gameState = devBuildFixture("regular", "r1-mid");
    collapsedSections.delete("sec-r1");
    renderAll();
    // Hide what is above the round instead of scrolling to it: the scroll position differs by a few px between Macs.
    for (let el = document.getElementById("sec-r1").previousElementSibling; el; el = el.previousElementSibling) el.style.display = "none";
    document.querySelector(".tutorial-firstrun")?.remove();
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(300);
  await expect(page).toHaveScreenshot(`mid-round-${info.project.name}.png`);
});
