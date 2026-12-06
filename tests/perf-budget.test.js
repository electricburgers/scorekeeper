// Performance budgets. jsdom is far slower than a browser, so the limits are generous: they are
// there to catch an accidental O(n^2) or O(n^3) change (time jumping by 10x), not 10% drifts.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("performance: scoring and rendering stay near-linear in team count", () => {
  let w;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());

  const setup = (n) =>
    evalIn(
      w,
      `(() => {
        gameState = freshState();
        gameState.teams = Array.from({ length: ${n} }, (_, i) => freshTeam("Team " + i));
        gameState.teams.forEach((t, i) => { t.scoreGuess = String(i % 40); t.adjustment = (i * 7) % 30; });
        gameState.rounds.forEach((r) => r.questions.forEach((q) => gameState.teams.forEach((_, ti) => (q[ti] = { w: (ti % 3) + 1 }))));
      })(); 0`,
    );
  // Median of a few runs, to ride out GC pauses.
  const timeMs = (expr, runs = 5) => {
    const t = [];
    for (let i = 0; i < runs; i++) {
      const a = process.hrtime.bigint();
      evalIn(w, expr);
      t.push(Number(process.hrtime.bigint() - a) / 1e6);
    }
    return t.sort((x, y) => x - y)[Math.floor(runs / 2)];
  };

  it("a full scoring pass (ranking + final results) for 100 teams takes well under 100 ms", () => {
    setup(100);
    const ms = timeMs("withScoreMemo(() => { ranked(); rankMap(); finalResultsRows(); }); 0");
    assert.ok(ms < 100, `took ${ms.toFixed(1)} ms`);
  });
  it("memoized scoring does at most one roundSub computation per (team, round)", () => {
    setup(30);
    const calls = evalIn(
      w,
      `(() => {
        let n = 0;
        const raw = roundSubRaw;
        roundSubRaw = (ti, ri) => (n++, raw(ti, ri));
        withScoreMemo(() => { ranked(); rankMap(); finalResultsRows(); gameState.teams.forEach((_, ti) => grandTotal(ti)); });
        roundSubRaw = raw;
        return n;
      })()`,
    );
    assert.ok(calls <= 30 * 4, `${calls} roundSub computations for 30 teams x 4 rounds`);
  });
  it("scoring cost grows roughly linearly: 8x the teams costs far less than 64x the time", () => {
    const expr = "withScoreMemo(() => { ranked(); rankMap(); finalResultsRows(); }); 0";
    setup(25);
    const small = Math.max(timeMs(expr, 9), 0.05);
    setup(200);
    const big = timeMs(expr, 9);
    assert.ok(big / small < 40, `25 teams ${small.toFixed(2)} ms, 200 teams ${big.toFixed(2)} ms`);
  });
  it("a full renderAll() for 60 teams finishes within 3 seconds", () => {
    setup(60);
    const ms = timeMs("renderAll(); 0", 3);
    assert.ok(ms < 3000, `took ${ms.toFixed(0)} ms`);
  });
});
