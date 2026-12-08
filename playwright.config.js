// Real-browser tests (npm run test:e2e). jsdom (npm test) can't check layout, the service worker,
// downloads or real storage; these can. Visual snapshots are macOS/Linux-specific, so they live in
// e2e/visual.spec.js and run only on request (npm run test:visual).
const { defineConfig } = require("@playwright/test");

const desktop = { viewport: { width: 1280, height: 800 } };
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true };

module.exports = defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://localhost:4173", serviceWorkers: "allow" },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  webServer: {
    command: "node e2e/server.js",
    url: "http://localhost:4173/index.html",
    reuseExistingServer: !process.env.CI,
  },
  // WebKit is the engine behind Safari and every iPhone and iPad browser. It skips @visual (no
  // WebKit baselines) and @perf (the CPU throttle is Chromium-only).
  projects: [
    { name: "desktop", use: desktop },
    { name: "phone", use: phone },
    { name: "webkit-desktop", use: { ...desktop, browserName: "webkit" }, grepInvert: /@visual|@perf/ },
    { name: "webkit-phone", use: { ...phone, browserName: "webkit" }, grepInvert: /@visual|@perf/ },
    // Firefox desktop only (Firefox on phones is the same Gecko engine, and hosts mostly use Chrome or Safari).
    { name: "firefox-desktop", use: { ...desktop, browserName: "firefox" }, grepInvert: /@visual|@perf/ },
  ],
});
