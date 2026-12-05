// v23.47 — prizes in Event Details, shown in Final Results; locked-header contrast; Q5 header; BON chip.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadAppWindow, evalIn } = require("./helpers/load-app");
const css = fs.readFileSync(path.join(__dirname, "..", "css/styles.css"), "utf8");

describe("v23.47 prizes", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
  });
  after(() => window.close());

  it("a fresh game has no prizes, and migrateState clamps what comes in", () => {
    assert.equal(evalIn(window, "JSON.stringify(freshState().meta.prizes)"), "[]");
    const out = JSON.parse(evalIn(window, `JSON.stringify(migrateState({meta:{prizes:["x".repeat(99), 5, "ok", "a","b","c","d","e","f","g","h","i"]},teams:[]}).meta.prizes)`));
    assert.equal(out.length, 10);
    assert.equal(out[0].length, 40);
    assert.equal(out[1], "");
  });
  it("Event Details shows three prize fields with the Final Results hint, and Add prize stops at 10", () => {
    evalIn(window, "gameState.meta.prizes=[]; renderLeft()");
    const d = window.document;
    assert.equal(d.querySelectorAll("#sec-meta-opt .prize-row input").length, 3);
    assert.match(d.querySelector("#sec-meta-opt .prize-row input").title, /Displays in Final Results/);
    for (let i = 0; i < 12; i++) evalIn(window, "addPrize()");
    assert.equal(d.querySelectorAll("#sec-meta-opt .prize-row input").length, 10);
    evalIn(window, "removePrize(9)");
    assert.equal(d.querySelectorAll("#sec-meta-opt .prize-row input").length, 9);
  });
  it("Final Results prints the prize under the team in that place, and CB Prize for the drawing winner", () => {
    evalIn(window, `gameState.teams=[freshTeam("Alpha"),freshTeam("Beta")];gameState.meta.prizes=["Round of drinks","Swag"];gameState.teams[1].craftPrize=true;`);
    const html = evalIn(window, "renderFinalResults()");
    const rows = [...new window.DOMParser().parseFromString(html, "text/html").querySelectorAll("tbody tr")];
    const first = rows.find((r) => /1st/.test(r.textContent));
    assert.match(first.querySelector(".fr-prize").textContent, /Round of drinks/);
    assert.match(html, /CB Prize/);
  });
  it("importPrizes reads a saved game's prizes", () => {
    assert.equal(evalIn(window, `JSON.stringify(importPrizes({meta:{prizes:["A","B"]}}))`), '["A","B"]');
    assert.equal(evalIn(window, `JSON.stringify(importPrizes({}))`), "[]");
  });
});

describe("v23.47 CSS", () => {
  it("locked Q5 badge and round ribbon are not recolored by the locked-title rule", () => {
    assert.match(css, /\.bonus-title span:not\(\.q-badge\):not\(\.q-round-tag\)/);
  });
  it("Q1-4 shrink when pinned only on phones", () => {
    assert.match(css, /@media \(max-width:768px\)\{\s*\.q-header\.is-stuck \.question-title:not\(\.bonus-title\)\{/);
  });
  it("the tablet Teams row falls back to BON when the checks column is narrow", () => {
    assert.match(css, /@container \(max-width:16rem\)\{\s*\.team-name-cell \.lbl-full\{display:none\}/);
  });
  it("the Final Results table is centered on tablet and desktop", () => {
    assert.match(css, /@media \(min-width:601px\)\{\.final-table\{margin-inline:auto\}\}/);
  });
});
