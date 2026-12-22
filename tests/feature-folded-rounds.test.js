// A folded round has no team rows until it is opened, so a tap with a big roster redraws less.
"use strict";
const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("folded rounds", () => {
  let w;
  const E = (s) => evalIn(w, s);
  const rows = (ri) => w.document.querySelectorAll(`#sec-r${ri} [data-ta]`).length;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() => E("gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); resetBoardUi(); renderAll(); 0"));

  it("has its header but no rows", () => {
    for (let ri = 1; ri <= 4; ri++) {
      assert.ok(w.document.querySelector(`#sec-r${ri} .section-header`));
      assert.equal(rows(ri), 0);
    }
  });

  it("builds its rows, with the saved scores, when opened", () => {
    E('toggleSection("sec-r2")');
    assert.ok(rows(2) > 0);
    assert.ok(w.document.querySelector("#sec-r2 .result-btn.correct-sel"));
    assert.ok(!w.document.getElementById("sec-r2").classList.contains("collapsed"));
    assert.equal(rows(1), 0, "other rounds stay unbuilt");
  });

  it("keeps its rows to slide shut, and drops them at the next redraw", () => {
    E('toggleSection("sec-r1"); toggleSection("sec-r1")');
    assert.ok(rows(1) > 0);
    E("gameState.teams[0].name = 'Renamed'; renderAll()");
    assert.equal(rows(1), 0);
    E('toggleSection("sec-r1")');
    assert.match(w.document.getElementById("sec-r1").textContent, /Renamed/);
  });

  it("jumping to an unscored question builds its round", () => {
    E("gameState.rounds[2].questions[0] = {}; gameState.rounds[2].questions[1] = {}; gameState.rounds[2].questions[2] = {}; gameState.rounds[2].questions[3] = {}; renderAll()");
    E("jumpToFirstUnanswered()");
    assert.ok(w.document.querySelector("#qblock-2-0 [data-ta]"));
  });

  it("the N key selects the first row of a round that was folded", () => {
    E("gameState.rounds[0].questions[0] = {}; renderAll(); kbJumpToNextUnscored()");
    assert.ok(w.document.querySelector("#sec-r1 [data-ta].kb-row"));
  });
});
