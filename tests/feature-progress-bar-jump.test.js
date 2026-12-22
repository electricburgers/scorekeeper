// Tapping the progress bar goes to the first question no team is scored on, so a late team's gaps
// don't pull the host back to Round 1.
"use strict";
const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("progress bar jump", () => {
  let w;
  const E = (s) => evalIn(w, s);
  const openRounds = () => [...w.document.querySelectorAll('[id^="sec-r"]:not(.collapsed)')].map((el) => el.id);
  const tap = () => {
    E("savePrefs({ ...loadPrefs(), showProgressBar: true }); renderAll()");
    E("jumpFromProgressBar()");
  };
  // Every item in Rounds 1-4 scored by every team.
  const scoreAll = `for (let ri = 0; ri < 4; ri++) {
    gameState.teams.forEach((_, ti) => {
      for (let qi = 0; qi < 4; qi++) gameState.rounds[ri].questions[qi][ti] = { wager: 2, correct: true };
      if (hasBonusQ(ri)) gameState.rounds[ri].bonus[ti] = 0;
      if (roundWagerType(ri)) wagerStore(roundWagerType(ri))[ti] = { wager: 0, correct: true };
    });
  }`;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() => E(`gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); resetBoardUi(); ${scoreAll}; renderAll(); 0`));

  it("skips a late team's gaps and opens the first wholly unscored question", () => {
    E("delete gameState.rounds[0].questions[0][0]; gameState.rounds[2].questions[1] = {}");
    tap();
    assert.equal(w.document.querySelector(".mini-progress").getAttribute("onclick"), "jumpFromProgressBar()");
    assert.deepEqual(openRounds(), ["sec-r3"]);
    assert.ok(w.document.querySelector("#qblock-2-1 [data-ta]"));
  });

  it("stays on the question in progress, even with a late team's earlier gaps", () => {
    E("delete gameState.rounds[0].questions[0][0]; delete gameState.rounds[2].questions[1][0]");
    E("gameState.rounds[2].questions[2] = {}; gameState.rounds[2].questions[3] = {}; gameState.rounds[2].bonus = {}");
    E("gameState.rounds[3] = JSON.parse(JSON.stringify({ questions: [{}, {}, {}, {}], bonus: {} })); for (const k in wagerStore(roundWagerType(3))) delete wagerStore(roundWagerType(3))[k]");
    tap();
    assert.equal(w.document.querySelector(".mp-round").textContent, "Round 3 · Q2");
    assert.deepEqual(openRounds(), ["sec-r3"]);
  });

  it("names the round it will jump to", () => {
    E("delete gameState.rounds[0].questions[0][0]; gameState.rounds[2].questions[1] = {}");
    tap();
    assert.equal(w.document.querySelector(".mp-round").textContent, "Round 3 · Q2");
  });

  it("counts wagers and bonus questions as questions", () => {
    E("delete gameState.rounds[0].questions[0][0]; gameState.rounds[2].bonus = {}");
    tap();
    assert.deepEqual(openRounds(), ["sec-r3"]);
  });

  it("with nothing wholly unscored, goes to the latest gap", () => {
    E("delete gameState.rounds[0].questions[0][0]; delete gameState.rounds[3].questions[2][0]");
    tap();
    assert.deepEqual(openRounds(), ["sec-r4"]);
  });

  it("the N key still goes to the earliest gap", () => {
    E("delete gameState.rounds[0].questions[0][0]; gameState.rounds[2].questions[1] = {}; renderAll(); jumpToFirstUnanswered()");
    assert.deepEqual(openRounds(), ["sec-r1"]);
  });
});
