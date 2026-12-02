// Regression: the Scores sidebar must show exactly grandTotal() in every game mode. It once summed
// the addends by hand and dropped the Q5 wager stores (wager1 / wager3), so Theme Night, Tune and
// Rivals showed a lower total than Final Results.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("sidebar total matches grandTotal in every mode", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    window.HTMLElement.prototype.scrollIntoView = () => {};
  });
  after(() => window.close());
  const run = (js) => evalIn(window, js);
  beforeEach(() => {
    run("gameState = freshState(); renderAll();");
  });

  for (const mode of ["regular", "theme", "tune", "rivals"]) {
    it(`${mode}: sidebar score equals grandTotal with wagers, CB, Bonus and adjustment`, () => {
      run(`
        gameState.meta.mode = ${JSON.stringify(mode)};
        gameState.teams = ["A", "B"].map(freshTeam);
        gameState.teams[0].njcb = true;
        gameState.teams[0].bonusItem = true;
        gameState.teams[0].adjustment = 2;
        gameState.wager1[0] = { wager: 4, correct: true };
        gameState.halftime[0] = { wager: 6, correct: true };
        gameState.wager3[0] = { wager: 9, correct: true };
        gameState.finalWager[0] = { wager: 7, correct: false };
        gameState.wager1[1] = { wager: 3, correct: false };
        renderAll();
      `);
      const rows = [...window.document.querySelectorAll("#sidebarBody .score-row")];
      assert.equal(rows.length, 2);
      for (const row of rows) {
        const ti = +row.dataset.ti;
        const shown = +row.querySelector(".sr-score").textContent;
        assert.equal(shown, run(`grandTotal(${ti})`), `team ${ti}`);
      }
    });
  }

  it("theme: the Round 1 wager and CB/Bonus are reflected in the sidebar", () => {
    run(`
      gameState.meta.mode = "theme";
      gameState.teams = [freshTeam("A")];
      gameState.teams[0].njcb = true;
      gameState.teams[0].bonusItem = true;
      gameState.wager1[0] = { wager: 5, correct: true };
      renderAll();
    `);
    const score = +window.document.querySelector("#sidebarBody .sr-score").textContent;
    assert.equal(score, 5 + 3 + 5);
  });
});
