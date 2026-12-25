/* ==========================================================================
   js/app.js — THE MAIN FILE: game state, rendering, click handlers, startup  (READ ME FIRST)

   What this app is: a scoreboard for a live trivia night. There is NO framework and NO build step.
   index.html holds a mostly-empty page; this file fills it in by building HTML strings and
   assigning them to element.innerHTML.

   The core loop (everything else is a variation on it):
     1. A button in the HTML has onclick="cycleW(...)" (a function in this file).
     2. That function changes the data in the global object `gameState`.
     3. It calls autosave() (saves gameState to localStorage) and renderAll()/renderLeft().
     4. render* functions read gameState and rebuild the HTML for the page. Nothing is
        'remembered' in the DOM; the DOM is always re-drawn from gameState.

   Why no import/export? The files in index.html are classic <script> tags, so every top-level
   function/const in every file is a global shared by all the others. That is why this file can
   call roundSub() (scoring.js) or autosave() (storage.js) without importing anything.

   Where things live (index.html loads these in order; app.js is last of this group):
     js/settings.js        saved PREFERENCES (theme, text size, toggles), the Settings panel's
                           actions, game-mode switching (Regular / Theme Night / Name That Tune)
     js/standings.js       STANDINGS + FINAL RESULTS tables
     js/render.js          renderAll() / renderLeft(): builds the big left-hand column (event
                           details, teams, 4 rounds, bonus, halftime, final, craft prize, export)
                           plus the jump-to-section helpers
     js/question-render.js per-question / bonus / special-wager renderers (renderWQ, renderBQ,
                           renderSpecialWager)
     js/sidebar.js         the sidebar scoreboard (renderSB, buildScores)
     js/teams.js           team management: add, remove, pause, rename, re-sort
     js/score-actions.js   the score-changing actions (cycleW, markAll, setB, setHW...), the
                           canScore() gate and the bonus/wager setters
   What stays HERE, because it runs at load time or holds the shared state:
     - constants (versions, field limits, the sample game) and the prefs cache
     - the global `gameState` and UI-only state (collapsed sections, sort order)
     - accessibility + scroll handling, the resume banner, new game, tour launch
     - EVENT LISTENERS + STARTUP at the very bottom (drag-to-resize, keyboard, the question
       timer interval, service worker registration, the update check, the first render)

   Tip for reading: open js/render.js and search for 'function renderLeftBody' first; it is the heart of the page.
   ========================================================================== */


// Round 1 and Round 3's bonus question keep the colour each round is already tagged with
// elsewhere (rl-1 cyan, rl-3 gold) so the Q5 label is consistent with the rest of that round.
// No icon any more: all four Q5 blocks carried a pictograph (four squares, a poker chip, a
// horseshoe, a stack of chips) and they are gone at the host's request. They were decoration
// beside a label that already said what the block was — "BONUS (0-4 x 5)", "BONUS WAGER (1-20)"
// — and four different marks across four Q5s implied a distinction between them that does not
// exist. The colour classes stay; only the pictographs go.
// Declared up here, not next to renderBQ where it's used, because the very first render on a
// brand-new session — no saved game to resume — runs synchronously at script-parse time, before a
// `const` declared further down the file would be out of its temporal dead zone.
const BONUS_Q_STYLE = {
  0: { cls: "bq-r1" },
  2: { cls: "bq-r3" },
};
// Character limits for every field a host types free text into. Declared once and used twice:
// as the inputs' own maxlength, and again in migrateState to clamp values arriving from a saved
// file. The numbers are sized to what each field is for rather than to a round number — a quiz ID
// is a code, a team name has to fit the scoresheet's 220pt column, the staff list is a handful of
// first names, and the winner script is a paragraph read aloud.
const MAX_PRIZES = 10; // prize lines in Event Details (1st place, 2nd, ...)
const FIELD_MAX = {
  quizId: 24,
  hostName: 40,
  location: 60,
  craftPartner: 50,
  craftPartnerTown: 40,
  bonusItem: 60,
  staffNames: 200,
  themeName: 40,
  prize: 40,
  teamName: 40,
  craftScript: 600,
  teamNotes: 500,
  startedAt: 40,
  endedAt: 40,
  timezone: 64,
  locale: 35,
};
const LOCK_BADGE_SVG = '<svg class="icon-ui" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect width="16" height="11" x="4" y="11" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const APP_VERSION = "v23.171"; // #Version Number — bump this manually when you release a new build
const APP_VERSION_DATE = "Dec 25, 2026 8:55 AM"; // #Version Date — bump alongside APP_VERSION so folks can spot a stale build
// version.json (repo root) mirrors these two — see checkForUpdate() below for why, and bump it
// in the same commit as these two or the update-available check starts lying: it'd either miss
// a real new release (version.json still saying the old version) or nag a host running the
// build that just shipped it (version.json bumped ahead of what's actually deployed and
// cached). tests/js-behavior.test.js has a test that fails the build if the two ever disagree.
// Set once a real newer build is confirmed available (checkForUpdate(), far below, next to the
// service worker registration it sits beside conceptually) — declared all the way up here, not
// down there, because applyPrefs() (also below) reads it and applyPrefs() runs synchronously at
// script-parse time before that point in the file is ever reached; a `let` declared at its own
// point of use would still be in its temporal dead zone on that first call. Same reasoning as
// BONUS_Q_STYLE elsewhere in this file, which has the fuller explanation.
let latestVersion = null;

