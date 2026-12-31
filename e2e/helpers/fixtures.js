// Drop-in for `require("@playwright/test")` in the specs. With COVERAGE=1 (Chromium only) it records
// V8 JavaScript coverage for every page a test opens and writes it to coverage/raw/, ready for
// `node scripts/coverage-report.js`. Without COVERAGE it adds nothing.
// LOOK=ios or LOOK=android runs the same specs with that look chosen (Settings > Look).
const base = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const RAW = path.join(__dirname, "..", "..", "coverage", "raw");
let seq = 0;

const test = base.test.extend({
  context: async ({ context, browserName }, use) => {
    if (process.env.LOOK)
      await context.addInitScript((look) => {
        try {
          const p = JSON.parse(localStorage.getItem("trivRev6_prefs") || "{}");
          if (!p.look) localStorage.setItem("trivRev6_prefs", JSON.stringify({ ...p, look }));
        } catch {
          /* storage is blocked in this test */
        }
      }, process.env.LOOK);
    if (!process.env.COVERAGE || browserName !== "chromium") return use(context);
    const started = [];
    const begin = async (page) => {
      try {
        await page.coverage.startJSCoverage({ resetOnNavigation: false });
        started.push(page);
      } catch {
        /* page already closed */
      }
    };
    context.on("page", begin);
    await Promise.all(context.pages().map(begin));
    await use(context);
    fs.mkdirSync(RAW, { recursive: true });
    for (const page of started) {
      try {
        const entries = (await page.coverage.stopJSCoverage()).filter((e) => /localhost:4173\/(js|faq\/js)\/|sw\.js/.test(e.url));
        fs.writeFileSync(path.join(RAW, `${process.pid}-${seq++}.json`), JSON.stringify(entries.map(({ url, source, functions }) => ({ url, length: (source || "").length, functions }))));
      } catch {
        /* closed during the test */
      }
    }
  },
});

module.exports = { test, expect: base.expect };
