// Settings > Import, Saved Team Names (past games / .txt), and App Preferences save/load. These
// take user-supplied files and overwrite stored state, so each test drives the real <input type=file>
// elements and checks what ended up in gameState / storage, not just that nothing threw.
"use strict";
const { describe, it, beforeEach, after, before } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

let w;
before(async () => {
  w = await loadAppWindow();
});
after(() => w.close());

const $ = (id) => w.document.getElementById(id);
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

/** Picks files on a real <input type=file>, the way the browser does: files + a change event. */
async function pick(inputId, files) {
  const input = $(inputId);
  const list = files.map((f) => (typeof f === "string" ? new w.File([f], "x.json") : f));
  Object.defineProperty(input, "files", { value: list, configurable: true });
  input.dispatchEvent(new w.Event("change", { bubbles: true }));
  await settle();
}
const save = (extra = {}) =>
  JSON.stringify({
    meta: { location: "Village Saloon", hostName: "Pat", staffNames: "Sam, Lee", prizes: ["$30 card", "", "swag"], date: "2025-03-04" },
    teams: [{ name: "Alpha" }, { name: "Beta" }, { name: "alpha" }, { name: "Team 4" }, { name: "" }, { name: "Gamma Unscored" }],
    rounds: [{ questions: [{ 0: { wager: 1, correct: true }, 1: { wager: 2, correct: false } }, {}, {}, {}], bonus: {} }, {}, {}, {}],
    ...extra,
  });

beforeEach(() => {
  evalIn(
    w,
    `(() => {
      window.__alerts = [];
      appAlert = (m) => { window.__alerts.push(String(m)); return Promise.resolve(); };
      appConfirm = () => Promise.resolve(window.__confirmAnswer !== false);
      window.__confirmAnswer = true;
      TRStore.removeItem(TEAM_NAMES_KEY);
      gameState = freshState();
      renderAll();
      closeImportDialog(); closeTeamNamesDialog();
    })()`,
  );
});