const SAMPLE_GAME_JSON = `{"meta":{"date":"2024-02-29","location":"The Fawkes & Firkin","quizId":"XYZ-000","hostName":"Guy Fawkes","craftPartner":"Trivia Rev Brew Co","craftPartnerTown":"Toon Town","bonusItem":"Guy Fawkes Mask","staffNames":"Josie, Valerie, Fred, Daphne, Velma","prizes":["$25 gift card","$15 gift card","$10 gift card"]},"teams":[{"name":"Parliamentary Procedure","scoreGuess":131,"bonusItem":true,"njcb":true,"adjustment":0},{"name":"Lanterns & Lore","scoreGuess":110,"bonusItem":false,"njcb":false,"adjustment":0},{"name":"The Fifth of November","scoreGuess":86,"bonusItem":true,"njcb":false,"adjustment":0},{"name":"Quizzy McQuizface","scoreGuess":120,"bonusItem":false,"njcb":true,"adjustment":0},{"name":"Sherlock Homies","scoreGuess":113,"bonusItem":true,"njcb":true,"adjustment":0},{"name":"Mastermind Alliance","scoreGuess":130,"bonusItem":false,"njcb":false,"adjustment":0},{"name":"The Usual Suspecters","scoreGuess":66,"bonusItem":false,"njcb":true,"adjustment":0},{"name":"Trivia Newton John","scoreGuess":124,"bonusItem":true,"njcb":false,"adjustment":0},{"name":"Two Heads, One Trophy","scoreGuess":99,"bonusItem":false,"njcb":false,"adjustment":0},{"name":"Powder Keg of Knowledge","scoreGuess":118,"bonusItem":true,"njcb":true,"adjustment":0},{"name":"Remember Remember","scoreGuess":76,"bonusItem":false,"njcb":false,"adjustment":0}],"rounds":[{"questions":[{"0":{"wager":4,"correct":true},"1":{"wager":3,"correct":true},"2":{"wager":3,"correct":true},"3":{"wager":4,"correct":true},"4":{"wager":2,"correct":true},"5":{"wager":3,"correct":true},"6":{"wager":3,"correct":true},"7":{"wager":3,"correct":true},"8":{"wager":3,"correct":false},"9":{"wager":4,"correct":true},"10":{"wager":4,"correct":true}},{"0":{"wager":1,"correct":true},"1":{"wager":1,"correct":false},"2":{"wager":1,"correct":true},"3":{"wager":1,"correct":false},"4":{"wager":3,"correct":true},"5":{"wager":2,"correct":true},"6":{"wager":1,"correct":false},"7":{"wager":1,"correct":false},"8":{"wager":1,"correct":false},"9":{"wager":3,"correct":true},"10":{"wager":1,"correct":false}},{"0":{"wager":2,"correct":true},"1":{"wager":2,"correct":true},"2":{"wager":4,"correct":true},"3":{"wager":2,"correct":false},"4":{"wager":4,"correct":true},"5":{"wager":4,"correct":true},"6":{"wager":2,"correct":false},"7":{"wager":4,"correct":true},"8":{"wager":4,"correct":true},"9":{"wager":2,"correct":true},"10":{"wager":2,"correct":true}},{"0":{"wager":3,"correct":true},"1":{"wager":4,"correct":true},"2":{"wager":2,"correct":true},"3":{"wager":3,"correct":true},"4":{"wager":1,"correct":false},"5":{"wager":1,"correct":true},"6":{"wager":4,"correct":true},"7":{"wager":2,"correct":true},"8":{"wager":2,"correct":true},"9":{"wager":1,"correct":true},"10":{"wager":3,"correct":true}}],"bonus":{"0":4,"1":3,"2":4,"3":2,"4":0,"5":0,"6":2,"7":3,"8":0,"9":2,"10":2}},{"questions":[{"0":{"wager":7,"correct":true},"1":{"wager":7,"correct":true},"2":{"wager":5,"correct":true},"3":{"wager":7,"correct":true},"4":{"wager":3,"correct":true},"5":{"wager":5,"correct":true},"6":{"wager":7,"correct":true},"7":{"wager":7,"correct":true},"8":{"wager":7,"correct":true},"9":{"wager":3,"correct":true},"10":{"wager":5,"correct":true}},{"0":{"wager":5,"correct":false},"1":{"wager":3,"correct":false},"2":{"wager":7,"correct":true},"3":{"wager":1,"correct":false},"4":{"wager":7,"correct":true},"5":{"wager":7,"correct":true},"6":{"wager":3,"correct":false},"7":{"wager":3,"correct":false},"8":{"wager":1,"correct":false},"9":{"wager":5,"correct":false},"10":{"wager":3,"correct":true}},{"0":{"wager":3,"correct":false},"1":{"wager":1,"correct":false},"2":{"wager":1,"correct":false},"3":{"wager":3,"correct":false},"4":{"wager":1,"correct":false},"5":{"wager":1,"correct":false},"6":{"wager":5,"correct":false},"7":{"wager":1,"correct":false},"8":{"wager":5,"correct":false},"9":{"wager":1,"correct":false},"10":{"wager":1,"correct":false}},{"0":{"wager":1,"correct":false},"1":{"wager":5,"correct":true},"2":{"wager":3,"correct":true},"3":{"wager":5,"correct":true},"4":{"wager":5,"correct":true},"5":{"wager":3,"correct":true},"6":{"wager":1,"correct":false},"7":{"wager":5,"correct":true},"8":{"wager":3,"correct":false},"9":{"wager":7,"correct":true},"10":{"wager":7,"correct":true}}],"bonus":{}},{"questions":[{"0":{"wager":4,"correct":true},"1":{"wager":6,"correct":true},"2":{"wager":2,"correct":true},"3":{"wager":4,"correct":true},"4":{"wager":6,"correct":true},"5":{"wager":8,"correct":true},"6":{"wager":4,"correct":false},"7":{"wager":8,"correct":true},"8":{"wager":6,"correct":true},"9":{"wager":6,"correct":true},"10":{"wager":8,"correct":true}},{"0":{"wager":2,"correct":false},"1":{"wager":8,"correct":true},"2":{"wager":6,"correct":true},"3":{"wager":2,"correct":true},"4":{"wager":2,"correct":false},"5":{"wager":6,"correct":true},"6":{"wager":8,"correct":true},"7":{"wager":6,"correct":true},"8":{"wager":4,"correct":true},"9":{"wager":4,"correct":false},"10":{"wager":4,"correct":true}},{"0":{"wager":6,"correct":true},"1":{"wager":4,"correct":false},"2":{"wager":4,"correct":true},"3":{"wager":6,"correct":true},"4":{"wager":4,"correct":false},"5":{"wager":2,"correct":true},"6":{"wager":6,"correct":true},"7":{"wager":2,"correct":true},"8":{"wager":8,"correct":true},"9":{"wager":2,"correct":false},"10":{"wager":2,"correct":true}},{"0":{"wager":8,"correct":true},"1":{"wager":2,"correct":false},"2":{"wager":8,"correct":true},"3":{"wager":8,"correct":true},"4":{"wager":8,"correct":true},"5":{"wager":4,"correct":true},"6":{"wager":2,"correct":true},"7":{"wager":4,"correct":true},"8":{"wager":2,"correct":false},"9":{"wager":8,"correct":true},"10":{"wager":6,"correct":false}}],"bonus":{"0":4,"1":4,"2":4,"3":4,"4":4,"5":4,"6":4,"7":4,"8":4,"9":4,"10":4}},{"questions":[{"0":{"wager":12,"correct":true},"1":{"wager":12,"correct":true},"2":{"wager":12,"correct":true},"3":{"wager":6,"correct":true},"4":{"wager":9,"correct":true},"5":{"wager":9,"correct":true},"6":{"wager":12,"correct":true},"7":{"wager":12,"correct":true},"8":{"wager":6,"correct":false},"9":{"wager":9,"correct":true},"10":{"wager":12,"correct":true}},{"0":{"wager":6,"correct":true},"1":{"wager":6,"correct":false},"2":{"wager":6,"correct":true},"3":{"wager":12,"correct":true},"4":{"wager":12,"correct":true},"5":{"wager":3,"correct":true},"6":{"wager":6,"correct":true},"7":{"wager":3,"correct":false},"8":{"wager":9,"correct":true},"9":{"wager":12,"correct":true},"10":{"wager":6,"correct":false}},{"0":{"wager":3,"correct":true},"1":{"wager":9,"correct":false},"2":{"wager":9,"correct":true},"3":{"wager":3,"correct":false},"4":{"wager":3,"correct":false},"5":{"wager":12,"correct":true},"6":{"wager":9,"correct":true},"7":{"wager":9,"correct":true},"8":{"wager":12,"correct":true},"9":{"wager":3,"correct":false},"10":{"wager":9,"correct":true}},{"0":{"wager":9,"correct":true},"1":{"wager":3,"correct":false},"2":{"wager":3,"correct":false},"3":{"wager":9,"correct":true},"4":{"wager":6,"correct":false},"5":{"wager":6,"correct":true},"6":{"wager":3,"correct":true},"7":{"wager":6,"correct":false},"8":{"wager":3,"correct":false},"9":{"wager":6,"correct":true},"10":{"wager":3,"correct":false}}],"bonus":{}}],"halftime":{"0":{"wager":10,"correct":true},"1":{"wager":9,"correct":true},"2":{"wager":8,"correct":false},"3":{"wager":4,"correct":true},"4":{"wager":7,"correct":true},"5":{"wager":10,"correct":true},"6":{"wager":5,"correct":false},"7":{"wager":10,"correct":true},"8":{"wager":3,"correct":true},"9":{"wager":8,"correct":true},"10":{"wager":2,"correct":false}},"finalWager":{"0":{"wager":20,"correct":true},"1":{"wager":12,"correct":true},"2":{"wager":18,"correct":false},"3":{"wager":8,"correct":true},"4":{"wager":15,"correct":true},"5":{"wager":20,"correct":true},"6":{"wager":10,"correct":false},"7":{"wager":14,"correct":true},"8":{"wager":6,"correct":false},"9":{"wager":18,"correct":true},"10":{"wager":5,"correct":false}},"gameStarted":true}`;
// Both this array and DEFAULT_SI are shared with the FAQ (js/shared-ui.js's SHARED_FONT_SIZES/
// SHARED_DEFAULT_SIZE_INDEX) — same sizes, same default, so kept in one place instead of two
// copies of the same 14 numbers.
const FONT_SIZES = SHARED_FONT_SIZES,
  DEFAULT_SI = SHARED_DEFAULT_SIZE_INDEX;
