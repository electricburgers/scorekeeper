// @ts-check
/* ==========================================================================
   js/scoring.js — THE RULES: point values, game modes, and every score calculation  (READ ME FIRST)

   Mostly 'pure' functions: give them gameState, get numbers back. They do not touch the page.

     - ROUND_WAGERS etc.: the point values a team may wager on each question (e.g. round 1 uses 1,2,3,4).
     - gameMode()/isTheme()/isTune(): Regular Trivia vs Theme Night vs Name That Tune change the
       number of rounds and which special wagers exist.
     - freshState()/freshTeam(): the SHAPE of a new game. Read freshState() to learn what
       gameState contains: meta (date, location...), teams[], rounds[], wagers, etc.
     - migrateState(): upgrades/cleans a saved game from an older version so old files still load.
     - roundSub(ti, ri), htPts, fwPts, grandTotal(ti): points for one team in one round / overall.
       'ti' = team index, 'ri' = round index, 'qi' = question index (used everywhere in the app).
     - ranked()/rankMap(): sort teams into places (1st, 2nd...), handling ties.
     - withScoreMemo(): caches totals during ONE render so they aren't recomputed per team per pane.
     - roundProgress/qScored: how much of a round has been scored (drives the 'N left' badges).
   ========================================================================== */
"use strict";

const ROUND_WAGERS = [
  [1, 2, 3, 4],
  [1, 3, 5, 7],
  [2, 4, 6, 8],
  [3, 6, 9, 12],
];
// Theme Night's point budgets (perfect night = 95 without CB/Bonus extras: 10+20+30 budgets +
// 5+10+20 Q5 wagers). Round 1 matches Regular; Rounds 2 and 3 use Regular's Round 3 and 4 sets.
const THEME_ROUND_WAGERS = [
  [1, 2, 3, 4],
  [2, 4, 6, 8],
  [3, 6, 9, 12],
];
const ROUND_COLORS = ["rl-1", "rl-2", "rl-3", "rl-4"];
const BONUS_ROUNDS = new Set([0, 2]);

// Theme Night: 3 rounds, each Q1-4 (same point budgets as Regular rounds 1-3) closed by a single
// Q5 bonus WAGER instead of Regular's 4-part bonus / halftime / final. Same game-state shape
// either way (4 round slots, Round 4 simply unused), so a saved game is never lost by flipping
// the mode and every scoring loop below stays correct without knowing about the mode.
// The three Q5 wagers reuse the two existing wager stores (halftime = Round 2, finalWager =
// Round 3 in Theme Night, caps 10 and 20 already match) plus a new wager1 store for Round 1 (cap 5).
const THEME_WAGER_MAX = { wager1: 5, halftime: 10, final: 20 };
// Name That Tune: 4 rounds on Regular's point budgets (ROUND_WAGERS), every round closed by a Q5
// wager capped 5 / 10 / 15 / 20 (no 4-part bonus). Perfect night = 10+16+20+30 budgets + 50 of
// wagers = 126. Round 1 and 2 and 4 reuse the wager1 / halftime / finalWager stores (caps 5, 10 and
// 20 line up with their Regular / Theme Night caps); Round 3 gets its own wager3 store.
const TUNE_WAGER_MAX = { wager1: 5, halftime: 10, wager3: 15, final: 20 };
// What a team has to name in each Name That Tune round (shown next to "Round N").
const TUNE_ROUND_TITLES = ["Song Title", "Artist", "Song Title", "Song Title & Artist"];
// Revolution Rivals: 4 rounds like Name That Tune, same Q5 wager caps (5 / 10 / 15 / 20), but Q1-4 are
// scored by survey PLACE instead of a picked wager: the team's answer lands #1 / #2 / #3 / elsewhere
// for 10 / 7 / 4 / 0. Q5 is a wager on the #1 answer only. Perfect night = 16 x 10 + 50 = 210.
// A Q1-4 answer is stored as { place } (1, 2, 3 or 0 for "other"); see isAnswered().
const RIVALS_WAGER_MAX = TUNE_WAGER_MAX;
const RIVALS_PLACE_POINTS = { 1: 10, 2: 7, 3: 4, 0: 0 };
const GAME_MODES = ["regular", "theme", "tune", "rivals"];
const MODE_NAMES = {
  regular: "Regular Trivia",
  theme: "Theme Night",
  tune: "Name That Tune",
  rivals: "Revolution Rivals",
};
// Highest score guess a team may enter: a perfect night in that mode (Regular's 146 also covers
// its 4-part bonuses).
const GUESS_LIMITS = { regular: 146, theme: 95, tune: 126, rivals: 210 };
function gameMode() {
  const m = gameState.meta.mode;
  return GAME_MODES.includes(m) ? m : "regular";
}
function gameModeName(mode) {
  return MODE_NAMES[mode || gameMode()];
}
function guessLimit() {
  return GUESS_LIMITS[gameMode()];
}
function isTheme() {
  return gameState.meta.mode === "theme";
}
function isTune() {
  return gameState.meta.mode === "tune";
}
function isRivals() {
  return gameState.meta.mode === "rivals";
}
// Theme Night, Name That Tune and Revolution Rivals all close every round with a Q5 wager (no
// 4-part bonus).
function hasQ5Wagers() {
  return isTheme() || isTune() || isRivals();
}
// A Q1-4 answer is "scored" once it carries a Rivals place, or a Regular-style wager AND a verdict.
// A team marked No Answer ({ noAnswer: true }) counts as answered too: it sat the question out.
function isAnswered(a) {
  return !!a && (a.noAnswer === true || a.place !== undefined || (a.wager !== undefined && a.correct !== undefined));
}
// The same for a wager-store entry (halftime, final, Q5 wagers): a wager AND a verdict, or No Answer.
function wagerDone(d) {
  return !!d && (d.noAnswer === true || (d.wager != null && d.wager !== "" && d.correct != null));
}
// A Bonus is a plain 0-4 number, so No Answer is stored as 0 plus rounds[ri].bonusNone[ti] = true.
function bonusNoAnswer(ri, ti) {
  const r = gameState.rounds[ri];
  return !!r && r.bonus[ti] === 0 && !!r.bonusNone && r.bonusNone[ti] === true;
}
// Points one Q1-4 answer is worth (0 for an unanswered one).
function answerPoints(a) {
  if (!a) return 0;
  if (a.place !== undefined) return RIVALS_PLACE_POINTS[a.place] || 0;
  return a.wager !== undefined && a.correct ? a.wager : 0;
}
function roundWagers(ri) {
  return isTheme() ? THEME_ROUND_WAGERS[ri] || [] : ROUND_WAGERS[ri];
}
function roundCount() {
  return isTheme() ? 3 : 4;
}
function hasBonusQ(ri) {
  return !hasQ5Wagers() && BONUS_ROUNDS.has(ri);
}
// "Round 1", or in Name That Tune "Round 1 - Song Title".
function roundTitle(ri) {
  return "Round " + (ri + 1) + (isTune() ? " - " + TUNE_ROUND_TITLES[ri] : "");
}
// Which special-wager block (if any) closes round ri in the current mode.
function roundWagerType(ri) {
  if (isTheme()) return ["wager1", "halftime", "final"][ri] || null;
  if (isTune() || isRivals())
    return ["wager1", "halftime", "wager3", "final"][ri] || null;
  return ri === 1 ? "halftime" : ri === 3 ? "final" : null;
}
function wagerStore(type) {
  return type === "wager1"
    ? gameState.wager1
    : type === "wager3"
      ? gameState.wager3
      : type === "final"
        ? gameState.finalWager
        : gameState.halftime;
}
function wagerMax(type) {
  if (isTune() || isRivals()) return TUNE_WAGER_MAX[type];
  return isTheme() ? THEME_WAGER_MAX[type] : type === "final" ? 20 : 10;
}