describe("Settings > Import dialog", () => {
  it("lists every field, ticks the ones the file has and disables the ones it lacks", async () => {
    await pick("importLoadInput", [JSON.stringify({ meta: { location: "Bar" } })]);
    assert.ok($("importOverlay").classList.contains("show"));
    const boxes = [...w.document.querySelectorAll("#importList input")];
    assert.equal(boxes.length, 5);
    const byKey = Object.fromEntries(boxes.map((b) => [b.dataset.key, b]));
    assert.equal(byKey.location.checked, true);
    for (const k of ["hostName", "staffNames", "prizes", "teams"]) {
      assert.equal(byKey[k].disabled, true, k + " disabled");
      assert.equal(byKey[k].checked, false);
    }
    assert.match($("importList").textContent, /Not in this file/);
  });

  it("imports only the ticked fields and leaves scores alone", async () => {
    evalIn(w, `gameState.meta.hostName = "Original"; 0`);
    await pick("importLoadInput", [save()]);
    w.document.querySelector('#importList input[data-key="hostName"]').checked = false;
    w.document.querySelector('#importList input[data-key="teams"]').checked = false;
    w.document.querySelector('#importList input[data-key="location"]').dispatchEvent(new w.Event("change"));
    evalIn(w, "applyImport()");
    assert.equal(evalIn(w, "gameState.meta.location"), "Village Saloon");
    assert.equal(evalIn(w, "gameState.meta.staffNames"), "Sam, Lee");
    assert.equal(evalIn(w, "gameState.meta.hostName"), "Original", "unticked field untouched");
    assert.equal(evalIn(w, "gameState.teams.length"), 0, "teams not imported when unticked");
    assert.ok(!$("importOverlay").classList.contains("show"), "dialog closes");
  });

  it("importing team names replaces the roster with de-duplicated names and no scores", async () => {
    await pick("importLoadInput", [save()]);
    evalIn(w, "applyImport()");
    // "alpha" is a case-insensitive duplicate, "" is dropped; "Team 4" is a real name here
    assert.deepEqual(JSON.parse(evalIn(w, "JSON.stringify(gameState.teams.map(t => t.name))")), ["Alpha", "Beta", "Team 4", "Gamma Unscored"]);
    assert.equal(evalIn(w, "checkGameStarted()"), false, "no scores carried across");
    assert.equal(evalIn(w, "gameState.meta.prizes.filter(Boolean).length"), 2);
  });

  it("warns that team names erase the board only when there is board data", async () => {
    await pick("importLoadInput", [save()]);
    assert.equal($("importWarn").hidden, true, "empty board: no warning");
    evalIn(w, "closeImportDialog(); gameState.teams = [freshTeam('X')]; gameState.teams[0].scoreGuess = 50; 0");
    await pick("importLoadInput", [save()]);
    assert.equal($("importWarn").hidden, false, "scored board: warning shown");
    w.document.querySelector('#importList input[data-key="teams"]').checked = false;
    evalIn(w, "updateImportDialog()");
    assert.equal($("importWarn").hidden, true, "warning follows the Team names checkbox");
  });

  it("Import is disabled with nothing ticked, and applyImport is then a no-op", async () => {
    await pick("importLoadInput", [save()]);
    evalIn(w, "setImportChecks(false)");
    assert.equal($("importOkBtn").disabled, true);
    evalIn(w, "applyImport()");
    assert.equal(evalIn(w, "gameState.meta.location"), "", "nothing applied");
    assert.ok($("importOverlay").classList.contains("show"), "dialog stays open");
    evalIn(w, "setImportChecks(true)");
    assert.equal($("importOkBtn").disabled, false);
  });

  it("Escape closes the dialog and drops the parsed file", async () => {
    await pick("importLoadInput", [save()]);
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
    assert.ok(!$("importOverlay").classList.contains("show"));
    assert.equal(evalIn(w, "importData"), null);
  });

  it("escapes markup in the file's values", async () => {
    await pick("importLoadInput", [JSON.stringify({ meta: { location: '<img src=x onerror="window.__pwned=1">' } })]);
    assert.equal(w.document.querySelector("#importList img"), null);
    assert.equal(w.__pwned, undefined);
    assert.match($("importList").textContent, /<img src=x/);
  });

  it("rejects non-JSON, a JSON scalar, and an oversized file without opening the dialog", async () => {
    await pick("importLoadInput", ["{not json"]);
    assert.match(w.__alerts[0], /Bad JSON/);
    await pick("importLoadInput", ["42"]);
    assert.match(w.__alerts[1], /isn.t a valid save/);
    await pick("importLoadInput", [{ size: 6 * 1024 * 1024, name: "big.json" }]);
    assert.match(w.__alerts[2], /too large/);
    assert.ok(!$("importOverlay").classList.contains("show"));
  });

  it("clamps imported values to the field limits", async () => {
    await pick("importLoadInput", [JSON.stringify({ meta: { location: "L".repeat(500), hostName: "H".repeat(500) } })]);
    evalIn(w, "applyImport()");
    assert.ok(evalIn(w, "gameState.meta.location.length") <= evalIn(w, "FIELD_MAX.location"));
    assert.ok(evalIn(w, "gameState.meta.hostName.length") <= evalIn(w, "FIELD_MAX.hostName"));
  });
});