const DENSITIES = ["normal", "compact", "relaxed"],
  DENSITY_LABELS = { normal: "Normal", compact: "Compact", relaxed: "Relaxed" };
const STRIPE_LEVELS = [0, 1, 2],
  STRIPE_LABELS = { 0: "Subtle", 1: "Medium", 2: "High" };

// collapsed question state: Set of "ri-qi" keys
let collapsedQuestions = new Set();
let collapsedBonusQuestions = new Set();
let collapsedSpecialWagers = new Set();
// Teams section A-Z / Z-A view ("az" | "za" | undefined). View only: gameState.teams keeps its entry
// order, every row keeps its "Team N" entry number and data-ti, so nothing downstream shifts.
let teamAlphaSort;
let teamGuessSort = false; // Teams section: false (off) | "first" (teams missing a final score guess on top) | "last"; combines with A-Z
let teamSortSnapshot; // frozen display order while A-Z/Z-A is on; only re-computed when the sort button is tapped
// Per question: the teams that were unanswered when Sort was last tapped. They stay on top, and each
// group stays A-Z, until the next tap. No entry for a key means plain A-Z.
let questionSortPending = {};

// loadPrefs() is called constantly — several times from inside a single renderLeft() alone,
// again from applyPrefs() right after it in renderAll() — and until now each call meant a fresh
// JSON.parse() of the whole prefs blob PLUS ~15 migration/backfill checks, just to read one or
// two fields. prefsCacheRaw/prefsCache cache the exact raw string last parsed and the
// fully-migrated object that came from it: TRStore.getItem() (a synchronous localStorage read)
// still runs on every call — it's cheap, and it's what makes this safe against prefs changing
// underneath this tab without going through savePrefs(), e.g. another open tab writing the
// same localStorage key, or (as this file's own test suite does) something writing PREFS_KEY
// directly — only the parse+migrate work is skipped, and only when the raw string this read
// back is byte-identical to what produced the cache. loadPrefs() still returns a shallow clone
// either way, so callers mutating their own copy in place (as several do before calling
// savePrefs()) can't corrupt the cache without going through savePrefs() — same "always get an
// independent copy" contract this had before.
let prefsCache = null,
  prefsCacheRaw;


(function () {
  const p = loadPrefs();
  sharedApplyTheme(p.theme);
  if (p.cbMode)
    document.documentElement.setAttribute("data-cb", String(p.cbMode));
  if (p.density && p.density !== "normal")
    document.documentElement.setAttribute("data-density", p.density);
  if (p.stripeLevel && p.stripeLevel > 0)
    document.documentElement.setAttribute("data-stripe", String(p.stripeLevel));
  document.documentElement.style.fontSize =
    FONT_SIZES[
      Math.max(0, Math.min(FONT_SIZES.length - 1, p.sizeIndex ?? DEFAULT_SI))
    ] + "px";
})();


// ============================================================================
// SECTION: GLOBAL STATE: gameState is THE data model for the whole app
// Everything shown on screen is derived from it. The other variables here are UI-only (what's collapsed, sort order) and aren't part of a saved game.
// ============================================================================
let gameState = freshState(),
  scoreSortMode = "entry",
  randomOrder = null;
let standingsSortMode = { halftime: "entry", final: "entry" };
let standingsRandomOrder = { halftime: null, final: null };
let collapsedStandings = new Set();
const defaultCollapsedSections = () => new Set([
  "sec-r1",
  "sec-r2",
  "sec-r3",
  "sec-r4",
  "sec-craftprize",
  "sec-export",
]);
let collapsedSections = defaultCollapsedSections();
let adjOpenTeams = new Set(),
  lastAction = null;
// Tracks the nearest identifiable ancestor (a team's own row, or failing that the whole
// question/bonus/special-wager/team-entry block, or failing that the whole collapsible
// .section) of whatever was just clicked inside #mainContent — used by renderLeft()'s scroll
// anchor further down this file. Delegated + capture phase (not each scoring function setting
// this individually, the way lastAction above
// only covers cycleW) so EVERY scoring path is covered automatically: cycleW, markAll, bonus
// choices, special-wager correct/incorrect, point adjustments, any future one — all of them
// re-render through renderLeft(), and all of them can shift content the same way.
//
// `.section` is the catch-all at the end of that selector list, and it covers every re-rendering
// control that isn't a scoring row at all: Craft Prize Drawing's buttons and steppers, Event
// Details' fields, Game Submission's. Without it those matched nothing, so renderLeft() ran with
// no anchor and fell back to the raw sy/wy restore — i.e. exactly the pre-v18.41 behaviour this
// anchor exists to replace: right for as long as nothing above them changed height, and a jump
// to somewhere unrelated the moment something did. closest() returns the NEAREST match, so a
// scoring row inside a section still anchors to the row, never to the whole section.
//
// Capture phase runs before the click's own onclick handler (cycleW/markAll/etc., which is what actually
// triggers the re-render), so this is always set to the right target before renderLeft() ever
// reads it. Not document.activeElement: Safari deliberately doesn't focus a <button> on a plain
// mouse/touch click, so that would silently miss this exact interaction on iOS, the platform
// this was reported from.
//
// Declared here, at the very top of the script, rather than down next to renderLeft() itself
// (where this used to live): the very first render on a brand-new session (no saved game — see
// the IIFE below) runs synchronously during initial script evaluation, and that first
// renderLeft() call reads this variable. A `let` declared later in the same script is in its
// temporal dead zone until its own statement executes, so reading it any earlier — even from a
// function invoked before that point — throws a ReferenceError. With this block previously
// positioned after renderLeft()'s definition (i.e. after that first synchronous render call),
// every brand-new session crashed on load with a blank #mainContent and never recovered, since
// the thrown error aborted the rest of the script before this declaration (and the click
// listener below) ever ran — leaving every future render call hitting the exact same
// ReferenceError forever. Returning users were unaffected (their saved session skips that first
// synchronous render, see the IIFE below), which is why this went unnoticed: it only bites the
// very first launch, or any time storage gets cleared/evicted (e.g. iOS Safari's ~7-day
// eviction for a PWA that sits unopened between events).
// KEYBOARD ACTIVATION for every role="button" in the app. These are divs and spans (section
// headers, question headers, team names, the mini-progress bar, standings rows) that carry
// role="button" and tabindex="0", so a keyboard or screen-reader user can focus them — but a
// plain element does not activate on Enter/Space the way a real <button> does, so before this
// they could be reached and then not used at all. That is a WCAG 2.1.1 (Keyboard, Level A)
// failure, and it covered 297 controls.
// Delegated on document rather than an onkeydown per element for the same reason the click
// anchor above is delegated: it covers every one of them, including any added later, from one
// place. Space is preventDefault-ed because its default action on a focused non-button is to
// scroll the page, which would fire the control AND jump the view.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
  const el = e.target.closest('[role="button"]');
  if (!el) return;
  // A real <button>/<a> inside the region handles its own keys; don't fire both.
  if (e.target.closest("button,a,input,textarea,select") ) return;
  e.preventDefault();
  el.click();
});

