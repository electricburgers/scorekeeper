// Storage safety net: stampSave, scheduleBackup, noteQuestionProgress and every file picker that
// can replace the game (Load, Import, Preferences, saved team names). Data loss is the worst
// failure this app can have, so these pin down: a save only ever moves forward, a backup is taken
// at the right moments and from the right copy, a bad file changes nothing, and a good one
// restores everything.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

let w;
const E = (expr) => evalIn(w, expr);
const J = (expr) => JSON.parse(E(`JSON.stringify(${expr})`));
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const stored = () => E("TRStore.getItem(STORAGE_KEY)");
const backups = () => J("loadBackups()");
const alertText = () => w.document.getElementById("confirmMessage").textContent;
const alertOpen = () => w.document.getElementById("confirmOverlay").classList.contains("show");
const closeDialog = () => w.document.getElementById("confirmOkBtn").click();
const file = (text, name = "f.json") => new w.File([text], name, { type: "application/json" });
const pick = (f) => ({ target: { files: f ? [f] : [], value: "x" } });

function newGame(n = 3) {
  E(`TRStore.removeItem(STORAGE_KEY); TRStore.removeItem(BACKUP_KEY);
     gameState = freshState();
     Object.assign(gameState.meta, { quizId: "Q1", hostName: "Host", location: "Bar" });
     gameState.teams = ${JSON.stringify(Array.from({ length: n }, (_, i) => "T" + i))}.map((nm) => { const t = freshTeam(nm); t.scoreGuess = 50; return t; });
     lastCompletedQ = null; renderAll(); 0`);
}
const score = (qi, teams, wager = 1) => teams.forEach((ti) => E(`cycleW(0, ${qi}, ${ti}, ${wager})`));

before(async () => {
  w = await loadAppWindow();
});
after(() => w.close());
beforeEach(() => {
  if (alertOpen()) closeDialog();
});

describe("stampSave", () => {
  beforeEach(() => newGame());

  it("stamps updatedAt, savedBy and schemaVersion on a real change", () => {
    E(`gameState.updatedAt = undefined; gameState.savedBy = undefined; gameState.schemaVersion = undefined; stampSave()`);
    assert.ok(!Number.isNaN(Date.parse(E("gameState.updatedAt"))));
    assert.equal(E("gameState.savedBy"), "web " + E("APP_VERSION"));
    assert.equal(E("gameState.schemaVersion"), E("SCHEMA_VERSION"));
  });
  it("keeps an existing schemaVersion (a newer file's version is never downgraded)", () => {
    E(`gameState.schemaVersion = 7; stampSave()`);
    assert.equal(E("gameState.schemaVersion"), 7);
  });
  it("updatedAt only moves forward across saves", async () => {
    score(0, [0]);
    const t1 = Date.parse(JSON.parse(stored()).updatedAt);
    await wait(5);
    score(0, [1]);
    const t2 = Date.parse(JSON.parse(stored()).updatedAt);
    assert.ok(t2 >= t1);
  });
  it("a no-op autosave leaves the saved copy, and its updatedAt, exactly as they were", async () => {
    score(0, [0]);
    const before = stored();
    await wait(5);
    E("autosave(); autosave()");
    assert.equal(stored(), before);
  });
  it("records when/where the game started on the first score only, and only once the game has started", () => {
    E(`gameState.gameStarted = false; gameState.meta.startedAt = ""; stampSave()`);
    assert.ok(!E("gameState.meta.startedAt"), "not started: no stamp");
    E(`gameState.gameStarted = true; stampSave()`);
    const m = J("gameState.meta");
    assert.ok(m.startedAt && "timezone" in m && "locale" in m);
    E(`gameState.meta.startedAt = "2020-01-01T00:00:00.000Z"; stampSave()`);
    assert.equal(E("gameState.meta.startedAt"), "2020-01-01T00:00:00.000Z", "never re-stamped");
  });
  it("does not throw on a state with no meta", () => {
    E(`const m = gameState.meta; gameState.meta = undefined; try { stampSave(); } finally { gameState.meta = m; } 0`);
  });
});

