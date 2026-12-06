// v23.35 — remembered team names: autofill list, save on export, backup round-trip, manager.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("v23.35 team name autofill", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
  });
  after(() => window.close());

  it("starts empty and does not save names while typing", () => {
    evalIn(window, `gameState.teams = [freshTeam("Quizzrds")]; autosave();`);
    assert.equal(evalIn(window, "loadTeamNameHistory().length"), 0);
  });
  it("saves real names on export, skips placeholders, dedupes case-insensitively", () => {
    evalIn(window, `gameState.teams = [freshTeam("The Quizzards"), freshTeam("Team 2"), freshTeam(""), freshTeam("the quizzards")]; rememberTeamNames();`);
    assert.equal(evalIn(window, "JSON.stringify(loadTeamNameHistory().map(e=>e.n))"), '["the quizzards"]');
  });
  it("feeds the datalist and team inputs use it", () => {
    assert.equal(window.document.querySelectorAll("#teamNameList option").length, 1);
    evalIn(window, `renderAll()`);
    const inp = window.document.querySelector("#sec-teams .team-name-cell input");
    assert.equal(inp.getAttribute("list"), "teamNameList");
  });
  it("caps the list and keeps newest", () => {
    evalIn(window, `mergeTeamNames(Array.from({length:250},(_, i)=>"Name "+i), 5); mergeTeamNames(["Fresh"], Date.now() + 1e6);`);
    assert.equal(evalIn(window, "loadTeamNameHistory().length"), 200);
    assert.equal(evalIn(window, "loadTeamNameHistory()[0].n"), "Fresh");
  });
  it("merges a backup file's history instead of replacing", () => {
    evalIn(window, `TRStore.removeItem(TEAM_NAMES_KEY); mergeTeamNames(["Local Crew"], 50);
      mergeSavedHistory({teamNameHistory:[{n:"Far Away FC",t:10},{n:"local crew",t:5}]});`);
    assert.equal(evalIn(window, "JSON.stringify(loadTeamNameHistory().map(e=>e.n))"), '["Local Crew","Far Away FC"]');
  });
  it("manager deletes one name and clears all", () => {
    evalIn(window, `deleteSavedTeamName("Far Away FC")`);
    assert.equal(evalIn(window, "JSON.stringify(loadTeamNameHistory().map(e=>e.n))"), '["Local Crew"]');
    assert.equal(window.document.querySelectorAll("#teamNamesList .tn-row").length, 1);
  });
});
