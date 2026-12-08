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
