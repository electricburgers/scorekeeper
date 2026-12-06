// The "New here? Take the tour." card: who gets it, what Skip remembers, and what suppresses it.
"use strict";
const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

let w;
afterEach(() => w && w.close());

const card = () => w.document.getElementById("tutorialFirstRun");

describe("first-run tour card", () => {
  it("is offered to a genuine first-time visitor, right above the resume banner", async () => {
    w = await loadAppWindow();
    assert.ok(card(), "card is shown");
    assert.equal(card().nextElementSibling.id, "resumeBanner");
    assert.match(card().textContent, /New here\? Take the tour\./);
    const labels = [...card().querySelectorAll("button")].map((b) => b.textContent);
    assert.deepEqual(labels, ["Take the Tour", "Skip"]);
  });

  it("is not duplicated if the check runs again", async () => {
    w = await loadAppWindow();
    evalIn(w, "tutorialMaybeOfferFirstRun()");
    assert.equal(w.document.querySelectorAll("#tutorialFirstRun").length, 1);
  });

  it("Skip removes the card and remembers it, so the next call offers nothing", async () => {
    w = await loadAppWindow();
    evalIn(w, "dismissTutorialFirstRun()");
    assert.equal(card(), null);
    assert.equal(w.localStorage.getItem("trivRev6_tutorialSeen"), "1");
    evalIn(w, "tutorialMaybeOfferFirstRun()");
    assert.equal(card(), null);
  });

  it("dismissing when the card is already gone does not throw", async () => {
    w = await loadAppWindow();
    evalIn(w, "dismissTutorialFirstRun()");
    assert.doesNotThrow(() => evalIn(w, "dismissTutorialFirstRun()"));
  });

  it("is not offered to someone who has already seen the tour", async () => {
    w = await loadAppWindow((win) => win.localStorage.setItem("trivRev6_tutorialSeen", "1"));
    assert.equal(card(), null);
  });

  it("is not offered over a saved session", async () => {
    w = await loadAppWindow();
    evalIn(w, `gameState.teams = [freshTeam("A")]; gameState.teams[0].scoreGuess = 5; autosave()`);
    evalIn(w, "dismissTutorialFirstRun()");
    w.localStorage.removeItem("trivRev6_tutorialSeen");
    evalIn(w, "tutorialMaybeOfferFirstRun()");
    assert.equal(card(), null);
  });

  it("does nothing if the resume banner is missing", async () => {
    w = await loadAppWindow();
    evalIn(w, "dismissTutorialFirstRun()");
    w.localStorage.removeItem("trivRev6_tutorialSeen");
    w.document.getElementById("resumeBanner").remove();
    assert.doesNotThrow(() => evalIn(w, "tutorialMaybeOfferFirstRun()"));
    assert.equal(card(), null);
  });

  it("Take the Tour calls startTutorial", async () => {
    w = await loadAppWindow();
    evalIn(w, "window.__started = 0; startTutorial = () => { window.__started++; }");
    card().querySelector("button").click();
    assert.equal(w.__started, 1);
  });
});