describe("Saved team names dialog", () => {
  const names = () => JSON.parse(evalIn(w, "JSON.stringify(loadTeamNameHistory().map(e => e.n))"));

  it("imports names from past games: only scored, non-placeholder teams, plus carried history", async () => {
    await pick("teamNamesFilesInput", [save({ teamNameHistory: [{ n: "Old Timers", t: 5 }, { n: "Team 9", t: 9 }] })]);
    // Alpha and Beta are scored (team indexes 0,1); "Gamma Unscored" never played, "Team 4" is a placeholder
    assert.deepEqual(names().sort(), ["Alpha", "Beta", "Old Timers"]);
    assert.match(w.__alerts[0], /Added 3 new names from 1 file\./);
  });

  it("skips unreadable files, counts them, and still imports the good ones", async () => {
    await pick("teamNamesFilesInput", ["garbage", save()]);
    assert.match(w.__alerts[0], /1 file skipped/);
    assert.ok(names().includes("Alpha"));
  });

  it("re-importing the same file adds nothing new", async () => {
    await pick("teamNamesFilesInput", [save()]);
    await pick("teamNamesFilesInput", [save()]);
    assert.match(w.__alerts[1], /Added 0 new names/);
    assert.equal(names().filter((n) => n === "Alpha").length, 1);
  });

  it(".txt import keeps file order (first line newest) and ignores blanks, placeholders and a BOM", async () => {
    const txt = new w.File(["﻿Zulu\r\n\r\nTeam 3\nAlpha Squad\n"], "n.txt");
    await pick("teamNamesTxtInput", [txt]);
    assert.deepEqual(names(), ["Zulu", "Alpha Squad"]);
    assert.match(w.__alerts[0], /Added 2 new names/);
  });

  it("renders a row per name with a working Delete, and A-Z sort toggles", () => {
    evalIn(w, `mergeTeamNames(["Charlie", "alpha", "Bravo"], 1000); openTeamNamesDialog(); 0`);
    assert.ok($("teamNamesOverlay").classList.contains("show"));
    const rows = () => [...w.document.querySelectorAll("#teamNamesList .tn-name")].map((e) => e.textContent);
    assert.equal(rows().length, 3);
    evalIn(w, "toggleTeamNamesSort()");
    assert.deepEqual(rows(), ["alpha", "Bravo", "Charlie"]);
    assert.equal($("teamNamesSortBtn").getAttribute("aria-pressed"), "true");
    w.document.querySelector('#teamNamesList button[aria-label="Delete Bravo"]').click();
    assert.deepEqual(rows(), ["alpha", "Charlie"]);
    assert.deepEqual(names().sort(), ["Charlie", "alpha"]);
    evalIn(w, "toggleTeamNamesSort()");
  });

  it("shows the empty state and disables Forget-all when the list is empty", () => {
    evalIn(w, "openTeamNamesDialog()");
    assert.equal($("teamNamesEmpty").hidden, false);
    assert.equal($("teamNamesClearBtn").disabled, true);
  });

  it("Forget all clears only after confirming", async () => {
    evalIn(w, `mergeTeamNames(["Keep Me"]); 0`);
    evalIn(w, "window.__confirmAnswer = false");
    await evalIn(w, "clearSavedTeamNames()");
    assert.deepEqual(names(), ["Keep Me"], "cancel keeps the list");
    evalIn(w, "window.__confirmAnswer = true");
    await evalIn(w, "clearSavedTeamNames()");
    assert.deepEqual(names(), []);
  });

  it("the datalist autofill follows the saved list", () => {
    evalIn(w, `mergeTeamNames(["Quiz Whiz"]); 0`);
    assert.deepEqual([...w.document.querySelectorAll("#teamNameList option")].map((o) => o.value), ["Quiz Whiz"]);
  });

  it("Escape closes the dialog; the backdrop closes it, clicking inside does not", () => {
    evalIn(w, "openTeamNamesDialog()");
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
    assert.ok(!$("teamNamesOverlay").classList.contains("show"));
    evalIn(w, "openTeamNamesDialog()");
    $("teamNamesList").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    assert.ok($("teamNamesOverlay").classList.contains("show"));
    $("teamNamesOverlay").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    assert.ok(!$("teamNamesOverlay").classList.contains("show"));
  });

  it("caps the saved list at MAX_SAVED_TEAM_NAMES, dropping the oldest", () => {
    const max = evalIn(w, "MAX_SAVED_TEAM_NAMES");
    evalIn(w, `mergeTeamNames(Array.from({ length: ${max} + 5 }, (_, i) => "N" + i), 1); 0`);
    evalIn(w, `mergeTeamNames(["Newest"], 99999); 0`);
    const n = names();
    assert.equal(n.length, max);
    assert.equal(n[0], "Newest");
  });
});

