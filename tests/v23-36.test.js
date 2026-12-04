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

  it("defaults to All but 1 and needs 3 of 4 teams", () => {
    assert.equal(evalIn(window, "lockMode()"), "most");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 3);
    score(2);
    assert.equal(evalIn(window, "questionLocked(0,1)"), true);
    assert.match(evalIn(window, "questionLockedMessage(0,1)"), /needs 3 teams/);
    score(3);
    assert.equal(evalIn(window, "questionLocked(0,1)"), false);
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
  it("toggle cycles most -> one -> two -> most, and an old lockTwoTeams pref means two", () => {
    evalIn(window, `gameState.teams = ["A","B","C","D"].map(n => freshTeam(n))`);
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockMode()"), "one");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 1);
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockTeamsNeeded()"), 2);
    evalIn(window, "toggleLockTeams()");
    assert.equal(evalIn(window, "lockMode()"), "most");
    evalIn(window, `savePrefs({lockTwoTeams:true})`);
    assert.equal(evalIn(window, "lockMode()"), "two");
  });
});
