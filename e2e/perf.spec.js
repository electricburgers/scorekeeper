// Timed performance tests (npm run test:perf). Chromium with the CPU slowed 4x, to stand in for a
// mid-range phone, and a full game on the board. One worker, so other tests don't skew the clock.
// Budgets catch a large regression, not small drift; each run prints its numbers.
const { test, expect } = require("./helpers/fixtures");
const { startGame } = require("./helpers/game");

const TEAMS = Array.from({ length: 60 }, (_, i) => "Team " + i);
const RUNS = 5;

test.beforeEach(async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
});

async function fullGame(page) {
  await startGame(page, { teams: TEAMS });
  await page.evaluate(() => {
    gameState.rounds.forEach((r) => r.questions.forEach((q) => gameState.teams.forEach((_, ti) => (q[ti] = { w: (ti % 3) + 1 }))));
    renderAll();
  });
}

// Median time from running `fn` in the page until the next frame has been painted.
async function timePaint(page, fn, arg) {
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    times.push(
      await page.evaluate(
        async ([src, a, run]) => {
          const work = new Function("return " + src)();
          const start = performance.now();
          await work(a, run);
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
          return performance.now() - start;
        },
        [fn.toString(), arg, i],
      ),
    );
  }
  return times.sort((a, b) => a - b)[Math.floor(RUNS / 2)];
}

function check(name, ms, budget) {
  console.log(`[perf] ${test.info().project.name} ${name}: ${ms.toFixed(0)} ms (budget ${budget})`);
  expect(ms, name).toBeLessThan(budget);
}

test.describe("@perf", () => {
  // Five runs at 4x slowdown add up: the theme switch alone is ~4 s a run on a CI runner.
  test.setTimeout(120000);

  test("first load is ready to use", async ({ page }) => {
    await page.goto("/index.html");
    const ms = await page.evaluate(() => performance.getEntriesByType("navigation")[0].loadEventEnd);
    check("page load", ms, 3000);
  });

  test("full re-render of a 60-team game", async ({ page }) => {
    await fullGame(page);
    const ms = await timePaint(page, (_, run) => {
      gameState.teams.forEach((t, i) => (t.name = `Team ${run}-${i}`)); // unchanged markup is skipped
      renderAll();
    });
    check("renderAll", ms, 4000);
  });

  test("tapping a wager button repaints quickly", async ({ page }) => {
    await fullGame(page);
    const ms = await timePaint(page, () => document.querySelector("#mainContent button.wager-btn").click());
    check("wager tap", ms, 600);
  });

  test("a tap and opening a round with 40 teams and the other rounds folded", async ({ page }) => {
    await startGame(page, { teams: TEAMS.slice(0, 40) });
    await page.evaluate(() => {
      collapsedSections = new Set(["sec-r2", "sec-r3", "sec-r4"]);
      renderAll();
    });
    check("wager tap, rounds folded", await timePaint(page, () => document.querySelector("#sec-r1 button.wager-btn").click()), 400);
    check("open a round", await timePaint(page, (_, run) => toggleSection("sec-r" + (2 + (run % 3)))), 1000);
  });

  test("saving a changed 60-team game", async ({ page }) => {
    await fullGame(page);
    const ms = await timePaint(page, (_, run) => {
      gameState.meta.hostName = "Host " + run; // an unchanged save is skipped
      autosave();
    });
    check("autosave", ms, 200);
  });

  test("opening a Team Report", async ({ page }) => {
    await fullGame(page);
    check("team report", await timePaint(page, (_, run) => openAudit(run)), 800);
  });

  test("switching theme", async ({ page }) => {
    await fullGame(page);
    // CI machines differ up to 2x in speed, so this is judged against a re-render on the same one (normally 2-3.6x).
    const render = await timePaint(page, (_, run) => {
      gameState.teams.forEach((t, i) => (t.name = `Team ${run}-${i}`));
      renderAll();
    });
    const ms = await timePaint(page, () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
    console.log(`[perf] ${test.info().project.name} theme switch: ${(ms / render).toFixed(1)}x a re-render of ${render.toFixed(0)} ms`);
    check("theme switch", ms, Math.round(render * 5));
  });

  test("reload and resume a 60-team game", async ({ page }) => {
    await fullGame(page);
    await page.evaluate(() => autosave());
    const start = Date.now();
    await page.reload();
    await page.evaluate(() => resumeSession());
    await expect(page.locator("#sec-r1 .section-header")).toBeAttached(); // rounds resume folded
    check("reload and resume", Date.now() - start, 5000);
    expect(await page.evaluate(() => gameState.teams.length)).toBe(60);
  });

  test("PDF export of a 60-team game, including loading jsPDF", async ({ page }) => {
    await fullGame(page);
    const start = Date.now();
    const download = page.waitForEvent("download");
    await page.evaluate(() => void exportPDF());
    await download;
    check("PDF export", Date.now() - start, 6000);
  });
});