// Save-file schema number. Bump ONLY when an older reader would misread a file (a renamed or
// repurposed key) — never for a new optional field. migrateState() leaves a higher number alone, so
// a file written by a newer app stays marked as newer.
const SCHEMA_VERSION = 1;
// A random UUID for game and team ids. crypto.randomUUID needs a secure context, so plain-http
// localhost or an old WebView falls back to a Math.random v4 UUID — ids only have to be unique
// within one person's files, not unguessable.
function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

// Today's date as YYYY-MM-DD in the host's own timezone. toISOString() is UTC, which gave an
// evening game in the Americas tomorrow's date.
function localISODate(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function freshState() {
  const now = new Date().toISOString();
  return {
    // Forward-compat fields (v22.45). Every one is optional for readers: older builds just carry
    // them along, newer ones can rely on them.
    schemaVersion: SCHEMA_VERSION,
    savedBy: "", // "web v22.45" — stamped on every real save
    gameId: newId(), // one game night; survives mode switches, new for a fresh board
    createdAt: now,
    updatedAt: now,
    ext: {}, // reserved for extras; round-tripped untouched
    meta: {
      date: localISODate(),
      location: "",
      quizId: "",
      hostName: "",
      craftPartner: "",
      craftPartnerTown: "",
      bonusItem: "",
      staffNames: "",
      prizes: [], // prize text by place: [0] = 1st place; shown under the team in Final Results
      excludeTopN: 2,
      mode: "regular",
      themeName: "",
      startedAt: "", // ISO time of the first score entered (stamped by persistGameStateNow)
      endedAt: "", // reserved: nothing sets it yet
      timezone: "", // IANA zone of the device when the game started, e.g. "America/New_York"
      locale: "", // navigator.language when the game started
    },
    teams: [],
    rounds: [0, 1, 2, 3].map(() => ({
      questions: [{}, {}, {}, {}],
      bonus: {},
    })),
    halftime: {},
    finalWager: {},
    wager1: {},
    wager3: {},
    gameStarted: false,
    craftPrizeWinner: null,
  };
}
function freshTeam(n) {
  return {
    id: newId(), // stable identity: the index keys everywhere else shift when a team is removed
    name: n || "",
    notes: "", // host's private note about the team (no UI yet)
    scoreGuess: "",
    bonusItem: false,
    njcb: false,
    paused: false,
    adjustment: 0,
    craftPrize: false,
  };
}
// A paused team stays on the roster (and in the report) but sits out scoring: no entry rows,
// and it never holds up a Beer Round or a "left" count for a question it can't answer.
function isPaused(ti) {
  return !!gameState.teams[ti]?.paused;
}
function activeTeamCount() {
  return gameState.teams.filter((t) => !t.paused).length;
}
// Name sort for a question card's team list. dir is "az" / "za" / falsy (off). pending, when the
// "unanswered first" sort is also on, is the set of teams that were unanswered when it was taken:
// they stay grouped above the answered ones and the name sort orders within each group.
const ALPHA_COLLATOR = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});
// A-Z key for a team name: a leading "The" / "An" / "A" is ignored ("The Quizzards" files under Q).
// A name that is only an article keeps it, so it never becomes an empty key.
function alphaSortKey(name) {
  const s = String(name || "").trim();
  const stripped = s.replace(/^(?:the|an|a)\s+/i, "");
  return stripped || s;
}
function applyAlphaSort(order, pending) {
  // Labels built once per sort (O(n)) instead of re-derived inside every comparison
  // (O(n log n) lookups), and one shared Collator instead of a fresh locale resolution per
  // localeCompare call — same ordering as localeCompare(…, {sensitivity:"base", numeric:true}).
  const labels = new Map(order.map((ti) => [ti, alphaSortKey(teamLabel(ti))]));
  return order.slice().sort((a, b) => {
    const g = pending ? (pending.has(a) ? 0 : 1) - (pending.has(b) ? 0 : 1) : 0;
    if (g) return g;
    const c = ALPHA_COLLATOR.compare(labels.get(a), labels.get(b));
    return c || a - b;
  });
}
function teamLabel(ti) {
  return (gameState.teams[ti] && gameState.teams[ti].name) || "Team " + (ti + 1);
}

