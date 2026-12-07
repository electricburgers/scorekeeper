// Final Results: tapping a team opens a menu under its row with Team Report and the Craft Prize button.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Final Results row menu", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const $ = (sel) => w.document.querySelector(sel);
  const row = (ti) => $(`#sec-final tr[onclick="toggleFrMenu(${ti})"]`);
  const buttons = () => Array.from(w.document.querySelectorAll("#sec-final .fr-menu button"));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const winner = () => E("gameState.craftPrizeWinner ? gameState.craftPrizeWinner.ti : null");
  const escape = () => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() =>
    E(`resetBoardUi(); closeAudit(); gameState = freshState(); gameState.gameStarted = true;
       gameState.teams = ["A","B","C"].map((n) => freshTeam("Team " + n));
       gameState.teams.forEach((t, i) => (t.adjustment = 30 - i * 10));
       renderAll();`),
  );

  it("tapping a team opens the menu under it, and a second tap closes it", () => {
    row(1).click();
    assert.deepEqual(buttons().map((b) => b.textContent), ["Team Report", "Set as Craft Prize winner"]);
    assert.equal(row(1).getAttribute("aria-expanded"), "true");
    assert.equal(row(1).nextElementSibling.classList.contains("fr-menu-tr"), true);
    row(1).click();
    assert.equal(buttons().length, 0);
  });
  it("keeps only one menu open", () => {
    row(0).click();
    row(2).click();
    assert.equal(w.document.querySelectorAll("#sec-final .fr-menu").length, 1);
    assert.equal(row(2).nextElementSibling.classList.contains("fr-menu-tr"), true);
  });
  it("Team Report opens that team's report and closes the menu", () => {
    row(2).click();
    buttons()[0].click();
    assert.ok($("#auditOverlay").classList.contains("show"));
    assert.match($("#auditModal").textContent, /Team C/);
    assert.equal(buttons().length, 0);
  });
  it("sets the Craft Prize winner by hand, then clears it", async () => {
    row(2).click();
    buttons()[1].click();
    await tick();
    assert.equal(winner(), 2);
    row(2).click();
    assert.equal(buttons()[1].textContent, "Clear Craft Prize winner");
    buttons()[1].click();
    await tick();
    assert.equal(winner(), null);
  });
  it("Esc and a tap elsewhere close it", () => {
    row(0).click();
    escape();
    assert.equal(buttons().length, 0);
    row(0).click();
    w.document.body.click();
    assert.equal(buttons().length, 0);
  });
});
