// @ts-check
/* ==========================================================================
   js/storage.js — SAVING: localStorage, autosave, backups, save/load files, import  (READ ME FIRST)

     - TRStore: a safe wrapper around localStorage. If the browser blocks it (e.g. opening the
       file straight from disk), it falls back to memory so the app still runs.
     - autosave()/autosaveDebounced(): write gameState to storage after every change.
     - addBackup()/loadBackups(): keeps the last 10 automatic snapshots (Settings > Backups).
     - saveToFile()/loadFromFile(): download/upload the game as a .json file.
     - importTeamNames()/applyImport(): bring team names (never scores) over from an old game file.
     - loadSampleGame(): the 'Try Example' button; loads a fake finished game.
   Storage keys are named 'trivRev6_*' (STORAGE_KEY, PREFS_KEY, BACKUP_KEY).
   ========================================================================== */
"use strict";
const STORAGE_KEY = "trivRev6_session",
  PREFS_KEY = "trivRev6_prefs",
  TEAM_NAMES_KEY = "trivRev6_teamNames",
  MAX_SAVED_TEAM_NAMES = 200,
  MAX_TEAMS = 100;
/* Storage shim. Chromium throws "SecurityError: localStorage is not available for opaque
   origins" when the page is opened straight off disk (file:// is an opaque origin). Firefox
   permits it, which is why this app persists in Firefox but not in Chrome from file://.
   Serving over http://localhost (e.g. `python3 -m http.server`) gives a real origin and makes
   native storage work everywhere. When native storage is unavailable we fall back to an
   in-memory store so the app still runs for the current session (it just can't resume after a
   reload). TRStore.persistent reports whether real cross-session persistence is available. */
const TRStore = (function () {
  let backing = null,
    persistent = false;
  try {
    const k = "__trs_probe__";
    window.localStorage.setItem(k, "1");
    window.localStorage.removeItem(k);
    backing = window.localStorage;
    persistent = true;
  } catch (e) {
    const mem = Object.create(null);
    backing = {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => {
        mem[k] = String(v);
      },
      removeItem: (k) => {
        delete mem[k];
      },
    };
    persistent = false;
  }
  return {
    get persistent() {
      return persistent;
    },
    getItem: (k) => {
      try {
        return backing.getItem(k);
      } catch (e) {
        return null;
      }
    },
    setItem: (k, v) => {
      try {
        backing.setItem(k, v);
        return true;
      } catch (e) {
        return false; // full or revoked; callers that must not fail silently check this
      }
    },
    removeItem: (k) => {
      try {
        backing.removeItem(k);
      } catch (e) {}
    },
  };
})();

// Skips the write when the stored copy is already byte-identical — a repeat autosave() from the
// same action (or an edit that didn't change the state, e.g. re-selecting the same value) used
// to cost a full storage write (a blocking disk flush) for nothing. Comparing against the stored
// string itself, not a cached copy, means a cleared/removed key or another tab's write can never
// leave a stale "already saved" flag behind. The stringify stays: state is a few KB, and it's the
// only way to know whether anything changed.
let saveFailureShown = false; // one warning per run of failures, not one per tap
function persistGameStateNow() {
  let json = JSON.stringify(gameState);
  const stored = TRStore.getItem(STORAGE_KEY);
  if (stored !== json) {
    // Another tab saved since this one last did: keep its copy before writing over it.
    if (stored !== null && lastOwnSave !== null && stored !== lastOwnSave && !sameGame(stored, json)) {
      addBackup("tab", stored);
      showOtherTabBanner(stored);
    }
    // Only a real change gets here, so updatedAt/savedBy move only when something was edited —
    // a no-op autosave still skips the write and the stamp.
    stampSave();
    json = JSON.stringify(gameState);
    const saved = TRStore.setItem(STORAGE_KEY, json);
    if (!saved && !saveFailureShown)
      showToast("Couldn\u2019t save: this browser\u2019s storage is full or blocked. Tap Save to keep a backup file.", 12000);
    saveFailureShown = !saved;
    if (saved) lastOwnSave = json;
  } else lastOwnSave = json;
  return json;
}

// ===== THE SAME GAME OPEN IN TWO TABS =====
// Both tabs share one saved game, so the last to save wins. When the other tab changes it, this
// one shows a banner offering either copy; persistGameStateNow() also backs up a copy it is about
// to write over. lastOwnSave is what this tab last saved or resumed: null in a tab that hasn't
// started a game, which has nothing to lose and is never warned.
let lastOwnSave = null,
  otherTabSave = null;
