// Finish flow (js/teams.js): the four Game Submission steps (finishChecklistHtml / finishActionHtml),
// markFinish (what it remembers, and the clear prompt it opens), and clearAfterExport, the "Yes"
// that clears the scoresheet, including its no-backup safety net.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Finish flow", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const J = (expr) => JSON.parse(E(`JSON.stringify(${expr})`));
  const $ = (sel) => w.document.querySelector(sel);
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() => {
    E(`gameState = freshState(); gameState.teams = ["Ann", "Ben", "Cat"].map((n) => freshTeam(n));
       gameState.meta.quizId = "AB-123"; gameState.craftPrizeWinner = null; finishDone = new Set();
       document.getElementById("exportPrompt").classList.remove("show");
       document.getElementById("confirmOverlay").classList.remove("show"); renderAll();`);
  });

  describe("finishActionHtml", () => {
    it("backup and PDF are buttons wired to saveToFile / exportPDF", () => {
      const backup = E(`finishActionHtml("backup")`);
      assert.match(backup, /<button[^>]*onclick="saveToFile\(\)"/);
      assert.match(backup, /Save backup/);
      const pdf = E(`finishActionHtml("pdf")`);
      assert.match(pdf, /<button[^>]*onclick="exportPDF\(\)"/);
      assert.match(pdf, /Download PDF/);
    });
    it("confirm is a new-tab link to the confirmation form that marks 'confirm' when tapped", () => {
      const h = E(`finishActionHtml("confirm")`);
      assert.ok(h.includes(`href="${E("FINISH_CONFIRM_URL")}"`));
      assert.match(h, /target="_blank"/);
      assert.match(h, /rel="noopener noreferrer"/);
      assert.match(h, /onclick="markFinish\('confirm'\)"/);
    });
    it("photos ends with a co-host copy button with helper text, hidden on an empty roster", () => {
      const h = E(`finishActionHtml("photos")`);
      assert.match(h, /copyPrizeWinners\(this\)[^>]*>(?:(?!<\/button>)[\s\S])*<\/button>$/);
      assert.doesNotMatch(E(`finishActionHtml("confirm")`), /copyPrizeWinners/);
      assert.match(h, /onclick="copyPrizeWinners\(this\)"/);
      assert.match(h, /Scorekeeping with a co-host\? Copy all the winners at once to easily text them to your partner\./);
      E(`gameState.teams = []`);
      assert.doesNotMatch(E(`finishActionHtml("photos")`), /copyPrizeWinners/);
    });
    it("photos links to the photos form, marks 'photos', and warns until a Craft Prize winner is drawn", () => {
      const h = E(`finishActionHtml("photos")`);
      assert.ok(h.includes(`href="${E("FINISH_PHOTOS_URL")}"`));
      assert.match(h, /onclick="markFinish\('photos'\)"/);
      assert.match(h, /class="winner-copy"/);
      assert.match(h, /finish-warn/);
      E(`gameState.craftPrizeWinner = { ti: 1 }`);
      assert.doesNotMatch(E(`finishActionHtml("photos")`), /finish-warn/);
    });
    it("warns again when the recorded winner no longer exists on the roster", () => {
      E(`gameState.craftPrizeWinner = { ti: 9 }`);
      assert.match(E(`finishActionHtml("photos")`), /finish-warn/);
    });
    it("photos has no copy buttons on an empty roster", () => {
      E(`gameState.teams = []`);
      assert.doesNotMatch(E(`finishActionHtml("photos")`), /winner-copy/);
    });
    it("an unknown step renders nothing", () => {
      assert.equal(E(`finishActionHtml("nope")`), "");
    });
  });

  describe("finishChecklistHtml", () => {
    it("is one numbered list with a row per step, in FINISH_STEPS order, each with its own action", () => {
      const doc = new w.DOMParser().parseFromString(E("finishChecklistHtml()"), "text/html");
      const items = [...doc.querySelectorAll("ol.finish-list > li.finish-item")];
      const steps = J("FINISH_STEPS");
      assert.equal(items.length, steps.length);
      items.forEach((li, i) => {
        assert.equal(li.querySelector(".finish-box").textContent, String(i + 1));
        assert.ok(li.querySelector(".finish-text").textContent.startsWith(steps[i].label));
        assert.ok(li.querySelector(".finish-body > .finish-rect"), `step ${steps[i].k} has no action`);
      });
    });
    it("the live #finishChecklist renders the same steps and actions as finishChecklistHtml", () => {
      const live = $("#finishChecklist");
      const fresh = w.document.createElement("div");
      fresh.innerHTML = E("finishChecklistHtml()");
      assert.equal(live.querySelectorAll("li.finish-item").length, fresh.querySelectorAll("li.finish-item").length);
      assert.equal(live.textContent, fresh.textContent);
    });
  });

  describe("markFinish", () => {
    it("remembers the step, without showing the clear prompt for steps other than confirm", () => {
      E(`markFinish("photos")`);
      assert.deepEqual(J("[...finishDone]"), ["photos"]);
      assert.ok(!$("#exportPrompt").classList.contains("show"));
    });
    it("confirm opens the 'Clear Scoresheet' prompt", () => {
      E(`markFinish("confirm")`);
      assert.ok(J("finishDone.has('confirm')"));
      assert.ok($("#exportPrompt").classList.contains("show"));
    });
    it("does nothing while the guided tour is running", () => {
      E(`globalThis.Tutorial = { isActive: () => true }`);
      try {
        E(`markFinish("confirm")`);
        assert.equal(J("finishDone.size"), 0);
        assert.ok(!$("#exportPrompt").classList.contains("show"));
      } finally {
        E(`delete globalThis.Tutorial`);
      }
    });
    it("resetBoardUi forgets the steps and hides the prompt", () => {
      E(`markFinish("backup"); markFinish("confirm"); resetBoardUi();`);
      assert.equal(J("finishDone.size"), 0);
      assert.ok(!$("#exportPrompt").classList.contains("show"));
    });
  });

  describe("clearAfterExport", () => {
    const confirmDialogOpen = () => w.document.getElementById("confirmOverlay").classList.contains("show");
    it("clears the scoresheet straight away once a backup was saved", () => {
      E(`gameState.rounds[0].questions[0][0] = 1; gameState.meta.hostName = "Hal"; markFinish("backup"); clearAfterExport();`);
      assert.equal(J("gameState.teams.length"), 0);
      assert.equal(J("gameState.meta.hostName"), "");
      assert.equal(confirmDialogOpen(), false);
    });
    it("with no backup it asks first, leaves the game alone on Cancel, and warns about the missing backup", async () => {
      E(`gameState.meta.hostName = "Hal"; clearAfterExport();`);
      await new Promise((r) => setTimeout(r, 10));
      assert.ok(confirmDialogOpen(), "confirm dialog should be open");
      assert.match(w.document.body.textContent, /haven't saved a backup file/);
      assert.equal(J("gameState.teams.length"), 3, "nothing cleared yet");
      const cancel = w.document.getElementById("confirmCancelBtn");
      assert.ok(cancel, "cancel button");
      cancel.click();
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(J("gameState.teams.length"), 3);
      assert.equal(J("gameState.meta.hostName"), "Hal");
    });
    it("with no backup, confirming clears the scoresheet and keeps the game mode", async () => {
      E(`gameState.meta.hostName = "Hal"; clearAfterExport();`);
      await new Promise((r) => setTimeout(r, 10));
      const mode = E("gameMode()");
      w.document.getElementById("confirmOkBtn").click();
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(J("gameState.teams.length"), 0);
      assert.equal(J("gameState.meta.hostName"), "");
      assert.equal(E("gameMode()"), mode);
    });
    it("with no teams there is nothing to lose, so it clears without asking", () => {
      E(`gameState.teams = []; gameState.meta.hostName = "Hal"; clearAfterExport();`);
      assert.equal(confirmDialogOpen(), false);
      assert.equal(J("gameState.meta.hostName"), "");
    });
    it("the prompt's Yes button runs it, and the No button just hides the prompt", () => {
      E(`markFinish("backup"); markFinish("confirm");`);
      $("#exportPrompt .export-prompt-no").click();
      assert.ok(!$("#exportPrompt").classList.contains("show"));
      assert.equal(J("gameState.teams.length"), 3);
      E(`markFinish("confirm")`);
      $("#exportPrompt .btn-accent").click();
      assert.equal(J("gameState.teams.length"), 0);
      assert.ok(!$("#exportPrompt").classList.contains("show"));
    });
  });
});
