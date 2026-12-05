// v23.36 — Unlock Next Question: "All but 1" mode (default), 1 team and 2 teams still available.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("v23.36 lock until n-1 teams answered", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    evalIn(window, `TRStore.removeItem(PREFS_KEY);
      gameState.teams = ["A","B","C","D"].map(n => freshTeam(n));
      gameState.rounds[0].questions[0] = {};`);
  });
  after(() => window.close());
  const score = (n) => evalIn(window, `gameState.rounds[0].questions[0] = {${Array.from({ length: n }, (_, i) => i + ":{wager:1,correct:true}").join(",")}}`);

  it("defaults to All but 3 (v23.42), which floors at 1 team in a 4-team game", () => {
    assert.equal(evalIn(window, "lockMode()"), "most3");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 1);
    evalIn(window, "savePrefs({lockMode:'most'})");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 3);
    score(2);
    assert.equal(evalIn(window, "questionLocked(0,1)"), true);
    assert.match(evalIn(window, "questionLockedMessage(0,1)"), /needs 1 more team scored \(2 of 3 done\)/);
    assert.match(evalIn(window, "questionLockedMessage(0,1)"), /Did a team leave\? Pause them and they stop counting/);
    score(3);
    assert.equal(evalIn(window, "questionLocked(0,1)"), false);
  });
  it("All but 3 needs n-3 teams in a bigger game", () => {
    evalIn(window, "TRStore.removeItem(PREFS_KEY); gameState.teams = ['A','B','C','D','E','F','G','H'].map(n => freshTeam(n))");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 5);
    evalIn(window, "gameState.teams[7].paused = true");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 4);
    evalIn(window, "gameState.teams = ['A','B','C','D'].map(n => freshTeam(n)); savePrefs({lockMode:'most'})");
  });
  it("ignores paused teams in n", () => {
    evalIn(window, "gameState.teams[3].paused = true");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 2);
    evalIn(window, "gameState.teams[3].paused = false");
  });
  it("needs at least 1 team in a 2-team game, and no lock at all with one team", () => {
    evalIn(window, "gameState.teams = gameState.teams.slice(0,2)");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 1);
    evalIn(window, "gameState.teams = gameState.teams.slice(0,1); gameState.rounds[0].questions[0] = {}");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 0);
    assert.equal(evalIn(window, "questionLocked(0,1)"), false);
    assert.equal(evalIn(window, "bonusLocked(0, null)"), false);
    evalIn(window, "savePrefs({lockMode:'two'})");
    assert.equal(evalIn(window, "questionLocked(0,1)"), false);
    evalIn(window, "TRStore.removeItem(PREFS_KEY)");
  });
  it("toggle cycles most3 -> one -> two -> most -> most3, and an old lockTwoTeams pref means two", () => {
    evalIn(window, `TRStore.removeItem(PREFS_KEY); gameState.teams = ["A","B","C","D"].map(n => freshTeam(n))`);
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockMode()"), "one");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 1);
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 2);
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockMode()"), "most");
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockMode()"), "most3");
    evalIn(window, `savePrefs({lockTwoTeams:true})`);
    assert.equal(evalIn(window, "lockMode()"), "two");
  });
});