// On phones the timer and scores dock is fixed over the bottom of the page, and the browser's own
// focus scrolling doesn't know that. After a Tab, lift the focused control above it (WCAG 2.4.11).
// Keyboard only: doing this on a tap would move the page under the host's finger.
document.addEventListener("keyup", (e) => {
  if (e.key !== "Tab") return;
  const el = document.activeElement;
  const dock = document.querySelector(".mobile-bottom-dock");
  if (!el || !dock || !el.closest("#mainContent") || getComputedStyle(dock).display === "none") return;
  const covered = el.getBoundingClientRect().bottom - dock.getBoundingClientRect().top;
  if (covered > 0) window.scrollBy(0, covered + 8);
});

// Screen-reader announcements for things that change on screen without moving focus — scoring a
// team, clearing a mark, the craft prize winner. Sighted hosts see the row update; without a live
// region a blind host taps a wager and gets no confirmation the tap landed at all (WCAG 4.1.3
// Status Messages, Level AA).
// The element is in the static HTML rather than created on demand: an aria-live region has to be
// in the DOM and observed by the accessibility tree BEFORE text is put into it, or the first
// message is silently missed. polite, so it queues behind whatever the reader is already saying
// instead of cutting it off — every message here is a confirmation, never an emergency.
// Re-announcing an identical string is a no-op in most readers, so a trailing space is toggled to
// force each one through even when the same message repeats (e.g. two teams both scoring "+4").
let __srToggle = false;

// ============================================================================
// SECTION: ACCESSIBILITY + SCROLL HANDLING: screen-reader announcements and keeping the view steady across re-renders
// Re-drawing the page with innerHTML can make it jump; the code in this area tries to restore the host's place.
// ============================================================================
function announce(msg) {
  const el = document.getElementById("srAnnouncer");
  if (!el || !msg) return;
  __srToggle = !__srToggle;
  el.textContent = msg + (__srToggle ? " " : "");
}

// A small non-blocking message at the bottom of the screen (the scoring-order guard uses it, so
// a blocked tap explains itself without a modal in the middle of a game). Also read aloud.
let toastTimer = null;
function showToast(msg, ms) {
  ms = ms || 5000;
  announce(msg);
  let el = document.getElementById("appToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "appToast";
    el.className = "app-toast";
    el.setAttribute("aria-hidden", "true"); // announce() already spoke it
    el.innerHTML = '<div class="app-toast-msg"></div><div class="app-toast-bar"></div>';
    document.body.appendChild(el);
  }
  el.querySelector(".app-toast-msg").textContent = msg;
  // Restart the shrinking bar: drop the class, force a reflow, add it back with this duration.
  const bar = el.querySelector(".app-toast-bar");
  bar.classList.remove("run");
  bar.style.setProperty("--toast-ms", ms + "ms");
  void bar.offsetWidth;
  bar.classList.add("run");
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

// ---- MOTION, HAPTICS AND SCREEN WAKE LOCK ------------------------------------------------
// prefersReducedMotion(): the OS "reduce motion" setting. CSS animations are switched off in
// styles.css; this is the same check for motion driven from JS (smooth scrolling).
function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}
function smoothBehavior() {
  return prefersReducedMotion() ? "auto" : "smooth";
}
// A short buzz where the browser supports it (Android Chrome and friends; iOS Safari has no
// Vibration API, so this quietly does nothing there). Never throws.
function hapticPulse(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) {}
}
// Screen Wake Lock: keep the phone/iPad awake while a game is in progress (Settings > Keep
// screen awake). The browser drops the lock whenever the page is hidden, so it is re-requested
// when the page becomes visible again. No-op where navigator.wakeLock doesn't exist.
let wakeLockSentinel = null;
// A request is async and this runs on every render, so without this guard each render during the wait
// started another request, and the extra sentinels were never released (iOS Safari is touchy about that).
let wakeLockPending = false;
async function syncWakeLock() {
  if (!("wakeLock" in navigator) || wakeLockPending) return;
  const want =
    !!loadPrefs().keepAwake &&
    document.visibilityState === "visible" &&
    gameState.teams.length > 0;
  try {
    if (want && !wakeLockSentinel) {
      wakeLockPending = true;
      const s = await navigator.wakeLock.request("screen");
      wakeLockSentinel = s;
      s.addEventListener("release", () => {
        if (wakeLockSentinel === s) wakeLockSentinel = null;
      });
    } else if (!want && wakeLockSentinel) {
      const s = wakeLockSentinel;
      wakeLockSentinel = null;
      await s.release();
    }
  } catch (e) {
    wakeLockSentinel = null; // denied (low battery, etc.): fine, try again on the next render
  } finally {
    wakeLockPending = false;
  }
}

// ---- CHARACTER-LIMIT FEEDBACK ------------------------------------------------------------
// Every host-typed field carries a maxlength (Team name 40, Location 60, Quiz ID 24, the
// announcement script 600, and so on). The browser enforces those silently: at the limit the
// field simply stops accepting characters, with no cue at all. Typing a team name that is one
// word too long therefore looks identical to a dropped keypress or a wedged app, and the host
// finds out only when they read back a name that stops mid-word.
//
// One delegated listener rather than a handler per field: the fields are re-rendered from
// scratch on nearly every interaction (renderLeft swaps #mainContent's innerHTML), so anything
// bound to the elements themselves would have to be re-bound every time. Delegation on document
// survives all of it and picks up fields added later for free.
//
// The note is one shared element that gets moved to whichever field is at its limit, not a node
// per field, so there is never more than one on screen and nothing to clean up if a re-render
// takes the old parent away. It is removed when the value drops back under the limit, when focus
// leaves, and on a timer — whichever happens first, because a message about what you just typed
// stops being about what you just typed fairly quickly.
(function () {
  let noteEl = null,
    noteTimer = null,
    noteField = null;
  function clearLimitNote() {
    clearTimeout(noteTimer);
    noteTimer = null;
    if (noteField) noteField.classList.remove("at-limit");
    noteField = null;
    if (noteEl) noteEl.remove();
    noteEl = null;
  }
  function showLimitNote(el, max) {
    // Already showing for this same field — leave it alone rather than restarting the timer on
    // every further keystroke, which would keep a note up indefinitely while the host holds a
    // key down against the limit.
    if (noteField === el) return;
    clearLimitNote();
    noteEl = document.createElement("span");
    noteEl.className = "limit-note";
    // aria-hidden and a separate announce(): the note is inserted mid-edit, and a live region
    // that appears inside the field's own labelling context can make a screen reader re-read the
    // whole field. #srAnnouncer is the app's existing single announcement channel.
    noteEl.setAttribute("aria-hidden", "true");
    noteEl.textContent = `Limit reached — ${max} characters max`;
    el.insertAdjacentElement("afterend", noteEl);
    el.classList.add("at-limit");
    noteField = el;
    announce(`Character limit reached, ${max} maximum`);
    noteTimer = setTimeout(clearLimitNote, 3200);
  }
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (
      !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    )
      return;
    // maxLength is -1 on a field that does not declare one, and number inputs (the team guess)
    // have no meaningful length limit even though they have min/max.
    const max = el.maxLength;
    if (!max || max < 0 || el.type === "number") return;
    if (el.value.length >= max) showLimitNote(el, max);
    else if (noteField === el) clearLimitNote();
  });
  // Capture, because focusout does not bubble in the same way from every field type here, and
  // because the field may be gone by the time a bubbled event would arrive.
  document.addEventListener("focusout", clearLimitNote, true);
})();