// The same game apart from the who/when stamps every save refreshes.
function sameGame(a, b) {
  const bare = (json) => JSON.stringify({ ...JSON.parse(json), updatedAt: "", savedBy: "" });
  try {
    return bare(a) === bare(b);
  } catch (e) {
    return false;
  }
}
function showOtherTabBanner(json) {
  otherTabSave = json;
  const banner = document.getElementById("otherTabBanner");
  if (!banner || banner.classList.contains("show")) return;
  banner.classList.add("show");
  announce(document.getElementById("otherTabText").textContent);
}
function hideOtherTabBanner() {
  otherTabSave = null;
  document.getElementById("otherTabBanner")?.classList.remove("show");
}
function keepThisTabGame() {
  autosave();
  hideOtherTabBanner();
}
function takeOtherTabGame() {
  let next;
  try {
    next = migrateState(JSON.parse(otherTabSave));
  } catch (e) {
    return appAlert("The other tab\u2019s game could not be read.");
  }
  addBackup("tab", JSON.stringify(gameState));
  lastOwnSave = TRStore.getItem(STORAGE_KEY);
  gameState = next;
  resetBoardUi();
  autosave();
  renderAll();
  hideOtherTabBanner();
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue || lastOwnSave === null) return;
    // The guided tour runs on a practice game; the check in persistGameStateNow() catches up after it.
    if (typeof Tutorial !== "undefined" && Tutorial.isActive()) return;
    if (sameGame(e.newValue, JSON.stringify(gameState))) {
      lastOwnSave = e.newValue;
      hideOtherTabBanner();
    } else showOtherTabBanner(e.newValue);
  });
}
// Save-file bookkeeping that every real save refreshes (v22.45): who wrote it, when, and — the
// first time any score is entered — when the game started and where (time zone, language).
function stampSave() {
  const now = new Date().toISOString();
  gameState.updatedAt = now;
  gameState.savedBy = "web " + (typeof APP_VERSION !== "undefined" ? APP_VERSION : "");
  if (!Number.isInteger(gameState.schemaVersion)) gameState.schemaVersion = SCHEMA_VERSION;
  const m = gameState.meta;
  if (m && gameState.gameStarted && !m.startedAt) {
    m.startedAt = now;
    try {
      m.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) {}
    m.locale = (typeof navigator !== "undefined" && navigator.language) || "";
  }
}

// ===== ROLLING BACKUPS =====
// The last BACKUP_MAX snapshots of the game, kept in their own storage key so Clear Session / a
// bad import / a mis-tap can be undone from Settings > Backups. A snapshot is taken (a) when a
// question becomes fully scored for every active team and (b) every BACKUP_INTERVAL_MS while a
// game is running. Both copy the string autosave already built, off the tap path (setTimeout 0),
// and skip it when it's identical to the newest backup. Newest first.
const BACKUP_KEY = "trivRev6_backups",
  BACKUP_MAX = 10,
  BACKUP_INTERVAL_MS = 3 * 60 * 1000;