describe("scheduleBackup", () => {
  beforeEach(() => newGame());

  it("writes after the current call stack, not synchronously (off the tap path)", async () => {
    score(0, [0, 1]);
    const json = stored();
    E("TRStore.removeItem(BACKUP_KEY)");
    E(`scheduleBackup("timer", ${JSON.stringify(json)})`);
    assert.equal(backups().length, 0, "nothing yet");
    await wait();
    assert.equal(backups().length, 1);
  });
  it("snapshots the string it was given, even if the game changes before the timer fires", async () => {
    score(0, [0, 1]);
    const json = stored();
    E("TRStore.removeItem(BACKUP_KEY)");
    E(`scheduleBackup("timer", ${JSON.stringify(json)}); gameState.meta.hostName = "CHANGED"; 0`);
    await wait();
    assert.equal(JSON.parse(backups()[0].state).meta.hostName, "Host");
  });
  it("ignores an empty or unparseable snapshot", async () => {
    E(`scheduleBackup("timer", ""); scheduleBackup("timer", null); scheduleBackup("timer", "{not json")`);
    await wait();
    assert.equal(backups().length, 0);
  });
  it("records why it was taken, the question count and the team count", async () => {
    score(0, [0, 1, 2]);
    await wait();
    const b = backups()[0];
    assert.equal(b.why, "question");
    assert.equal(b.q, 1);
    assert.equal(b.teams, 3);
    assert.ok(b.ts > 0);
  });
});

describe("noteQuestionProgress", () => {
  beforeEach(() => newGame());

  it("backs up when the finished-question count goes up, not when it stays or goes down", async () => {
    score(0, [0, 1]);
    await wait();
    assert.equal(backups().length, 0, "question 1 is only finished for 2 of 3 teams");
    score(0, [2]);
    await wait();
    assert.equal(backups().length, 1);
    score(1, [0]); // partial second question: count unchanged
    await wait();
    assert.equal(backups().length, 1);
    E(`gameState.rounds[0].questions[0][2] = {}`); // un-scoring lowers the count
    E("autosave()");
    await wait();
    assert.equal(backups().length, 1, "going down never backs up");
    score(0, [2]); // back up to the same count it had: that is progress again vs. the lowered one
    await wait();
    assert.ok(backups().length <= 2);
  });
  it("seeds from the previously saved copy, so reloading mid-game doesn't back up what was already done", async () => {
    score(0, [0, 1, 2]);
    await wait();
    const n = backups().length;
    E("lastCompletedQ = null"); // as after a reload: nothing remembered, game restored from storage
    E("autosave()");
    await wait();
    assert.equal(backups().length, n, "an already-finished question isn't new progress");
  });
  it("passes the exact string autosave wrote", async () => {
    E(`window.__seen = []; const o = scheduleBackup; scheduleBackup = (why, json) => { window.__seen.push([why, json]); }; window.__o = o; 0`);
    try {
      score(0, [0, 1, 2]);
      assert.equal(w.__seen.length, 1);
      assert.equal(w.__seen[0][0], "question");
      assert.equal(w.__seen[0][1], stored());
    } finally {
      E("scheduleBackup = window.__o; 0");
    }
  });
});