let lastClickAnchorSel = null;
// Same idea, scoped to the scoreboard sidebar's own scroller (#sidebarBody) — see renderSB's use
// of it. A separate variable rather than reusing lastClickAnchorSel: renderAll() calls
// renderLeft() before renderSB(), and renderLeft() reads-then-clears lastClickAnchorSel on every
// call, which would silently eat a sidebar click's anchor before renderSB ever got to it.
let lastSBClickAnchorSel = null;
// Last string actually assigned to #mainContent/#sidebarBody's innerHTML — see the no-op-write
// skip in renderLeft()/renderSB() for why this is compared against instead of reading the DOM's
// own innerHTML back. Declared here (well before the auto-render this file triggers on load)
// rather than down by renderLeft() itself, since `let` isn't hoisted with a usable value the
// way a function declaration is — a render triggered during initial page load would otherwise
// hit this before its own declaration ran.
let lastRenderedLeftHTML = null,
  lastRenderedLeftParts = null,
  lastRenderedSBHTML = null;
// Swaps only the top-level sections of #mainContent whose markup changed, instead of re-parsing
// and re-laying-out the whole column on every tap. One score tap changes the question block, its
// round's badge and the Final Results table — but not Event Details, the Teams list, the other
// three rounds, the Craft Prize block or Export — so those keep their live DOM (and any
// uncommitted text typed into one of their fields, which a full innerHTML used to wipe). Falls
// back to the full innerHTML whenever the section list can't be matched 1:1 to the DOM's
// children (first render, a section appearing/disappearing, anything else appended to the pane,
// or a part that isn't exactly one element).
function patchPaneSections(m, parts, prevParts, full, keepId) {
  if (
    !prevParts ||
    prevParts.length !== parts.length ||
    m.children.length !== parts.length
  ) {
    m.innerHTML = full;
    return;
  }
  const parse = (html) => {
    const box = document.createElement("div");
    box.innerHTML = html;
    return box;
  };
  const swaps = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === prevParts[i]) continue;
    // A plain <div> in THIS document, not a <template>: template contents live in an inert
    // document, and inline onclick="" handlers on nodes parsed there don't survive the move.
    const box = parse(parts[i]);
    if (box.childElementCount !== 1) {
      m.innerHTML = full;
      return;
    }
    swaps.push([i, box.firstElementChild, prevParts[i]]);
  }
  swaps.forEach(([i, el, prevHTML]) => {
    const live = m.children[i];
    if (keepId && live.id === keepId) syncSortButtons(live, el);
    else patchNode(live, parse(prevHTML).firstElementChild, el);
  });
}
// Updates a changed section in place, so a tap re-lays-out only what it changed and not every row
// of the round. prev is the last render's markup and next is this one's: whatever is equal in the
// two keeps its live node. An element whose children no longer line up, or a form control (its
// live value can differ from its markup), is replaced whole.
function patchNode(live, prev, next) {
  if (prev.isEqualNode(next)) return;
  if (live.nodeName !== next.nodeName || prev.nodeName !== next.nodeName) return live.replaceWith(next);
  if (next.nodeType !== Node.ELEMENT_NODE) {
    live.nodeValue = next.nodeValue;
    return;
  }
  const count = next.childNodes.length;
  if (
    /^(INPUT|SELECT|TEXTAREA)$/.test(next.nodeName) ||
    live.childNodes.length !== count ||
    prev.childNodes.length !== count
  )
    return live.replaceWith(next);
  for (const { name } of [...prev.attributes]) if (!next.hasAttribute(name)) live.removeAttribute(name);
  for (const { name, value } of [...next.attributes])
    if (prev.getAttribute(name) !== value) live.setAttribute(name, value);
  // Copies, because a replaced child leaves next's own list.
  const [a, b, c] = [live, prev, next].map((n) => [...n.childNodes]);
  c.forEach((child, k) => patchNode(a[k], b[k], child));
}
// For a section whose live DOM is kept: copy over only its header sort buttons' dot and tooltip. The
// buttons themselves stay, so a click already on its way to one still lands.
function syncSortButtons(live, next) {
  const fresh = next.querySelectorAll(".team-sort-row button");
  live.querySelectorAll(".team-sort-row button").forEach((button, k) => {
    if (!fresh[k]) return;
    button.title = fresh[k].title;
    button.querySelector(".resort-dot")?.remove();
    const dot = fresh[k].querySelector(".resort-dot");
    if (dot) button.appendChild(dot);
  });
}
// renderLeft() and renderSB() each need one requestAnimationFrame-deferred pass after their own
// render to re-assert the scroll anchor once layout has fully settled (fonts/container-queries
// — see either function's own pinAnchor comment). renderAll() calls both back to back, and
// scheduling two independent rAF callbacks meant two separate forced-layout passes landing in
// the same frame (each pinAnchor() call forces layout via getBoundingClientRect) plus
// refreshPointerHover() running twice — instead of once, redundantly. This batches every
// reassert callback registered before the next animation frame into ONE requestAnimationFrame,
// running them all back to back (each still operates on its own scroller/anchor independently,
// so order between them doesn't matter) and calling refreshPointerHover() exactly once at the
// end regardless of how many callers scheduled a reassert for this frame.
let pendingScrollReasserts = [],
  scrollReassertRAFScheduled = false;
function scheduleScrollReassert(fn) {
  pendingScrollReasserts.push(fn);
  if (scrollReassertRAFScheduled) return;
  scrollReassertRAFScheduled = true;
  requestAnimationFrame(() => {
    scrollReassertRAFScheduled = false;
    const fns = pendingScrollReasserts;
    pendingScrollReasserts = [];
    fns.forEach((f) => f());
    refreshPointerHover();
  });
}
document.addEventListener(
  "click",
  (e) => {
    const el = e.target.closest(
      "[data-ta], [data-ti], .question-block, .special-section, .standings-sort-btns, .standings-block, .section",
    );
    if (!el) return;
    const sel = el.hasAttribute("data-ta")
      ? `[data-ta="${el.getAttribute("data-ta")}"]`
      : el.hasAttribute("data-ti")
        ? `[data-ti="${el.getAttribute("data-ti")}"]`
        : el.id
          ? "#" + el.id
          : null;
    if (el.closest("#sidebarBody")) lastSBClickAnchorSel = sel;
    else lastClickAnchorSel = sel;
  },
  true,
);
// Track which (ri,qi) combos we've already toasted for Beer Round
let beerRoundToasted = new Set();
// Finish game checklist state (see finishChecklistHtml below); declared this early because the
// first renderAll() runs before the rest of this file has been evaluated.
let finishDone = new Set();
// The team whose row menu is open in the Scores sidebar (by id, so a removed or re-sorted roster
// can't move it to another team). Declared this early for the same reason as finishDone.
let sbMenuTeamId = null;
// Same for the Final Results row menu.
let frMenuTeamId = null;
const FINISH_PHOTOS_URL = "https://form.jotform.com/263015326852050";
const FINISH_CONFIRM_URL = "https://app.jotform.com/261954293403156";
const FINISH_STEPS = [
  { k: "backup", label: "Save a Scoresheet backup (Optional)" },
  { k: "photos", label: "Submit the winners' names and photos" },
  { k: "pdf", label: "Save the Scoresheet" },
  { k: "confirm", label: "Submit your Game Confirmation" },
];


