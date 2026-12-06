// js/sidebar.js row handlers: onScoreRowClick, onScoreRowContextMenu, openAuditFromSbMenu,
// closeSbMenu and setSbMenu. tests/sidebar-row-menu.test.js covers the menu's contents and the
// Craft Prize choice; this file covers the handlers themselves.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Scores sidebar row handlers", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const $ = (sel) => w.document.querySelector(sel);
  const row = (ti) => $(`.score-row[data-ti="${ti}"]`);
  const open = () => [...w.document.querySelectorAll(".score-row.sr-menu-open")].map((r) => +r.dataset.ti);
  const menu = (ti) => row(ti).querySelector(".sr-menu");
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() =>
    E(`resetBoardUi(); closeAudit(); sbMenuTeamId = null; gameState = freshState(); gameState.gameStarted = true;
       gameState.teams = ["A", "B", "C"].map((n) => freshTeam("Team " + n));
       gameState.teams.forEach((t, i) => (t.adjustment = 30 - i * 10)); renderAll();`),
  );

  it("onScoreRowClick opens that row, and tapping the same row again closes it", () => {
    E("onScoreRowClick({ target: document.body }, 1)");
    assert.deepEqual(open(), [1]);
    assert.equal(E("sbMenuTeamId === gameState.teams[1].id"), true);
    E("onScoreRowClick({ target: document.body }, 1)");
    assert.deepEqual(open(), []);
    assert.equal(E("sbMenuTeamId"), null);
  });

  it("the menu slides down like a drawer and slides up before it is removed", async () => {
    w.__motion = true;
    try {
      E("onScoreRowClick({ target: document.body }, 1)");
      assert.ok(menu(1).classList.contains("ta-menu-in"), "slides down on open");
      E("onScoreRowClick({ target: document.body }, 1)");
      assert.ok(menu(1).classList.contains("ta-menu-out"), "slides up on close");
      assert.deepEqual(open(), [1], "still in place while sliding");
      await new Promise((r) => setTimeout(r, 400));
      assert.deepEqual(open(), []);
    } finally {
      w.__motion = false;
    }
  });

  it("tapping another row moves the menu to it", () => {
    row(0).click();
    row(2).click();
    assert.deepEqual(open(), [2]);
  });

  it("a click inside the open menu is ignored (neither closes nor reopens it)", () => {
    row(1).click();
    const before = menu(1);
    menu(1).click();
    assert.deepEqual(open(), [1]);
    assert.equal(menu(1), before, "the row was not redrawn");
    // The synthetic target form too: any element inside .sr-menu.
    E("onScoreRowClick({ target: document.querySelector('.sr-menu button') }, 1)");
    assert.deepEqual(open(), [1]);
  });

  it("onScoreRowClick and the context menu do nothing for a team that is gone", () => {
    E("onScoreRowClick({ target: document.body }, 9)");
    assert.equal(E("sbMenuTeamId"), null);
    assert.deepEqual(open(), []);
    E("onScoreRowContextMenu({ preventDefault() {} }, 9)");
    assert.equal(E("sbMenuTeamId"), null);
  });

  it("right-click always opens, never toggles closed, and stops the browser menu", () => {
    let prevented = 0;
    const ev = { preventDefault: () => prevented++ };
    w.__ev = ev;
    E("onScoreRowContextMenu(__ev, 2)");
    E("onScoreRowContextMenu(__ev, 2)");
    assert.equal(prevented, 2);
    assert.deepEqual(open(), [2], "a second right-click leaves the menu open");
    E("onScoreRowContextMenu(__ev, 0)");
    assert.deepEqual(open(), [0]);
    delete w.__ev;
  });

  it("the open menu sets aria-expanded on the name only for that row", () => {
    row(1).click();
    const expanded = (ti) => row(ti).querySelector(".sr-name").getAttribute("aria-expanded");
    assert.deepEqual([0, 1, 2].map(expanded), ["false", "true", "false"]);
    assert.ok(menu(1));
    assert.equal(menu(0), null);
  });

  it("closeSbMenu returns whether a menu was open, and closes it", () => {
    assert.equal(E("closeSbMenu()"), false);
    row(1).click();
    assert.equal(E("closeSbMenu()"), true);
    assert.deepEqual(open(), []);
    assert.equal(E("closeSbMenu()"), false);
  });

  it("closeSbMenu forgets a menu whose team was removed", () => {
    row(2).click();
    E("gameState.teams.splice(2, 1); renderAll()");
    assert.equal(E("closeSbMenu()"), true);
    assert.equal(E("sbMenuTeamId"), null);
    assert.deepEqual(open(), []);
  });

  it("the menu follows the team, not the row position, when the order changes", () => {
    E("setSortMode('desc')");
    const top = +w.document.querySelector(".score-row").dataset.ti;
    row(1).click();
    E("setSortMode('asc')");
    assert.deepEqual(open(), [1]);
    assert.notEqual(top, 1, "the sort really did reorder the rows");
  });

  it("setSbMenu hands keyboard focus back to the row's name only if focus was in the sidebar", () => {
    row(1).querySelector(".sr-name").focus();
    E("setSbMenu(1, true)");
    assert.equal(w.document.activeElement, row(1).querySelector(".sr-name"));
    w.document.activeElement.blur();
    $("#teamsAddBtn, #sec-meta input")?.focus();
    E("setSbMenu(1, false)");
    assert.ok(!$("#sidebarBody").contains(w.document.activeElement));
  });

  it("setSbMenu ignores a team that does not exist", () => {
    E("setSbMenu(7, true)");
    assert.equal(E("sbMenuTeamId"), null);
  });

  it("openAuditFromSbMenu closes the menu and opens that team's report", () => {
    row(2).click();
    E("openAuditFromSbMenu(2)");
    assert.deepEqual(open(), []);
    assert.ok($("#auditOverlay").classList.contains("show"));
    assert.match($("#auditModal").textContent, /Team C/);
    E("closeAudit()");
  });

  it("keyboard: Enter or Space on a row's name opens the menu", () => {
    const name = row(1).querySelector(".sr-name");
    assert.equal(name.getAttribute("role"), "button");
    assert.equal(name.getAttribute("tabindex"), "0");
    name.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.deepEqual(open(), [1]);
    row(1).querySelector(".sr-name").dispatchEvent(new w.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    assert.deepEqual(open(), [], "Space on the same name closes it again");
  });

  it("a press outside any row closes the menu; a press on a row does not", () => {
    row(0).click();
    $("#sidebarBody .sort-controls").click();
    assert.deepEqual(open(), []);
    row(0).click();
    assert.deepEqual(open(), [0]);
  });
});