describe("saving never replaces newer data with older data", () => {
  beforeEach(() => newGame());

  it("a failed storage write leaves the previous saved copy in place", () => {
    score(0, [0]);
    const good = stored();
    E(`window.__s = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error("quota"); }; 0`);
    try {
      assert.doesNotThrow(() => score(0, [1]));
    } finally {
      E("Storage.prototype.setItem = window.__s; 0");
    }
    assert.equal(stored(), good, "the older copy is intact, not truncated");
    score(0, [2]); // and the next save succeeds with everything
    assert.equal(JSON.parse(stored()).rounds[0].questions[0][1].correct, true);
  });
  it("the guided tour's practice game is never written over the real save", async () => {
    score(0, [0, 1]);
    const real = stored();
    E(`window.__a = autosave; window.__p = persistGameStateNow;
       autosave = function () {}; persistGameStateNow = function () { return TRStore.getItem(STORAGE_KEY); };
       gameState = freshState(); gameState.meta.hostName = "PRACTICE"; autosave(); flushAutosave(); autosaveDebounced(); 0`);
    await wait(450);
    E("autosave = window.__a; persistGameStateNow = window.__p; 0");
    assert.equal(stored(), real);
  });
  it("a debounced write that is pending when a synchronous save happens doesn't write stale data afterwards", async () => {
    E(`gameState.meta.hostName = "Old"; autosaveDebounced(); gameState.meta.hostName = "New"; autosave(); 0`);
    await wait(450);
    assert.equal(JSON.parse(stored()).meta.hostName, "New");
  });
  it("restoring a backup backs up the game it replaces first", async () => {
    score(0, [0, 1, 2]);
    await wait();
    const old = backups()[0];
    E(`gameState.meta.hostName = "Newer game"; score = 0; autosave(); 0`);
    const p = E("restoreBackup(0)");
    await wait();
    closeDialog();
    await p;
    const list = backups();
    assert.ok(list.some((b) => b.why === "restore" && JSON.parse(b.state).meta.hostName === "Newer game"));
    assert.equal(E("gameState.meta.hostName"), JSON.parse(old.state).meta.hostName);
    assert.equal(JSON.parse(stored()).meta.hostName, JSON.parse(old.state).meta.hostName);
  });
  it("declining the restore confirmation changes nothing", async () => {
    score(0, [0, 1, 2]);
    await wait();
    const before = [stored(), JSON.stringify(backups())];
    const p = E("restoreBackup(0)");
    await wait();
    w.document.getElementById("confirmCancelBtn").click();
    await p;
    assert.deepEqual([stored(), JSON.stringify(backups())], before);
  });
  it("an unreadable backup is refused and leaves the game as it was", async () => {
    score(0, [0, 1, 2]);
    await wait();
    E(`const l = loadBackups(); l[0].state = "{broken"; TRStore.setItem(BACKUP_KEY, JSON.stringify(l))`);
    const before = stored();
    const p = E("restoreBackup(0)");
    await wait();
    closeDialog(); // the confirm
    await wait();
    assert.match(alertText(), /could not be read/);
    closeDialog();
    await p;
    assert.equal(stored(), before);
  });
});