// ============================================================================
// SECTION: RESUME BANNER / NEW GAME / TOUR LAUNCH
// On load, if a saved game exists the host is offered Resume or Start New.
// ============================================================================
// " (Theme Night: Simpsons)" / " (Name That Tune)" / " (Regular Trivia)" for the saved-session banner
// (innerHTML - every host-entered value goes through esc()).
function resumeModeLabel(s) {
  const mode = GAME_MODES.includes(s.meta?.mode) ? s.meta.mode : "regular";
  return (
    " (" +
    gameModeName(mode) +
    (mode === "theme" && s.meta.themeName ? ": " + esc(s.meta.themeName) : "") +
    ")"
  );
}
function resumeBannerText(s) {
  return (
    "Saved session from " +
    esc(s.meta?.date ? isoToMDY(s.meta.date) : "?") +
    " at " +
    esc(s.meta?.location || "(no location)") +
    resumeModeLabel(s) +
    ".<br>Resume or start fresh?"
  );
}
(function () {
  const s = loadSaved();
  if (s) {
    // innerHTML, not textContent: the icon is markup, and a saved location is host-entered
    // free text, so it goes through esc() on the way in.
    document.getElementById("resumeText").innerHTML =
      ICON_ALERT + " " + resumeBannerText(s);
    document.getElementById("resumeBanner").classList.add("show");
  } else {
    gameState = freshState();
    renderAll();
  }
})();

// Keeps --qtimer-h in sync with the real rendered height of the desktop question timer, which
// .scores-list (see styles.css) reserves as bottom padding so the last team row can always
// scroll clear of the timer instead of being permanently stranded behind it. A ResizeObserver
// (not a one-time measurement) because the timer's height isn't fixed — it changes with
// font-size settings and with row-density/text-size changes elsewhere in Settings. Also called
// directly from toggleTimerVisible(): a display:none element reports 0 here, so hiding the
// timer collapses that reserved padding back down instead of leaving a gap behind it.
function syncQtimerH() {
  const qtEl = document.querySelector(".qtimer-desktop");
  if (!qtEl) return;
  document.documentElement.style.setProperty(
    "--qtimer-h",
    qtEl.offsetHeight + "px",
  );
}
(function () {
  const qtEl = document.querySelector(".qtimer-desktop");
  if (!qtEl) return;
  new ResizeObserver(syncQtimerH).observe(qtEl);
  syncQtimerH();
})();

// Keeps --header-h in sync with the real rendered height of .header, which .mini-progress
// (see styles.css) uses on mobile to sit just below it instead of underneath it. A
// ResizeObserver (not a one-time measurement) because the header's height isn't fixed — it
// changes with font-size settings and with the safe-area inset on notched phones.
(function () {
  const headerEl = document.querySelector(".header");
  if (!headerEl) return;
  const sync = () =>
    document.documentElement.style.setProperty(
      "--header-h",
      headerEl.offsetHeight + "px",
    );
  new ResizeObserver(sync).observe(headerEl);
  sync();
})();

function syncLayoutTop() {
  const layoutEl = document.querySelector(".app-layout");
  if (!layoutEl) return;
  document.documentElement.style.setProperty(
    "--layout-top",
    layoutEl.getBoundingClientRect().top + window.scrollY + "px",
  );
}

// Keeps --layout-top in sync with where .app-layout actually starts down the viewport, which is
// what its desktop height subtracts from 100dvh (see the note on .app-layout in styles.css for
// what the hardcoded 60px this replaces got wrong, and why the blank strip it left below the
// layout was reachable by scrolling with the cursor over the Scores column).
//
// One measurement of the panel's own top edge, rather than adding up the heights of the things
// above it: the sticky .header and the Resume banner are what sit there today, but a single
// "where does it begin" number stays right for whatever is ever added, shown or hidden up there,
// with no list to keep in step.
//
// getBoundingClientRect().top + scrollY, not offsetTop, because offsetTop is rounded to a whole
// pixel and this needs the fraction: the header is 46.5px at the default text size, and half a
// pixel of leftover height is enough for the document's rounded-up scrollHeight to exceed the
// viewport and make the page scrollable by 1px again — the exact thing being fixed. Adding
// scrollY makes it the document-relative top, so a measurement taken while the page happens to
// be scrolled (the very state this corrects, on the first pass after load) still reads true.
//
// Observed rather than measured once, for the same reason as --header-h above: the header grows
// with the font-size setting, and the Resume banner appears on load with a saved session and
// disappears on Resume/New Game/dismiss — a display:none toggle, which a ResizeObserver reports
// as a resize to zero. The window listener covers viewport changes that resize nothing being
// observed, and the two together are idempotent: re-running sync with nothing changed writes the
// same value back.
(function () {
  const layoutEl = document.querySelector(".app-layout");
  if (!layoutEl) return;
  const sync = syncLayoutTop;
  const ro = new ResizeObserver(sync);
  // The two things in flow above the panel, and deliberately NOT the panel itself: a
  // ResizeObserver reports size, not position, so observing the panel could not detect it being
  // MOVED anyway — and since its height is what this variable sets, observing it would only feed
  // every write back in as another callback.
  for (const el of [
    document.querySelector(".header"),
    document.getElementById("resumeBanner"),
    document.getElementById("updateBanner"),
    document.getElementById("otherTabBanner"),
  ]) {
    if (el) ro.observe(el);
  }
  window.addEventListener("resize", sync);
  sync();
  // This first sync() can still be measuring a page that hasn't fully settled: the resume
  // banner's own text renders in Inter (font-display:swap) starting from a fallback system font,
  // and the fallback's metrics are narrower per character on every measured case — so the very
  // first paint can wrap the banner's one sentence onto one FEWER line than the webfont it swaps
  // into a few dozen ms later. That swap is a genuine resize of #resumeBanner and the observer
  // above does catch most of them, but the ones that land in the gap between this synchronous
  // sync() call and the observer's own first async callback are missed entirely, leaving
  // --layout-top permanently undershooting the panel's real top by however many lines the swap
  // added — which makes .app-layout (height:calc(100vh - var(--layout-top))) render that many
  // lines TALLER than the viewport actually has room for, and the document becomes scrollable by
  // exactly that overshoot: this is the "I can still scroll down past the bottom" bug. Nothing
  // else in the page re-triggers sync() once that initial race is lost — document.fonts.ready
  // resolves once every @font-face this page declares has actually swapped in, so this adds the
  // one guaranteed re-measurement that closes it, independent of whichever element's resize the
  // observer happened to miss.
  if (document.fonts?.ready) document.fonts.ready.then(sync);
  // Belt-and-braces for the same race from the other end: the window "load" event (all
  // resources, not just fonts, finished) fires after fonts.ready in every case that matters here
  // and costs nothing extra to also resync on, in case something other than a font swap is ever
  // the thing that lands late.
  window.addEventListener("load", sync);
})();

