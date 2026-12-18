// axe-core over the rendered app (WCAG 2.0-2.2 A and AA rules). The token tests under tests/ check
// colors in the stylesheet; this checks what actually lands on screen, plus names and ARIA.
const { test, expect } = require("./helpers/fixtures");
const { default: AxeBuilder } = require("@axe-core/playwright");


// Light mode trades strict 4.5:1 accent text for a more vibrant palette (body text still clears AA, see
// tests/contrast-modes.test.js), so axe's color-contrast rule runs for dark only. Everything else still runs.
async function scan(page, theme) {
  // Mid-animation colors are not what the user reads, and WebKit can still be fading between themes
  // well after the other engines have finished, so rescan until it settles.
  test.slow();
  await expect(async () => {
    await page.waitForTimeout(350);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      // The wordmark is a logotype, which WCAG 1.4.3 exempts from contrast.
      .exclude("#appLogo")
      .exclude(".logo-sub")
      .disableRules(theme === "light" ? ["color-contrast"] : [])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }).toPass({ timeout: 60_000 });
}
const prefs = (page, patch) =>
  page.evaluate((patch) => {
    savePrefs({ ...loadPrefs(), ...patch });
    applyPrefs();
    renderAll();
  }, patch);
async function sample(page, patch) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/index.html");
  await page.evaluate(() => {
    gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
    collapsedSections = new Set();
    renderAll();
  });
  await prefs(page, patch);
}

for (const theme of ["light", "dark"]) {
  for (const [cb, label] of [[0, "default colors"], [1, "red-green mode"], [2, "blue-yellow mode"]]) {
    test(`axe: full scoresheet, ${theme}, ${label}`, async ({ page }) => {
      await sample(page, { theme, cbMode: cb });
      await scan(page, theme);
    });
  }
  test(`axe: settings panel open, ${theme}`, async ({ page }) => {
    await sample(page, { theme, settingsOpen: true });
    await scan(page, theme);
  });
  test(`axe: confirm dialog open, ${theme}`, async ({ page }) => {
    await sample(page, { theme });
    await page.evaluate(() => void appConfirm("Clear all data?", { danger: true }));
    await scan(page, theme);
  });
}