// Brings a game from any older save (or a hand-edited file) up to the current shape, in place,
// and returns it. Each step fills in or clamps one area and never touches another, so a bad field
// shows up in the one function that owns it. Order matters: teams must exist before the steps
// that stamp ids onto them.
function migrateState(s) {
  migrateMeta(s);
  migrateTeams(s);
  migrateRounds(s);
  migrateStores(s);
  migrateNumbers(s);
  migrateIds(s);
  return s;
}
// Event Details: every field present, the right type, and no longer than its input's maxlength.
function migrateMeta(s) {
  // A missing or non-object meta (null, a string, an array) is replaced; the string loop below
  // then fills every field.
  if (!s.meta || typeof s.meta !== "object" || Array.isArray(s.meta)) s.meta = {};
  [
    "date",
    "location",
    "quizId",
    "hostName",
    "craftPartner",
    "craftPartnerTown",
    "bonusItem",
    "staffNames",
    "themeName",
    "startedAt",
    "endedAt",
    "timezone",
    "locale",
  ].forEach((k) => {
    s.meta[k] = typeof s.meta[k] === "string" ? s.meta[k] : "";
  });
  if (!GAME_MODES.includes(s.meta.mode)) s.meta.mode = "regular";
  s.meta.prizes = (Array.isArray(s.meta.prizes) ? s.meta.prizes : [])
    .slice(0, MAX_PRIZES)
    .map((p) => String(typeof p === "string" ? p : "").slice(0, FIELD_MAX.prize));
  // The same limits the inputs carry as maxlength, applied again to whatever comes IN. maxlength
  // only stops a person typing past it — it does nothing for a value arriving from a loaded .json
  // file, an older session saved before these limits existed, or a paste handled by script. The
  // PDF header and the scoresheet's team column size their text to fit a fixed box, so a runaway
  // value doesn't overflow, it shrinks until it can't be read; clamping on the way in is what
  // keeps that from being reachable at all.
  Object.entries(FIELD_MAX).forEach(([k, max]) => {
    if (typeof s.meta[k] === "string" && s.meta[k].length > max)
      s.meta[k] = s.meta[k].slice(0, max);
  });
  // A whole number of places, never text: the Craft Prize block writes it into the page.
  s.meta.excludeTopN = Math.max(1, Math.floor(Number(s.meta.excludeTopN || s.meta.giftCardCount)) || 2);
}
// Teams: names clamped, flags and adjustment defaulted.
function migrateTeams(s) {
  // Anything that isn't a list of team objects is dropped, so later steps can trust every entry.
  s.teams = (Array.isArray(s.teams) ? s.teams : []).filter((t) => t && typeof t === "object");
  s.teams.forEach((t) => {
    if (typeof t.name === "string" && t.name.length > FIELD_MAX.teamName)
      t.name = t.name.slice(0, FIELD_MAX.teamName);
  });
  s.teams.forEach((t) => {
    if (t.adjustment === undefined) t.adjustment = 0;
    if (t.njcb === undefined) t.njcb = false;
    if (t.paused === undefined) t.paused = false;
    if (t.craftPrize === undefined) t.craftPrize = false;
  });
}
// Rounds: four of them, each with four question slots and a bonus object.
function migrateRounds(s) {
  if (!Array.isArray(s.rounds) || s.rounds.length < 4)
    s.rounds = [0, 1, 2, 3].map(
      (i) => (Array.isArray(s.rounds) && s.rounds[i]) || { questions: [{}, {}, {}, {}], bonus: {} },
    );
  s.rounds = s.rounds.map((r) => (r && typeof r === "object" ? r : {}));
  s.rounds.forEach((r) => {
    if (!r.questions || r.questions.length < 4) r.questions = [{}, {}, {}, {}];
    if (!r.bonus) r.bonus = {};
  });
}
// The wager stores, the started flag and the craft prize winner.
function migrateStores(s) {
  if (!s.halftime) s.halftime = {};
  if (!s.finalWager) s.finalWager = {};
  if (!s.wager1) s.wager1 = {};
  if (!s.wager3) s.wager3 = {};
  if (s.gameStarted === undefined) s.gameStarted = false;
  if (s.craftPrizeWinner === undefined)
    s.craftPrizeWinner =
      s.craftPrizeDraws && s.craftPrizeDraws.length
        ? s.craftPrizeDraws[s.craftPrizeDraws.length - 1]
        : null;
}
// Every score field is a number (or blank) once loaded. Some are written into the page as they are,
// so text from an edited or hostile file must never survive here.
function migrateNumbers(s) {
  const num = (v) => (v !== "" && v !== null && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const fix = (o, k) => {
    if (!o || o[k] === undefined) return;
    const n = num(o[k]);
    if (n === undefined) delete o[k];
    else o[k] = n;
  };
  s.teams.forEach((t) => {
    t.scoreGuess = num(t.scoreGuess) ?? "";
    t.adjustment = num(t.adjustment) ?? 0;
  });
  const entries = (store) => Object.values(store && typeof store === "object" ? store : {});
  s.rounds.forEach((r) => {
    r.questions.forEach((q) =>
      entries(q).forEach((a) => {
        fix(a, "wager");
        fix(a, "place");
      }),
    );
    Object.keys(r.bonus).forEach((k) => fix(r.bonus, k));
  });
  [s.halftime, s.finalWager, s.wager1, s.wager3].forEach((store) => entries(store).forEach((a) => fix(a, "wager")));
}
// Forward-compat fields and the per-team ids everything else points at.
function migrateIds(s) {
  // ---- forward-compat fields (v22.45) — every one optional in a file, defaulted here ----
  if (!Number.isInteger(s.schemaVersion) || s.schemaVersion < 1) s.schemaVersion = SCHEMA_VERSION;
  if (typeof s.savedBy !== "string") s.savedBy = "";
  if (typeof s.gameId !== "string" || !s.gameId) s.gameId = newId();
  // A file from before these fields has no real creation time; "first opened by a build that
  // tracks it" is the honest value, and it is only ever filled in once.
  const nowIso = new Date().toISOString();
  if (typeof s.createdAt !== "string" || !s.createdAt) s.createdAt = nowIso;
  if (typeof s.updatedAt !== "string" || !s.updatedAt) s.updatedAt = s.createdAt;
  if (!s.ext || typeof s.ext !== "object" || Array.isArray(s.ext)) s.ext = {};
  const seenIds = new Set();
  s.teams.forEach((t) => {
    if (typeof t.id !== "string" || !t.id || seenIds.has(t.id)) t.id = newId();
    seenIds.add(t.id);
    if (typeof t.notes !== "string") t.notes = "";
    if (t.notes.length > FIELD_MAX.teamNotes) t.notes = t.notes.slice(0, FIELD_MAX.teamNotes);
  });
  // teamId rides next to every stored team INDEX (ti) in the craft prize records, so a removed or
  // re-sorted roster can't leave them pointing at the wrong team. craftPrizeDraws is a legacy list
  // (nothing writes it any more) but old files still carry it.
  const stampTeamId = (rec) => {
    if (rec && typeof rec === "object" && typeof rec.teamId !== "string" && s.teams[rec.ti])
      rec.teamId = s.teams[rec.ti].id;
  };
  stampTeamId(s.craftPrizeWinner);
  if (Array.isArray(s.craftPrizeDraws)) s.craftPrizeDraws.forEach(stampTeamId);
}
function checkGameStarted() {
  // Once the flag is set the scan below can only ever return true (it falls through to this same
  // flag when it finds nothing), so skip the O(16n) walk over every answer on every render.
  if (gameState.gameStarted) return true;
  for (let ri = 0; ri < 4; ri++) {
    for (let qi = 0; qi < 4; qi++) {
      const q = gameState.rounds[ri].questions[qi];
      for (const k in q) {
        if (
          q[k] &&
          (q[k].wager !== undefined || q[k].correct !== undefined || q[k].place !== undefined)
        ) {
          gameState.gameStarted = true;
          return true;
        }
      }
    }
    if (hasBonusQ(ri)) {
      const b = gameState.rounds[ri].bonus;
      for (const k in b) {
        if (b[k] != null) {
          gameState.gameStarted = true;
          return true;
        }
      }
    }
  }
  for (const store of [gameState.wager1, gameState.halftime, gameState.wager3, gameState.finalWager]) {
    for (const k in store) {
      if (store[k]?.wager) {
        gameState.gameStarted = true;
        return true;
      }
    }
  }
  return gameState.gameStarted;
}

// SCORING ORDER GUARD (v22.48): a host once scored a question ahead of where the game really was
// and lost their place. Q1-4 must be scored in order: a question is locked until the question
// right before it (Q4 of the previous round, for Q1) has at least one response. A question that
// already has a response is never locked, so existing scores stay editable.
function questionHasResponse(ri, qi) {
  return questionResponseCount(ri, qi) > 0;
}
// Teams scored on a question. The next question / bonus stays locked until one team is scored,
// or two, or all active teams but one or three (but 3 is the default), per Settings > Advanced > Scoring > Unlock
// Next Question (capped at the active team count, floor 1). With one active team (or none) the lock is off.
function questionResponseCount(ri, qi) {
  const q = gameState.rounds[ri] && gameState.rounds[ri].questions[qi];
  if (!q) return 0;
  let n = 0;
  for (const k in q) if (q[k]) n++;
  return n;
}
// Unlock Next Question has four modes: "one" team, "two" teams, "most" (every active team but
// one) or "most3" (every active team but three, the default since v23.42: a few teams that left
// or never answer don't hold the game up). A saved pre-v23.36 lockTwoTeams:true keeps meaning two.
function lockMode() {
  const p = loadPrefs();
  return p.lockMode || (p.lockTwoTeams ? "two" : "most3");
}
function lockTeamsNeeded() {
  const active = activeTeamCount();
  if (active <= 1) return 0; // a lone team has nothing to wait for: the lock is off
  const mode = lockMode();
  const want = mode === "one" ? 1 : mode === "two" ? 2 : mode === "most" ? active - 1 : active - 3;
  return Math.max(1, Math.min(want, active));
}
function previousQuestion(ri, qi) {
  if (qi > 0) return { ri, qi: qi - 1 };
  if (ri > 0) return { ri: ri - 1, qi: 3 };
  return null;
}
// Round 1+ Q1 waits on the previous round's Bonus (the Q5 Bonus Question, or the Q5 wager in the
// rounds that have one instead), not its Q4. Returns the teams scored there, or null when that
// round has no Q5 at all (then Q4 is the gate, as before).
function prevRoundBonusCount(ri) {
  const pr = ri - 1;
  const type = roundWagerType(pr);
  let store = null;
  if (hasBonusQ(pr)) store = gameState.rounds[pr] && gameState.rounds[pr].bonus;
  else if (type) store = wagerStore(type);
  if (!store) return null;
  let n = 0;
  for (const k in store) {
    const v = store[k];
    if (v && typeof v === "object" ? wagerDone(v) : v != null) n++;
  }
  return n;
}
function questionLocked(ri, qi) {
  if (qi === 0 && ri > 0) {
    const n = prevRoundBonusCount(ri);
    if (n != null) return n < lockTeamsNeeded() && !questionHasResponse(ri, qi);
  }
  const prev = previousQuestion(ri, qi);
  return !!prev && questionResponseCount(prev.ri, prev.qi) < lockTeamsNeeded() && !questionHasResponse(ri, qi);
}
// Short badge text for a locked question: "Score Q3 first", or "SCORE R1 BONUS FIRST" on a Q1.
function questionLockedBadge(ri, qi) {
  if (qi === 0 && ri > 0 && prevRoundBonusCount(ri) != null) return "SCORE R" + ri + " BONUS FIRST";
  const prev = previousQuestion(ri, qi);
  return "Score Q" + (prev.qi + 1) + " first";
}
// The round's Q5 Bonus Question follows the same rule: locked until that round's Q4 has a response (two teams if the Unlock setting asks for it)
// (and, like the questions, never locked once it already holds a score).
// Rounds 2 and 4 (and Theme/Tune/Rivals wager rounds) have a wager Q5 instead (`type`), held in wagerStore().
function bonusLocked(ri, type) {
  if (questionResponseCount(ri, 3) >= lockTeamsNeeded()) return false;
  const b = type ? wagerStore(type) : gameState.rounds[ri] && gameState.rounds[ri].bonus;
  return !(b && Object.keys(b).length);
}
// Locked-tap toast text. With more than one team needed it says how many MORE teams to score and how
// far along the count is ("needs 2 more teams scored (3 of 5 done)"), plus a pause hint: a team that
// left or never answers can be paused and stops counting. With one team needed it stays "no responses yet".
const LOCK_PAUSE_HINT = " Did a team leave? Pause them and they stop counting.";
function lockProgressMessage(name, have, after) {
  const need = lockTeamsNeeded();
  if (need <= 1) return name + " has no responses yet. Score it first " + after + ".";
  const more = Math.max(1, need - have);
  return name + " needs " + more + " more team" + (more > 1 ? "s" : "") + " scored (" + have + " of " + need + " done) " + after + "." + LOCK_PAUSE_HINT;
}
function bonusLockedMessage(ri) {
  return lockProgressMessage("R" + (ri + 1) + "-Q4", questionResponseCount(ri, 3), "before the Bonus Question");
}
function questionLockedMessage(ri, qi) {
  const prev = previousQuestion(ri, qi);
  if (!prev) return "";
  const after = "before this question unlocks";
  if (qi === 0 && ri > 0 && prevRoundBonusCount(ri) != null) return lockProgressMessage("R" + ri + " Bonus", prevRoundBonusCount(ri), after);
  return lockProgressMessage("R" + (prev.ri + 1) + "-Q" + (prev.qi + 1), questionResponseCount(prev.ri, prev.qi), after);
}

// BEER ROUND: question is a beer round if every team has been marked AND all are correct
function isBeerRound(ri, qi) {
  const n = gameState.teams.length;
  if (activeTeamCount() === 0) return false;
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti)) continue;
    const a = gameState.rounds[ri].questions[qi][ti];
    if (!a || a.wager === undefined || a.correct !== true) return false;
  }
  return true;
}
// (isBeerRound is false in Rivals: place answers carry no wager, so the test above never passes.)

