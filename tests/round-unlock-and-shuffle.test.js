// v23.32 — Q1 waits on the previous round's Bonus, round tag on question headers, Shuffle Team Order.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn, openRounds } = require("./helpers/load-app");

describe("v23.32", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    openRounds(window);
    evalIn(window, `gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
      gameState.rounds.forEach(r => { r.questions.forEach((q,i) => { for (const k in q) delete q[k]; }); r.bonus = {}; });
      gameState.halftime = {}; gameState.finalWager = {}; gameState.wager1 = {}; gameState.wager3 = {};
      gameState.rounds[0].questions[3][0] = {wager:1, correct:true};`);
  });
  after(() => window.close());

  it("R2 Q1 stays locked on a scored Q4 until the Round 1 Bonus has a score", () => {
    assert.equal(evalIn(window, "questionLocked(1,0)"), true);
    assert.match(evalIn(window, "questionLockedMessage(1,0)"), /R1 Bonus/);
    assert.equal(evalIn(window, "questionLockedBadge(1,0)"), "SCORE R1 BONUS FIRST");
    assert.equal(evalIn(window, "questionLockedBadge(3,0)"), "SCORE R3 BONUS FIRST");
    evalIn(window, "gameState.rounds[0].bonus[0] = 3");
    assert.equal(evalIn(window, "questionLocked(1,0)"), false);
  });
  it("R3 Q1 waits on the Round 2 wager (halftime)", () => {
    assert.equal(evalIn(window, "questionLocked(2,0)"), true);
    evalIn(window, "gameState.halftime[0] = {wager:5, correct:true}");
    assert.equal(evalIn(window, "questionLocked(2,0)"), false);
  });
  it("Q2 still follows Q1", () => {
    assert.equal(evalIn(window, "questionLockedBadge(0,1)"), "Score Q1 first");
  });
  it("question headers carry the round tag", () => {
    evalIn(window, "renderAll()");
    const tag = window.document.querySelector("#qblock-1-0 .q-header .q-round-tag");
    assert.equal(tag.textContent, "Round 2");
  });
  it("Shuffle keeps every team, and is disabled once scoring has started", () => {
    evalIn(window, `gameState.rounds.forEach(r => { r.questions.forEach(q => { for (const k in q) delete q[k]; }); r.bonus = {}; });
      gameState.halftime = {}; gameState.finalWager = {}; gameState.gameStarted = false; renderAll();`);
    const before = evalIn(window, "gameState.teams.map(t=>t.id).sort().join()");
    assert.equal(window.document.getElementById("shuffleTeamsBtn").disabled, false);
    evalIn(window, "shuffleTeams()");
    assert.equal(evalIn(window, "gameState.teams.map(t=>t.id).sort().join()"), before);
    evalIn(window, "gameState.rounds[0].questions[0][0] = {wager:1, correct:true}; renderAll();");
    assert.equal(window.document.getElementById("shuffleTeamsBtn").disabled, true);
    const order = evalIn(window, "gameState.teams.map(t=>t.id).join()");
    evalIn(window, "shuffleTeams()");
    assert.equal(evalIn(window, "gameState.teams.map(t=>t.id).join()"), order);
  });
});