// Keeps --mobile-dock-h in sync with the real rendered height of .mobile-bottom-dock (the peek
// strip + timer docked at the bottom of the screen on mobile). The collapsing scores sheet (see
// .col-right in the mobile media query in styles.css) closes to this height rather than sliding
// fully offscreen, so it visually shrinks down to exactly the docked panel's own size and fades
// out right there instead of a slice of it lingering on top of the now-revealed dock. A
// ResizeObserver (not a one-time measurement) because the dock's height varies with the timer's
// visibility/steppers settings and the safe-area inset on notched phones.
(function () {
  const dockEl = document.getElementById("mobileBottomDock");
  if (!dockEl) return;
  const sync = () =>
    document.documentElement.style.setProperty(
      "--mobile-dock-h",
      dockEl.offsetHeight + "px",
    );
  new ResizeObserver(sync).observe(dockEl);
  sync();
})();

// Closes the banner without picking Resume or New Game — for a host who's about to start the
// tutorial or a practice game instead and just wants it out of the way. The saved session stays
// untouched in storage either way; this only reveals the fresh empty game already sitting in
// gameState (see the top-level IIFE above), same as what's behind the banner until a choice is made.
function dismissResumeBanner() {
  document.getElementById("resumeBanner").classList.remove("show");
  renderAll();
}
function resumeSession() {
  const s = loadSaved();
  if (s) {
    gameState = migrateState(s);
    lastOwnSave = TRStore.getItem(STORAGE_KEY);
  }
  document.getElementById("resumeBanner").classList.remove("show");
  renderAll();
}
// Resets every piece of on-screen board state (sorts, collapsed sections, banter/beer-round
// memory, craft draw) - shared by a new game and by a game-mode change.
function resetBoardUi() {
  finishDone = new Set();
  document.getElementById("exportPrompt")?.classList.remove("show");
  scoreSortMode = "entry";
  randomOrder = null;
  standingsSortMode = { halftime: "entry", final: "entry" };
  standingsRandomOrder = { halftime: null, final: null };
  collapsedStandings = new Set();
  collapsedSections = defaultCollapsedSections();
  collapsedQuestions = new Set();
  collapsedBonusQuestions = new Set();
  collapsedSpecialWagers = new Set();
  teamAlphaSort = undefined;
  teamSortSnapshot = undefined;
  teamGuessSort = false;
  questionSortPending = {};
  beerRoundToasted = new Set();
  adjOpenTeams = new Set();
  sbMenuTeamId = null;
  frMenuTeamId = null;
  clearCraftDrawTimers();
  stopAllDrumAudio();
  craftDrawState = null;
  craftFlowOpen = false;
}
function startNewGame() {
  clearSaved();
  const prevMode = gameMode();
  gameState = freshState();
  gameState.meta.mode = prevMode;
  resetBoardUi();
  document.getElementById("resumeBanner").classList.remove("show");
  renderAll();
}
// js/tutorial.js (the ~1400-line guided-tour engine) is lazy-loaded on first actual use rather
// than a blocking <script> tag — see its own top comment. loadScriptOnce (js/export.js) is the
// exact same fetch-and-cache-the-promise helper already used there for jsPDF/fflate; reused
// here rather than duplicated. Both the Settings > Take the Tour button and the first-run nudge
// card's own button (js/tutorial-firstrun.js) call startTutorial(), not Tutorial.start()
// directly, since Tutorial doesn't exist as a global until this has actually loaded it.
let tutorialLibPromise = null;
function loadTutorialLib() {
  if (!tutorialLibPromise) {
    tutorialLibPromise = Promise.all(["js/tutorial-steps.js", "js/tutorial.js"].map(loadScriptOnce)).catch((err) => {
      tutorialLibPromise = null;
      throw err;
    });
  }
  return tutorialLibPromise;
}
async function startTutorial() {
  // Revolution Rivals has no guided tour yet (Regular's would teach wagers on Q1-4, which Rivals
  // doesn't have), so say so instead of walking a host through the wrong game.
  if (isRivals()) {
    appAlert(
      "The guided tour isn't available for Revolution Rivals yet. Try Example loads a finished sample game, and the FAQ explains the place buttons.",
    );
    return;
  }
  try {
    await loadTutorialLib();
    return await Tutorial.start();
  } catch (e) {
    appAlert(
      "Couldn't load the tutorial — check your connection and try again: " +
        (e && e.message ? e.message : e),
    );
  }
}

// ============================================================================
// SECTION: EVENT LISTENERS + STARTUP: everything from here down wires the page together once it loads
// Drag-to-resize sidebar, keyboard handlers, the question-timer interval, service-worker registration and the update check.
// ============================================================================
// Native <input type="date"> always hands back either a valid ISO date or '' (never a
// half-typed/invalid string), so there's no parsing or validation left to do here — the
// browser's own calendar UI and keyboard navigation replace the old hand-rolled text parser.
function setGameDateISO(v) {
  if (!v) return;
  gameState.meta.date = v;
  autosave();
  renderLeft();
}
document.addEventListener("mousemove", (e) => {
  __lastPointerXY = [e.clientX, e.clientY];
});

// DRAG HANDLE
(function () {
  const handle = document.getElementById("dragHandle"),
    sidebar = document.getElementById("sidebar");
  if (!handle || !sidebar) return;
  let dragging = false,
    startX = 0,
    startW = 0;
  // The limit leaves room for the score race panel (0 wide when hidden) and the scoring column.
  const clampW = (w) => {
    const race = document.getElementById("racePanel")?.offsetWidth || 0;
    const room = window.innerWidth - race - (race ? 306 : 0);
    return Math.max(200, Math.min(window.innerWidth * 0.6, race ? room : w, w));
  };
  function announceWidth() {
    handle.setAttribute("aria-valuenow", String(Math.round(sidebar.offsetWidth)));
  }
  function setWidth(w) {
    sidebar.style.width = clampW(w) + "px";
    TRStore.setItem("trivRev6_sideW", Math.round(clampW(w)));
    announceWidth();
  }
  function resetWidth() {
    sidebar.style.width = "";
    TRStore.removeItem("trivRev6_sideW");
    announceWidth();
  }
  function onDown(e) {
    e.preventDefault();
    dragging = true;
    startX = e.touches ? e.touches[0].clientX : e.clientX;
    startW = sidebar.offsetWidth;
    handle.classList.add("dragging");
    document.body.classList.add("col-resizing");
  }
  function onMove(e) {
    if (!dragging) return;
    let x;
    if (e.touches) {
      if (!e.touches[0]) return; // touch already lifted
      e.preventDefault(); // prevent page scroll fighting the drag
      x = e.touches[0].clientX;
    } else {
      // If mouse button was released outside the window, cancel drag
      if (typeof e.buttons !== "undefined" && e.buttons === 0) {
        onUp();
        return;
      }
      x = e.clientX;
    }
    const delta = startX - x;
    // A plain click (or either half of a double-click) must not pin the automatic width.
    if (!delta && !sidebar.style.width) return;
    sidebar.style.width = clampW(startW + delta) + "px";
  }
  function onUp() {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove("dragging");
    document.body.classList.remove("col-resizing");
    if (sidebar.style.width) TRStore.setItem("trivRev6_sideW", sidebar.offsetWidth);
    announceWidth();
  }
  handle.addEventListener("dblclick", resetWidth);
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 80 : 20;
    // The scoreboard is on the right, so moving the divider left widens it.
    if (e.key === "ArrowLeft") setWidth(sidebar.offsetWidth + step);
    else if (e.key === "ArrowRight") setWidth(sidebar.offsetWidth - step);
    else if (e.key === "Home") setWidth(window.innerWidth);
    else if (e.key === "End") setWidth(0);
    else if (e.key === "Enter") resetWidth();
    else return;
    e.preventDefault();
  });
  handle.addEventListener("mousedown", onDown);
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
  handle.addEventListener("touchstart", onDown, { passive: false });
  document.addEventListener("touchmove", onMove, { passive: false });
  document.addEventListener("touchend", onUp);
  document.addEventListener("touchcancel", onUp); // reset if touch interrupted (notification, etc.)
  const saved = TRStore.getItem("trivRev6_sideW");
  if (saved) sidebar.style.width = saved + "px";
  announceWidth();
})();
bindSheetDrag(document.getElementById("mobileScoresPeek"), true, () => {
  if (!document.getElementById("sidebar")?.classList.contains("open"))
    toggleSidebar();
});
bindSheetDrag(document.getElementById("sheetGrabHandle"), false, () => {
  if (document.getElementById("sidebar")?.classList.contains("open"))
    toggleSidebar();
});

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    const o = document.getElementById("auditOverlay");
    // One press closes one layer: the report, then a question-row menu, then a sidebar row menu, then the scores sheet.
    if (o && o.classList.contains("show")) return closeAudit();
    if (closeTaMenu()) return;
    if (closeSbMenu()) return;
    if (closeFrMenu()) return;
    const sb = document.getElementById("sidebar");
    if (sb && sb.classList.contains("open")) toggleSidebar();
  }
});

