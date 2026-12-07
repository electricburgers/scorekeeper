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
  it("the menu slides down like a drawer and slides up before it is removed", async () => {
    w.__motion = true;
    try {
      row(1).click();
      assert.ok($("#sec-final .fr-menu").classList.contains("ta-menu-in"), "slides down on open");
      row(1).click();
      assert.ok($("#sec-final .fr-menu").classList.contains("ta-menu-out"), "slides up on close");
      assert.equal(buttons().length, 2, "still in place while sliding");
      row(1).click();
      assert.ok($("#sec-final .fr-menu").classList.contains("ta-menu-out"), "a tap mid-close does not restart it");
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(buttons().length, 0, "removed by the fallback timer when animationend never fires");
      assert.equal(E("frMenuTeamId"), null);
    } finally {
      w.__motion = false;
    }
  });
  it("removes the menu when animationend fires, before the fallback timer", () => {
    w.__motion = true;
    try {
      row(0).click();
      row(0).click();
      $("#sec-final .fr-menu").dispatchEvent(new w.Event("animationend"));
      assert.equal(buttons().length, 0);
    } finally {
      w.__motion = false;
    }
  });
  it("moving the menu from one row to another leaves exactly one menu", () => {
    w.__motion = true;
    try {
      row(0).click();
      row(2).click();
      assert.equal(w.document.querySelectorAll("#sec-final .fr-menu").length, 1);
      assert.equal(row(2).nextElementSibling.classList.contains("fr-menu-tr"), true);
    } finally {
      w.__motion = false;
    }
  });

  it("the menu row wears the tapped row's zebra, medal and paused classes", () => {
    E("gameState.teams[1].paused = true; renderAll();");
    const cls = (tr) => Array.from(tr.classList).filter((c) => c !== "fr-menu-tr").sort();
    for (const ti of [0, 1, 2]) {
      const before = cls(row(ti));
      row(ti).click();
      assert.deepEqual(cls(row(ti).nextElementSibling), before, `row ${ti}`);
      assert.equal(row(ti).getAttribute("aria-expanded"), "true");
      row(ti).click();
    }
    row(0).click();
    assert.ok(row(0).nextElementSibling.classList.contains("fr-gold"));
    row(1).click();
    assert.ok(row(1).nextElementSibling.classList.contains("fr-alt"));
    assert.ok(row(1).nextElementSibling.classList.contains("row-paused"));
  });
  it("zebra stripes follow row order, so an open menu does not shift them", () => {
    const stripes = () => Array.from(w.document.querySelectorAll("#sec-final tbody tr[onclick]")).map((r) => r.classList.contains("fr-alt"));
    const closed = stripes();
    assert.deepEqual(closed, [false, true, false]);
    row(0).click();
    assert.deepEqual(stripes(), closed);
    assert.equal(w.document.querySelectorAll("#sec-final .fr-menu-tr.fr-alt").length, 0);
  });

  it("opens and closes in place: the other rows and the table are not redrawn", () => {
    const table = $("#sec-final .final-table");
    const others = [row(0), row(2)];
    row(1).click();
    assert.equal($("#sec-final .final-table"), table);
    assert.deepEqual([row(0), row(2)], others);
    row(1).click();
    assert.equal($("#sec-final .final-table"), table);
    assert.deepEqual([row(0), row(2)], others);
  });
  it("moving the menu to another row collapses the old row's aria-expanded", () => {
    row(0).click();
    row(2).click();
    assert.equal(row(0).getAttribute("aria-expanded"), "false");
    assert.equal(row(2).getAttribute("aria-expanded"), "true");
  });

  it("Enter and Space on a focused row open and close the menu, and focus stays on the row", () => {
    const press = (key) => row(1).dispatchEvent(new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    row(1).focus();
    press("Enter");
    assert.equal(buttons().length, 2);
    assert.equal(w.document.activeElement, row(1));
    press(" ");
    assert.equal(buttons().length, 0);
    assert.equal(w.document.activeElement, row(1));
  });
  it("Esc closes the menu and leaves focus on the row that opened it", () => {
    row(2).click();
    escape();
    assert.equal(buttons().length, 0);
    assert.equal(w.document.activeElement, row(2));
  });

  it("while the craft drumroll runs, the Craft Prize button is disabled and a note says to wait", () => {
    E("craftDrawState = { active: true };");
    try {
      row(0).click();
      assert.equal(buttons()[0].disabled, false);
      assert.equal(buttons()[1].disabled, true);
      assert.match($("#sec-final .fr-menu .sr-menu-note").textContent, /Wait for the drumroll/);
    } finally {
      E("craftDrawState = null;");
    }
  });

  it("re-rendering with the menu open keeps it, and a score change does not drop it", () => {
    row(1).click();
    E("gameState.teams[1].adjustment = 5; renderAll();");
    assert.equal(buttons().length, 2);
    assert.equal(E("frMenuTeamId === gameState.teams[1].id"), true);
  });
  it("removing the team whose menu is open leaves no menu and no stale id", () => {
    row(1).click();
    E("removeTeamAt(1); renderAll();");
    assert.equal(buttons().length, 0);
    assert.doesNotThrow(() => E("closeFrMenu()"));
    assert.equal(E("frMenuTeamId"), null);
  });
  it("tapping a row for a team that no longer exists does nothing", () => {
    assert.doesNotThrow(() => E("toggleFrMenu(9)"));
    assert.equal(buttons().length, 0);
  });
});
