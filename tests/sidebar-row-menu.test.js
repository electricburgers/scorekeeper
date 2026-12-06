// The Scores sidebar's row menu: Team Report and choosing the Craft Prize winner by hand.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Scores sidebar row menu", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const $ = (sel) => w.document.querySelector(sel);
  const row = (ti) => $(`.score-row[data-ti="${ti}"]`);
  const menuButtons = () => Array.from(w.document.querySelectorAll(".sr-menu button"));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const winner = () => E("gameState.craftPrizeWinner ? gameState.craftPrizeWinner.ti : null");
  const confirmShown = () => $("#confirmOverlay").classList.contains("show");
  const escape = () => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  // Five teams with Excluding Top 2: adjustments make teams 0 and 1 the top two.
  beforeEach(() =>
    E(`resetBoardUi(); closeAudit(); gameState = freshState(); gameState.gameStarted = true;
       gameState.teams = ["A","B","C","D","E"].map((n) => freshTeam("Team " + n));
       gameState.teams.forEach((t, i) => (t.adjustment = 50 - i * 10));
       renderAll();`),
  );

  it("a tap on a row opens the menu without picking a winner, and a second tap closes it", () => {
    row(2).querySelector(".sr-score").click();
    assert.deepEqual(menuButtons().map((b) => b.textContent), ["Team Report", "Set as Craft Prize winner"]);
    assert.equal(row(2).querySelector(".sr-name").getAttribute("aria-expanded"), "true");
    assert.equal(winner(), null);
    row(2).querySelector(".sr-name").click();
    assert.equal(menuButtons().length, 0);
  });
  it("keeps only one menu open", () => {
    row(2).click();
    row(3).click();
    assert.equal(w.document.querySelectorAll(".sr-menu").length, 1);
    assert.ok(row(3).querySelector(".sr-menu"));
  });
  it("right-click opens the menu in place of the browser's own", () => {
    const e = new w.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    row(3).dispatchEvent(e);
    assert.ok(e.defaultPrevented);
    assert.ok(row(3).querySelector(".sr-menu"));
  });
  it("Team Report opens that team's report and closes the menu", () => {
    row(3).click();
    menuButtons()[0].click();
    assert.ok($("#auditOverlay").classList.contains("show"));
    assert.match($("#auditModal").textContent, /Team D/);
    assert.equal(menuButtons().length, 0);
  });
  it("sets an eligible first winner without asking, then clears it", async () => {
    row(3).click();
    menuButtons()[1].click();
    await tick();
    assert.equal(confirmShown(), false);
    assert.equal(winner(), 3);
    row(3).click();
    assert.equal(menuButtons()[1].textContent, "Clear Craft Prize winner");
    menuButtons()[1].click();
    await tick();
    assert.equal(winner(), null);
  });
  it("asks before replacing a winner, and Cancel keeps the old one", async () => {
    E("toggleCraftPrize(3)");
    row(4).click();
    menuButtons()[1].click();
    assert.ok(confirmShown());
    assert.match($("#confirmMessage").textContent, /Replace Team D with Team E/);
    E("confirmDialogRespond(false)");
    await tick();
    assert.equal(winner(), 3);
    row(4).click();
    menuButtons()[1].click();
    E("confirmDialogRespond(true)");
    await tick();
    assert.equal(winner(), 4);
  });
  it("warns about a top-place or paused team, and still allows it", async () => {
    row(0).click();
    menuButtons()[1].click();
    assert.match($("#confirmMessage").textContent, /Team A is in a top place/);
    E("confirmDialogRespond(true)");
    await tick();
    assert.equal(winner(), 0);
    E("toggleCraftPrize(0); togglePause(3)");
    row(3).click();
    menuButtons()[1].click();
    assert.match($("#confirmMessage").textContent, /Team D is paused/);
    E("confirmDialogRespond(false)");
    await tick();
    assert.equal(winner(), null);
  });
  it("can't pick by hand during a drumroll", async () => {
    E("craftDrawState = { active: true, pool: [2, 3, 4], totalMs: 6000, startedAt: 0 }");
    row(3).click();
    assert.ok(menuButtons()[1].disabled);
    E("chooseCraftWinnerFromSbMenu(3)");
    await tick();
    assert.equal(winner(), null);
    E("craftDrawState = null");
  });
  it("closes on a press elsewhere, and Escape closes the menu before the scores sheet", () => {
    row(3).click();
    w.document.body.click();
    assert.equal(menuButtons().length, 0);
    E("toggleSidebar()");
    row(3).click();
    escape();
    assert.equal(menuButtons().length, 0);
    assert.ok($("#sidebar").classList.contains("open"));
    escape();
    assert.equal($("#sidebar").classList.contains("open"), false);
  });
});