/* If real storage is unavailable (opaque origin, e.g. Chrome opened from file://), warn once.
   The app still works for this session but won't autosave or offer Resume after a reload. */
(function () {
  if (TRStore.persistent) return;
  console.warn(
    "[Scorekeeper] Cross-session storage is unavailable (opaque origin). Autosave/Resume and saved preferences are disabled this session. Open this file over http://localhost (e.g. `python3 -m http.server`) or use Firefox to enable persistence.",
  );
  const n = document.createElement("div");
  n.setAttribute("role", "status");
  n.style.cssText =
    "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);max-width:560px;z-index:9999;--tint-alert:#ffaa00;--tint-alert-2:#ffd24d;background:#3a2a00;color:#ffe08a;border:1px solid #7a5a00;border-radius:10px;padding:10px 40px 10px 14px;font:600 12.5px/1.45 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4)";
  n.innerHTML =
    ICON_ALERT +
    ' <b>Autosave is off in this browser.</b> You opened this file directly, so this browser blocks storage. The game works, but it won\u2019t survive a reload. To enable Resume &amp; saved settings, serve it locally (<code style="background:rgba(0,0,0,.3);padding:1px 4px;border-radius:4px">python3 -m http.server</code> then open <code style="background:rgba(0,0,0,.3);padding:1px 4px;border-radius:4px">localhost:8000</code>) or use Firefox.';
  const x = document.createElement("button");
  x.innerHTML = X_ICON_SVG;
  x.setAttribute("aria-label", "Dismiss");
  x.style.cssText =
    "position:absolute;top:6px;right:8px;background:none;border:none;color:#ffe08a;font-size:15px;cursor:pointer;line-height:1;display:flex;align-items:center;justify-content:center;padding:0";
  x.onclick = () => n.remove();
  n.appendChild(x);
  window.addEventListener("DOMContentLoaded", () =>
    document.body.appendChild(n),
  );
  if (document.readyState !== "loading") document.body.appendChild(n);
})();
setInterval(tickQTimer, 200);
(function initQTimer() {
  const p = loadPrefs();
  qtDurationSec = Math.max(
    qtMinSec(),
    Math.min(QT_MAX_SEC, p.qtDurationSec || QT_DEFAULT_SEC),
  );
  syncQtDurationOptions();
  qtTotalMs = qtDurationSec * 1000;
  qtSetDisplayText(fmtQt(qtDurationSec));
  qtSetBar(qtTotalMs);
  renderQtControls();
})();

// Register the service worker so the app keeps working with no signal after it's been opened once.
// Requires http(s)/localhost — silently no-ops under file:// same as the storage warning above.
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

// UPDATE CHECK — checkForUpdate() sets latestVersion (declared up near APP_VERSION at the top of
// the file, not here, despite this being its only real use — applyPrefs() reads it, and runs
// synchronously at load time far earlier than this point in the file; a `let` declared here
// would still be in its temporal dead zone on that first call, throwing "Cannot access
// 'latestVersion' before initialization" the same way this file's own BONUS_Q_STYLE note (near
// the top) describes). Shows the update banner at the top of the page (showUpdateBanner below).
// Fetches version.json (repo root — kept in sync with APP_VERSION, see the note above it) with
// the service worker and every HTTP cache along the way bypassed on purpose: this exists
// specifically to answer "is there a real build newer than the one I'm currently running", and
// the SW's own cache — or a stale HTTP response — answering that question would always say no,
// since it'd just be reporting on itself. cache:"no-store" plus a cache-busting query string is
// belt-and-braces — the query string alone already guarantees the SW's own cache.match() (keyed
// on the exact request) never hits, since version.json was never precached under that exact URL
// to begin with (deliberately not in sw.js's SHELL_FILES).
function showUpdateBanner() {
  const banner = document.getElementById("updateBanner");
  if (!banner) return;
  // Only rewritten on a change, so the re-check on every return to the tab isn't re-announced.
  const msg = "A new version of Scorekeeper (" + latestVersion + ") is ready.";
  const text = document.getElementById("updateText");
  if (text.textContent !== msg) {
    text.textContent = msg;
    announce(msg);
  }
  banner.hidden = false;
  syncLayoutTop();
}
function checkForUpdate() {
  // Returns the chain (nothing at either real call site below awaits it) purely so a test can:
  // callers that only fire-and-forget this are unaffected either way.
  return fetch("version.json?_=" + Date.now(), { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && data.version && data.version !== APP_VERSION) {
        latestVersion = data.version;
        showUpdateBanner();
      }
    })
    .catch(() => {}); // offline, or the venue's own WiFi down — try again next load/foreground
}
checkForUpdate();
// Re-checks when the host switches back to this tab/app after a while away — the one case a
// long-running session (a whole trivia night, easily hours) would otherwise never see a build
// that shipped after it opened, since nothing else re-runs this.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkForUpdate();
  syncWakeLock();
});

// Sync the Settings controls to the saved prefs once on load. applyPrefs had only ever been
// reached through renderAll(), so before the first render every control in the panel still showed
// the default baked into index.html — Row Density reading "Normal" while set to compact, Timer
// Pulse reading "Shown" while switched off, and the crossfade slider sitting at 1.2s whatever it
// had been dragged to. The values were saved correctly the whole time; only the panel was stale.
// The IIFE near the top of this file handles the root-element attributes early to avoid a flash;
// this handles the panel's own widgets, which need the DOM to exist.
// The Game Mode picker's pictograph (syncGameModeSelect) used to be filled only by renderAll(), so on
// a fresh load it stayed blank for Regular trivia until the mode was switched.
const initialSettingsSync = () => {
  applyPrefs();
  syncGameModeSelect();
};
if (document.readyState === "loading")
  window.addEventListener("DOMContentLoaded", initialSettingsSync);
else initialSettingsSync();

// Mark this page's audio as mixable before anything can play. Deliberately at load and not inside
// the drumroll tap: it has to be in force ahead of the first play to have any effect, and unlike
// building or priming an audio element it takes nothing from the device's audio session.
useAmbientAudioSession();
// The first measurement of the name column can happen before the web font has loaded; measure again
// once it has. Lives here, not next to fitNameColumn in js/render.js, because the callback reads
// gameState (declared in this file) and fonts.ready can resolve between two <script> tags.
document.fonts?.ready.then(() => fitNameColumn());