describe("App preferences file", () => {
  it("Save produces JSON of the current prefs, named after the host", () => {
    evalIn(w, `gameState.meta.hostName = "Pat/Lee"; (() => { const p = loadPrefs(); p.qtDurationSec = 77; savePrefs(p); })()`);
    let clicked;
    const orig = w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click = function () {
      clicked = { name: this.download, url: this.href };
    };
    try {
      evalIn(w, "savePrefsToFile()");
    } finally {
      w.HTMLAnchorElement.prototype.click = orig;
    }
    assert.match(clicked.name, /Scorekeeper Preferences\.json$/);
    assert.ok(!/[/\\]/.test(clicked.name), "no path separators in the download name");
    const blob = w.__mockBlobUrls.get(clicked.url);
    assert.equal(JSON.parse(blob.parts[0]).qtDurationSec, 77);
  });

  it("Load applies the prefs, backfills missing fields, and migrates a legacy theme", async () => {
    await pick("prefsLoadInput", [JSON.stringify({ qtDurationSec: 120, theme: "hc-light" })]);
    const p = JSON.parse(evalIn(w, "JSON.stringify(loadPrefs())"));
    assert.equal(p.qtDurationSec, 120);
    assert.equal(evalIn(w, "qtDurationSec"), 120, "the live timer picks it up too");
    assert.equal(p.theme, "light");
    assert.ok(Object.keys(p).length > 2, "defaults backfilled around the two supplied keys");
  });

  it("Load clamps an out-of-range timer duration to the timer's 60-900s limits", async () => {
    await pick("prefsLoadInput", [JSON.stringify({ qtDurationSec: 5 })]);
    assert.equal(evalIn(w, "qtDurationSec"), 60);
    await pick("prefsLoadInput", [JSON.stringify({ qtDurationSec: 99999 })]);
    assert.equal(evalIn(w, "qtDurationSec"), 900);
  });

  it("Load leaves existing prefs alone on bad JSON or an oversized file", async () => {
    evalIn(w, `(() => { const p = loadPrefs(); p.qtDurationSec = 31; savePrefs(p); })()`);
    await pick("prefsLoadInput", ["{oops"]);
    assert.match(w.__alerts.at(-1), /Bad JSON.*preferences file/);
    await pick("prefsLoadInput", [{ size: 9e6, name: "p.json" }]);
    assert.match(w.__alerts.at(-1), /too large/);
    assert.equal(evalIn(w, "loadPrefs().qtDurationSec"), 31);
  });

  it("Replace-prefs confirmation: cancelling never opens the file picker", async () => {
    let opened = 0;
    const orig = w.HTMLInputElement.prototype.click;
    w.HTMLInputElement.prototype.click = function () {
      opened++;
    };
    try {
      evalIn(w, "window.__confirmAnswer = false");
      await evalIn(w, "triggerLoadPrefsFile()");
      assert.equal(opened, 0);
      evalIn(w, "window.__confirmAnswer = true");
      await evalIn(w, "triggerLoadPrefsFile()");
      assert.equal(opened, 1);
    } finally {
      w.HTMLInputElement.prototype.click = orig;
    }
  });
});

describe("Settings > Import > What can I bring in? popover", () => {
  const open = () => $("importHelpBtn").click();
  const shown = () => $("importHelpOverlay").classList.contains("show");
  beforeEach(() => evalIn(w, "closeImportHelp()"));

  it("opens from the Settings button and closes with Close, Escape and a tap outside", () => {
    assert.ok(!shown());
    open();
    assert.ok(shown());
    $("importHelpOverlay").querySelector(".btn:not(.btn-accent)").click();
    assert.ok(!shown(), "Close button");
    open();
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.ok(!shown(), "Escape");
    open();
    $("importHelpOverlay").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    assert.ok(!shown(), "backdrop");
  });

  it("names every field the import checklist offers, so the two cannot drift apart", () => {
    const named = [...w.document.querySelectorAll("#importHelpOverlay .import-help-name")].map((n) => n.textContent);
    const offered = evalIn(w, "IMPORT_FIELDS.map((f) => f.label)");
    assert.deepEqual(named, [...offered]);
  });

  it("says what never comes over and which file to pick", () => {
    const text = $("importHelpOverlay").textContent;
    for (const word of ["Scores", "wagers", "guesses", "-save.json"]) assert.ok(text.includes(word), word);
  });

  it("Choose a file closes the popover and opens the file picker", () => {
    const orig = w.HTMLInputElement.prototype.click;
    let clicked = null;
    w.HTMLInputElement.prototype.click = function () {
      clicked = this.id;
    };
    try {
      open();
      $("importHelpOverlay").querySelector(".btn-accent").click();
    } finally {
      w.HTMLInputElement.prototype.click = orig;
    }
    assert.equal(clicked, "importLoadInput");
    assert.ok(!shown());
  });
});