function checkBeerRound(ri, qi) {
  const key = ri + "-" + qi;
  if (isBeerRound(ri, qi)) beerRoundToasted.add(key);
}

// Per-render-pass memo for the totals every render asks for again and again. One renderAll used
// to recompute each team's grandTotal ~3x (sidebar ranking, Final Results, standings blocks) and
// each roundSub ~2x more through preWagerTotal and the sidebar tooltip; with the memo each
// (team, round) is summed once per pass. It exists ONLY while a render is running (see
// withScoreMemo) — nothing mutates scores mid-render, and any read outside a render (setters,
// exports, the tour's tie-break demo) always recomputes from live state, so it can never go stale.
let scoreMemo = null;
function withScoreMemo(fn) {
  if (scoreMemo) return fn();
  scoreMemo = { rs: new Map(), gt: new Map(), rk: null, rows: null };
  try {
    return fn();
  } finally {
    scoreMemo = null;
  }
}
function roundSub(ti, ri) {
  if (!scoreMemo) return roundSubRaw(ti, ri);
  const key = ti * 4 + ri;
  let v = scoreMemo.rs.get(key);
  if (v === undefined) {
    v = roundSubRaw(ti, ri);
    scoreMemo.rs.set(key, v);
  }
  return v;
}
function roundSubRaw(ti, ri) {
  if (ri >= roundCount()) return 0; // Theme Night hides Round 4; its entries never count
  const rd = gameState.rounds[ri];
  let t = 0;
  for (let qi = 0; qi < 4; qi++) {
    const a = rd.questions[qi][ti];
    t += answerPoints(a);
  }
  if (hasBonusQ(ri)) {
    const bc = rd.bonus[ti];
    if (bc != null) t += bc * 5;
  }
  return t;
}
// Net points of one wager record ({wager, correct}): +wager if right, -wager if wrong, 0 while the
// wager or its verdict is still blank. Every wager store shares this shape.
function wagerNet(w) {
  if (!w || w.wager == null || w.wager === "" || w.correct == null) return 0;
  return w.correct ? +w.wager : -w.wager;
}
function htPts(ti) {
  return wagerNet(gameState.halftime[ti]);
}
function fwPts(ti) {
  return wagerNet(gameState.finalWager[ti]);
}
function w1Pts(ti) {
  return hasQ5Wagers() ? wagerNet(gameState.wager1[ti]) : 0;
}
// Name That Tune's Round 3 wager (its own store; Theme Night / Regular never write it).
function w3Pts(ti) {
  return isTune() || isRivals() ? wagerNet(gameState.wager3[ti]) : 0;
}
// Net points of whichever wager store `type` names, for one team.
const WAGER_PTS = { wager1: w1Pts, wager3: w3Pts, final: fwPts };
function wagerPts(type, ti) {
  return (WAGER_PTS[type] || htPts)(ti);
}
function grandTotal(ti) {
  if (!scoreMemo) return grandTotalRaw(ti);
  let v = scoreMemo.gt.get(ti);
  if (v === undefined) {
    v = grandTotalRaw(ti);
    scoreMemo.gt.set(ti, v);
  }
  return v;
}
function grandTotalRaw(ti) {
  let t = 0;
  for (let ri = 0; ri < 4; ri++) t += roundSub(ti, ri);
  t += htPts(ti) + fwPts(ti) + w1Pts(ti) + w3Pts(ti);
  if (gameState.teams[ti]?.bonusItem) t += 5;
  if (gameState.teams[ti]?.njcb) t += 3;
  t += gameState.teams[ti]?.adjustment || 0;
  return t;
}
// Teams level on total score are broken by Score Guess closeness (the same "closer guess wins
// the tie" rule the Final Results table already uses) — a team with no guess sorts last within
// its tied group (Infinity), same as there. Two teams that are ALSO tied on guess-closeness (or
// both have no guess at all) are a genuine, unbreakable tie and stay grouped for rankMap()
// below; a.index as the final fallback just keeps the sort stable/deterministic.
function ranked() {
  if (scoreMemo && scoreMemo.rk) return scoreMemo.rk;
  const out = rankedRaw();
  if (scoreMemo) scoreMemo.rk = out;
  return out;
}
// One row per team with everything both rankings need: total, bonuses, parsed guess and its
// distance from the bonus-stripped score (Infinity when there's no guess). ranked() and
// finalResultsRows() used to each rebuild this and run their own identical sort; now the rows
// are built once per render pass (memoized like the totals) and finalResultsRows() reuses
// ranked()'s order instead of sorting a second time.
function teamScoreRows() {
  if (scoreMemo && scoreMemo.rows) return scoreMemo.rows;
  const rows = gameState.teams.map((t, i) => {
    const total = grandTotal(i);
    const bonuses = (t.bonusItem ? 5 : 0) + (t.njcb ? 3 : 0);
    const hasGuess = !(t.scoreGuess === "" || t.scoreGuess == null);
    const guess = hasGuess ? parseInt(t.scoreGuess, 10) : null;
    return {
      index: i,
      name: teamLabel(i),
      total,
      bonuses,
      guess,
      guessDiff: hasGuess ? Math.abs(total - bonuses - guess) : Infinity,
    };
  });
  if (scoreMemo) scoreMemo.rows = rows;
  return rows;
}
function rankedRaw() {
  return teamScoreRows()
    .map((r) => ({
      index: r.index,
      name: r.name,
      total: r.total,
      guessDiff: r.guessDiff,
    }))
    .sort(
      (a, b) =>
        b.total - a.total || a.guessDiff - b.guessDiff || a.index - b.index,
    );
}
// Dense ("1223") place numbers for rows already sorted best-first: a row takes the next place only
// when its score or its guess distance differs from the row above, so tied rows share a number and
// the next distinct row follows with no gap. Returns one place per row, in the same order.
function densePlaces(sorted, scoreOf, diffOf) {
  let place = 0,
    prevScore = null,
    prevDiff = null;
  return sorted.map((r) => {
    const score = scoreOf(r),
      diff = diffOf(r);
    if (prevScore === null || score !== prevScore || diff !== prevDiff) place++;
    prevScore = score;
    prevDiff = diff;
    return place;
  });
}
// Dense ("1223") ranking on the (total, guessDiff) tie-broken order above: teams tied on BOTH
// total score and guess-closeness share a place, and the next genuinely-distinct team takes the
// very next place — no numbers get skipped for however many teams just tied. A closer guess now
// resolves a tied total into its own next place instead of sharing one (three teams "tied" for
// 5th by score alone, but one guessed closer, place as 5th/6th/6th instead of 5th/5th/5th) — no
// more than one team can hold 1st/2nd/etc. unless their guesses were ALSO tied.
function rankMap() {
  const rk = ranked();
  const places = densePlaces(rk, (r) => r.total, (r) => r.guessDiff);
  const rm = {};
  rk.forEach((r, i) => {
    rm[r.index] = places[i];
  });
  return rm;
}
function ordinal(n) {
  const s = ["th", "st", "nd", "rd"],
    v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function finalResultsRows() {
  const dv = (r) => (r.diff == null ? Infinity : r.diff);
  const rows = teamScoreRows().map((r) => {
    const hasG = r.guess !== null;
    const score = r.total;
    return {
      index: r.index,
      name: r.name,
      score,
      guess: r.guess,
      diff: hasG ? r.guessDiff : null,
      // >0 = guess came in over the actual score, <0 = under, 0 = exact — display-only, the
      // tie-break sort always uses the unsigned diff.
      diffSign: hasG ? Math.sign(r.guess - (score - r.bonuses)) : 0,
    };
  });
  // ranked() is already sorted by (total desc, guess-closeness asc, index) — the exact key this
  // table sorts on — so the order is read off it in O(n) instead of sorting the rows again.
  const byPlace = ranked().map((r) => rows[r.index]);
  // Place NUMBER is dense on the (score, diff) compound key — same rule as the sidebar's
  // rankMap(): a closer guess resolves a tied score into its own next place instead of sharing
  // one, so no more than one team can hold 1st/2nd/etc. unless their guesses were ALSO tied.
  // Only a genuinely unbreakable tie (same score AND same diff, or both teams with no guess at
  // all) still shares a place number and gets the "tie" badge below.
  const places = densePlaces(byPlace, (r) => r.score, dv);
  byPlace.forEach((r, i) => {
    r.place = places[i];
  });
  // .tie/.tieWinner are about the SCORE alone (not the compound place key above) — they flag
  // "this team's score was tied with another's" so the host can see at a glance where the
  // guess tiebreak actually did work, even though the place numbers are now always distinct.
  // .tieWinner marks whoever had the closest guess in that tied group (the one who got the
  // better place out of it); everyone else in the group just gets the plain "tie" badge.
  const cnt = {};
  rows.forEach((r) => {
    cnt[r.score] = (cnt[r.score] || 0) + 1;
  });
  const minD = {};
  rows.forEach((r) => {
    if (cnt[r.score] > 1) {
      const d = dv(r);
      if (minD[r.score] === undefined || d < minD[r.score]) minD[r.score] = d;
    }
  });
  rows.forEach((r) => {
    r.tie = cnt[r.score] > 1;
    r.tieWinner = r.tie && dv(r) === minD[r.score];
  });
  return byPlace
    .slice()
    .reverse(); /* ascending: lowest score (worst place) first */
}
function usedW(ti, ri) {
  const u = [];
  for (let qi = 0; qi < 4; qi++) {
    const a = gameState.rounds[ri].questions[qi][ti];
    if (a && a.wager !== undefined) u.push({ qi, wager: a.wager });
  }
  return u;
}
// The team's score going INTO the wager `type`: every round before it (with the wagers that closed
// them) plus the Q1-4 of the round the wager closes, then the Bonus Item / NJCB / adjustment.
function preWagerTotal(ti, type) {
  let t = 0;
  for (let ri = 0; ri < 4; ri++) {
    t += roundSub(ti, ri);
    const wt = roundWagerType(ri);
    if (wt === type) break;
    if (wt) t += wagerPts(wt, ti);
  }
  if (gameState.teams[ti]?.bonusItem) t += 5;
  if (gameState.teams[ti]?.njcb) t += 3;
  t += gameState.teams[ti]?.adjustment || 0;
  return t;
}

function isBonusBeerRound(ri) {
  const n = gameState.teams.length;
  if (!activeTeamCount()) return false;
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti)) continue;
    if (gameState.rounds[ri].bonus[ti] !== 4) return false;
  }
  return true;
}
function isSpecialBeerRound(type) {
  const n = gameState.teams.length;
  if (!activeTeamCount()) return false;
  const data = wagerStore(type);
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti)) continue;
    const d = data[ti];
    if (!d || d.correct !== true) return false;
  }
  return true;
}

