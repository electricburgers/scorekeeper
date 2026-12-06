// Real-browser tests (npm run test:e2e). jsdom (npm test) can't check layout, the service worker,
// downloads or real storage; these can. Visual snapshots are macOS/Linux-specific, so they live in
// e2e/visual.spec.js and run only on request (npm run test:visual).
const { defineConfig } = require("@playwright/test");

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
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
});