// Questions (Q1-4 of every round) that every non-paused team has a wager AND a result for.
// Pure on a state object so it works on a stored snapshot as well as the live gameState.
function completedQuestions(st) {
  if (!st || !Array.isArray(st.teams) || !Array.isArray(st.rounds)) return 0;
  const active = st.teams.reduce((n, t) => n + (t && t.paused ? 0 : 1), 0);
  if (!active) return 0;
  let done = 0;
  for (let ri = 0; ri < st.rounds.length; ri++) {
    const qs = (st.rounds[ri] && st.rounds[ri].questions) || [];
    for (let qi = 0; qi < qs.length; qi++) {
      let n = 0;
      for (let ti = 0; ti < st.teams.length; ti++) {
        if (st.teams[ti] && st.teams[ti].paused) continue;
        const a = qs[qi] && qs[qi][ti];
        if (isAnswered(a)) n++;
      }
      if (n >= active) done++;
    }
  }
  return done;
}
// Teams with at least one scored answer (a wager or a result) in any Q1-4 of any round.
function scoredTeamCount(st) {
  if (!st || !Array.isArray(st.teams) || !Array.isArray(st.rounds)) return 0;
  let n = 0;
  for (let ti = 0; ti < st.teams.length; ti++) {
    let any = false;
    for (let ri = 0; ri < st.rounds.length && !any; ri++) {
      const qs = (st.rounds[ri] && st.rounds[ri].questions) || [];
      for (let qi = 0; qi < qs.length && !any; qi++) {
        const a = qs[qi] && qs[qi][ti];
        if (a && (a.wager !== undefined || a.correct !== undefined || a.place !== undefined)) any = true;
      }
    }
    if (any) n++;
  }
  return n;
}
function loadBackups() {
  try {
    const a = JSON.parse(TRStore.getItem(BACKUP_KEY) || "[]");
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}
// why: "question" | "timer" | "restore" | "tab". Returns true when a new backup was written.
function addBackup(why, json) {
  if (!json) return false;
  let st;
  try {
    st = JSON.parse(json);
  } catch (e) {
    return false;
  }
  // Backups begin once MORE THAN ONE team has been scored — a roster, or a single team's first
  // tap, isn't worth one of the 10 slots and would push real backups out.
  if (!st || scoredTeamCount(st) < 2) return false;
  const list = loadBackups();
  if (list[0] && list[0].state === json) return false;
  list.unshift({
    ts: Date.now(),
    why,
    q: completedQuestions(st),
    teams: st.teams.length,
    state: json,
  });
  list.length = Math.min(list.length, BACKUP_MAX);
  // Storage can be full (TRStore swallows the error): read it back and, if it didn't stick, drop
  // the oldest snapshot and try again rather than losing the newest one.
  while (list.length) {
    const out = JSON.stringify(list);
    TRStore.setItem(BACKUP_KEY, out);
    if (TRStore.getItem(BACKUP_KEY) === out) return true;
    if (list.length === 1) break;
    list.pop();
  }
  return false;
}
function scheduleBackup(why, json) {
  setTimeout(() => addBackup(why, json), 0);
}
let lastCompletedQ = null;
// Called by autosave() right after a write: a backup whenever the completed-question count goes up.
function noteQuestionProgress(json, before) {
  const n = completedQuestions(gameState);
  const prev = lastCompletedQ === null ? completedQuestions(before) : lastCompletedQ;
  lastCompletedQ = n;
  if (n > prev) scheduleBackup("question", json);
}
if (typeof window !== "undefined") {
  // Reads the SAVED copy, not the live gameState — during the guided tour autosave is suspended
  // and gameState is a practice game that must never be backed up.
  setInterval(
    () => addBackup("timer", TRStore.getItem(STORAGE_KEY)),
    BACKUP_INTERVAL_MS,
  );
}
// autosave() itself stays synchronous — nearly every caller is an onchange/onclick handler
// (one discrete user action = one commit), and callers throughout the app (loadFromFile,
// loadSampleGame, the test suite, etc.) rely on the write having already landed by the time
// autosave() returns. Delaying those would trade a real durability guarantee (the save surviving
// an immediate refresh/close) for a save that's rarely called often enough to need debouncing.
function autosave() {
  // A pending debounced write (see autosaveDebounced() below) is now stale — this synchronous
  // call is about to persist current gameState anyway, so drop the timer instead of letting it
  // fire again later and do the identical write a second time.
  if (autosaveDebounceTimer) {
    clearTimeout(autosaveDebounceTimer);
    autosaveDebounceTimer = null;
  }
  // The previous saved copy is only needed once, to seed the question counter on the first save.
  const before = lastCompletedQ === null ? loadSaved() : null;
  const json = persistGameStateNow();
  noteQuestionProgress(json, before);
}
// The one real exception is Staff Names (js/content.js setStaffNames), wired to oninput rather
// than onchange so both copies of the field stay in sync as the host types — that means one
// synchronous localStorage write (a blocking main-thread call) per keystroke instead of per
// field edit. autosaveDebounced() coalesces a typing burst into a single write after
// AUTOSAVE_DEBOUNCE_MS of no further input, with flushAutosave() (below) guaranteeing that
// write still happens if the page is hidden/closed mid-burst rather than being silently lost.
const AUTOSAVE_DEBOUNCE_MS = 400;
let autosaveDebounceTimer = null;
function autosaveDebounced() {
  if (autosaveDebounceTimer) clearTimeout(autosaveDebounceTimer);
  autosaveDebounceTimer = setTimeout(() => {
    autosaveDebounceTimer = null;
    persistGameStateNow();
  }, AUTOSAVE_DEBOUNCE_MS);
}
function flushAutosave() {
  if (autosaveDebounceTimer) {
    clearTimeout(autosaveDebounceTimer);
    autosaveDebounceTimer = null;
    persistGameStateNow();
  }
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAutosave();
  });
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushAutosave);
}
function loadSaved() {
  try {
    const r = TRStore.getItem(STORAGE_KEY);
    if (r) return JSON.parse(r);
  } catch (e) {}
  return null;
}
function clearSaved() {
  TRStore.removeItem(STORAGE_KEY);
}