function qScored(ri, qi) {
  const n = gameState.teams.length;
  let done = 0;
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti)) continue;
    const a = gameState.rounds[ri].questions[qi][ti];
    if (isAnswered(a)) done++;
  }
  return { done, total: activeTeamCount() };
}
function roundProgress(ri) {
  const n = activeTeamCount(),
    len = gameState.teams.length;
  if (!n) return { done: 0, total: 0 };
  let done = 0,
    total = n * 4;
  for (let qi = 0; qi < 4; qi++)
    for (let ti = 0; ti < len; ti++) {
      if (isPaused(ti)) continue;
      const a = gameState.rounds[ri].questions[qi][ti];
      if (isAnswered(a)) done++;
    }
  if (hasBonusQ(ri)) {
    total += n;
    for (let ti = 0; ti < len; ti++) {
      if (isPaused(ti)) continue;
      if (gameState.rounds[ri].bonus[ti] != null) done++;
    }
  } else if (roundWagerType(ri)) {
    const store = wagerStore(roundWagerType(ri));
    total += n;
    for (let ti = 0; ti < len; ti++) {
      if (isPaused(ti)) continue;
      const h = store[ti];
      if (wagerDone(h)) done++;
    }
  }
  return { done, total };
}

function qVerdict(ri, qi) {
  if (isBeerRound(ri, qi)) return "beer";
  // Rivals: "everyone wrong" means nobody landed in the top 3.
  if (isRivals()) {
    let ans = 0,
      miss = 0;
    for (let ti = 0; ti < gameState.teams.length; ti++) {
      if (isPaused(ti)) continue;
      const a = gameState.rounds[ri].questions[qi][ti];
      if (a && a.place !== undefined) {
        ans++;
        if (a.place === 0) miss++;
      }
    }
    if (ans === 0) return "next";
    if (miss === ans) return "everyonewrong";
    if (miss >= Math.ceil(ans / 2)) return "manywrong";
    return "next";
  }
  const n = gameState.teams.length;
  let ans = 0,
    wrong = 0;
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti)) continue;
    const a = gameState.rounds[ri].questions[qi][ti];
    if (a && a.correct !== undefined) {
      ans++;
      if (a.correct === false) wrong++;
    }
  }
  if (ans === 0) return "next";
  if (wrong === ans) return "everyonewrong";
  if (wrong >= Math.ceil(ans / 2)) return "manywrong";
  return "next";
}
// The same breakdown for a four-part bonus, counted in parts: each team with a score entered adds
// 4 parts, and its score (0-4) is how many of them it got right.
// A team marked No Answer on the Bonus (`none[ti]`) sat it out, so it adds no parts at all.
function bonusBreakdown(bonus, n, none) {
  let teams = 0,
    correct = 0;
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti) || bonus[ti] == null || (bonus[ti] === 0 && none && none[ti] === true)) continue;
    teams++;
    correct += bonus[ti];
  }
  const done = teams * 4;
  const correctPct = done ? Math.round((correct / done) * 100) : 0;
  const incorrectPct = done ? 100 - correctPct : 0;
  return { correct, incorrect: done - correct, done, correctPct, incorrectPct };
}
// Correct/incorrect breakdown for a single question, out of teams graded so far
// (not the full roster) so it reads accurately mid-grading instead of front-loading
// ungraded teams into the "incorrect" bucket. incorrectPct is 100-correctPct (not its
// own rounded value) so the two percentages always sum to exactly 100.
function scoreBreakdown(dataObj, n) {
  let correct = 0,
    incorrect = 0;
  for (let ti = 0; ti < n; ti++) {
    if (isPaused(ti)) continue;
    const a = dataObj[ti];
    if (a && a.correct != null) {
      if (a.correct) correct++;
      else incorrect++;
    }
  }
  const done = correct + incorrect;
  const correctPct = done ? Math.round((correct / done) * 100) : 0;
  const incorrectPct = done ? 100 - correctPct : 0;
  return { correct, incorrect, done, correctPct, incorrectPct };
}