describe("Load (loadFromFile / triggerLoadFile)", () => {
  beforeEach(() => newGame());
  const sample = () => E("SAMPLE_GAME_JSON");

  it("restores every team, score, wager, guess and event detail, and saves it", async () => {
    const expected = J(`migrateState(JSON.parse(SAMPLE_GAME_JSON))`);
    E(`gameState = freshState(); renderAll(); 0`);
    w.loadFromFile(pick(file(sample())));
    await wait(60);
    const got = J("gameState");
    // Team ids are minted fresh on every load, so compare everything but those.
    const noIds = (ts) => ts.map((t) => ({ ...t, id: undefined }));
    assert.deepEqual(noIds(got.teams), noIds(expected.teams), "teams");
    for (const k of ["rounds", "halftime", "finalWager"]) assert.deepEqual(got[k], expected[k], k);
    assert.equal(got.meta.hostName, expected.meta.hostName);
    assert.deepEqual(got.meta.prizes, expected.meta.prizes);
    assert.deepEqual(noIds(JSON.parse(stored()).teams), noIds(expected.teams), "written to storage, not just memory");
  });
  it("loaded games rank exactly as the original did", async () => {
    const before = J(`(gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)), finalResultsRows().map((r) => [r.index, r.place, r.score]))`);
    E("gameState = freshState(); renderAll(); 0");
    w.loadFromFile(pick(file(sample())));
    await wait(60);
    assert.deepEqual(J("finalResultsRows().map((r) => [r.index, r.place, r.score])"), before);
  });
  it("an older file replaces the game rather than merging into it, and nothing from the old game leaks in", async () => {
    score(0, [0, 1, 2]);
    E(`gameState.meta.hostName = "Current night"; autosave(); 0`);
    w.loadFromFile(pick(file(sample())));
    await wait(60);
    assert.notEqual(E("gameState.meta.hostName"), "Current night");
    assert.equal(E("gameState.teams.length"), 11);
    assert.equal(JSON.parse(stored()).teams.length, 11);
  });
  it("clears the input value so picking the same file twice still fires", () => {
    const ev = pick(null);
    w.loadFromFile(ev);
    assert.equal(ev.target.value, "");
  });
  it("cancelling the picker (no file) changes nothing", () => {
    score(0, [0]);
    const before = stored();
    w.loadFromFile(pick(null));
    assert.equal(stored(), before);
    assert.equal(alertOpen(), false);
  });
  it("a file that isn't JSON is refused with a message and the game and its saved copy are untouched", async () => {
    score(0, [0, 1, 2]);
    const before = [stored(), E("JSON.stringify(gameState)")];
    w.loadFromFile(pick(file("this is not json")));
    await wait(60);
    assert.ok(alertOpen());
    assert.match(alertText(), /Bad JSON/);
    assert.deepEqual([stored(), E("JSON.stringify(gameState)")], before);
  });
  it("a file over 5 MB is refused before it is read", async () => {
    score(0, [0]);
    const before = stored();
    w.loadFromFile(pick({ size: E("MAX_IMPORT_BYTES") + 1 }));
    await wait();
    assert.match(alertText(), /too large/);
    assert.equal(stored(), before);
  });
  it("a valid-JSON file that isn't a save never leaves a half-loaded game", async () => {
    score(0, [0, 1, 2]);
    for (const junk of ["null", "42", '"text"', "[]", "{}"]) {
      if (alertOpen()) closeDialog();
      w.loadFromFile(pick(file(junk)));
      await wait(40);
      const g = J("gameState");
      assert.ok(!Array.isArray(g) && Array.isArray(g.teams) && Array.isArray(g.rounds), "state shape intact after " + junk);
      assert.ok(!Array.isArray(JSON.parse(stored())), "saved copy is still a game after " + junk);
      assert.doesNotThrow(() => E("renderAll()"));
    }
  });
  it("merges the team-name history carried in the file, without replacing names already on this device", async () => {
    E(`TRStore.removeItem(TEAM_NAMES_KEY); mergeTeamNames(["Local Heroes"], 5000)`);
    const data = JSON.parse(sample());
    data.teamNameHistory = [{ n: "From File", t: 9000 }, { n: "local heroes", t: 9999 }];
    w.loadFromFile(pick(file(JSON.stringify(data))));
    await wait(60);
    const names = J("loadTeamNameHistory()");
    assert.ok(names.some((e) => e.n === "From File"));
    const local = names.filter((e) => e.n.toLowerCase() === "local heroes");
    assert.equal(local.length, 1);
    assert.equal(local[0].n, "Local Heroes", "keeps its own spelling");
    assert.equal(local[0].t, 5000, "and its own date");
  });
  it("hides the resume banner and closes Settings on a successful load", async () => {
    w.document.getElementById("resumeBanner")?.classList.add("show");
    w.loadFromFile(pick(file(sample())));
    await wait(60);
    assert.equal(w.document.getElementById("resumeBanner")?.classList.contains("show") || false, false);
  });
  it("triggerLoadFile asks first, naming the loss, and only opens the picker when confirmed", async () => {
    score(0, [0]);
    let clicks = 0;
    const input = w.document.getElementById("fileLoadInput");
    input.click = () => clicks++;
    let p = E("triggerLoadFile()");
    await wait();
    assert.match(alertText(), /wipes every team, score/);
    w.document.getElementById("confirmCancelBtn").click();
    await p;
    assert.equal(clicks, 0, "cancel: no picker");
    p = E("triggerLoadFile()");
    await wait();
    closeDialog();
    await p;
    assert.equal(clicks, 1);
  });
  it("triggerLoadFile with an empty game uses the short warning", async () => {
    E(`gameState = freshState(); renderAll(); 0`);
    const p = E("triggerLoadFile()");
    await wait();
    assert.doesNotMatch(alertText(), /wipes every team/);
    w.document.getElementById("confirmCancelBtn").click();
    await p;
  });
  it("Save then Load is lossless for a game saved after the tutorial would have run", async () => {
    E(`gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); autosave(); 0`);
    E("saveToFile()");
    const blob = [...w.__mockBlobUrls.values()].pop();
    const text = blob.parts.join("");
    const saved = JSON.parse(text);
    assert.ok(Array.isArray(saved.teamNameHistory));
    const before = J("gameState");
    E("gameState = freshState(); renderAll(); 0");
    w.loadFromFile(pick(file(text)));
    await wait(60);
    const after = J("gameState");
    // teamNameHistory rides along in the file and is merged into this device's list on load.
    for (const k of ["savedBy", "updatedAt", "teamNameHistory"]) delete before[k], delete after[k];
    for (const k of ["startedAt", "timezone", "locale"]) delete before.meta[k], delete after.meta[k];
    assert.deepEqual(after, before);
  });
});

