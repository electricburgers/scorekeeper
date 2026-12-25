// v21.42: in Theme Night the full-width Theme Name field sat between Date and Quiz ID, so Quiz ID
// could never share Date's row. Date and Quiz ID must be adjacent in Event Details, Theme Name after.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");

const src = require("./helpers/app-source").readAppSource();
const at = (needle) => {
  const i = src.indexOf(needle);
  assert.ok(i > -1, "missing " + needle);
  return i;
};

test("Event Details order: Date, Quiz ID, then Theme Name, then Host Name", () => {
  const date = at('<label>Date</label>');
  const quiz = at('<label>Quiz ID</label>');
  const theme = at('<label>Theme Name</label>');
  const host = at('<label>Host Name</label>');
  assert.ok(date < quiz, "Quiz ID after Date");
  assert.ok(quiz < theme, "Theme Name must come after Quiz ID, not between Date and Quiz ID");
  assert.ok(theme < host, "Theme Name before Host Name");
});

const { describe, it, before, after } = require("node:test");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("v21.42 Theme Night report + Advanced settings", () => {
  let window;
  before(async () => { window = await loadAppWindow(); });
  after(() => window.close());

  it("Team Report header shows the Theme Name in Theme Night (and not in Regular Trivia)", () => {
    evalIn(window, `gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); gameState.meta.mode = "theme"; gameState.meta.themeName = "Simpsons Night"; renderAll(); openAudit(0);`);
    const head = window.document.querySelector("#auditModal .audit-head").textContent;
    assert.match(head, /Simpsons Night/);
    evalIn(window, `closeAudit(); gameState.meta.mode = "regular"; renderAll(); openAudit(0);`);
    assert.doesNotMatch(window.document.querySelector("#auditModal .audit-head").textContent, /Simpsons Night/);
    evalIn(window, `closeAudit();`);
  });

  it("Keyboard shortcuts lives in Advanced Settings; Color Vision sits right after Theme in the main list", () => {
    const d = window.document;
    const inAdv = (label) =>
      [...d.querySelectorAll("#advancedGroup .settings-row .size-label")].some((l) => l.textContent.trim() === label);
    const outside = (label) =>
      [...d.querySelectorAll("#settingsPanel .settings-row .size-label")].filter((l) => !l.closest("#advancedGroup")).some((l) => l.textContent.trim() === label);
    assert.ok(inAdv("Keyboard shortcuts") && !outside("Keyboard shortcuts"));
    assert.ok(outside("Color Vision") && !inAdv("Color Vision"));
    const labels = [...d.querySelectorAll("#settingsPanel .settings-row .size-label")].map((l) => l.textContent.trim());
    assert.equal(labels.indexOf("Color Vision"), labels.indexOf("Theme") + 1);
  });

  it("Advanced Settings is grouped under headings, each with its rows in order (Icon Style moved in)", () => {
    const d = window.document;
    const rows = (g) => [...g.querySelectorAll(".size-label")].map((l) => l.textContent.trim());
    const all = [...d.querySelectorAll("#advancedGroup > *")];
    assert.ok(all.every((g) => g.matches("details.settings-group") && !g.open), "every row is in a group, and groups start folded");
    const groups = all.filter((g) => !g.hidden).map((g) => [g.querySelector("summary").textContent.trim(), rows(g)]);
    assert.deepEqual(groups, [
      ["Tools", ["Keyboard shortcuts", "Saved Team Names"]],
      ["Display", ["Icon Style", "Row Density", "Row Zebra Stripes", "Game Progress Bar", "Keep screen awake"]],
      ["Scoring", ["Point Adjustments", "Crowd-Wisdom Percentage", "Unlock Next Question", "Edit Locked Fields", "Shuffle Team Order", "Teams Without a Guess"]],
      ["Timer", ["Question Timer", "Timer Widget", "Timer Stepper Buttons", "Timer Pulse"]],
      ["Craft Prize", ["Craft Prize Eligible List", "Prize Winners for Photos", "Manual Drumroll Control", "Drumroll Crossfade", "Sound Test Buttons"]]
    ]);
    const mainLabels = [...d.querySelectorAll("#settingsPanel .settings-row .size-label")].filter((l) => !l.closest("#advancedGroup")).map((l) => l.textContent.trim());
    assert.ok(!mainLabels.includes("Icon Style"), "Icon Style should no longer be in the main list");
  });
});
