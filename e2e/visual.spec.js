// Visual regression: the sample game in each theme at desktop and phone size. Baselines live in
// e2e/visual.spec.js-snapshots/ and are per-OS. Create or refresh them with:
//   npm run test:visual -- --update-snapshots
const { test, expect } = require("@playwright/test");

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