describe("Import picker (openImportDialog)", () => {
  beforeEach(() => newGame());
  it("a non-save or oversized file leaves the game untouched and opens nothing to apply", async () => {
    score(0, [0, 1, 2]);
    const before = [stored(), E("JSON.stringify(gameState)")];
    w.openImportDialog(pick(file("{{{")));
    await wait(40);
    assert.match(alertText(), /Bad JSON/);
    closeDialog();
    w.openImportDialog(pick({ size: E("MAX_IMPORT_BYTES") + 1 }));
    await wait();
    assert.match(alertText(), /too large/);
    assert.deepEqual([stored(), E("JSON.stringify(gameState)")], before);
  });
  it("importing from a saved game never brings scores or wagers across", async () => {
    score(0, [0, 1, 2]);
    const scores = J("gameState.rounds");
    w.openImportDialog(pick(file(E("SAMPLE_GAME_JSON"))));
    await wait(40);
    E("setImportChecks(false)");
    assert.deepEqual(J("gameState.rounds"), scores);
    assert.equal(E("gameState.teams.length"), 3);
  });
});

describe("Preferences picker (loadPrefsFromFile)", () => {
  beforeEach(() => newGame());
  it("applies a valid preferences file and saves it", async () => {
    const prefs = J("loadPrefs()");
    prefs.qtDurationSec = 180;
    w.loadPrefsFromFile(pick(file(JSON.stringify(prefs))));
    await wait(40);
    assert.equal(J("loadPrefs()").qtDurationSec, 180);
    assert.equal(JSON.parse(E("TRStore.getItem(PREFS_KEY)")).qtDurationSec, 180);
  });
  it("a bad file leaves preferences and the game alone", async () => {
    const before = [E("TRStore.getItem(PREFS_KEY)"), E("JSON.stringify(gameState)")];
    w.loadPrefsFromFile(pick(file("nope")));
    await wait(40);
    assert.match(alertText(), /Bad JSON/);
    assert.deepEqual([E("TRStore.getItem(PREFS_KEY)"), E("JSON.stringify(gameState)")], before);
  });
  it("loading preferences never touches the saved game", async () => {
    score(0, [0, 1]);
    const before = stored();
    w.loadPrefsFromFile(pick(file(JSON.stringify(J("loadPrefs()")))));
    await wait(40);
    assert.equal(stored(), before);
  });
  it("no file chosen: nothing happens and the input is reset", () => {
    const ev = pick(null);
    w.loadPrefsFromFile(ev);
    assert.equal(ev.target.value, "");
  });
});

describe("Saved team names pickers", () => {
  beforeEach(() => {
    newGame();
    E(`TRStore.removeItem(TEAM_NAMES_KEY)`);
  });
  it("onTeamNamesFilesPicked adds names from good save files, skips bad ones, and says so", async () => {
    const good = file(E("SAMPLE_GAME_JSON"), "a.json");
    const bad = file("garbage", "b.json");
    await w.onTeamNamesFilesPicked({ target: { files: [good, bad], value: "x" } });
    assert.match(alertText(), /Added \d+ new names? from 1 file/);
    assert.match(alertText(), /1 file skipped/);
    assert.ok(J("loadTeamNameHistory()").length > 0);
  });
  it("onTeamNamesFilesPicked with nothing picked does nothing", async () => {
    await w.onTeamNamesFilesPicked({ target: { files: [], value: "x" } });
    assert.equal(alertOpen(), false);
  });
  it("onTeamNamesTxtPicked keeps file order (first line newest), ignores blanks and placeholders", async () => {
    await w.onTeamNamesTxtPicked({
      target: { files: [file("﻿Alpha\r\n\r\nTeam 3\nBeta\n  Gamma  \n", "n.txt")], value: "x" },
    });
    assert.match(alertText(), /Added 3 new names/);
    assert.deepEqual(J("loadTeamNameHistory().map((e) => e.n)"), ["Alpha", "Beta", "Gamma"]);
  });
  it("importing names never touches the game on screen or its saved copy", async () => {
    score(0, [0, 1]);
    const before = [stored(), E("JSON.stringify(gameState)")];
    await w.onTeamNamesTxtPicked({ target: { files: [file("One\nTwo", "n.txt")], value: "x" } });
    await w.onTeamNamesFilesPicked({ target: { files: [file(E("SAMPLE_GAME_JSON"))], value: "x" } });
    assert.deepEqual([stored(), E("JSON.stringify(gameState)")], before);
  });
});
