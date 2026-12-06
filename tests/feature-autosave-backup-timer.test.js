// Autosave, rolling backups and the question timer, all on a manual clock (no real sleeping).
// The save path is what protects a live game from a refresh or a crash, and none of its timing
// (debounce, backup interval, visibility flush) was under test before.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createFakeClock, loadAppWindow, evalIn } = require("./helpers/load-app");

let w, clock;
before(async () => {
  clock = createFakeClock();
  // Installed before any page script runs, so the backup setInterval and the 200ms timer tick
  // registered at load are on fake time too.
  w = await loadAppWindow((win) => clock.install(win));
});
after(() => w.close());

const $ = (id) => w.document.getElementById(id);
const stored = () => evalIn(w, "TRStore.getItem(STORAGE_KEY)");
const backups = () => JSON.parse(evalIn(w, "JSON.stringify(loadBackups())"));
const BACKUP_INTERVAL = 3 * 60 * 1000;

/** A fresh game with `n` named teams, saved, with storage and backups empty. */
function newGame(n = 3) {
  evalIn(
    w,
    `(() => {
      TRStore.removeItem(STORAGE_KEY); TRStore.removeItem(BACKUP_KEY);
      gameState = freshState();
      Object.assign(gameState.meta, { quizId: "Q1", hostName: "Host", location: "Bar" });
      gameState.teams = ${JSON.stringify(Array.from({ length: n }, (_, i) => "T" + i))}.map((nm) => { const t = freshTeam(nm); t.scoreGuess = 50; return t; });
      lastCompletedQ = null;
      renderAll();
      resetQTimer();
    })()`,
  );
}
/** Score Q(qi) of round 0 for the given teams the way a tap does (wager 1 = correct). */
function score(qi, teams, wager = 1) {
  for (const ti of teams) evalIn(w, `cycleW(0, ${qi}, ${ti}, ${wager})`);
}

describe("autosave", () => {
  beforeEach(() => newGame());

  it("writes synchronously, so a refresh right after a tap keeps the score", () => {
    score(0, [0]);
    assert.equal(JSON.parse(stored()).rounds[0].questions[0][0].correct, true);
  });

  it("stamps updatedAt/savedBy on a real change and skips the write for an identical state", () => {
    score(0, [0]);
    const first = JSON.parse(stored());
    assert.match(first.savedBy, /^web v\d+/);
    evalIn(w, "window.__setItem = TRStore.setItem; TRStore.setItem = (k, v) => { (window.__writes ||= []).push(k); return window.__setItem(k, v); }; window.__writes = []; 0");
    evalIn(w, "autosave(); autosave()");
    assert.deepEqual([...w.__writes], [], "no-op autosaves do not touch storage");
    evalIn(w, "TRStore.setItem = window.__setItem; 0");
  });

  it("stamps startedAt once, on the first score", () => {
    assert.equal(evalIn(w, "gameState.meta.startedAt || ''"), "");
    score(0, [0]);
    const t = evalIn(w, "gameState.meta.startedAt");
    assert.ok(t);
    score(0, [1]);
    assert.equal(evalIn(w, "gameState.meta.startedAt"), t, "not restamped by later saves");
  });

  it("debounced autosave coalesces a typing burst into one write after 400ms of quiet", async () => {
    evalIn(w, "window.__n = 0; window.__orig = persistGameStateNow; persistGameStateNow = () => { window.__n++; return window.__orig(); }; 0");
    try {
      for (let i = 0; i < 5; i++) {
        evalIn(w, `gameState.meta.staffNames = "x".repeat(${i + 1}); autosaveDebounced()`);
        await clock.advance(100);
      }
      assert.equal(w.__n, 0, "nothing written while typing continues");
      await clock.advance(400);
      assert.equal(w.__n, 1, "exactly one write after the burst");
      assert.equal(JSON.parse(stored()).meta.staffNames, "xxxxx");
    } finally {
      evalIn(w, "persistGameStateNow = window.__orig; 0");
    }
  });

  it("a pending debounced write is flushed when the page is hidden, not lost", async () => {
    evalIn(w, `gameState.meta.staffNames = "Flush Me"; autosaveDebounced()`);
    assert.notEqual(JSON.parse(stored() || "{}").meta?.staffNames, "Flush Me");
    Object.defineProperty(w.document, "visibilityState", { value: "hidden", configurable: true });
    w.document.dispatchEvent(new w.Event("visibilitychange"));
    assert.equal(JSON.parse(stored()).meta.staffNames, "Flush Me");
    Object.defineProperty(w.document, "visibilityState", { value: "visible", configurable: true });
    await clock.advance(1000);
  });

  it("pagehide also flushes, and a synchronous autosave cancels the stale timer", async () => {
    evalIn(w, `gameState.meta.staffNames = "Bye"; autosaveDebounced()`);
    w.dispatchEvent(new w.Event("pagehide"));
    assert.equal(JSON.parse(stored()).meta.staffNames, "Bye");
    evalIn(w, `gameState.meta.staffNames = "Sync"; autosaveDebounced(); autosave()`);
    assert.equal(evalIn(w, "autosaveDebounceTimer"), null);
    await clock.advance(1000);
    assert.equal(JSON.parse(stored()).meta.staffNames, "Sync");
  });

  it("survives storage that throws (quota/private mode) without breaking the tap", () => {
    evalIn(w, "window.__ls = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); }; 0");
    try {
      assert.doesNotThrow(() => score(0, [0]));
      assert.equal(evalIn(w, "gameState.rounds[0].questions[0][0].correct"), true, "in-memory score still recorded");
    } finally {
      evalIn(w, "Storage.prototype.setItem = window.__ls; 0");
    }
  });
});