// ---- Remembered team names (autofill) ----
// A list of { n: name, t: last-used ms } kept under TEAM_NAMES_KEY, newest first, capped at
// MAX_SAVED_TEAM_NAMES. Names are added only when the game is exported or backed up
// (rememberTeamNames), so a typo that was fixed mid-game never gets saved.
function loadTeamNameHistory() {
  try {
    const a = JSON.parse(TRStore.getItem(TEAM_NAMES_KEY) || "[]");
    if (Array.isArray(a))
      return a.filter((e) => e && typeof e.n === "string" && e.n.trim());
  } catch (e) {}
  return [];
}
function isPlaceholderTeamName(n) {
  return !n || /^team \d+$/i.test(n);
}
// Merges names (strings) into the saved list; a repeat (any capitalisation) just refreshes its
// date and takes the newest spelling. Returns the saved list.
function saveTeamNames(list) {
  list.sort((a, b) => b.t - a.t);
  list.length = Math.min(list.length, MAX_SAVED_TEAM_NAMES);
  TRStore.setItem(TEAM_NAMES_KEY, JSON.stringify(list));
  refreshTeamNameList();
  return list;
}
function mergeTeamNames(names, when) {
  const now = when || Date.now();
  const list = loadTeamNameHistory();
  for (const raw of names) {
    const n = String(raw || "").trim().slice(0, FIELD_MAX.teamName);
    if (isPlaceholderTeamName(n)) continue;
    const i = list.findIndex((e) => e.n.toLowerCase() === n.toLowerCase());
    if (i >= 0) list.splice(i, 1);
    list.push({ n, t: now });
  }
  return saveTeamNames(list);
}
function rememberTeamNames() {
  mergeTeamNames(gameState.teams.map((t) => t.name));
}
function refreshTeamNameList() {
  const dl = document.getElementById("teamNameList");
  if (!dl) return;
  dl.replaceChildren(
    ...loadTeamNameHistory().map((e) => {
      const o = document.createElement("option");
      o.value = e.n;
      return o;
    }),
  );
}
// ---- Import names from past games ----
// Team indexes that hold any score in a raw save file: a question response, a Bonus, or a
// halftime / final / wager entry. A Final guess or a manual adjustment alone does not count.
function scoredTeamIndexes(d) {
  const has = new Set();
  const take = (o) => {
    if (o && typeof o === "object") for (const k in o) if (o[k] != null && o[k] !== "") has.add(Number(k));
  };
  (Array.isArray(d.rounds) ? d.rounds : []).forEach((r) => {
    if (!r) return;
    (Array.isArray(r.questions) ? r.questions : []).forEach(take);
    take(r.bonus);
  });
  [d.halftime, d.finalWager, d.wager1, d.wager3].forEach(take);
  return has;
}
// Every name worth remembering from one parsed save file, each with a last-used time: the game
// date (meta.date, else createdAt); no readable date means 1, the oldest rank, so an undated file
// can never push out a recent team. A teamNameHistory carried by the file keeps its own dates.
function namesFromSave(d) {
  const out = [];
  if (!d || typeof d !== "object") return out;
  const m = d.meta && Date.parse(d.meta.date);
  const c = Date.parse(d.createdAt);
  const when = Number.isFinite(m) ? m : Number.isFinite(c) ? c : 1;
  const scored = scoredTeamIndexes(d);
  (Array.isArray(d.teams) ? d.teams : []).forEach((t, i) => {
    const n = String((t && t.name) || "").trim().slice(0, FIELD_MAX.teamName);
    if (scored.has(i) && !isPlaceholderTeamName(n)) out.push({ n, t: when });
  });
  (Array.isArray(d.teamNameHistory) ? d.teamNameHistory : []).forEach((e) => {
    const n = String((e && e.n) || "").trim().slice(0, FIELD_MAX.teamName);
    if (!isPlaceholderTeamName(n)) out.push({ n, t: Number(e.t) || 1 });
  });
  return out;
}
// Folds {n, t} entries into the saved list in ONE write. A name already saved keeps its spelling
// and takes the newer date. Returns how many names were new.
function importTeamEntries(entries) {
  const list = loadTeamNameHistory();
  const idx = new Map(list.map((e, i) => [e.n.toLowerCase(), i]));
  let added = 0;
  for (const e of entries) {
    const k = e.n.toLowerCase();
    if (idx.has(k)) {
      const cur = list[idx.get(k)];
      cur.t = Math.max(cur.t, e.t);
    } else {
      idx.set(k, list.push({ n: e.n, t: e.t }) - 1);
      added++;
    }
  }
  saveTeamNames(list);
  return added;
}
// Largest file any loader will read. A real save is a few tens of KB; the cap only stops a wrong
// file (a video, a database dump) from freezing the tab while it is read and parsed.
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
// Reads a picked .json file and hands the parsed value to onData. Every loader (save, import,
// preferences) goes through here so the size cap and the "Bad JSON" message live in one place.
// `what` finishes "this file isn't a valid ___".
function readJsonFile(f, what, onData) {
  if (f.size > MAX_IMPORT_BYTES) {
    appAlert("This file is too large to be a save (over 5 MB).");
    return;
  }
  const r = new FileReader();
  r.onload = function (ev) {
    let data;
    try {
      data = JSON.parse(/** @type {string} */ (ev.target.result)); // readAsText: always a string
    } catch (err) {
      appAlert("Bad JSON \u2014 this file isn\u2019t a valid " + what + ": " + err.message);
      return;
    }
    onData(data);
  };
  r.onerror = () => appAlert("Couldn\u2019t read this file. Check that it\u2019s still there, then try again.");
  r.readAsText(f);
}
function readFileText(f) {
  return new Promise((res, rej) => {
    if (f.size > MAX_IMPORT_BYTES) return rej(new Error("file too large"));
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsText(f);
  });
}
async function importNamesFromFiles(files) {
  const entries = [];
  let ok = 0,
    bad = 0;
  for (const f of files) {
    try {
      entries.push(...namesFromSave(JSON.parse(await readFileText(f))));
      ok++;
    } catch (e) {
      bad++;
    }
  }
  const added = importTeamEntries(entries);
  renderTeamNamesDialog();
  return { added, ok, bad };
}
function pickTeamNamesFiles() {
  document.getElementById("teamNamesFilesInput").click();
}
async function onTeamNamesFilesPicked(e) {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  const { added, ok, bad } = await importNamesFromFiles(files);
  const s = (n) => (n === 1 ? "" : "s");
  appAlert(
    "Added " + added + " new name" + s(added) + " from " + ok + " file" + s(ok) + "." +
      (bad ? " " + bad + " file" + s(bad) + " skipped (not a valid save)." : ""),
  );
}
// ---- Team names .txt export / import (Saved team names dialog) ----
// Export: the current game's team names not already saved are added to the saved list first, then
// the whole saved list (newest first) downloads as one name per line.
function exportTeamNames() {
  const have = new Set(loadTeamNameHistory().map((e) => e.n.toLowerCase()));
  const now = Date.now();
  const fresh = [];
  for (const t of gameState.teams) {
    const n = String((t && t.name) || "").trim().slice(0, FIELD_MAX.teamName);
    if (isPlaceholderTeamName(n) || have.has(n.toLowerCase())) continue;
    have.add(n.toLowerCase());
    fresh.push({ n, t: now - fresh.length });
  }
  if (fresh.length) {
    importTeamEntries(fresh);
    renderTeamNamesDialog();
  }
  const list = loadTeamNameHistory();
  if (!list.length) {
    appAlert("No team names to export yet.");
    return;
  }
  dl(new Blob([list.map((e) => e.n).join("\n") + "\n"], { type: "text/plain" }), "Scorekeeper Team Names.txt");
}
function pickTeamNamesTxt() {
  document.getElementById("teamNamesTxtInput").click();
}
// Import: one name per line, added to the saved list (a name already there keeps its spelling).
// File order is kept: the first line ranks newest.
async function onTeamNamesTxtPicked(e) {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  const now = Date.now();
  const entries = [];
  let bad = 0;
  for (const f of files) {
    try {
      (await readFileText(f)).replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line) => {
        const n = line.trim().slice(0, FIELD_MAX.teamName);
        if (!isPlaceholderTeamName(n)) entries.push({ n, t: now - entries.length });
      });
    } catch (err) {
      bad++;
    }
  }
  const added = importTeamEntries(entries);
  renderTeamNamesDialog();
  appAlert(
    "Added " + added + " new name" + (added === 1 ? "" : "s") + " to the saved list." +
      (bad ? " " + bad + " file" + (bad === 1 ? "" : "s") + " could not be read." : ""),
  );
}
function openTeamNamesDialog() {
  renderTeamNamesDialog();
  document.getElementById("teamNamesOverlay").classList.add("show");
}
function closeTeamNamesDialog() {
  document.getElementById("teamNamesOverlay").classList.remove("show");
}
// A-Z or newest first (the saved order), for Settings > Saved Team Names.
let teamNamesAlpha = false;
function toggleTeamNamesSort() {
  teamNamesAlpha = !teamNamesAlpha;
  renderTeamNamesDialog();
}
function renderTeamNamesDialog() {
  const list = loadTeamNameHistory();
  if (teamNamesAlpha) list.sort((a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: "base", numeric: true }));
  const sortBtn = document.getElementById("teamNamesSortBtn");
  if (sortBtn) {
    sortBtn.setAttribute("aria-pressed", String(teamNamesAlpha));
    sortBtn.classList.toggle("active", teamNamesAlpha);
  }
  const box = document.getElementById("teamNamesList");
  box.replaceChildren(
    ...list.map((e) => {
      const row = document.createElement("div");
      row.className = "tn-row";
      const span = document.createElement("span");
      span.className = "tn-name";
      span.textContent = e.n;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "settings-btn";
      b.textContent = "Delete";
      b.setAttribute("aria-label", "Delete " + e.n);
      b.onclick = () => deleteSavedTeamName(e.n);
      row.append(span, b);
      return row;
    }),
  );
  document.getElementById("teamNamesEmpty").hidden = list.length > 0;
  /** @type {HTMLButtonElement} */ (document.getElementById("teamNamesClearBtn")).disabled = !list.length;
}
function deleteSavedTeamName(n) {
  const list = loadTeamNameHistory().filter((e) => e.n !== n);
  saveTeamNames(list);
  renderTeamNamesDialog();
}
async function clearSavedTeamNames() {
  if (!(await appConfirm("Forget every saved team name?", { okLabel: "Forget all" }))) return;
  TRStore.removeItem(TEAM_NAMES_KEY);
  refreshTeamNameList();
  renderTeamNamesDialog();
}
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") closeTeamNamesDialog();
});
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", refreshTeamNameList);
else refreshTeamNameList();

