// Removing teams: every per-team record is keyed by team INDEX, so removing one team must shift
// every later team's records down by one (and leave earlier teams alone) in every place a score
// can live: question wagers, Bonus, No answer marks, the Q5 wagers (Round 1 / 3, Halftime, Final),
// the craft prize winner, the Exclude Top setting, and the open-adjustment panels. Also covers
// "delete teams with no score guess" and its two refusal cases.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Team removal reindexes every per-team record", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const J = (expr) => JSON.parse(E(`JSON.stringify(${expr})`));
  // Confirm dialogs are real DOM; click through whichever one the call opens.
  const confirmed = async (call) => {
    const p = E(call);
    await new Promise((r) => setTimeout(r, 10));
    w.document.getElementById("confirmOkBtn").click();
    return p;
  };
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() =>
    E(`gameState = freshState(); adjOpenTeams = new Set(); taMenuKey = null;
       gameState.teams = ["Ann", "Ben", "Cat", "Dee"].map((n) => freshTeam(n)); renderAll();`),
  );

  it("removing a middle team moves later teams' Q5 wagers (Round 1, Round 3, Halftime, Final) down and keeps earlier ones", () => {
    E(`gameState.wager1 = { 0: { wager: 1, correct: true }, 2: { wager: 3, correct: false }, 3: { wager: 5, correct: true } };
       gameState.wager3 = { 1: { wager: 7, correct: true }, 3: { wager: 9, correct: false } };
       gameState.halftime = { 0: { wager: 2, correct: true }, 3: { wager: 4, correct: true } };
       gameState.finalWager = { 1: { wager: 6, correct: false }, 3: { wager: 8, correct: true } };`);
    E("removeTeamAt(1)"); // Ben leaves: Cat -> 1, Dee -> 2
    assert.deepEqual(J("gameState.teams.map((t) => t.name)"), ["Ann", "Cat", "Dee"]);
    assert.deepEqual(Object.keys(J("gameState.wager1")).sort(), ["0", "1", "2"]);
    assert.equal(J("gameState.wager1")[0].wager, 1, "Ann untouched");
    assert.equal(J("gameState.wager1")[1].wager, 3, "Cat moved from 2 to 1");
    assert.equal(J("gameState.wager1")[2].wager, 5, "Dee moved from 3 to 2");
    // Ben's own Round 3 / Final wagers are gone; Dee's moved to index 2.
    assert.deepEqual(Object.keys(J("gameState.wager3")), ["2"]);
    assert.equal(J("gameState.wager3")[2].wager, 9);
    assert.deepEqual(Object.keys(J("gameState.finalWager")), ["2"]);
    assert.equal(J("gameState.finalWager")[2].wager, 8);
    assert.deepEqual(Object.keys(J("gameState.halftime")).sort(), ["0", "2"]);
    assert.equal(J("gameState.halftime")[2].wager, 4);
  });

  it("each remaining team keeps exactly its own grand total after a removal", () => {
    E(`gameState.rounds[0].questions[0][0] = { wager: 1, correct: true };
       gameState.rounds[0].questions[0][2] = { wager: 3, correct: true };
       gameState.rounds[1].questions[1][3] = { wager: 3, correct: true };
       gameState.rounds[0].bonus[3] = 2; gameState.teams[2].adjustment = 4;`);
    const before = J("gameState.teams.map((t, i) => [t.name, grandTotal(i)])");
    E("removeTeamAt(0)");
    const after = J("gameState.teams.map((t, i) => [t.name, grandTotal(i)])");
    assert.deepEqual(after, before.slice(1));
  });

  it("No answer marks follow their team", () => {
    E(`gameState.rounds[0].questions[0][1] = { noAnswer: true }; gameState.rounds[0].questions[0][3] = { noAnswer: true };`);
    E("removeTeamAt(1)");
    assert.deepEqual(Object.keys(J("gameState.rounds[0].questions[0]")), ["2"], "Dee's mark moved from 3 to 2; Ben's went with Ben");
  });

  it("Bonus 'none' marks follow their team", () => {
    E(`gameState.rounds[0].bonusNone = { 1: true, 3: true };`);
    E("removeTeamAt(0)");
    assert.deepEqual(Object.keys(J("gameState.rounds[0].bonusNone")).sort(), ["0", "2"]);
  });

  it("the craft prize winner follows its team by id, and is cleared when that team is removed", () => {
    const winner = (ti) => E(`gameState.craftPrizeWinner = { teamId: gameState.teams[${ti}].id, ti: ${ti} }`);
    winner(3);
    E("removeTeamAt(1)");
    assert.equal(E("gameState.craftPrizeWinner.ti"), 2);
    assert.equal(E("gameState.teams[gameState.craftPrizeWinner.ti].name"), "Dee");
    E("removeTeamAt(2)"); // remove the winner
    assert.equal(E("gameState.craftPrizeWinner"), null);
  });

  it("Exclude Top N is pulled back under the new roster ceiling", () => {
    E(`gameState.meta.excludeTopN = 3`);
    E("removeTeamAt(0)"); // 3 teams left, so at most 2 can be excluded
    assert.equal(E("gameState.meta.excludeTopN"), 2);
    E("removeTeamAt(0)");
    assert.equal(E("gameState.meta.excludeTopN"), 1);
  });

  it("open Adjustment panels follow their team; the removed team's panel is dropped", () => {
    E(`adjOpenTeams = new Set([0, 1, 3])`);
    E("removeTeamAt(1)");
    assert.deepEqual([...J("[...adjOpenTeams]")].sort(), [0, 2]);
  });

  it("removeTeam() asks first and, once confirmed, removes and re-renders the Teams list", async () => {
    await confirmed("removeTeam(2)");
    assert.deepEqual(J("gameState.teams.map((t) => t.name)"), ["Ann", "Ben", "Dee"]);
    assert.equal(w.document.querySelectorAll("#sec-teams .team-entry").length, 3);
  });

  describe("Delete teams with no score guess", () => {
    const guessFor = (...names) =>
      E(`gameState.teams.forEach((t) => { t.scoreGuess = ${JSON.stringify(names)}.includes(t.name) ? 50 : ""; })`);
    const dialog = () => w.document.getElementById("confirmMessage").textContent;
    const dismiss = () => w.document.getElementById("confirmOkBtn").click();

    it("removes only the teams with a blank guess, and their scores go with them", async () => {
      E(`gameState.rounds[0].questions[0][1] = { wager: 2, correct: true }; gameState.rounds[0].questions[0][2] = { wager: 3, correct: true };`);
      guessFor("Ann", "Cat");
      await confirmed("removeTeamsWithoutGuess()");
      assert.deepEqual(J("gameState.teams.map((t) => t.name)"), ["Ann", "Cat"]);
      assert.equal(E("grandTotal(0)"), 0);
      assert.equal(E("grandTotal(1)"), 3, "Cat kept her own Q1 score under her new index");
    });

    it("names the teams about to go in the confirmation, and declining deletes nothing", async () => {
      guessFor("Ann", "Dee");
      const p = E("removeTeamsWithoutGuess()");
      await new Promise((r) => setTimeout(r, 10));
      assert.match(dialog(), /Delete 2 teams with no score guess \(Ben, Cat\)/);
      w.document.getElementById("confirmCancelBtn").click();
      await p;
      assert.equal(E("gameState.teams.length"), 4);
    });

    it("refuses when every team already has a guess", async () => {
      guessFor("Ann", "Ben", "Cat", "Dee");
      const p = E("removeTeamsWithoutGuess()");
      await new Promise((r) => setTimeout(r, 10));
      assert.match(dialog(), /nothing to delete/);
      dismiss();
      await p;
      assert.equal(E("gameState.teams.length"), 4);
    });

    it("refuses when no team has a guess, so the roster is never emptied", async () => {
      guessFor();
      const p = E("removeTeamsWithoutGuess()");
      await new Promise((r) => setTimeout(r, 10));
      assert.match(dialog(), /would empty the roster/);
      dismiss();
      await p;
      assert.equal(E("gameState.teams.length"), 4);
    });
  });
});