describe("rolling backups", () => {
  beforeEach(() => newGame(3));

  it("takes no backup until more than one team has a score", async () => {
    score(0, [0]);
    await clock.advance(BACKUP_INTERVAL);
    assert.equal(backups().length, 0, "one scored team: not worth a slot, even on the timer");
  });

  it("backs up when a question becomes fully scored for every active team", async () => {
    score(0, [0, 1]);
    await clock.advance(10);
    assert.equal(backups().length, 0, "two of three teams: question not complete");
    score(0, [2]);
    await clock.advance(10);
    const b = backups();
    assert.equal(b.length, 1);
    assert.equal(b[0].why, "question");
    assert.equal(b[0].q, 1);
    assert.equal(b[0].teams, 3);
  });

  it("a paused team does not hold a question open", async () => {
    evalIn(w, "gameState.teams[2].paused = true; 0");
    score(0, [0, 1]);
    await clock.advance(10);
    assert.equal(backups().length, 1);
  });

  it("the 3-minute timer snapshots the SAVED game, and skips an identical one", async () => {
    score(0, [0, 1]);
    await clock.advance(BACKUP_INTERVAL);
    assert.equal(backups().length, 1);
    assert.equal(backups()[0].why, "timer");
    await clock.advance(BACKUP_INTERVAL);
    assert.equal(backups().length, 1, "unchanged game: no duplicate backup");
    evalIn(w, "gameState.meta.hostName = 'Changed'; autosave()");
    await clock.advance(BACKUP_INTERVAL);
    assert.equal(backups().length, 2);
    assert.ok(backups()[0].ts > backups()[1].ts, "newest first");
  });

  it("keeps only the newest BACKUP_MAX (10)", async () => {
    score(0, [0, 1]);
    for (let i = 0; i < 14; i++) {
      evalIn(w, `gameState.meta.hostName = "edit ${i}"; autosave()`);
      await clock.advance(BACKUP_INTERVAL);
    }
    const b = backups();
    assert.equal(b.length, 10);
    assert.equal(JSON.parse(b[0].state).meta.hostName, "edit 13");
    assert.equal(JSON.parse(b[9].state).meta.hostName, "edit 4");
  });

  it("never snapshots garbage or an empty save", () => {
    assert.equal(evalIn(w, "addBackup('timer', null)"), false);
    assert.equal(evalIn(w, "addBackup('timer', '{not json')"), false);
    assert.equal(evalIn(w, "addBackup('timer', '{}')"), false);
  });

  it("drops the oldest snapshots when storage is nearly full, keeping the newest", () => {
    score(0, [0, 1]);
    evalIn(w, "gameState.meta.hostName = 'one'; autosave(); addBackup('timer', stored = TRStore.getItem(STORAGE_KEY))");
    // Storage that only retains values under a size limit: the newest backup must still land.
    evalIn(
      w,
      `window.__real = TRStore.setItem;
       TRStore.setItem = (k, v) => { if (k === BACKUP_KEY && v.length > 40000) return; window.__real(k, v); };
       gameState.meta.hostName = 'two'; autosave();
       window.__ok = addBackup('timer', TRStore.getItem(STORAGE_KEY));
       TRStore.setItem = window.__real; 0`,
    );
    const b = backups();
    assert.ok(b.length >= 1);
    assert.equal(JSON.parse(b[0].state).meta.hostName, "two", "newest survives");
  });

  it("is not taken from the guided tour's practice game", async () => {
    score(0, [0, 1]);
    evalIn(w, "gameState = freshState(); gameState.meta.hostName = 'PRACTICE'; 0"); // live state diverges from saved
    await clock.advance(BACKUP_INTERVAL);
    assert.ok(backups().every((x) => JSON.parse(x.state).meta.hostName !== "PRACTICE"));
  });
});