function saveToFile() {
  rememberTeamNames();
  const json = JSON.stringify({ ...gameState, teamNameHistory: loadTeamNameHistory() }, null, 2);
  dl(new Blob([json], { type: "application/json" }), exportFn("json").replace(".json", "-save.json"));
  markFinish("backup");
}
async function triggerLoadFile() {
  const msg = gameState.teams.length
    ? "Replace current session? This wipes every team, score, and Event Details field currently entered — it can’t be undone."
    : "Replace current session?";
  // The file input's own .click() below needs to run off a real user gesture or the browser
  // silently refuses to open the picker — the OK button's own click, which is what resolves
  // this await, still counts (a browser's "transient activation" survives a promise resolving
  // synchronously off a real click, same as it would survive any other microtask hop), so this
  // works the same as it did calling window.confirm() synchronously.
  if (await appConfirm(msg, { okLabel: "Replace" }))
    document.getElementById("fileLoadInput").click();
}
function loadFromFile(e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  readJsonFile(f, "save", (data) => {
    // Valid JSON that isn't a game object (null, a number, a list) must not become the game:
    // a list would be saved as "[]" over the real saved copy.
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      appAlert("This file isn\u2019t a valid save.");
      return;
    }
    try {
      gameState = migrateState(data);
      mergeSavedHistory(data);
      autosave();
      renderAll();
      document.getElementById("resumeBanner")?.classList.remove("show");
      closeSettingsPanel();
    } catch (err) {
      appAlert("Couldn\u2019t load this save: " + err.message);
      console.error("loadFromFile render error:", err);
    }
  });
}
// Settings > Import: pick a saved game (.json from Save), then an overlay lists what can come
// across - brewery location, host name, restaurant staff, team names - as a checklist. Scores,
// wagers and guesses are never imported. Fields the file doesn't have are shown but disabled.
// Only team names touch the board: they replace the roster, which erases any scores entered.
const IMPORT_FIELDS = [
  { key: "location", label: "Brewery location", get: (d) => d.meta && d.meta.location },
  { key: "hostName", label: "Host name", get: (d) => d.meta && d.meta.hostName },
  { key: "staffNames", label: "Restaurant staff", get: (d) => d.meta && d.meta.staffNames },
  { key: "prizes", label: "Prizes", get: (d) => importPrizes(d).filter(Boolean).join(", ") },
  { key: "teams", label: "Team names", get: (d) => importTeamNames(d).join(", ") },
];
let importData = null;
function importPrizes(d) {
  const p = d && d.meta && Array.isArray(d.meta.prizes) ? d.meta.prizes : [];
  return p.slice(0, MAX_PRIZES).map((x) => String(typeof x === "string" ? x : "").trim().slice(0, FIELD_MAX.prize));
}
function importTeamNames(d) {
  const seen = new Set();
  return (Array.isArray(d && d.teams) ? d.teams : [])
    .map((t) => String((t && t.name) || "").trim().slice(0, FIELD_MAX.teamName))
    .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
    .slice(0, MAX_TEAMS);
}
// A save file carries the names remembered on the device that wrote it; fold them into this one.
function mergeSavedHistory(d) {
  const h = Array.isArray(d && d.teamNameHistory) ? d.teamNameHistory : [];
  const names = h.filter((e) => e && typeof e.n === "string").sort((a, b) => (a.t || 0) - (b.t || 0));
  const list = loadTeamNameHistory();
  // a name already on this device keeps its own spelling and date
  const have = new Set(list.map((e) => e.n.toLowerCase()));
  const fresh = new Map();
  const now = Date.now();
  for (const e of names) {
    const n = e.n.trim().slice(0, FIELD_MAX.teamName);
    if (isPlaceholderTeamName(n) || have.has(n.toLowerCase())) continue;
    fresh.set(n.toLowerCase(), { n, t: Number(e.t) || now });
  }
  if (fresh.size) saveTeamNames([...list, ...fresh.values()]);
}
// Settings > Import info from prev. games > "What can I bring in?": a plain-words popover saying which
// file to pick and which pieces can come over, shown before the file picker so the choice isn't blind.
function openImportHelp() {
  document.getElementById("importHelpOverlay").classList.add("show");
  const b = /** @type {HTMLElement | null} */ (document.querySelector("#importHelpOverlay .btn-accent"));
  if (b) b.focus();
}
function closeImportHelp() {
  document.getElementById("importHelpOverlay").classList.remove("show");
  const b = document.getElementById("importHelpBtn");
  if (b) b.focus();
}
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && document.getElementById("importHelpOverlay")?.classList.contains("show")) closeImportHelp();
});
function pickImportFile() {
  document.getElementById("importLoadInput").click();
}
function openImportDialog(e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  readJsonFile(f, "save", (data) => {
    if (!data || typeof data !== "object") {
      appAlert("This file isn\u2019t a valid save.");
      return;
    }
    importData = data;
    const list = document.getElementById("importList");
    list.innerHTML = IMPORT_FIELDS.map((fd) => {
      const v = String(fd.get(data) || "").trim();
      return `<label class="check-label import-row"><input type="checkbox" data-key="${fd.key}" ${v ? "checked" : "disabled"} onchange="updateImportDialog()"><span class="import-text"><span class="import-name">${fd.label}</span><span class="import-val">${v ? esc(v) : "Not in this file"}</span></span></label>`;
    }).join("");
    document.getElementById("importOverlay").classList.add("show");
    updateImportDialog();
    /** @type {HTMLInputElement | null} */ (document.querySelector("#importList input:not(:disabled)"))?.focus();
  });
}
function importChecked() {
  return /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll("#importList input:checked")]).map((c) => c.dataset.key);
}
function setImportChecks(on) {
  /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("#importList input:not(:disabled)")).forEach((c) => (c.checked = on));
  updateImportDialog();
}
function updateImportDialog() {
  const keys = importChecked();
  /** @type {HTMLButtonElement} */ (document.getElementById("importOkBtn")).disabled = !keys.length;
  document.getElementById("importWarn").hidden = !(keys.includes("teams") && hasBoardData());
}
function closeImportDialog() {
  document.getElementById("importOverlay").classList.remove("show");
  importData = null;
}
function applyImport() {
  const keys = importChecked();
  if (!importData || !keys.length) return;
  const d = importData;
  const meta = { ...gameState.meta };
  ["location", "hostName", "staffNames"].forEach((k) => {
    if (keys.includes(k)) meta[k] = String(d.meta[k] || "").trim().slice(0, FIELD_MAX[k]);
  });
  if (keys.includes("prizes")) meta.prizes = importPrizes(d);
  if (keys.includes("teams")) {
    const next = freshState();
    next.teams = importTeamNames(d).map((n) => freshTeam(n));
    gameState = next;
    resetBoardUi();
  }
  gameState.meta = meta;
  mergeSavedHistory(d);
  closeImportDialog();
  autosave();
  renderAll();
  closeSettingsPanel();
  announce("Imported " + keys.length + " item" + (keys.length > 1 ? "s" : ""));
}
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && importData) closeImportDialog();
});
// App Preferences save/load — a separate file format from the Session Data save/load above:
// this one carries only the Settings-panel prefs blob (theme, size, timer duration, etc.), not
// team/score data, so a host can carry their preferred setup between events without dragging an
// old game's teams and scores along with it.
function savePrefsToFile() {
  // Prefs aren't tied to any one game (that's what saveToFile/exportFn's Location-based name is
  // for) — Host Name is the one Event Details field that identifies a PERSON rather than a game,
  // which is what makes it useful here: a host who saves their own preferences file once and
  // reuses it across events gets a filename naming them, not whatever game happened to be open
  // when they saved it. Falls back to the plain name whenever it's blank, same as exportFn falls
  // back to "Trivia" for an empty Location.
  const host = sanitizeFile(gameState.meta.hostName);
  const blob = new Blob([JSON.stringify(loadPrefs(), null, 2)], { type: "application/json" });
  dl(blob, (host ? host + " - " : "") + "Scorekeeper Preferences.json");
}
async function triggerLoadPrefsFile() {
  if (
    await appConfirm("Replace current app preferences?", {
      okLabel: "Replace",
    })
  )
    document.getElementById("prefsLoadInput").click();
}
function loadPrefsFromFile(e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  readJsonFile(f, "preferences file", (data) => {
    try {
      savePrefs(data);
      applyPrefs();
      setQtDurationSec(loadPrefs().qtDurationSec);
    } catch (err) {
      appAlert("Couldn\u2019t load these preferences: " + err.message);
      console.error("loadPrefsFromFile error:", err);
    }
  });
}
// The same finished game, as a Theme Night: identical teams, guesses and Q1-4 results for
// Rounds 1-3, Simpsons as the theme. Round 1's Q5 wager is derived from that round's bonus score
// (the sample has no Round 1 wager of its own); Round 2/3 reuse the halftime/final wagers, whose
// sizes already fit the 10 / 20 caps. Round 4 and the 4-part bonuses don't exist in this mode.
// Shrinks every sample guess proportionally so the highest equals `limit` (leaves them alone when
// they already fit), keeping each team's spread instead of piling several onto the cap.
function scaleSampleGuesses(s, limit) {
  const topGuess = Math.max(...s.teams.map((t) => +t.scoreGuess || 0), 0);
  if (topGuess <= limit) return;
  s.teams.forEach((t) => {
    if (t.scoreGuess !== "" && t.scoreGuess != null)
      t.scoreGuess = Math.max(1, Math.round((+t.scoreGuess * limit) / topGuess));
  });
}
function toThemeSample(s) {
  s.meta.mode = "theme";
  s.meta.themeName = "The Simpsons";
  s.meta.prizes = ["$30 gift card", "Trivia Rev swag bag"];
  s.wager1 = {};
  // The Regular example's guesses run higher than Theme Night's 95-point ceiling, so scale them
  // all down together (highest guess becomes 95) rather than piling several teams onto 95.
  scaleSampleGuesses(s, 95);
  s.teams.forEach((_, ti) => {
    const b = s.rounds[0].bonus[ti] || 0;
    s.wager1[ti] = { wager: Math.min(5, b + 1), correct: b >= 2 };
  });
  // The Regular example was played on Regular's point budgets; re-key each answer to the same
  // position in Theme Night's set (Round 2: 1-3-5-7 -> 2-4-6-8, Round 3: 2-4-6-8 -> 3-6-9-12) so
  // the sheet matches this mode's rules and every team keeps its right/wrong pattern.
  [1, 2].forEach((ri) =>
    s.rounds[ri].questions.forEach((q) =>
      Object.values(q).forEach((a) => {
        const i = ROUND_WAGERS[ri].indexOf(a.wager);
        if (i >= 0) a.wager = THEME_ROUND_WAGERS[ri][i];
      }),
    ),
  );
  s.rounds[0].bonus = {};
  s.rounds[2].bonus = {};
  s.rounds[3] = { questions: [{}, {}, {}, {}], bonus: {} };
  return s;
}
// The same finished game as a Name That Tune night: identical teams, guesses (scaled to 126) and
// Q1-4 results in all four rounds - Regular's point budgets are this mode's too. The halftime /
// final wagers already fit the Round 2 / Round 4 caps (10 / 20); Round 1's Q5 wager comes from
// that round's bonus score, and Round 3 (cap 15) gets a varied wager since the sample has none.
// The 4-part bonuses don't exist in this mode.
function toTuneSample(s) {
  s.meta.mode = "tune";
  s.meta.themeName = "";
  s.meta.prizes = ["$25 gift card", "Round of drinks", "$10 gift card"];
  scaleSampleGuesses(s, 126);
  s.wager1 = {};
  s.wager3 = {};
  s.teams.forEach((_, ti) => {
    const b = s.rounds[0].bonus[ti] || 0;
    s.wager1[ti] = { wager: Math.min(5, b + 1), correct: b >= 2 };
    s.wager3[ti] = { wager: 1 + ((ti * 7 + 4) % 15), correct: ti % 4 !== 1 };
  });
  s.rounds[0].bonus = {};
  s.rounds[2].bonus = {};
  return s;
}
// The same finished game as a Revolution Rivals night: the Name That Tune layout (Q5 wagers in all
// four rounds), with each Q1-4 result turned into a survey place - a correct answer lands #1, #2
// or #3 (varied), an incorrect one lands outside the top 3 - and guesses scaled to 210.
function toRivalsSample(s) {
  toTuneSample(s);
  s.meta.mode = "rivals";
  s.meta.prizes = ["$40 gift card", "$20 gift card"];
  scaleSampleGuesses(s, 210);
  s.rounds.forEach((r, ri) =>
    r.questions.forEach((q, qi) =>
      Object.keys(q).forEach((ti) => {
        const a = q[ti];
        q[ti] = { place: a && a.correct ? ((+ti + qi + ri) % 3) + 1 : 0 };
      }),
    ),
  );
  return s;
}
async function loadSampleGame() {
  const modeName = gameModeName();
  const msg = gameState.teams.length
    ? "Load the sample game for " + modeName + "? This wipes every team, score, and Event Details field currently entered \u2014 it can\u2019t be undone."
    : "Load the sample game for " + modeName + "? This replaces your current session.";
  if (!(await appConfirm(msg, { okLabel: "Load" }))) return;
  const mode = gameMode();
  gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
  if (mode === "theme") toThemeSample(gameState);
  else if (mode === "tune") toTuneSample(gameState);
  else if (mode === "rivals") toRivalsSample(gameState);
  autosave();
  renderAll();
  document.getElementById("resumeBanner")?.classList.remove("show");
  closeSettingsPanel();
}