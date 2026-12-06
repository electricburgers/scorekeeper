// v23.70 — export / import saved team names as a .txt file.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("v23.70 team names .txt export / import", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    window.Blob = class { constructor(parts) { this.text = parts.join(""); } };
    window.URL.createObjectURL = (b) => ((window.__blob = b), "blob:x");
    window.HTMLAnchorElement.prototype.click = function () {
      window.__download = this.download;
    };
  });
  after(() => window.close());
  const names = () => JSON.parse(evalIn(window, "JSON.stringify(loadTeamNameHistory().map(e=>e.n))"));
  const blobText = () => window.__blob.text;

  it("export adds the current game's names that aren't saved yet, then downloads the saved list", () => {
    evalIn(window, `TRStore.removeItem(TEAM_NAMES_KEY); mergeTeamNames(["Pub Heroes"], 5000);
      gameState.teams = [{name:"pub heroes"},{name:"Team 2"},{name:"Brain Trust"},{name:"Quiz Khalifa"}];`);
    evalIn(window, "exportTeamNames()");
    assert.deepEqual(names(), ["Brain Trust", "Quiz Khalifa", "Pub Heroes"]);
    assert.equal(window.__download, "Scorekeeper Team Names.txt");
    assert.equal(blobText(), "Brain Trust\nQuiz Khalifa\nPub Heroes\n");
  });
  it("import reads one name per line, skips blanks and placeholders, keeps existing spelling", async () => {
    evalIn(window, `TRStore.removeItem(TEAM_NAMES_KEY); mergeTeamNames(["The Quizzards"], 5000)`);
    window.__f = new window.File(["﻿Alpha\r\n\r\nthe quizzards\nTeam 7\n  Beta  \nAlpha\n"], "n.txt");
    await evalIn(window, `onTeamNamesTxtPicked({target:{files:[window.__f], value:""}})`);
    assert.deepEqual(names().sort(), ["Alpha", "Beta", "The Quizzards"]);
    assert.equal(evalIn(window, "loadTeamNameHistory().some(e=>e.n==='the quizzards')"), false);
  });
  it("the dialog has Export names and Import names buttons", () => {
    const d = window.document;
    assert.ok(d.querySelector("#teamNamesOverlay button[onclick='exportTeamNames()']"));
    assert.ok(d.querySelector("#teamNamesOverlay button[onclick='pickTeamNamesTxt()']"));
    assert.equal(d.getElementById("teamNamesTxtInput").accept, ".txt,text/plain");
  });
});