describe("question timer", () => {
  beforeEach(() => {
    newGame(2);
    evalIn(w, "setQtDurationSec(120)");
  });
  // The minus sign is always in the DOM (invisible unless negative), so read the digits and the
  // qt-neg class separately, the way a user sees it.
  const display = () => {
    const d = w.document.querySelector(".qtimer-display");
    return (d.classList.contains("qt-neg") ? "-" : "") + d.textContent.replace("\u2212", "").trim();
  };
  const state = () => evalIn(w, "qtState");

  it("starts idle at the configured duration", () => {
    assert.equal(state(), "idle");
    assert.equal(display(), "2:00");
  });

  it("counts down in real time and shows warn, crit, then over states", async () => {
    evalIn(w, "toggleQTimer()");
    assert.equal(state(), "running");
    await clock.advance(30000);
    assert.equal(display(), "1:30");
    const cls = () => w.document.querySelector(".qtimer-display").className;
    assert.ok(!/qt-(warn|crit|over)/.test(cls()));
    await clock.advance(35000); // 0:55
    assert.match(cls(), /qt-warn/);
    await clock.advance(30000); // 0:25
    assert.match(cls(), /qt-crit/);
    await clock.advance(30000); // -0:05
    assert.match(cls(), /qt-over/);
    assert.match(display(), /^-/, "overtime shows negative time");
  });

  it("pause freezes the remaining time; resume continues from it", async () => {
    evalIn(w, "toggleQTimer()");
    await clock.advance(20000);
    evalIn(w, "toggleQTimer()");
    assert.equal(state(), "paused");
    const frozen = display();
    await clock.advance(60000);
    assert.equal(display(), frozen);
    evalIn(w, "toggleQTimer()");
    await clock.advance(10000);
    assert.equal(display(), "1:30");
  });

  it("reset returns to idle at the full duration, from running, paused and overtime", async () => {
    for (const setup of ["", "toggleQTimer()", "toggleQTimer(); toggleQTimer()"]) {
      if (setup) evalIn(w, setup);
      await clock.advance(5000);
      evalIn(w, "resetQTimer()");
      assert.equal(state(), "idle");
      assert.equal(display(), "2:00");
      assert.equal(evalIn(w, "qtEndEpoch"), 0);
    }
    evalIn(w, "toggleQTimer()");
    await clock.advance(130000);
    evalIn(w, "resetQTimer()");
    await clock.advance(1000);
    assert.equal(display(), "2:00");
    assert.ok(![...w.document.querySelectorAll(".qtimer-bar")].some((b) => b.classList.contains("qt-refill")), "refill flash class cleaned up");
  });

  it("+/-30s: idle changes the base (clamped), running changes the remaining time", async () => {
    evalIn(w, "bumpQTimer(30)");
    assert.equal(display(), "2:30");
    evalIn(w, "setQtDurationSec(60); bumpQTimer(-30)");
    assert.equal(evalIn(w, "qtDurationSec"), 60, "cannot go below the 60s minimum");
    evalIn(w, "setQtDurationSec(900); bumpQTimer(30)");
    assert.equal(evalIn(w, "qtDurationSec"), 900, "cannot exceed the 900s maximum");
    evalIn(w, "setQtDurationSec(120); toggleQTimer()");
    await clock.advance(10000);
    evalIn(w, "bumpQTimer(30)");
    assert.equal(display(), "2:20");
  });

  it("changing the duration mid-countdown does not disturb the running timer", async () => {
    evalIn(w, "toggleQTimer()");
    await clock.advance(10000);
    evalIn(w, "setQtDurationSec(300)");
    assert.equal(display(), "1:50");
    evalIn(w, "resetQTimer()");
    assert.equal(display(), "5:00");
  });

  it("Dev Tools lowers the floor to 5s and adds sub-minute choices; turning it off restores 60s", async () => {
    const opts = () => [...$("qtDurationSelect").options].map((o) => o.value);
    assert.ok(!opts().includes("5"), "normal users never see sub-minute options");
    evalIn(w, "setQtDurationSec(5)");
    assert.equal(evalIn(w, "qtDurationSec"), 60, "clamped to 60 without Dev Tools");
    evalIn(w, `TRStore.setItem(DEV_TOOLS_KEY, "1"); renderDevTools(); setQtDurationSec(10)`);
    try {
      assert.equal(evalIn(w, "qtDurationSec"), 10);
      assert.equal($("qtDurationSelect").value, "10");
      assert.ok(opts().includes("5") && opts().includes("45"));
      evalIn(w, "toggleQTimer()");
      await clock.advance(6000);
      assert.equal(display(), "0:04");
      assert.match(w.document.querySelector(".qtimer-display").className, /qt-crit/, "a 10s timer is already in the critical state");
      evalIn(w, "resetQTimer()");
    } finally {
      evalIn(w, `TRStore.removeItem(DEV_TOOLS_KEY); renderDevTools()`);
    }
    assert.ok(!opts().includes("10"), "dev options removed again");
    assert.equal(evalIn(w, "qtDurationSec"), 60, "a sub-minute selection falls back to the normal floor");
  });

  it("the duration persists in prefs", () => {
    evalIn(w, "setQtDurationSec(210)");
    assert.equal(evalIn(w, "loadPrefs().qtDurationSec"), 210);
  });

  it("the progress bar tracks remaining/total and is empty in overtime", async () => {
    const fill = () => $("qtimerBar")?.firstElementChild || w.document.querySelector(".qtimer-bar").firstElementChild;
    evalIn(w, "toggleQTimer()");
    await clock.advance(60000);
    assert.match(fill().style.transform, /scaleX\(0\.5/);
    await clock.advance(70000);
    assert.match(fill().style.transform, /scaleX\(0(\.0+)?\)/);
  });

  it("toggle button label and aria state follow the timer state", () => {
    const btn = w.document.querySelector(".qtimer-toggle");
    assert.equal(btn.getAttribute("aria-label"), "Start timer");
    evalIn(w, "toggleQTimer()");
    assert.equal(btn.getAttribute("aria-label"), "Pause timer");
    evalIn(w, "toggleQTimer()");
    assert.equal(btn.getAttribute("aria-label"), "Resume timer");
    const reset = w.document.querySelector(".qtimer-reset");
    assert.equal(reset.disabled, false);
    evalIn(w, "resetQTimer()");
    assert.equal(reset.disabled, true);
  });
});
