// v23.84 — Catch the leaders can be viewed as of a round or question; difficulty includes bonuses.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("catch the leaders as-of", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    evalIn(window, `gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); renderAll(); chartSelection=null; openProgressChart(); chartSetKind("catchup");`);
  });
  after(() => window.close());

  it("an earlier round shows lower totals and leaves the live game untouched", () => {
    const out = JSON.parse(evalIn(window, `(function(){
      const before = JSON.stringify(gameState);
      const now = catchupData().map(r=>r.total);
      catchupSetBy("round"); catchupSetKey(catchupChoices("round")[0].key);
      const early = catchupData().map(r=>r.total);
      const same = before === JSON.stringify(gameState);
      const q = catchupChoices("question").length, r = catchupChoices("round").length;
      return JSON.stringify({now, early, same, q, r});})()`));
    assert.ok(out.same);
    assert.ok(out.q > out.r && out.r > 0);
    assert.ok(Math.max(...out.early) < Math.max(...out.now));
  });
  it("draws with a point picked, and back to now", () => {
    evalIn(window, `catchupSetBy("question")`);
    assert.match(evalIn(window, "chartTitle()"), /after r\d/);
    evalIn(window, `catchupSetBy("now")`);
    assert.match(evalIn(window, "chartTitle()"), /^Can they catch the leaders\? · (top \d+|all teams|\d+ teams?)( · .+)?$/);
  });
  it("difficulty includes a bonus bar", () => {
    assert.ok(evalIn(window, `difficultyData().some(d => d.label === "Bonus")`));
  });
});
