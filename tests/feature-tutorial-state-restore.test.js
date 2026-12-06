// The tutorial swaps in a throwaway practice game, then must leave the host's real night exactly
// as it was: the saved copy in localStorage, the on-screen state the tour touches, the drumroll
// length preference, and the question timer. Skip restores all of it; declining the "replace your
// game?" warning never starts the tour at all.
"use strict";
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Tutorial leaves the real game untouched", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const J = (expr) => JSON.parse(E(`JSON.stringify(${expr})`));
  const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const SAVE_KEY = () => E("STORAGE_KEY");
  const startTour = async () => {
    const p = E("Tutorial.start()");
    await wait();
    w.document.getElementById("confirmOkBtn").click();
    await p;
    await wait();
  };
  const skipTour = async () => {
    E("Tutorial.skip()");
    await wait();
  };
  beforeEach(async () => {
    w = await loadAppWindow();
    E(`gameState = freshState(); addTeam(); addTeam();
       gameState.teams[0].name = "Real One"; gameState.teams[1].name = "Real Two";
       gameState.meta.hostName = "Real Host"; gameState.rounds[0].questions[0][0] = { wager: 2, correct: true };
       renderAll(); autosave();`);
    await E("loadTutorialLib()");
  });
  afterEach(() => w && w.close());

  it("the saved copy in localStorage is never overwritten while the tour runs", async () => {
    const saved = w.localStorage.getItem(SAVE_KEY());
    assert.ok(saved && saved.includes("Real One"), "the real game was saved first");
    await startTour();
    assert.notEqual(E("gameState.meta.hostName"), "Real Host", "the practice game is live");
    // The three ways the app writes: autosave(), the per-keystroke debounce (typing a team name),
    // and the flush when the page is hidden or closed.
    E("addTeam(); autosave(); autosaveDebounced(); flushAutosave(); persistGameStateNow();");
    await wait(600);
    assert.equal(w.localStorage.getItem(SAVE_KEY()), saved, "autosave is a no-op during the tour");
    await skipTour();
    assert.equal(w.localStorage.getItem(SAVE_KEY()), saved, "and nothing was written on the way out");
    assert.equal(E("gameState.meta.hostName"), "Real Host");
    assert.equal(E("gameState.teams.length"), 2);
  });

  it("on-screen state the tour changes (collapsed sections, open Adjustment panels) comes back", async () => {
    E(`collapsedSections = new Set(["sec-round1", "sec-export"]); adjOpenTeams = new Set([1]);
       collapsedQuestions = new Set(["r0q0"]);`);
    await startTour();
    assert.ok(!E(`collapsedSections.has("sec-round1")`), "the tour opens what it points at");
    await skipTour();
    assert.deepEqual(J("[...collapsedSections].sort()"), ["sec-export", "sec-round1"]);
    assert.deepEqual(J("[...adjOpenTeams]"), [1]);
    assert.deepEqual(J("[...collapsedQuestions]"), ["r0q0"]);
  });

  it("the drumroll length preference is pinned for the tour and then restored", async () => {
    E(`(() => { const p = loadPrefs(); p.craftDrawSeconds = 17; savePrefs(p); })()`);
    await startTour();
    assert.equal(E("loadPrefs().craftDrawSeconds"), 6, "the tour pins a short drumroll");
    await skipTour();
    assert.equal(E("loadPrefs().craftDrawSeconds"), 17);
  });

  it("a paused question timer is still paused, with the same time left, afterwards", async () => {
    E(`qtState = "paused"; qtDurationSec = 90; qtRemainMs = 41000; renderQtControls();`);
    await startTour();
    await skipTour();
    assert.equal(E("qtState"), "paused");
    assert.equal(E("qtDurationSec"), 90);
    assert.equal(E("qtRemainMs"), 41000);
  });

  it("the tour overlay and its hooks are gone after Skip, so scoring works normally again", async () => {
    await startTour();
    assert.ok(w.document.querySelector(".tutorial-callout, #tutorialOverlay, .tutorial-overlay"), "an overlay is up mid-tour");
    await skipTour();
    assert.equal(w.document.querySelector(".tutorial-callout, #tutorialOverlay, .tutorial-overlay"), null);
    E("adjPts(0, 3)");
    assert.equal(E("gameState.teams[0].adjustment"), 3);
    assert.ok(E("loadSaved()").teams[0].adjustment === 3, "autosave works again");
  });

  it("declining the 'replace your game?' warning does not start the tour or touch anything", async () => {
    const before = E("JSON.stringify(gameState)");
    const p = E("Tutorial.start()");
    await wait();
    assert.match(w.document.getElementById("confirmMessage").textContent, /practice game/);
    w.document.getElementById("confirmCancelBtn").click();
    await p;
    await wait();
    assert.equal(E("JSON.stringify(gameState)"), before);
    assert.equal(w.document.querySelector(".tutorial-callout, #tutorialOverlay, .tutorial-overlay"), null);
  });

  it("starting on an empty game asks nothing, and Skip brings the empty game back", async () => {
    E(`gameState = freshState(); renderAll();`);
    const p = E("Tutorial.start()");
    await wait();
    assert.equal(w.document.getElementById("confirmDialog")?.classList.contains("show") ?? false, false, "no warning");
    await p;
    assert.equal(E("gameState.meta.location"), "The Tutorial Tavern", "the practice game is live");
    await skipTour();
    assert.equal(E("gameState.teams.length"), 0);
  });
});
