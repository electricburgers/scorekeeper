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

   Rough order of this file, top to bottom:
     - Constants + saved PREFERENCES (theme, text size, toggles)  -> loadPrefs/savePrefs/applyPrefs
     - Game-mode switching (Regular / Theme Night / Name That Tune)
     - The global `gameState` and UI-only state (which sections are collapsed, sort order)
     - Resume banner, new game, tutorial launch
     - STANDINGS + FINAL RESULTS rendering
     - renderAll() / renderLeft(): builds the big left-hand column (event details, teams,
       4 rounds of questions, bonus, halftime, final, craft prize, export)
     - Per-question / bonus / special-wager renderers (renderWQ, renderBQ, renderSpecialWager)
     - The sidebar scoreboard (renderSB, buildScores)
     - Team management + the score-changing actions (cycleW, markAll, setB, setHW...)
     - Event listeners (drag-to-resize, keyboard) and STARTUP code at the very bottom

   Tip for reading: search for 'function renderLeftBody' first; it is the heart of the page.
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
const APP_VERSION = "v23.67"; // #Version Number — bump this manually when you release a new build
const APP_VERSION_DATE = "Dec 5, 2026 1:47 PM"; // #Version Date — bump alongside APP_VERSION so folks can spot a stale build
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

// ============================================================================
// SECTION: PREFERENCES: theme, text size and toggles saved separately from the game
// loadPrefs() reads them from storage, savePrefs() writes them, applyPrefs() pushes them onto the page (CSS attributes + button labels).
// ============================================================================
function loadPrefs() {
  const raw = TRStore.getItem(PREFS_KEY);
  if (prefsCache && raw === prefsCacheRaw) return { ...prefsCache };
  prefsCacheRaw = raw;
  try {
    if (raw) {
      const p = JSON.parse(raw);
      // "hc-dark"/"hc-light" ("hc" for high contrast, from back when that was a separate,
      // optional theme rather than the only one) were the stored values every real returning
      // visitor's browser has under this key as of the rename that dropped the prefix — without
      // them listed here too, a real saved "hc-light" preference would fail the now-current
      // ["dark","light"] check above and fall through to the wrong branch below (anything not
      // recognized as light-ish defaults dark), flipping actual visitors from Light to Dark the
      // first time they load the renamed build. "light"/"bw" predate that and are kept for the
      // same reason, one rename further back.
      if (!["dark", "light"].includes(p.theme))
        p.theme = ["light", "bw", "hc-light"].includes(p.theme)
          ? "light"
          : "dark";
      if (p.sizeIndex == null) p.sizeIndex = DEFAULT_SI;
      if (!p.density) p.density = "normal";
      if (p.settingsOpen == null) p.settingsOpen = false;
      if (p.stripeLevel == null) p.stripeLevel = 1;
      if (p.cbMode == null) p.cbMode = p.colorblind ? 1 : 0;
      if (!p.craftDrawSeconds) p.craftDrawSeconds = 6;
      if (p.showAdjustments == null) p.showAdjustments = false;
      if (p.advancedOpen == null) p.advancedOpen = false;
      if (p.unlockEventDetails == null) p.unlockEventDetails = false;
      // qtDurationSec replaces the old whole-minutes-only qtDurationMin now that the base
      // duration is set from a 30-second-increment dropdown in Settings — migrate an existing
      // saved qtDurationMin rather than resetting it.
      if (!p.qtDurationSec)
        p.qtDurationSec = p.qtDurationMin ? p.qtDurationMin * 60 : 180;
      if (p.showTimer == null) p.showTimer = true;
      if (p.showTimerSteppers == null) p.showTimerSteppers = false;
      if (p.timerPulse == null) p.timerPulse = true;
      if (p.craftManualEnd == null) p.craftManualEnd = false;
      if (p.craftFadeSec == null) p.craftFadeSec = CRAFT_FADE_DEFAULT;
      if (p.craftSoundTest == null) p.craftSoundTest = false;
      if (p.qResultToggle == null) p.qResultToggle = false;
      if (p.keepAwake == null) p.keepAwake = true;
      if (p.lockTwoTeams == null) p.lockTwoTeams = false;
      prefsCache = p;
      return { ...p };
    }
  } catch (e) {}
  prefsCache = {
    theme: "dark",
    sizeIndex: DEFAULT_SI,
    density: "normal",
    settingsOpen: false,
    stripeLevel: 1,
    cbMode: 0,
    craftDrawSeconds: 6,
    showAdjustments: false,
    advancedOpen: false,
    unlockEventDetails: false,
    qtDurationSec: 180,
    showTimer: true,
    showTimerSteppers: false,
    timerPulse: true,
    craftManualEnd: false,
    craftFadeSec: CRAFT_FADE_DEFAULT,
    craftSoundTest: false,
    qResultToggle: false,
    keepAwake: true,
    lockTwoTeams: false,
    showProgressBar: false,
  };
  return { ...prefsCache };
}
function savePrefs(p) {
  TRStore.setItem(PREFS_KEY, JSON.stringify(p));
  // Invalidates the cache rather than seeding it directly from `p`: almost every caller passes
  // an already-migrated object (loadPrefs()'s own return value, mutated in place), but
  // loadPrefsFromFile (js/storage.js) calls savePrefs() with a raw uploaded blob that hasn't
  // been through loadPrefs()'s migration/backfill checks at all — caching that shape directly
  // would let an old exported prefs file's missing fields/legacy theme values leak straight
  // through instead of getting backfilled. Setting prefsCache to null just makes the next
  // loadPrefs() call do one real read+migrate, same as it always has; the cache only ever
  // exists to skip repeat re-parses BETWEEN saves; it was never meant to skip the one right
  // after this.
  prefsCache = null;
}
// NOTE: applyPrefs() deliberately does NOT skip its own work when `p` matches the last call —
// unlike renderLeft()/renderSB()'s no-op-write skip (v19.52), this function is used as an
// idempotent RESYNC utility, not just a derive-from-state renderer: tests (and real call sites)
// rely on calling it redundantly to restore these elements' DOM state after something else
// mutated them directly, prefs unchanged or not (see "Settings round-trip" in
// tests/js-behavior.test.js, which deliberately clobbers the DOM then calls applyPrefs() again
// expecting a full resync). A "skip when prefs match last time" cache was tried here and
// reverted for exactly that reason — it left a directly-mutated element unfixed whenever prefs
// genuinely hadn't changed, which is the one case this function most needs to still cover.
function applyPrefs() {
  const p = loadPrefs();
  // data-theme set BEFORE applyIconStyle below: ICON_DONE's own emoji picks between ✔️/☑️ by
  // reading data-theme off the DOM (see applyIconStyle), so the new theme has to already be
  // live on <html> the moment that read happens — otherwise a theme change made in the same tick
  // this runs (setTheme calls applyPrefs synchronously) would apply icons for the THEME BEING
  // LEFT rather than the one being switched to.
  document.documentElement.setAttribute("data-theme", p.theme);
  // Before the theme toggle's innerHTML write below reads THEME_ICON_SUN/MOON (and every other
  // ICON_* use further down this function and in renderAll()), so a saved "emoji" preference is
  // already in effect for the very first paint instead of flashing the pictograph first.
  applyIconStyle(p.iconStyle === "emoji" ? "emoji" : "pictograph");
  const dn = p.density || "normal";
  if (dn === "normal") document.documentElement.removeAttribute("data-density");
  else document.documentElement.setAttribute("data-density", dn);
  const tb = document.getElementById("themeToggle");
  if (tb) {
    // Pictograph style: the sun/moon sits beside the button (Game Mode row's layout); Emoji style keeps
    // the emoji inside the button, since an emoji that size would look out of place.
    const emoji = p.iconStyle === "emoji";
    const ti = document.getElementById("themeIcon");
    const themeIcon = p.theme === "light" ? THEME_ICON_SUN : THEME_ICON_MOON;
    if (ti) ti.innerHTML = emoji ? "" : themeIcon;
    tb.innerHTML = (emoji || !ti ? themeIcon + " " : "") + (p.theme === "light" ? "Light" : "Dark");
  }
  const cbm = p.cbMode || 0;
  if (cbm) document.documentElement.setAttribute("data-cb", String(cbm));
  else document.documentElement.removeAttribute("data-cb");
  setCvSelectDisplay(String(cbm));
  const si = Math.max(
    0,
    Math.min(FONT_SIZES.length - 1, p.sizeIndex ?? DEFAULT_SI),
  );
  document.documentElement.style.fontSize = FONT_SIZES[si] + "px";
  fitNameColumn();
  const sr = document.getElementById("sizeResetBtn");
  if (sr) sr.textContent = si === DEFAULT_SI ? "A" : FONT_SIZES[si] + "px";
  const dt = document.getElementById("densityToggle");
  if (dt) dt.textContent = DENSITY_LABELS[dn] || "Normal";
  const panel = document.getElementById("settingsPanel");
  if (panel) panel.classList.toggle("settings-visible", !!p.settingsOpen);
  document
    .getElementById("settingsBackdrop")
    ?.classList.toggle("show", !!p.settingsOpen);
  const stb = document.getElementById("settingsToggleBtn");
  if (stb) {
    stb.classList.toggle("active", !!p.settingsOpen);
  }
  const sl = p.stripeLevel ?? 0;
  if (sl === 0) document.documentElement.removeAttribute("data-stripe");
  else document.documentElement.setAttribute("data-stripe", String(sl));
  const slt = document.getElementById("stripeToggle");
  if (slt) slt.textContent = STRIPE_LABELS[sl] || "Subtle";
  const pbt = document.getElementById("progressBarToggle");
  if (pbt) {
    pbt.classList.toggle("active", !!p.showProgressBar);
    pbt.textContent = p.showProgressBar ? "Shown" : "Hidden";
  }
  const ltt = document.getElementById("lockTeamsToggle");
  if (ltt) {
    const lm = lockMode();
    ltt.classList.toggle("active", lm !== "one");
    ltt.textContent = { one: "1 team", two: "2 teams", most: "All but 1", most3: "All but 3" }[lm];
  }
  const adt = document.getElementById("adjToggle");
  if (adt) {
    adt.classList.toggle("active", !!p.showAdjustments);
    adt.textContent = p.showAdjustments ? "Shown" : "Hidden";
  }
  const advBtn = document.getElementById("advToggleBtn"),
    advGroup = document.getElementById("advancedGroup");
  if (advBtn && advGroup) {
    advBtn.classList.toggle("open", !!p.advancedOpen);
    advBtn.setAttribute("aria-expanded", String(!!p.advancedOpen));
    advGroup.classList.toggle("open", !!p.advancedOpen);
  }
  const unlockToggle = document.getElementById("unlockEventDetailsToggle");
  if (unlockToggle) {
    unlockToggle.classList.toggle("active", !!p.unlockEventDetails);
    unlockToggle.textContent = p.unlockEventDetails ? "Unlocked" : "Locked";
  }
  const timerToggle = document.getElementById("timerVisibleToggle");
  if (timerToggle) {
    timerToggle.classList.toggle("active", !!p.showTimer);
    timerToggle.textContent = p.showTimer ? "Shown" : "Hidden";
  }
  if (p.showTimer)
    document.documentElement.removeAttribute("data-timer-hidden");
  else document.documentElement.setAttribute("data-timer-hidden", "1");
  // Both rows below configure the timer widget itself — Timer Stepper Buttons decides whether IT
  // shows -30/+30 nudges, Timer Pulse decides whether IT flashes — so neither means anything with
  // Timer Widget off, same reasoning as Drumroll Crossfade needing Manual Drumroll Control on.
  const steppersRow = document.getElementById("timerSteppersRow");
  if (steppersRow) steppersRow.style.display = p.showTimer ? "" : "none";
  const pulseRow = document.getElementById("timerPulseRow");
  if (pulseRow) pulseRow.style.display = p.showTimer ? "" : "none";
  const stepperToggle = document.getElementById("timerSteppersToggle");
  if (stepperToggle) {
    stepperToggle.classList.toggle("active", !!p.showTimerSteppers);
    stepperToggle.textContent = p.showTimerSteppers ? "Shown" : "Hidden";
  }
  if (p.showTimerSteppers)
    document.documentElement.setAttribute("data-timer-steppers", "1");
  else document.documentElement.removeAttribute("data-timer-steppers");
  const pulseToggle = document.getElementById("timerPulseToggle");
  if (pulseToggle) {
    pulseToggle.classList.toggle("active", !!p.timerPulse);
    pulseToggle.textContent = p.timerPulse ? "Shown" : "Hidden";
  }
  if (p.timerPulse)
    document.documentElement.removeAttribute("data-timer-no-pulse");
  else document.documentElement.setAttribute("data-timer-no-pulse", "1");
  const fadeRange = document.getElementById("craftFadeRange");
  if (fadeRange) {
    fadeRange.value = String(craftFadeSec());
    previewCraftFadeSec(fadeRange.value);
  }
  const keepAwakeBtn = document.getElementById("keepAwakeBtn");
  if (keepAwakeBtn) {
    keepAwakeBtn.classList.toggle("active", !!p.keepAwake);
    keepAwakeBtn.textContent = p.keepAwake ? "On" : "Off";
  }
  const qResultToggle = document.getElementById("qResultToggleBtn");
  if (qResultToggle) {
    qResultToggle.classList.toggle("active", !!p.qResultToggle);
    qResultToggle.textContent = p.qResultToggle ? "On" : "Off";
  }
  const manualEndToggle = document.getElementById("craftManualEndToggle");
  if (manualEndToggle) {
    manualEndToggle.classList.toggle("active", !!p.craftManualEnd);
    manualEndToggle.textContent = p.craftManualEnd ? "On" : "Off";
  }
  // The crossfade length only ever matters once Manual Drumroll Control is on — it's Stop
  // Drumroll's own fade-out duration, and that button doesn't exist until manual control does —
  // so the row stays hidden rather than sitting there configuring a feature that isn't active.
  const crossfadeRow = document.getElementById("drumCrossfadeRow");
  if (crossfadeRow) crossfadeRow.style.display = p.craftManualEnd ? "" : "none";
  // Same reasoning as the crossfade row above: Sound Test Buttons is a Manual Drumroll Control
  // companion setting, so it stays hidden until that's on rather than sitting there configuring
  // a row the host hasn't opted into yet.
  const soundTestRow = document.getElementById("soundTestRow");
  if (soundTestRow) soundTestRow.style.display = p.craftManualEnd ? "" : "none";
  const soundTestToggle = document.getElementById("craftSoundTestToggle");
  if (soundTestToggle) {
    soundTestToggle.classList.toggle("active", !!p.craftSoundTest);
    soundTestToggle.textContent = p.craftSoundTest ? "Shown" : "Hidden";
  }
  const vl = document.getElementById("versionLabel");
  if (vl) {
    vl.textContent = "Scorekeeper " + APP_VERSION + " · " + APP_VERSION_DATE;
  }
  const qts = document.getElementById("qtDurationSelect");
  if (qts && document.activeElement !== qts) qts.value = p.qtDurationSec;
}
// Forces a genuinely fresh load: a plain reload can still be answered from sw.js's cache.
async function forceReloadApp() {
  // The offline copy is about to be deleted, so first make sure the server can be reached.
  const online = await fetch("version.json?_=" + Date.now(), { cache: "no-store" })
    .then((r) => r.ok)
    .catch(() => false);
  if (!online) {
    appAlert("Can\u2019t reach the server. Check your connection, then try again.");
    return;
  }
  // Every change is already autosaved, so only a pending debounced write needs flushing. Never call
  // autosave() here: while a saved session is still waiting on Resume, gameState is a blank game
  // and saving it would overwrite that session.
  try {
    flushAutosave();
  } catch (e) {}
  try {
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    if ("serviceWorker" in navigator)
      await Promise.all((await navigator.serviceWorker.getRegistrations()).map((r) => r.unregister()));
  } catch (e) {}
  const u = new URL(location.href);
  u.searchParams.set("reload", Date.now());
  location.replace(u.toString());
}

// ============================================================================
// SECTION: SETTINGS-PANEL ACTIONS: each toggle*/set* below flips one preference, saves it and refreshes the page
// They all follow the same recipe: change the pref -> savePrefs -> applyPrefs/renderAll.
// ============================================================================
function setTheme(t) {
  if (!["dark", "light"].includes(t)) t = "dark";
  const p = loadPrefs();
  p.theme = t;
  savePrefs(p);
  applyPrefs();
  // ICON_DONE's own emoji depends on theme now (see applyIconStyle), so a theme change has to
  // rebuild every already-rendered Done badge/mini-progress banner, not just flip CSS variables
  // the way every other theme-driven visual in this app can get away with — renderAll() re-reads
  // the ICON_DONE applyPrefs above just updated, the same order setIconStyle already uses
  // (applyIconStyle direct, then renderAll) so this isn't a new pattern, just the same one theme
  // changes hadn't needed before.
  renderAll();
}
function toggleTheme() {
  const p = loadPrefs();
  setTheme(p.theme === "dark" ? "light" : "dark");
}
function toggleProgressBar() {
  const p = loadPrefs();
  p.showProgressBar = !p.showProgressBar;
  savePrefs(p);
  applyPrefs();
  renderLeft();
}
// Settings > Advanced > Scoring > Unlock Next Question: how many teams must be scored on a question
// before the next question / bonus unlocks (1, 2, all active teams but one, or all but three: the default). See lockTeamsNeeded().
function toggleLockTeams() {
  const p = loadPrefs();
  p.lockMode = { one: "two", two: "most", most: "most3", most3: "one" }[lockMode()];
  delete p.lockTwoTeams;
  savePrefs(p);
  applyPrefs();
  renderAll();
}
function toggleAdjSetting() {
  const p = loadPrefs();
  p.showAdjustments = !p.showAdjustments;
  savePrefs(p);
  applyPrefs();
  renderLeft();
}
function toggleAdvancedSettings() {
  const p = loadPrefs();
  p.advancedOpen = !p.advancedOpen;
  savePrefs(p);
  const group = document.getElementById("advancedGroup");
  const animate = typeof group.animate === "function" && !prefersReducedMotion();
  // A second tap mid-slide: finish the first one off before measuring.
  if (group.endSlide) group.endSlide();
  const openH = animate && !p.advancedOpen ? group.getBoundingClientRect().height : 0;
  toggleClassPreserveScroll(
    document.getElementById("settingsPanel"),
    document.getElementById("advToggleBtn"),
    () => {
      applyPrefs();
      // Closing: keep the group visible while it slides shut.
      if (openH) group.style.display = "grid";
    },
  );
  if (!animate) return;
  const full = { height: (p.advancedOpen ? group.getBoundingClientRect().height : openH) + "px", opacity: 1 };
  const shut = { height: "0px", opacity: 0 };
  group.style.overflow = "clip";
  const anim = group.animate(p.advancedOpen ? [shut, full] : [full, shut], {
    duration: 220,
    easing: "ease",
  });
  group.endSlide = () => {
    group.endSlide = null;
    group.style.display = "";
    group.style.overflow = "";
    anim.cancel();
  };
  const end = group.endSlide;
  anim.onfinish = () => {
    if (group.endSlide === end) end();
  };
}
// Final-score guess entry. Anything outside 1..max (0, negatives, too high, decimals, junk) is
// rejected: the box snaps back to the team's previous guess and the user is told the range.
function setGuess(i, input) {
  const t = gameState.teams[i];
  const raw = String(input.value).trim();
  if (raw === "") {
    t.scoreGuess = "";
  } else {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > guessLimit()) {
      input.value = t.scoreGuess === "" || t.scoreGuess == null ? "" : t.scoreGuess;
      appAlert(`Guess must be a whole number from 1 to ${guessLimit()}.`);
      return;
    }
    t.scoreGuess = n;
  }
  autosave();
  renderLeft();
}

// True when switching modes would throw something away: any answer or wager scored, or a team
// guess / extra / Craft Prize result entered. Team names and Event Details don't count - they
// carry across a mode change.
function hasBoardData() {
  if (checkGameStarted()) return true;
  if (gameState.craftPrizeWinner != null) return true;
  return gameState.teams.some(
    (t) =>
      (t.scoreGuess !== "" && t.scoreGuess != null) ||
      t.njcb ||
      t.bonusItem ||
      t.adjustment ||
      t.craftPrize,
  );
}

// ============================================================================
// SECTION: GAME MODE: Regular Trivia / Theme Night / Name That Tune
// Switching modes resets scores (after a confirm), because each mode has different rounds and wagers.
// ============================================================================
// Settings > Game Mode. The mode lives on the game (meta.mode) rather than in prefs so it travels
// with a saved/exported game. Every mode has its own round layout, wager sets and guess range, so
// switching WIPES the board (scores, wagers, guesses, extras, Craft Prize) instead of carrying
// numbers across that mean something else in the new mode; Event Details and team names stay.
// Asks first when there is anything to lose. Resolves true when the mode changed.
async function setGameMode(mode) {
  const from = gameMode();
  if (!GAME_MODES.includes(mode) || mode === from) {
    syncGameModeSelect();
    return false;
  }
  if (
    hasBoardData() &&
    !(await appConfirm(
      "Switch from " +
        gameModeName(from) +
        " to " +
        gameModeName(mode) +
        "? This erases every score, wager, guess and bonus entered so far - the rounds and point values are different in each mode. Event Details and team names are kept. This can't be undone.",
      { okLabel: "Switch and erase", danger: true },
    ))
  ) {
    syncGameModeSelect();
    return false;
  }
  const next = freshState();
  // Same game night, new board: keep the game's identity and each team's id/notes so a file saved
  // before the switch and one saved after are recognisably the same game. The clock restarts with
  // the wiped scores.
  next.meta = { ...gameState.meta, mode, themeName: "", startedAt: "", endedAt: "" };
  next.gameId = gameState.gameId;
  next.createdAt = gameState.createdAt;
  next.ext = gameState.ext;
  next.teams = gameState.teams.map((t) => {
    const n = freshTeam(t.name);
    n.id = t.id;
    n.notes = t.notes;
    n.paused = !!t.paused;
    return n;
  });
  gameState = next;
  resetBoardUi();
  autosave();
  renderAll();
  return true;
}
// What the Game Mode dropdown's tooltip says about each mode.
const MODE_BLURBS = {
  regular: "4 rounds, a multi-part bonus in Rounds 1 and 3, halftime and final wagers",
  theme: "3 rounds, each ending in a bonus wager, with a Theme Name",
  tune: "4 rounds of music questions, each ending in a bonus wager (perfect score 126)",
  rivals: "4 rounds scored by survey place (#1 = 10, #2 = 7, #3 = 4), each ending in a wager on the #1 answer (perfect score 210)",
};
// Everything that tells the host which mode they are in, refreshed on every render: the dropdown
// and its pictograph, the accent colour (data-mode on <html>), the tab title, the Scores heading
// and the Settings tooltips.
const MODE_EMOJI = { regular: "🎯", theme: "🎭", tune: "🎵", rivals: "⚔️" };
function syncGameModeSelect() {
  const mode = gameMode(),
    name = gameModeName();
  document.documentElement.setAttribute("data-mode", mode);
  document.title = mode === "rivals" ? name : "Scorekeeper - " + name;
  // Revolution Rivals changes the window title only; the header logo stays "Score Keeper".
  const setText = (id, t) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== t) el.textContent = t;
  };
  const setTitle = (id, t) => document.getElementById(id)?.setAttribute("title", t);
  setText("scoresHeading", "Scores - " + name);
  setTitle(
    "gameModeSelect",
    name + ": " + MODE_BLURBS[mode] + ". Changing the mode erases the current scores.",
  );
  setTitle("tryExampleBtn", "Load a completed sample " + name + " game so you can explore the app");
  setTitle(
    "takeTourBtn",
    "A guided practice run through a full " + name + " game with 5 fake teams \u2014 nothing here touches your real session",
  );
  // A native <select> can only hold text in its options, so the two icon styles are done two ways:
  // Emoji mode puts the platform emoji in each option's text; Pictograph mode keeps the options
  // plain and shows the drawn pictograph in the span beside the select.
  const emoji = loadPrefs().iconStyle === "emoji";
  const sel = document.getElementById("gameModeSelect");
  if (sel) {
    [...sel.options].forEach((o) => {
      const t = (emoji ? MODE_EMOJI[o.value] + " " : "") + gameModeName(o.value);
      if (o.textContent !== t) o.textContent = t;
    });
    sel.value = mode;
  }
  const icon = document.getElementById("gameModeIcon");
  if (icon)
    icon.innerHTML = emoji
      ? ""
      : { regular: ICON_MODE_REGULAR_PICT, theme: ICON_MODE_THEME_PICT, tune: ICON_MODE_TUNE_PICT, rivals: ICON_MODE_RIVALS_PICT }[mode];
}
function toggleUnlockEventDetails() {
  const p = loadPrefs();
  p.unlockEventDetails = !p.unlockEventDetails;
  savePrefs(p);
  applyPrefs();
  renderLeft();
}
function toggleTimerVisible() {
  const p = loadPrefs();
  p.showTimer = !p.showTimer;
  savePrefs(p);
  applyPrefs();
  syncQtimerH();
}
function toggleTimerSteppers() {
  const p = loadPrefs();
  p.showTimerSteppers = !p.showTimerSteppers;
  savePrefs(p);
  applyPrefs();
  syncQtimerH();
}
function toggleTimerPulse() {
  const p = loadPrefs();
  p.timerPulse = !p.timerPulse;
  savePrefs(p);
  applyPrefs();
}
function toggleKeepAwake() {
  const p = loadPrefs();
  p.keepAwake = !p.keepAwake;
  savePrefs(p);
  applyPrefs();
  syncWakeLock();
}
function toggleQResultButtons() {
  const p = loadPrefs();
  p.qResultToggle = !p.qResultToggle;
  savePrefs(p);
  applyPrefs();
  renderAll();
}
function toggleCraftManualEnd() {
  const p = loadPrefs();
  p.craftManualEnd = !p.craftManualEnd;
  savePrefs(p);
  applyPrefs();
  renderLeft();
}
function toggleCraftSoundTest() {
  const p = loadPrefs();
  p.craftSoundTest = !p.craftSoundTest;
  savePrefs(p);
  applyPrefs();
  renderLeft();
}
// Drumroll fade-out length, in seconds — the Settings slider's range and its default.
const CRAFT_FADE_MIN = 0.2;
const CRAFT_FADE_MAX = 3;
const CRAFT_FADE_DEFAULT = 1.2;
function craftFadeSec() {
  const v = parseFloat(loadPrefs().craftFadeSec);
  if (!isFinite(v)) return CRAFT_FADE_DEFAULT;
  return Math.max(CRAFT_FADE_MIN, Math.min(CRAFT_FADE_MAX, Math.round(v * 10) / 10));
}
// Live readout while the slider is being dragged. Deliberately does not rebuild the clip —
// re-rendering a multi-hundred-KB WAV on every pointer move would stutter the drag for nothing,
// since the value isn't committed until release.
function previewCraftFadeSec(v) {
  const el = document.getElementById("craftFadeVal");
  if (el) el.textContent = parseFloat(v).toFixed(1) + "s";
}
// Committed on release. Rebuilds the clip at the new length and re-arms the cue if one is already
// loaded, so the next "Stop Drumroll" uses it. Deliberately does NOT create a cue element if none
// exists — that needs a user gesture on the drumroll button and would claim the iOS audio session
// from a Settings slider, which is exactly what the AUDIO POLICY forbids. The next draw picks the
// new length up on its own.
function setCraftFadeSec(v) {
  const p = loadPrefs();
  p.craftFadeSec = Math.max(
    CRAFT_FADE_MIN,
    Math.min(CRAFT_FADE_MAX, Math.round(parseFloat(v) * 10) / 10),
  );
  savePrefs(p);
  applyPrefs();
}
function setCbMode(v) {
  const p = loadPrefs();
  p.cbMode = parseInt(v, 10) || 0;
  savePrefs(p);
  applyPrefs();
}

// Thin, page-named wrappers around js/shared-ui.js's sharedToggleCvMenu/sharedCloseCvMenu/
// sharedSetCvSelectDisplay — same widget, same markup, same positioning logic as the FAQ's own
// #faqCvSelect, so the actual implementation lives there once instead of as two independently
// hand-maintained copies (see that file's own top comment for why). Kept as same-named
// functions here rather than calling the shared ones directly from index.html's onclick=""
// attributes, so nothing in the markup had to change for this.
function closeCvMenu() {
  sharedCloseCvMenu("cbSelect");
}
function toggleCvMenu(e) {
  sharedToggleCvMenu(e, "cbSelect");
}
function selectCvOption(li, v) {
  setCvSelectDisplay(v);
  closeCvMenu();
  setCbMode(v);
}
function setCvSelectDisplay(v) {
  sharedSetCvSelectDisplay("cbSelect", v);
}
document.addEventListener("click", (e) => {
  // .cv-select-menu is checked separately from .cv-select: while open the menu is a child of
  // <body>, so it is no longer inside .cv-select for closest() to find.
  if (!e.target.closest(".cv-select") && !e.target.closest(".cv-select-menu"))
    closeCvMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeCvMenu();
});
// The menu is now position:fixed (placed against the viewport, not the Settings panel — see
// .cv-select-menu's CSS comment), so it no longer scrolls along with the button that opened it.
// Close it on scroll rather than let it drift away from — or overlap — its own button. Capture
// phase is required: scroll doesn't bubble, and .settingsPanel/.settings-panel-body, not
// document, are what actually receive it.
document.getElementById("settingsPanel")?.addEventListener(
  "scroll",
  closeCvMenu,
  true,
);
function toggleDensity() {
  const p = loadPrefs();
  const ci = DENSITIES.indexOf(p.density || "normal");
  p.density = DENSITIES[(ci + 1) % DENSITIES.length];
  savePrefs(p);
  applyPrefs();
}
function toggleStripe() {
  const p = loadPrefs();
  const ci = STRIPE_LEVELS.indexOf(p.stripeLevel ?? 0);
  p.stripeLevel = STRIPE_LEVELS[(ci + 1) % STRIPE_LEVELS.length];
  savePrefs(p);
  applyPrefs();
}
function adjustFontSize(d) {
  const p = loadPrefs();
  if (d === 0) p.sizeIndex = DEFAULT_SI;
  else
    p.sizeIndex = Math.max(
      0,
      Math.min(FONT_SIZES.length - 1, (p.sizeIndex ?? DEFAULT_SI) + d),
    );
  savePrefs(p);
  applyPrefs();
}
function toggleSettings() {
  const p = loadPrefs();
  p.settingsOpen = !p.settingsOpen;
  savePrefs(p);
  applyPrefs();
}
// Closing the panel by removing its "settings-visible" class alone doesn't stick — settingsOpen
// is a persisted pref, and every renderAll() calls applyPrefs(), which re-reads that pref and
// re-shows the panel on the very next render if it's still true. Loading a saved/sample game
// (below) needs the pref itself flipped, not just the DOM, or the panel pops back open the
// moment the next score is entered and renderAll() fires.
function closeSettingsPanel() {
  const p = loadPrefs();
  if (p.settingsOpen) {
    p.settingsOpen = false;
    savePrefs(p);
  }
  applyPrefs();
}

(function () {
  const p = loadPrefs();
  document.documentElement.setAttribute("data-theme", p.theme);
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
let collapsedSections = new Set([
  "sec-r1",
  "sec-r2",
  "sec-r3",
  "sec-r4",
  "sec-craftprize",
  "sec-export",
]);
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
  const swaps = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === prevParts[i]) continue;
    // A plain <div> in THIS document, not a <template>: template contents live in an inert
    // document, and inline onclick="" handlers on nodes parsed there don't survive the move.
    const box = document.createElement("div");
    box.innerHTML = parts[i];
    if (box.childElementCount !== 1) {
      m.innerHTML = full;
      return;
    }
    swaps.push([i, box.firstElementChild]);
  }
  swaps.forEach(([i, el]) => {
    const live = m.children[i];
    if (keepId && live.id === keepId) syncSortButtons(live, el);
    else live.replaceWith(el);
  });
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
  if (s) gameState = migrateState(s);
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
  collapsedSections = new Set([
    "sec-r1",
    "sec-r2",
    "sec-r3",
    "sec-r4",
    "sec-craftprize",
    "sec-export",
  ]);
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
    tutorialLibPromise = loadScriptOnce("js/tutorial.js").catch((err) => {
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
// SECTION: STANDINGS + FINAL RESULTS: the halftime/final tables and the end-of-night summary
// Sort modes (entry order, shuffled, ascending, descending) exist so the host can reveal winners dramatically.
// ============================================================================
// PRIZES (Event Details): meta.prizes[i] is the prize for place i+1. 1st-3rd always show; "Add prize"
// adds 4th, 5th, ... and each extra line has a remove button. All optional.
function prizeFieldsHtml() {
  const PRIZE_EXAMPLES = ["$25 gift card", "$15 gift card", "$10 gift card"];
  const PRIZE_HINT = "Displays in Final Results";
  const pr = gameState.meta.prizes || [];
  const n = Math.max(3, pr.length);
  let h = "";
  for (let i = 0; i < n; i++) {
    const lbl = ordinal(i + 1) + " place prize";
    h += `<div class="prize-row prize-c${(i % 5) + 1} full"><div class="field" title="${PRIZE_HINT}"><label>${ICON_GIFT} ${lbl}</label><input type="text" maxlength="${FIELD_MAX.prize}" aria-label="${lbl}" title="${PRIZE_HINT}" value="${esc(pr[i] || "")}" placeholder="e.g., ${PRIZE_EXAMPLES[Math.min(i, 2)]}" onchange="setPrize(${i},this.value)"></div>${i >= 3 ? `<button class="btn prize-remove" type="button" aria-label="Remove ${lbl}" title="Remove ${lbl}" onclick="removePrize(${i})">${X_ICON_SVG}</button>` : ""}</div>`;
  }
  h += `<div class="field full prize-actions"><button class="btn" type="button" onclick="addPrize()" ${n >= MAX_PRIZES ? "disabled" : ""}><span class="add-plus" aria-hidden="true">+</span> Add prize</button></div>`;
  return h;
}
// The place's prize, then "CB Prize" when the team won the craft beer drawing (like any other prize).
function prizeLineHtml(place, ti) {
  const p = ((gameState.meta.prizes || [])[place - 1] || "").trim();
  const cb = gameState.teams[ti] && gameState.teams[ti].craftPrize;
  return (
    (p ? `<div class="fr-prize prize-c${((place - 1) % 5) + 1}">${ICON_GIFT}<span>${esc(p)}</span></div>` : "") +
    (cb ? `<div class="fr-prize">${ICON_BEER}<span>CB Prize</span></div>` : "")
  );
}
// Redraw only the Final Results body, so typing a prize never costs the field its focus.
function refreshFinalResults() {
  const el = document.querySelector("#sec-final .section-body");
  if (el) el.innerHTML = renderFinalResults();
}
function setPrize(i, v) {
  const pr = (gameState.meta.prizes = gameState.meta.prizes || []);
  while (pr.length <= i) pr.push("");
  pr[i] = String(v).trim().slice(0, FIELD_MAX.prize);
  autosave();
  refreshFinalResults();
}
function addPrize() {
  const pr = (gameState.meta.prizes = gameState.meta.prizes || []);
  while (pr.length < 3) pr.push("");
  if (pr.length >= MAX_PRIZES) return;
  pr.push("");
  autosave();
  renderLeft();
  const ins = document.querySelectorAll("#sec-meta-opt .prize-row input");
  if (ins.length) ins[ins.length - 1].focus();
}
function removePrize(i) {
  const pr = gameState.meta.prizes || [];
  if (i < 3 || i >= pr.length) return;
  pr.splice(i, 1);
  autosave();
  renderLeft();
}
function renderFinalResults() {
  if (!gameState.teams.length)
    return '<p class="fr-note">Add teams and score the game to see final results.</p>';
  const rows = finalResultsRows();
  let h =
    '<table class="final-table"><thead><tr><th>Place</th><th>Team</th><th>Score</th><th class="fr-guess-h">Guess</th><th class="fr-diff-h">Diff *</th></tr></thead><tbody>';
  rows.forEach((r) => {
    const medal =
      r.place === 1
        ? " fr-gold"
        : r.place === 2
          ? " fr-silver"
          : r.place === 3
            ? " fr-bronze"
            : "";
    const diffSigned =
      r.diffSign > 0 ? "+" + r.diff : r.diffSign < 0 ? "-" + r.diff : r.diff;
    h +=
      `<tr class="${r.tie ? "fr-tie" : ""}${medal}${pausedRowCls(r.index)}" role="button" tabindex="0" title="${esc(r.name)} \u2014 ${tapWord()} to view team report" onclick="openAudit(${r.index})">` +
      `<td class="fr-place" data-label="Place">${ordinal(r.place)}</td>` +
      `<td class="fr-name" data-label="Team"><span class="ta-name-clickable">${esc(r.name)}</span>${pausedMark(r.index)}${r.tie ? ` <span class="fr-tiebadge${r.tieWinner ? " fr-win" : ""}">${r.tieWinner ? CHECK_ICON_SVG + " closer" : "tie"}</span>` : ""}${prizeLineHtml(r.place, r.index)}</td>` +
      `<td class="fr-score" data-label="Score">${r.score}</td>` +
      `<td class="fr-guess" data-label="Guess">${r.guess == null ? "\u2014" : r.guess}</td>` +
      `<td class="fr-diff${r.tieWinner ? " fr-diff-win" : ""}" data-label="Diff *">${r.guess == null ? "\u2014" : diffSigned}</td>` +
      `</tr>`;
  });
  h += "</tbody></table>";
  h +=
    '<details class="fr-details"><summary>* How ties and Diff work</summary>' +
    `<p class="fr-note">If teams tie, the team whose score guess was closer places higher. <strong>Diff</strong> is how far off the guess was, so smaller is better. The winner of the tie is marked <span style="color:var(--badge-green-fg);font-weight:700;">${CHECK_ICON_SVG} closer</span>, and the others are marked <strong>tie</strong>. If the Diff is tied too, those teams share the place.</p>` +
    '<p class="fr-note">* Bonus Item (+5) and NJCB (+3) points don\u2019t count when working out <strong>Diff</strong>.</p>' +
    '<p class="fr-note">Tell players: \u201cTiebreakers are about who best predicted their trivia skills, so bonus points don\u2019t count.\u201d</p>' +
    "</details>";
  return h;
}

// Which round's wager `type` closes in the current mode (-1 when the mode has no such wager).
function roundWagerTypeIndex(type) {
  for (let ri = 0; ri < 4; ri++) if (roundWagerType(ri) === type) return ri;
  return -1;
}
// Paused teams on the score tables (before halftime / before final wager / Final Results): dimmed
// text (--text-muted, AA-checked, never opacity) plus a "Paused" pill beside the name.
function pausedRowCls(ti) {
  return isPaused(ti) ? " row-paused" : "";
}
function pausedMark(ti) {
  if (!isPaused(ti)) return "";
  const ic = loadPrefs().iconStyle === "emoji" ? '<span class="icon-emoji">\u23F8\uFE0F</span>' : PAUSE_ICON_SVG;
  return ` <span class="paused-pill">${ic} Paused</span>`;
}
function renderStandings(type) {
  if (!gameState.teams.length) return "";
  // Regular keeps its "Halftime" / "Final" wording; the Q5-wager modes name the round instead.
  const label =
    "Scores \u2014 Before " +
    (hasQ5Wagers()
      ? "Round " + (roundWagerTypeIndex(type) + 1)
      : type === "halftime"
        ? "Halftime"
        : "Final") +
    " Wager";
  const mode = standingsSortMode[type] || "entry";
  const base = gameState.teams.map((t, ti) => ({
    ti,
    name: t.name || "Team " + (ti + 1),
    pts: preWagerTotal(ti, type),
  }));
  let list;
  if (mode === "random") {
    const ro = standingsRandomOrder[type];
    list = ro && ro.length === base.length ? ro.map((ti) => base[ti]) : base;
  } else list = base;
  const btns = [
    ["entry", "Entry"],
    ["random", `${ICON_SHUFFLE}<span class="sr-only">Shuffle</span>`],
  ]
    .map(
      ([m, lbl]) =>
        `<button class="standings-sort-btn${mode === m ? " active" : ""}" title="${m === "random" ? "Shuffle" : ""}" onclick="setStandingsSort('${type}','${m}')">${lbl}</button>`,
    )
    .join("");
  const isCollapsed = collapsedStandings.has(type);
  let h =
    `<div class="standings-block${isCollapsed ? " collapsed" : ""}" id="standings-${type}">` +
    `<div class="standings-title-row" role="button" tabindex="0" onclick="toggleStandingsCollapse('${type}')" title="${isCollapsed ? "Expand" : "Collapse"}" aria-label="${isCollapsed ? "Expand" : "Collapse"} ${esc(label)}"><span class="chevron standings-chevron">\u25BC</span><span class="standings-title">${label}</span></div>` +
    `<div class="standings-collapsible">` +
    renderBanter("scores", "sc-" + type, { sm: true }) +
    `<div class="standings-sort-btns" id="standings-sortbtns-${type}">${btns}</div>` +
    `<table class="standings-table"><thead><tr><th>Team</th><th><span class="st-score">Score</span></th></tr></thead><tbody>`;
  list.forEach((t) => {
    h += `<tr class="standings-row${pausedRowCls(t.ti)}" role="button" tabindex="0" title="${esc(t.name)}${isPaused(t.ti) ? " (paused)" : ""} — ${tapWord()} to view team report" onclick="openAudit(${t.ti})"><td class="standings-name ta-name-clickable">${esc(t.name)}${pausedMark(t.ti)}</td><td class="standings-pts"><span class="st-score">${t.pts}</span></td></tr>`;
  });
  return h + "</tbody></table></div></div>";
}
function toggleStandingsCollapse(type) {
  if (collapsedStandings.has(type)) collapsedStandings.delete(type);
  else collapsedStandings.add(type);
  const el = document.getElementById("standings-" + type);
  if (!el) return;
  toggleCollapse(el, "collapsed", ".standings-collapsible");
  const row = el.querySelector(".standings-title-row");
  const label = row?.querySelector(".standings-title")?.textContent || "";
  if (row) {
    const verb = el.classList.contains("collapsed") ? "Expand" : "Collapse";
    row.title = verb + " " + label;
    row.setAttribute("aria-label", verb + " " + label);
  }
}

function setSortMode(mode) {
  if (mode === "random") {
    randomOrder = gameState.teams.map((_, i) => i);
    for (let i = randomOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [randomOrder[i], randomOrder[j]] = [randomOrder[j], randomOrder[i]];
    }
  }
  scoreSortMode = mode;
  renderSB();
}
// asc/desc read their order straight off ranked() — already sorted by (total, guess-closeness,
// index), the same key rankMap()'s places are dense on — so this is O(n) instead of a fresh
// O(n log n) sort over the places. Ties on both keys share a place and fall back to index in
// both, so the order is identical to sorting by (place, index). Ascending is its reverse, so
// the "dramatic reveal" still ends on the actual winner.
function getDisplayOrder() {
  const n = gameState.teams.length;
  if (scoreSortMode === "random" && randomOrder && randomOrder.length === n)
    return randomOrder.slice();
  if (scoreSortMode === "asc" || scoreSortMode === "desc") {
    const order = ranked().map((r) => r.index);
    if (scoreSortMode === "asc") order.reverse();
    return order;
  }
  return gameState.teams.map((_, i) => i);
}
function sortModeLabel() {
  switch (scoreSortMode) {
    case "random":
      return `${ICON_SHUFFLE_TINTED} Shuffled order \u2014 for mid-game reads`;
    case "asc":
      return `${ICON_ARROW_UP} Lowest to highest \u2014 dramatic reveal`;
    case "desc":
      return `${ICON_ARROW_DOWN} Highest to lowest \u2014 leaderboard order`;
    default:
      return `${ICON_CLIPBOARD} Entry order \u2014 matches your scoresheet`;
  }
}

function setStandingsSort(type, mode) {
  if (mode === "random") {
    const order = gameState.teams.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    standingsRandomOrder[type] = order;
  }
  standingsSortMode[type] = mode;
  renderLeft();
}


// ============================================================================
// SECTION: THE RENDER PIPELINE: renderAll -> renderLeft (main column) + renderSB (sidebar)
// renderLeftBody() is one huge template that builds Event Details, Teams, Rounds 1-4, bonus, halftime, final, craft prize and export sections.
// ============================================================================
function renderAll() {
  // One memo scope across both panes, so the sidebar and the left column share each total.
  withScoreMemo(() => {
    renderLeft();
    renderSB();
  });
  applyPrefs();
  syncShuffleBtn();
  syncGameModeSelect();
  syncWakeLock();
}

// STUCK HEADERS: a question header is "stuck" while it sits pinned at its sticky offset with its
// block still running underneath it. The class drives the fading "Round N" tag (styles.css).
function updateStuckHeaders() {
  const heads = document.querySelectorAll("#mainContent :is(.q-header, .sw-header)");
  if (!heads.length) return;
  // Every header sticks at the same offset, so read the (slow) computed style once.
  // Sticky `top` is measured from the scroll pane's edge. On tablet/desktop #mainContent scrolls on its
  // own below the app header, so add the pane's viewport offset (on phones the page scrolls: offset 0).
  const mc = document.getElementById("mainContent");
  const paneTop = mc && getComputedStyle(mc).overflowY !== "visible" ? mc.getBoundingClientRect().top : 0;
  const top = (parseFloat(getComputedStyle(heads[0]).top) || 0) + paneTop;
  heads.forEach((hd) => {
    const r = hd.getBoundingClientRect();
    const stuck = Math.abs(r.top - top) < 1.5 && hd.parentElement.getBoundingClientRect().top < r.top - 3;
    if (stuck !== hd.classList.contains("is-stuck")) hd.classList.toggle("is-stuck", stuck);
  });
}
let stuckFrame = 0,
  stuckTimer = 0;
// Scrolling updates on the next frame. A redraw (many per scoring tap, and in tests hundreds) is
// debounced instead: reading the computed style and layout is the costly part.
function scheduleStuckUpdate(afterRender) {
  if (afterRender === true) {
    // Nothing can be stuck while the page is scrolled to the top.
    const mc = document.getElementById("mainContent");
    if (!(mc && mc.scrollTop > 0) && !window.scrollY) return;
    clearTimeout(stuckTimer);
    stuckTimer = setTimeout(updateStuckHeaders, 120);
    return;
  }
  if (stuckFrame) return;
  stuckFrame = requestAnimationFrame(() => {
    stuckFrame = 0;
    updateStuckHeaders();
  });
}
document.addEventListener("scroll", scheduleStuckUpdate, { capture: true, passive: true });
window.addEventListener("resize", scheduleStuckUpdate);

function renderLeft(keepId) {
  withScoreMemo(() => renderLeftBody(keepId));
  scheduleStuckUpdate(true);
  fitNameColumn();
  watchHeaderTitles();
  // Re-mark the keyboard-scoring row, which the redraw above replaced (js/host-tools.js loads later).
  if (typeof kbRestoreRow === "function") kbRestoreRow();
}
// Wide scoring rows put the score buttons right after the name column, so that column is as wide as
// the longest team name: names stay on one line and the buttons still line up. The width is
// measured from an off-screen copy of the names and read by css/styles.css as --name-col.
function fitNameColumn() {
  let probe = document.getElementById("nameProbe");
  if (!probe) {
    probe = document.createElement("div");
    probe.id = "nameProbe";
    probe.className = "name-probe";
    probe.setAttribute("aria-hidden", "true");
    document.body.appendChild(probe);
  }
  probe.innerHTML = gameState.teams
    .map((t, i) => `<div>${esc(t.name || "T" + (i + 1))}</div>`)
    .join("");
  const w = probe.offsetWidth;
  // Emptied again so page text searches never find a second, hidden copy of the team names.
  probe.textContent = "";
  const root = document.documentElement.style;
  // No width means no layout to measure (tests), so the stylesheet's own width applies.
  if (w) root.setProperty("--name-col", w + 1 + "px");
  else root.removeProperty("--name-col");
}
// A crowded question header narrows its title area to keep the percentages on one row, which moves
// the Sort button. Each block records its title's real width as --title-w so its rows end there too. The
// observer also fires when a collapsed section opens or the column is resized.
// The observer is kept on the function, not in a let: startup draws the page before a let declared
// down here would be set up.
function watchHeaderTitles() {
  if (!window.ResizeObserver) return;
  watchHeaderTitles.observer?.disconnect();
  const observer = new ResizeObserver((entries) => entries.forEach((e) => setTitleWidth(e.target)));
  watchHeaderTitles.observer = observer;
  document
    .querySelectorAll("#mainContent :is(.q-header-left, .sw-header-left)")
    .forEach((el) => observer.observe(el));
}
function setTitleWidth(title) {
  const block = title.closest(".question-block, .special-section");
  const w = title.getBoundingClientRect().width;
  // Zero means hidden (a collapsed section), so the last real width is kept.
  if (!block || !w) return;
  block.style.setProperty("--title-w", w + "px");
  // The scores list above a Q5 wager has no header of its own, so it follows that wager's.
  if (block.id.startsWith("swblock-"))
    document.getElementById(block.id.replace("swblock-", "standings-"))?.style.setProperty("--title-w", w + "px");
}
// The first measurement can happen before the web font has loaded.
document.fonts?.ready.then(() => fitNameColumn());
function renderLeftBody(keepId) {
  const m = document.getElementById("mainContent");
  if (!m) return;
  let sy = m.scrollTop;
  let wy = window.scrollY || document.documentElement.scrollTop || 0;
  // sy/wy alone assume nothing ABOVE the scroll position changed height between renders — but a
  // round badge's "N left" count changing width, a round or question flipping to its "Done"
  // state, sort re-ordering a question's rows, etc. all shift everything below them by a few px,
  // which is what "the view moves"/"jumps to somewhere random" whenever a score gets corrected —
  // sy/wy end up numerically right but pointing at different content than before. So instead we
  // anchor on whatever was just clicked (see lastClickAnchorSel above): note exactly where it
  // sits on screen now, and after the re-render put the scroll back so it sits in that same
  // place again. Consumed once, then cleared — so an unrelated later re-render (an onchange
  // handler elsewhere, say) never reuses a stale anchor from a click that has nothing to do
  // with it.
  //
  // NOT scrollIntoView({block:"nearest"}), which is what v18.45 used and what was still causing
  // the reported jump. Two separate problems with it, and they pull in opposite directions:
  //
  //   1. "nearest" asks the browser to bring the anchor *into view*, and a scroll container
  //      whose scroll-padding is `auto` (the default) explicitly permits the UA to place the
  //      target clear of obscuring position:sticky elements. This app stacks sticky bars at the
  //      top of the scroller — .header, and .mini-progress under it on mobile — so once the host
  //      is scrolled into a round (i.e. the entire time they're scoring), a row in that band
  //      counts as obscured and every tap on it snapped the view to push it clear. Measured on
  //      desktop: a hard snap by exactly .header's height, landing every start offset on the
  //      same final scrollTop. And whenever the anchor was outside the viewport for any reason,
  //      "nearest" yanked the whole view to it — up to 527px in testing.
  //   2. In the case it was actually added for it did nothing at all: if content above the
  //      anchor changes height, the anchor moves on screen but stays "in view", so "nearest" is
  //      satisfied and the shift goes uncorrected.
  //
  // Pinning the anchor to its own previous on-screen offset has neither problem — it's zero
  // movement by construction, and it never asks the browser where the element "should" go, so
  // sticky overlays, scroll-margin, content reflowing above it, and late-settling fonts are all
  // equally irrelevant.
  const anchorSel = lastClickAnchorSel;
  lastClickAnchorSel = null;
  // Where the anchor sits on screen right now, measured before anything is replaced. Viewport
  // coordinates (getBoundingClientRect) rather than offsetTop: they stay valid no matter which
  // ancestor actually ends up scrolling, which matters because the scroller differs by layout —
  // #mainContent scrolls on desktop, the window scrolls on mobile.
  const anchorBefore = anchorSel
    ? m.querySelector(anchorSel)?.getBoundingClientRect().top
    : undefined;
  const gs = checkGameStarted();
  let h = "";
  // h is cut into one string per top-level child of #mainContent (see the patch step at the end
  // of this function): each cut() closes a section. Only the sections whose markup actually
  // changed get re-parsed and swapped into the DOM.
  const parts = [];
  const cut = () => {
    if (h) parts.push(h);
    h = "";
  };

  // Only VISIBLE once scoring has actually begun — before that there's no "current round" to
  // report, and showing it during team setup would just be clutter above Event Details. Still
  // rendered (just visibility:hidden via .mp-pending) rather than omitted outright once teams
  // exist, though: omitting it entirely until the first score landed was making Event Details
  // and everything below it jump down the moment that first badge popped in. Reserving the same
  // real markup — not a guessed placeholder height — the whole time guarantees the space it
  // claims once visible is exactly the space already held for it.
  h += renderMiniProgress(gs);
  cut();

  // Quiz ID's format is free-entry — it never blocks scoring, just hinted: a soft warning
  // when it doesn't match the usual pattern, a green confirmation once it does. Being EMPTY
  // is a separate matter, though: like Location and Host Name, something has to be there
  // before scoring can start (checked in canScore()) — quizIdInvalid covers that, entirely
  // independent of quizIdWarn/quizIdGood, which only ever apply once something's typed.
  const quizIdEntered = !!(gameState.meta.quizId || "").trim();
  const quizIdGood = quizIdEntered && isQuizIdValid(gameState.meta.quizId);
  const quizIdWarn = quizIdEntered && !quizIdGood;
  const quizIdInvalid = !gs && !quizIdEntered;
  const locInvalid = !gs && !isLocationValid(gameState.meta.location);
  const hostInvalid = !gs && !isHostNameValid(gameState.meta.hostName);
  const themeInvalid = isTheme() && !gs && !(gameState.meta.themeName || "").trim();
  // Once scoring starts, Event Details normally locks (so it can't drift mid-game) — but a
  // typo can still happen, so the "Edit Locked Fields" setting lets the host reopen just these.
  const metaLocked = gs && !loadPrefs().unlockEventDetails;
  h += `<div class="section ${collapsedSections.has("sec-meta") ? "collapsed" : ""}" id="sec-meta"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-meta')"><span class="chevron">▼</span><h2>Event Details - ${gameModeName()}<span class="opt-sub">(Required)</span></h2></div><div class="section-body"><div class="meta-grid">
    <div class="field"><label>Date</label><div class="date-native-wrap"><input type="date" class="date-native" aria-label="Date" value="${esc(gameState.meta.date || "")}" ${metaLocked ? "disabled" : ""} onchange="setGameDateISO(this.value)"><span class="date-display-text${gameState.meta.date ? "" : " is-placeholder"}">${esc(isoToPretty(gameState.meta.date) || "Select date")}</span></div></div>
    <div class="field${quizIdInvalid ? " field-invalid" : quizIdWarn ? " field-warn" : quizIdGood ? " field-good" : ""}"><label>Quiz ID</label><input type="text" class="quiz-id-input" maxlength="24" aria-label="Quiz ID" value="${esc(gameState.meta.quizId)}" placeholder="AB-123" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.quizId=this.value;autosave();renderLeft();">${quizIdInvalid ? '<span class="guess-warn">&#9888; required</span>' : quizIdWarn ? '<span class="guess-warn">&#9888; unusual format — typically 1-5 letters + 1-4 numbers, e.g. AB-123</span>' : quizIdGood ? `<span class="guess-good">${CHECK_ICON_SVG} looks good</span>` : ""}</div>
    ${isTheme() ? `<div class="field full${themeInvalid ? " field-invalid" : ""}"><label>Theme Name</label><input type="text" maxlength="${FIELD_MAX.themeName}" aria-label="Theme Name" value="${esc(gameState.meta.themeName || "")}" placeholder="e.g., 80s Music, Simpsons, Star Wars" onchange="gameState.meta.themeName=this.value;autosave();renderLeft();">${themeInvalid ? '<span class="guess-warn">&#9888; required</span>' : ""}</div>` : ""}
    <div class="field${hostInvalid ? " field-invalid" : ""}"><label>Host Name</label><input type="text" maxlength="40" aria-label="Host Name" value="${esc(gameState.meta.hostName || "")}" placeholder="Who's hosting" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.hostName=this.value;autosave();renderLeft();">${hostInvalid ? '<span class="guess-warn">&#9888; required</span>' : ""}</div>
    <div class="field full${locInvalid ? " field-invalid" : ""}"><label>Location</label><input type="text" maxlength="60" aria-label="Location" list="locationList" autocomplete="off" value="${esc(gameState.meta.location)}" placeholder="Bar name — search or type your own" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.location=this.value;autosave();renderLeft();">${locInvalid ? '<span class="guess-warn">&#9888; required</span>' : ""}</div>
  </div><p class="fr-note${metaLocked ? "" : " fr-note-pending"}"><svg class="icon-ui" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Locked once scoring starts, so it can't drift mid-game. Typo? <a href="#" onclick="event.preventDefault();toggleUnlockEventDetails();">Unlock to fix it</a>.</p></div></div>`;
  cut();
  {
    const m = gameState.meta;
    const nPrizes = (m.prizes || []).filter((x) => (x || "").trim()).length;
    const optBits = [];
    if ((m.craftPartner || "").trim()) optBits.push("Craft partner");
    if ((m.craftPartnerTown || "").trim()) optBits.push("Town");
    if ((m.bonusItem || "").trim()) optBits.push("Bonus item");
    if ((m.staffNames || "").trim()) optBits.push("Staff");
    if (nPrizes) optBits.push(nPrizes + (nPrizes === 1 ? " prize" : " prizes"));
    const optHint = optBits.length ? optBits.join(", ") : "Nothing filled in yet";
    h += `<div class="section ${collapsedSections.has("sec-meta-opt") ? "collapsed" : ""}" id="sec-meta-opt"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-meta-opt')"><span class="chevron">▼</span><h2>Event Details: Optional <span class="opt-hint">${esc(optHint)}</span><span class="opt-sub">(but helpful)</span></h2></div><div class="section-body">
    <h3 class="meta-sub">Craft Partner</h3><div class="meta-grid">
    <div class="field"><label>Partner Name</label><input type="text" maxlength="50" aria-label="Partner Name" list="craftPartnerList" autocomplete="off" value="${esc(gameState.meta.craftPartner)}" placeholder="Brewery — search or type your own" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.craftPartner=this.value;autosave();"></div>
    <div class="field"><label>Partner Town</label><input type="text" maxlength="40" aria-label="Partner Town" list="partnerTownList" autocomplete="off" value="${esc(gameState.meta.craftPartnerTown)}" placeholder="Town — search or type your own" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.craftPartnerTown=this.value;autosave();"></div>
    </div>
    <h3 class="meta-sub">Game Extras</h3><div class="meta-grid">
    <div class="field full"><label>Bonus Item (+5)</label><input type="text" maxlength="60" aria-label="Bonus Item description" value="${esc(gameState.meta.bonusItem)}" placeholder="e.g., something red, deck of cards" onchange="gameState.meta.bonusItem=this.value;autosave();"></div>
    <div class="field full"><label>Restaurant Staff</label><textarea class="meta-textarea staff-names-input" maxlength="200" aria-label="Restaurant staff names" rows="2" placeholder="Server / bartender names to shout out" oninput="setStaffNames(this.value)">${esc(gameState.meta.staffNames || "")}</textarea></div>
    </div>
    <h3 class="meta-sub">Prizes<span class="opt-sub">(Displays in Final Results)</span></h3><div class="meta-grid">
    ${prizeFieldsHtml()}
    </div>${metaLocked ? `<p class="fr-note">Craft Partner and Partner Town are locked too. <a href="#" onclick="event.preventDefault();toggleUnlockEventDetails();">Unlock to fix it</a>.</p>` : ""}</div></div>`;
  }
  cut();

  // Flagged the whole game, not just before scoring starts — a guess left blank stops blocking
  // anything once scoring begins, but it still silently shows as "—" in Final Results, which
  // reads as a display bug rather than a data-entry gap if the host was never told.
  const missingGuessCount = gameState.teams.filter(
    (t) => !t.paused && (t.scoreGuess === "" || t.scoreGuess == null),
  ).length;
  // With every team guessed, the No guess button is greyed out, unless its sort is still on. It is never
  // switched off from here: that would re-sort the list while the host is typing.
  const anyNoGuess = gameState.teams.some((t) => t.scoreGuess === "" || t.scoreGuess == null);
  const teamResort = teamResortPending();
  const resortDot = teamResort
    ? `<span class="resort-dot" aria-hidden="true"></span>`
    : "";
  const teamSortBtns =
    gameState.teams.length > 1
      ? `<span class="team-sort-row" onclick="event.stopPropagation()"><button class="q-alpha-btn${teamAlphaSort ? " active" : ""}" data-state="${teamAlphaSort || "off"}" onclick="cycleTeamAlphaSort()" title="View teams by name: A-Z, then Z-A, then back to entry order. Entry numbers and order are kept.${teamResort ? " The dot means teams are out of order: ${tapWord()} to re-sort." : ""}" aria-label="Sort teams by name, currently ${teamAlphaSort === "az" ? "A to Z" : teamAlphaSort === "za" ? "Z to A" : "entry order"}">${alphaBtnInner(teamAlphaSort)}${teamAlphaSort ? resortDot : ""}</button><button class="q-alpha-btn team-guess-btn${teamGuessSort ? " active" : ""}"${anyNoGuess || teamGuessSort ? "" : " disabled"} onclick="toggleTeamGuessSort()" title="${anyNoGuess ? "" : "Every team has a score guess. "}Teams with no final score guess: first, then last, then back to entry order. Works with A-Z.${teamResort && !teamAlphaSort ? " The dot means teams are out of order: ${tapWord()} to re-sort." : ""}" aria-label="Teams without a score guess, currently ${teamGuessSort === "first" ? "shown first" : teamGuessSort === "last" ? "shown last" : "off"}">${noGuessBtnInner(teamGuessSort)}${!teamAlphaSort && teamGuessSort ? resortDot : ""}</button></span>`
      : "";
  h += `<div class="section ${collapsedSections.has("sec-teams") ? "collapsed" : ""}" id="sec-teams"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-teams')"><span class="chevron">▼</span><h2>Teams (${gameState.teams.length})${missingGuessCount ? ` <span style="font-size:max(12px,.65rem);font-weight:700;color:var(--txt-orange);background:rgba(255,170,0,.12);border:1px solid var(--accent-orange);border-radius:4px;padding:1px 6px;vertical-align:middle">&#9888; ${missingGuessCount} missing guess${missingGuessCount > 1 ? "es" : ""}</span>` : ""}</h2>${teamSortBtns}</div><div class="section-body">`;
  const showAdj = !!loadPrefs().showAdjustments;
  // 146 = a perfect Regular night; the Theme Night script calls 95 a perfect score.
  const guessMax = guessLimit();
  teamEntryOrder().forEach((i) => {
    const t = gameState.teams[i];
    const adj = t.adjustment || 0,
      adjOpen = adjOpenTeams.has(i);
    h += `<div class="team-entry${showAdj ? " has-adj" : ""}${t.paused ? " is-paused" : ""}" data-ti="${i}">
      <div class="team-name-cell">
        <span class="team-number">Team ${i + 1}</span>
        <input type="text" maxlength="40" value="${esc(t.name)}" placeholder="Team name" aria-label="Team ${i + 1} name" list="teamNameList" autocomplete="off" onchange="setTeamName(${i},this.value)">
        <div class="team-checks">
          <label class="check-label njcb-check${t.njcb ? " is-checked" : ""}">
            <input type="checkbox" class="check-input" id="nj${i}" ${t.njcb ? "checked" : ""} onchange="gameState.teams[${i}].njcb=this.checked;this.closest('.check-label').classList.toggle('is-checked',this.checked);autosave();renderSB();"><span class="check-box" aria-hidden="true"></span><span class="chk-name">CB</span> <span class="chk-pts">+3</span>
          </label>
          <label class="check-label item-check${t.bonusItem ? " is-checked" : ""}">
            <input type="checkbox" class="check-input" id="bi${i}" ${t.bonusItem ? "checked" : ""} onchange="gameState.teams[${i}].bonusItem=this.checked;this.closest('.check-label').classList.toggle('is-checked',this.checked);autosave();renderSB();"><span class="check-box" aria-hidden="true"></span><span class="chk-name"><span class="lbl-full">Bonus</span><span class="lbl-short" aria-hidden="true">BON</span></span> <span class="chk-pts">+5</span>
          </label>
        </div>
      </div>
      <div class="team-guess-cell${!t.paused && (t.scoreGuess === "" || t.scoreGuess == null) ? " guess-missing" : ""}"><label>Guess?</label><input type="number" aria-label="Team ${i + 1} final score guess, 1 to ${guessMax}" min="1" max="${guessMax}" value="${t.scoreGuess !== "" ? t.scoreGuess : ""}" placeholder="1-${guessMax}" onchange="setGuess(${i},this)">${t.scoreGuess === "" || t.scoreGuess == null ? `<span class="guess-warn" role="img" aria-label="Score guess required" title="Score guess required">${ICON_ALERT}</span>` : ""}</div>
      ${
        showAdj
          ? `<div class="adj-wrap">
        <button class="adj-chip${adj !== 0 ? " adj-active" : ""}" onclick="toggleAdj(${i})" title="${adj !== 0 ? "Adj: " + (adj > 0 ? "+" : "") + adj + " \u2014 ${tapWord()} to edit" : "Manual point adjustment"}">${adj !== 0 ? (adj > 0 ? "+" + adj : adj) : "\u00B1"}</button>
        ${adjOpen ? `<div class="adj-stepper"><button onclick="adjPts(${i},-1)" aria-label="Decrease point adjustment">\u2212</button><span class="adj-val${adj > 0 ? " pos" : adj < 0 ? " neg" : ""}">${adj > 0 ? "+" + adj : adj}</span><button onclick="adjPts(${i},1)" aria-label="Increase point adjustment">+</button></div>` : ""}
      </div>`
          : ""
      }
      <div class="remove-team"><button class="pause-team${t.paused ? " is-on" : ""}" aria-pressed="${t.paused ? "true" : "false"}" onclick="togglePause(${i})" title="${t.paused ? "Resume team" : "Pause team (keeps them in the report)"}" aria-label="${t.paused ? "Resume" : "Pause"} team ${i + 1}">${PAUSE_ICON_SVG}</button></div>
      <div class="remove-team remove-team-corner"><button onclick="removeTeam(${i})" title="Remove team" aria-label="Remove team ${i + 1}">${ICON_TRASH}</button></div>
    </div>`;
  });
  if (gameState.teams.length < MAX_TEAMS)
    h += `<button class="btn" id="addTeamBtn" onclick="addTeamAndFocus()"><span class="add-plus" aria-hidden="true">+</span> Add Team</button>`;
  else
    h += `<p class="fr-note">${MAX_TEAMS}-team max reached — remove a team to add another.</p>`;
  h += `</div></div>`;
  cut();

  for (let ri = 0; ri < roundCount(); ri++) {
    const rn = ri + 1,
      rp = roundProgress(ri),
      rComplete = rp.total > 0 && rp.done === rp.total;
    let rpBadge = "";
    if (rp.total > 0) {
      if (rComplete)
        rpBadge = `<span class="round-badge rb-done">${ICON_DONE} Done</span>`;
      else if (rp.done > 0)
        rpBadge =
          '<span class="round-badge rb-partial">' +
          (rp.total - rp.done) +
          " left</span>";
    }
    h += `<div class="section ${collapsedSections.has("sec-r" + rn) ? "collapsed" : ""} ${rComplete ? "round-complete" : ""}" id="sec-r${rn}"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-r${rn}')"><span class="chevron">▼</span><h2><span>${roundTitle(ri)}</span>${rpBadge}<span class="round-break"></span>${isRivals() ? "" : `<span class="round-label ${ROUND_COLORS[ri]} round-wager-label">Wagers: ${roundWagers(ri).join(", ")}</span>`}</h2></div><div class="section-body">`;
    for (let qi = 0; qi < 4; qi++) h += renderWQ(ri, qi);
    const wt = roundWagerType(ri);
    if (wt === "wager1" || wt === "wager3")
      h += renderStandings(wt) + renderSpecialWager(wt);
    else if (wt === "halftime")
      h += renderStandings("halftime") + renderHT() + renderStaffThanks();
    else if (wt === "final") h += renderStandings("final") + renderFW();
    if (hasBonusQ(ri)) h += renderBQ(ri);
    if (ri < roundCount() - 1) h += renderBanter("round", "rbot-" + ri, {}); // outro after every round except the last
    h += `</div></div>`;
    cut();
  }

  h += `<div class="section ${collapsedSections.has("sec-final") ? "collapsed" : ""}" id="sec-final"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-final')"><span class="chevron">▼</span><h2>${ICON_FLAG} Final Results</h2></div><div class="section-body">${renderFinalResults()}</div></div>`;
  cut();

  h += `<div class="section ${collapsedSections.has("sec-craftprize") ? "collapsed" : ""}" id="sec-craftprize"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-craftprize')"><span class="chevron">\u25BC</span><h2>${ICON_BEER} Craft Prize Drawing</h2></div><div class="section-body">${renderCraftPrizeBlock()}</div></div>`;
  cut();

  h += `<div class="section ${collapsedSections.has("sec-export") ? "collapsed" : ""}" id="sec-export"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-export')"><span class="chevron">▼</span><h2>${ICON_PLANE} Game Confirmation</h2></div><div class="section-body">
    <div class="finish-card" id="finishChecklist">${finishChecklistHtml()}</div>
    <div class="export-prompt" id="exportPrompt"><p>Clear the Scoresheet and start a new game?</p><div class="export-prompt-btns"><button class="btn btn-accent" onclick="clearAfterExport();">Yes</button><button class="btn export-prompt-no" onclick="document.getElementById('exportPrompt').classList.remove('show');">No</button></div></div>
    <div style="margin-top:14px;text-align:center;"><button class="btn btn-danger" onclick="confirmClearSession()">${ICON_TRASH} Clear Session</button></div>
  </div></div>`;
  cut();
  h = parts.join("");

  // Skipping the write when nothing actually changed avoids a full reparse+repaint of the
  // entire left column on a render that turns out to be a no-op (e.g. two renderAll() calls
  // back to back from the same event, or a re-render triggered by something that doesn't
  // affect this section's markup). Compared against a cached copy of the last string actually
  // ASSIGNED (lastRenderedLeftHTML), not against m.innerHTML read back from the DOM — the
  // getter re-serializes the live tree, which is not guaranteed byte-identical to the template
  // string that produced it (attribute-order/quoting normalization, form controls' live
  // value/checked/selected state reflecting back differently than the HTML that set them,
  // etc.), so comparing against it would almost never actually match and this would never skip
  // anything. Harmless either way for the anchor/scroll-restore logic below: identical content
  // means the anchor's rect can't have moved, so pinAnchor() below measures a delta of ~0 and
  // writes nothing.
  if (h !== lastRenderedLeftHTML) {
    // A redraw swaps in fresh headers without .is-stuck, which re-arrives ~120ms later: until then the
    // pinned header is a different height (and animates between them), so the page below it moved up.
    // Carry the class over to the new header at the same position, before anything is measured.
    const headSel = ":is(.q-header, .sw-header)";
    const stuckIdx = [];
    m.querySelectorAll(headSel).forEach((hd, i) => hd.classList.contains("is-stuck") && stuckIdx.push(i));
    const headCount = m.querySelectorAll(headSel).length;
    patchPaneSections(m, parts, lastRenderedLeftParts, h, keepId);
    if (stuckIdx.length) {
      const heads = m.querySelectorAll(headSel);
      if (heads.length === headCount) stuckIdx.forEach((i) => heads[i].classList.add("is-stuck"));
    }
    lastRenderedLeftHTML = h;
    lastRenderedLeftParts = parts;
  }
  // Keeps --mini-progress-h in sync with .mini-progress's real rendered height, the same way
  // --header-h/--mobile-dock-h already are elsewhere — used by .section/.question-block/
  // .special-section's scroll-margin-top (styles.css) so jumpToSection/jumpToFirstUnanswered
  // never lands a target underneath this bar, which is sticky wherever it scrolls to. A plain
  // measurement here (not a ResizeObserver) is enough: .mini-progress is this function's own
  // markup, entirely replaced on every call, so this already re-measures it exactly when its
  // content (and so its height) can actually change.
  document.documentElement.style.setProperty(
    "--mini-progress-h",
    (m.querySelector(".mini-progress")?.offsetHeight || 0) + "px",
  );
  const anchorEl =
    anchorBefore === undefined ? null : m.querySelector(anchorSel);
  // Puts the anchor back at the exact on-screen offset it had before the re-render. Reading
  // getBoundingClientRect() here forces layout, so the comparison is against fully settled
  // post-render geometry rather than a stale guess. Whatever the difference is — content above
  // changing height, a badge rewrapping, rows re-sorting — it gets subtracted straight out of
  // the scroll position, so the anchor cannot visually move. Returns nothing and does nothing
  // when there's no anchor; callers fall back to the raw sy/wy restore below.
  const pinAnchor = () => {
    if (!anchorEl) return false;
    const delta = anchorEl.getBoundingClientRect().top - anchorBefore;
    // Sub-pixel noise is not worth a scroll write (and writing it back can itself round the
    // other way, which is how a "correction" turns into a slow drift over many taps).
    if (Math.abs(delta) < 0.5) return true;
    // Apply to whichever scroller can actually absorb it: #mainContent owns the scroll on
    // desktop, the window does on mobile. Taking the container's real applied movement (rather
    // than assuming it took the whole delta) means hitting its top/bottom clamp just passes the
    // remainder on to the window instead of silently dropping it.
    const prev = m.scrollTop;
    m.scrollTop = prev + delta;
    const rest = delta - (m.scrollTop - prev);
    if (Math.abs(rest) >= 0.5) window.scrollBy(0, rest);
    return true;
  };
  // Restore synchronously so the browser never paints a frame at the wrong offset. (Both
  // branches force layout while JS is still running, so no jump is ever visible.)
  if (!pinAnchor()) {
    m.scrollTop = sy;
    if (wy) window.scrollTo(0, wy);
  }
  // Re-assert after layout settles (fonts/container-queries) — same target, so no visible motion.
  // Batched with renderSB()'s own reassert (see scheduleScrollReassert) rather than each
  // scheduling its own requestAnimationFrame.
  scheduleScrollReassert(() => {
    if (!pinAnchor()) {
      m.scrollTop = sy;
      if (wy) window.scrollTo(0, wy);
    }
  });
}

// ============================================================================
// SECTION: NAVIGATION HELPERS: jump to a section or the first unanswered question, mini progress bar
// These power the keyboard shortcuts (N, 1-4, F) and the sticky progress bar.
// ============================================================================
// Which round the host is presumably actively working on: the first one that isn't fully
// scored yet. Based on scoring state, not scroll position — so it reads the same regardless
// of where in the page the host has scrolled to (e.g. up to check Teams, or ahead to Final
// Results), which is simpler and more useful than trying to detect "what's on screen".
function currentProgressSummary() {
  if (!gameState.teams.length) return null;
  for (let ri = 0; ri < roundCount(); ri++) {
    const rp = roundProgress(ri);
    if (rp.done < rp.total) return { ri, done: rp.done, total: rp.total };
  }
  // Complete: carry the game-wide total rather than the 0/0 this used to return, so the
  // finished bar can show the same scored/total figure the per-round bar was showing a
  // moment earlier instead of jumping to a sentence.
  let all = 0;
  for (let ri = 0; ri < roundCount(); ri++) all += roundProgress(ri).total;
  return { ri: null, done: all, total: all };
}
// Shared by jumpToSection/jumpToFirstUnanswered below: scrolls to whatever matches selector.
// It used to also ring the target with a .jump-pulse cyan box-shadow that beat twice over 4.4s.
// That is gone at the host's request, along with its CSS: the smooth scroll itself already
// shows where the jump landed — you watch it arrive — so the ring was restating something the
// motion had just said, and it kept going for seconds after the host had started reading the
// row it pointed at. requestAnimationFrame stays: the callers re-render first, so the element
// this looks up does not exist until after that render.
function scrollToJumpTarget(selector) {
  requestAnimationFrame(() => {
    const el = document.querySelector(selector);
    if (!el) return;
    el.scrollIntoView({ behavior: smoothBehavior(), block: "start" });
  });
}
function jumpToSection(id) {
  collapsedSections.delete(id);
  renderAll();
  scrollToJumpTarget("#" + id);
}
// Tapping the mini-progress bar used to just jump to the current round's section header,
// leaving the host to scroll and expand their way to whatever's actually unscored inside it.
// This finds the first unanswered item within that round instead — in the same order it's
// rendered (Q1-4, then Halftime/Final Wager on round 2/4, then the Bonus Question on round 1/3)
// — and expands both the round section AND that item's own block if either is collapsed, same
// as jumpToSection does for a single section. Lands on the TOP of that item's own block (its
// "X left" badge included) rather than a specific team's row inside it — .question-block/
// .special-section's own scroll-margin-top (styles.css) keeps that badge clear of the sticky
// header instead of landing right underneath it.
function jumpToFirstUnanswered() {
  const s = currentProgressSummary();
  if (!s || s.ri == null) return jumpToSection("sec-final");
  const ri = s.ri,
    n = activeTeamCount();
  let targetSel = null;
  for (let qi = 0; qi < 4 && !targetSel; qi++) {
    let done = 0;
    for (let ti = 0; ti < gameState.teams.length; ti++) {
      if (isPaused(ti)) continue;
      const a = gameState.rounds[ri].questions[qi][ti];
      if (isAnswered(a)) done++;
    }
    if (done < n) {
      targetSel = "#qblock-" + ri + "-" + qi;
      collapsedQuestions.delete(ri + "-" + qi);
    }
  }
  if (!targetSel && roundWagerType(ri)) {
    const type = roundWagerType(ri);
    const store = wagerStore(type);
    let done = 0;
    for (let ti = 0; ti < gameState.teams.length; ti++) {
      if (isPaused(ti)) continue;
      const d = store[ti];
      if (d && d.wager != null && d.wager !== "" && d.correct != null) done++;
    }
    if (done < n) {
      targetSel = "#swblock-" + type;
      collapsedSpecialWagers.delete(type);
    }
  }
  if (!targetSel && hasBonusQ(ri)) {
    let done = 0;
    for (let ti = 0; ti < gameState.teams.length; ti++) {
      if (isPaused(ti)) continue;
      if (gameState.rounds[ri].bonus[ti] != null) done++;
    }
    if (done < n) {
      targetSel = "#bqblock-" + ri;
      collapsedBonusQuestions.delete("b" + ri);
    }
  }
  const sectionId = "sec-r" + (ri + 1);
  collapsedSections.delete(sectionId);
  renderAll();
  scrollToJumpTarget(targetSel || "#" + sectionId);
}
// visible: false renders the exact same markup the real, scored-at-least-once state uses (never
// a guessed/simplified placeholder) but with the .mp-pending class, which visibility:hidden's
// the whole thing while still letting it claim its real layout height — see the call site in
// renderLeft() for why. visibility:hidden also drops it out of tab order/the accessibility tree
// on its own, so no extra aria-hidden/tabindex handling is needed for the pending state.
function renderMiniProgress(visible) {
  // Off by default (Settings > Advanced > Game Progress Bar). Rendering nothing also zeroes
  // --mini-progress-h, so the pinned sort rows slide up to sit right under the page header.
  if (!loadPrefs().showProgressBar) return "";
  const s = currentProgressSummary();
  if (!s) return "";
  const pendingCls = visible ? "" : " mp-pending";
  if (s.ri == null) {
    return `<div class="mini-progress mp-complete${pendingCls}" role="button" tabindex="0" onclick="jumpToSection('sec-final')">
      <span class="mp-label">${ICON_DONE} ${s.done}/${s.total} 100% - Jump to Final Results</span>
    </div>`;
  }
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  return `<div class="mini-progress${pendingCls}" role="button" tabindex="0" onclick="jumpToFirstUnanswered()">
    <span class="mp-round ${ROUND_COLORS[s.ri]}">Round ${s.ri + 1}</span>
    <span class="mp-count">${s.done}/${s.total} scored</span>
    <div class="mp-bar"><div class="mp-fill" style="width:${pct}%"></div></div>
    <span class="mp-pct">${pct}%</span>
  </div>`;
}
// Per-question sort buttons (A-Z / Sort / Reset) sit in a sticky row at the top of the question
// body, so they stay reachable while scrolling a long team list.
// Inside the A-Z button: the drawn A-Z-with-arrow pictograph (arrow flips for Z-A), or in Emoji mode
// the arrow emoji plus the text, since there is no A-Z emoji. The aria-label names the state.
// No-guess sort button face: arrow on the left (down = teams missing a guess first, up = last), then a "?".
function noGuessBtnInner(state) {
  if (loadPrefs().iconStyle === "emoji")
    return `${state === "first" ? ICON_ARROW_DOWN : state === "last" ? ICON_ARROW_UP : ""}<span class="qa-text">?</span>`;
  const arrow =
    state === "first"
      ? '<path d="M5 5v13"/><path d="m2 15 3 3 3-3"/>'
      : state === "last"
        ? '<path d="M5 18V5"/><path d="m2 8 3-3 3 3"/>'
        : "";
  return `<svg class="icon-ui" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${arrow}<path d="M12 9a3.5 3.5 0 1 1 5.3 3c-.8.5-1.3 1-1.3 2"/><path d="M16 18h.01"/></svg><span class="btn-label">No guess</span>`;
}
function alphaBtnInner(state) {
  if (loadPrefs().iconStyle === "emoji")
    return `${state === "az" ? ICON_ARROW_DOWN : state === "za" ? ICON_ARROW_UP : ""}<span class="qa-text">${state === "za" ? "Z-A" : "A-Z"}</span>`;
  return `${state === "za" ? ICON_AZ_UP_PICT : ICON_AZ_DOWN_PICT}<span class="btn-label">${state === "za" ? "Z-A" : "A-Z"}</span>`;
}
function renderQStatsRow(s, unit = "") {
  if (!s.done) return "";
  return `<span class="q-stats-row">
    <span class="q-stat q-stat-correct">${CHECK_ICON_SVG} ${s.correct}/${s.done}${unit} (${s.correctPct}%)</span>
    <span class="q-stat q-stat-incorrect">${ICON_INCORRECT} ${s.incorrect}/${s.done}${unit} (${s.incorrectPct}%)</span>
  </span>`;
}

// ============================================================================
// SECTION: QUESTION RENDERERS: one regular question, the bonus question (Q5), and the special wagers
// Each draws a list of team rows with correct/incorrect and wager buttons, plus sort controls.
// ============================================================================
// Revolution Rivals' Q1-4 row buttons: which survey place the team's answer landed on.
const RIVALS_PLACES = [
  { place: 1, label: "#1", name: "number 1" },
  { place: 2, label: "#2", name: "number 2" },
  { place: 3, label: "#3", name: "number 3" },
  { place: 0, label: "Other", name: "not in the top 3" },
];
function renderWQ(ri, qi) {
  const rivals = isRivals();
  const wagers = rivals ? [] : roundWagers(ri);
  const qs = qScored(ri, qi);
  const beer = isBeerRound(ri, qi);
  const qKey = ri + "-" + qi;
  const isCollapsed = collapsedQuestions.has(qKey);
  // Crowd-Wisdom Percentage (Advanced Settings): shows/hides the live
  // correct/incorrect percentage next to Sort/Reset below — see renderQStatsRow.
  const qResultToggle = !!loadPrefs().qResultToggle;

  // Block-level state class
  let blockCls = "question-block";
  if (beer) blockCls += " beer-round";
  else if (qs.total > 0 && qs.done === qs.total) blockCls += " q-done";
  else if (qs.done > 0) blockCls += " q-active";
  if (isCollapsed) blockCls += " q-collapsed";
  const locked = questionLocked(ri, qi);
  if (locked) blockCls += " q-locked";

  const badgeCls = beer
    ? "q-badge q-beer"
    : qs.done === qs.total
      ? "q-badge q-complete"
      : "q-badge q-remaining";
  const badgeText =
    qs.total === 0
      ? ""
      : beer
        ? `${ICON_BEER} Beer Round!`
        : qs.done === qs.total
          ? `${ICON_DONE} Done`
          : qs.total - qs.done + " left";

  const sortBtns = `${sortBtnHtml(qKey, (ti) => qAnswered(ri, qi, ti), `sortQuestion(${ri},${qi})`)}`;
  let h = `<div class="${blockCls}" id="qblock-${ri}-${qi}">`;

  // Collapsible header
  h += `<div class="q-header">
    <div class="q-header-left" role="button" tabindex="0" onclick="toggleQuestion(${ri},${qi})">
      <span class="q-chevron">▼</span>
      <div class="question-title">
        <span class="q-round-tag rt-${Math.min(ri, 3) + 1}" aria-hidden="true">${esc(roundTitle(ri))}</span>
        <span>Q${qi + 1}</span>
        ${locked ? `<span class="q-badge q-locked-badge" title="${esc(questionLockedMessage(ri, qi))}">${LOCK_BADGE_SVG}${questionLockedBadge(ri, qi)}</span>` : qs.total ? `<span class="${badgeCls}">${badgeText}</span>` : ""}
      </div>
    </div>
    <div class="q-header-right">
      ${sortBtns}
    </div>
    ${qResultToggle && !rivals ? renderQStatsRow(scoreBreakdown(gameState.rounds[ri].questions[qi], gameState.teams.length)) : ""}
  </div>`;

  // Body (collapsible)
  h += `<div class="q-body">`;
  const teamOrder = questionTeamOrder(questionSortPending[qKey]);
  teamOrder.forEach((ti) => {
    const t = gameState.teams[ti];
    if (t.paused) return;
    const ans = gameState.rounds[ri].questions[qi][ti] || {};
    const uw = usedW(ti, ri);
    const sel = ans.wager;
    const hasW = rivals ? ans.place !== undefined : sel !== undefined,
      hasR = rivals ? hasW : ans.correct !== undefined;
    const isFlash =
      lastAction &&
      lastAction.ri === ri &&
      lastAction.qi === qi &&
      lastAction.ti === ti;
    const isBeerFlash =
      lastAction &&
      lastAction.ri === ri &&
      lastAction.qi === qi &&
      lastAction.beerRound &&
      !isFlash;
    let ptsHtml;
    if (hasW && hasR) {
      const p = answerPoints(ans);
      ptsHtml =
        p > 0
          ? `<span class="ta-pts pts-pos">+${p}</span>`
          : `<span class="ta-pts pts-nil">0</span>`;
    } else ptsHtml = `<span class="ta-pts pts-zero">\u2014</span>`;

    let rowCls = "team-answer";
    if (isBeerFlash) rowCls += " beer-flash";
    else if (isFlash) rowCls += " flash";

    h += `<div class="${rowCls}" data-ta="${ri}-${qi}-${ti}"><span class="ta-name ta-name-clickable" role="button" tabindex="0" title="${esc(t.name || "Team " + (ti + 1))} — ${tapWord()} to view team report" onclick="openAudit(${ti})">${esc(t.name || "T" + (ti + 1))}</span><div class="ta-wagers">`;
    if (rivals)
      RIVALS_PLACES.forEach((pl) => {
        const on = ans.place === pl.place;
        h += `<button class="wager-btn place-btn${on ? " selected" : ""}${pl.place === 0 ? " place-other" : ""}" aria-pressed="${on}" aria-label="${pl.name}, ${RIVALS_PLACE_POINTS[pl.place]} points" onclick="setPlace(${ri},${qi},${ti},${pl.place})"${locked ? ' aria-disabled="true"' : ""}>${pl.label}<span class="place-pts">${RIVALS_PLACE_POINTS[pl.place]}</span>${on ? (pl.place === 0 ? `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>` : `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>`) : ""}</button>`;
      });
    wagers.forEach((w) => {
      const isSel = sel === w,
        isUsed = !isSel && uw.some((u) => u.wager === w && u.qi !== qi);
      let cls = "wager-btn",
        badge = "";
      if (isSel && ans.correct === true) {
        cls += " correct";
        badge = `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>`;
      } else if (isSel && ans.correct === false) {
        cls += " incorrect";
        badge = `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>`;
      } else if (isUsed) cls += " used";
      h += `<button class="${cls}" onclick="cycleW(${ri},${qi},${ti},${w})" ${isUsed ? "disabled" : locked ? 'aria-disabled="true"' : ""}>${w}${badge}</button>`;
    });
    h += `</div>${ptsHtml}</div>`;
  });
  // Banter lives inside .q-body (not after it) so collapsing the question via CSS
  // (.q-collapsed .q-body{display:none}) hides the banter along with the rest of
  // the body instead of leaving it visible as an orphaned sibling.
  const v = qVerdict(ri, qi);
  h += renderBanter(v, `q-${ri}-${qi}-${v}`, { sm: true });
  h += `</div>`;
  h += `</div>`;
  return h;
}

function toggleQuestion(ri, qi) {
  const key = ri + "-" + qi;
  if (collapsedQuestions.has(key)) collapsedQuestions.delete(key);
  else collapsedQuestions.add(key);
  toggleCollapse(document.getElementById("qblock-" + ri + "-" + qi), "q-collapsed", ".q-body");
}
// "Answered" per sort kind, shared by the sort actions and the Sort button's can-re-sort hint.
function qAnswered(ri, qi, ti) {
  const a = gameState.rounds[ri].questions[qi][ti];
  return isAnswered(a);
}
function bonusAnswered(ri, ti) {
  return gameState.rounds[ri].bonus[ti] != null;
}
function swAnswered(type, ti) {
  const d = wagerStore(type)[ti];
  return !!(d && d.wager != null && d.wager !== "" && d.correct != null);
}
// Every question list is A-Z, with the teams in `pending` (unanswered when Sort was tapped) on top.
// The lists and the Sort button's dot both use this, so the dot always matches what is on screen.
function questionTeamOrder(pending) {
  return applyAlphaSort(
    gameState.teams.map((_, ti) => ti),
    pending,
  );
}
function unansweredTeams(answered) {
  return new Set(gameState.teams.map((_, ti) => ti).filter((ti) => !answered(ti)));
}
// How many (non-paused) rows would change place if Sort ran right now. 0 = nothing to re-sort.
function sortMoveCount(key, answered) {
  const shown = (pending) => questionTeamOrder(pending).filter((ti) => !gameState.teams[ti].paused);
  const now = shown(questionSortPending[key]);
  const next = shown(unansweredTeams(answered));
  return now.reduce((c, ti, i) => c + (ti !== next[i] ? 1 : 0), 0);
}
// The "Sort" button. Grey outline when no row would move; solid fill plus a notification dot when a
// tap would move rows (v21.42, dot-only from v21.43). Once every team is scored, a tap returns the
// list to plain A-Z.
function sortBtnHtml(key, answered, onclick) {
  const moves = sortMoveCount(key, answered);
  const waiting = gameState.teams.some((t, ti) => !t.paused && !answered(ti));
  const title = moves
    ? `Re-sort: ${moves} team${moves === 1 ? "" : "s"} would move (${waiting ? "unanswered teams go to the top" : "back to A-Z"})`
    : "Move unanswered teams to the top (nothing to re-sort right now)";
  return `<button class="q-sort-btn${questionSortPending[key] ? " active" : ""}${moves ? " can-resort" : ""}" onclick="${onclick}" title="${title}" aria-label="Sort unanswered to top${moves ? `, ${moves} team${moves === 1 ? "" : "s"} would move` : ""}">${ICON_SORT}<span class="btn-label">Unanswered</span>${moves ? `<span class="resort-dot" aria-hidden="true"></span>` : ""}</button>`;
}
function applyQuestionSort(key, answered) {
  questionSortPending[key] = unansweredTeams(answered);
  renderAll();
}
function sortQuestion(ri, qi) {
  applyQuestionSort(ri + "-" + qi, (ti) => qAnswered(ri, qi, ti));
}
function sortBonusQuestion(ri) {
  applyQuestionSort("b" + ri, (ti) => bonusAnswered(ri, ti));
}
function sortSpecialWager(type) {
  applyQuestionSort("sw-" + type, (ti) => swAnswered(type, ti));
}
function toggleBonusQ(ri) {
  const key = "b" + ri;
  if (collapsedBonusQuestions.has(key)) collapsedBonusQuestions.delete(key);
  else collapsedBonusQuestions.add(key);
  toggleCollapse(document.getElementById("bqblock-" + ri), "bq-collapsed", ".q-body");
}


// ============================================================================
// SECTION: BONUS QUESTION (Q5) renderer
// Rounds 1 and 3 end with a bonus question where each team picks how many bonus points to claim.
// ============================================================================
function renderBQ(ri) {
  const n = activeTeamCount();
  let subDone = 0;
  for (let ti = 0; ti < gameState.teams.length; ti++) {
    if (isPaused(ti)) continue;
    if (gameState.rounds[ri].bonus[ti] != null) subDone++;
  }
  const beer = isBonusBeerRound(ri);
  const bqLocked = bonusLocked(ri);
  let badge = "";
  if (bqLocked)
    badge = `<span class="q-badge q-badge-lg q-locked-badge" title="${esc(bonusLockedMessage(ri))}">${LOCK_BADGE_SVG}Score Q4 first</span>`;
  else if (n) {
    if (beer)
      badge =
        `<span class="q-badge q-badge-lg q-beer">${ICON_BEER} Beer Round!</span>`;
    else if (subDone === n)
      badge = `<span class="q-badge q-badge-lg q-complete">${ICON_DONE} Done</span>`;
    else
      badge = `<span class="q-badge q-badge-lg q-remaining">${n - subDone} left</span>`;
  }
  const isCollapsedBQ = collapsedBonusQuestions.has("b" + ri);
  let blockCls = "question-block";
  if (beer) blockCls += " beer-round";
  else if (n > 0 && subDone === n) blockCls += " q-done";
  else if (subDone > 0) blockCls += " q-active";
  if (isCollapsedBQ) blockCls += " bq-collapsed";
  if (bqLocked) blockCls += " q-locked";
  const bqStyle = BONUS_Q_STYLE[ri] || { cls: "" };
  const bqKey = "b" + ri;
  const sortBtns = `${sortBtnHtml(bqKey, (ti) => bonusAnswered(ri, ti), `sortBonusQuestion(${ri})`)}`;
  let h = `<div class="${blockCls}" id="bqblock-${ri}"><div class="q-header"><div class="q-header-left" role="button" tabindex="0" onclick="toggleBonusQ(${ri})"><span class="q-chevron">\u25BC</span><div class="question-title bonus-title"><span class="q-round-tag rt-${Math.min(ri, 3) + 1}" aria-hidden="true">${esc(roundTitle(ri))}</span><div class="bonus-title-top"><span class="${bqStyle.cls}">Q5</span>${badge}</div><span class="${bqStyle.cls} bonus-title-sub">BONUS (0-4 \u00D7 5)</span></div></div><div class="q-header-right">${sortBtns}</div>${loadPrefs().qResultToggle ? renderQStatsRow(bonusBreakdown(gameState.rounds[ri].bonus, gameState.teams.length), " parts") : ""}</div><div class="q-body">`;
  const bqTeamOrder = questionTeamOrder(questionSortPending[bqKey]);
  bqTeamOrder.forEach((ti) => {
    const t = gameState.teams[ti];
    if (t.paused) return;
    const v = gameState.rounds[ri].bonus[ti];
    const submitted = v != null;
    const c = submitted ? v : 0;
    let ptsHtml;
    if (!submitted) ptsHtml = `<span class="bonus-pts pts-zero">\u2014</span>`;
    else if (c > 0)
      ptsHtml = `<span class="bonus-pts pts-pos">+${c * 5}</span>`;
    // No tick before the 0. A checkmark reads as "correct" everywhere else in this app, and a
    // team that got none of the four bonus questions right is the opposite of that — the mark
    // was only ever there to say "submitted, not skipped", which .submitted-zero's own styling
    // (and the row's .is-submitted state) already carry.
    else ptsHtml = `<span class="bonus-pts submitted-zero">0</span>`;
    const choices = [0, 1, 2, 3, 4]
      .map((k) => {
        const isSel = submitted && c === k;
        let cls = "bonus-choice-btn",
          cbadge = "";
        if (isSel && k === 0) {
          cls += " incorrect";
          cbadge = `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>`;
        } else if (isSel && k > 0) {
          cls += " correct";
          cbadge = `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>`;
        }
        return `<button class="${cls}" onclick="setB(${ri},${ti},${k})" title="${k} correct \u2014 +${k * 5} pts \u2014 ${tapWord()} again to unselect">${k}${cbadge}</button>`;
      })
      .join("");
    h += `<div class="bonus-row${submitted ? " is-submitted" : ""}" data-ta="bq-${ri}-${ti}"><span class="ta-name ta-name-clickable" role="button" tabindex="0" title="${esc(t.name || "Team " + (ti + 1))} \u2014 ${tapWord()} to view team report" onclick="openAudit(${ti})">${esc(t.name || "T" + (ti + 1))}</span>
      <div class="bonus-right"><div class="bonus-choice">${choices}</div>
      ${ptsHtml}</div></div>`;
  });
  // Only a Beer Round gets banter here — "next question" doesn't fit since a bonus question
  // is immediately followed by a new round, not another question.
  if (beer) h += renderBanter("beer", `bq-${ri}-beer`, { sm: true });
  return h + `</div></div>`;
}


// ============================================================================
// SECTION: SPECIAL WAGERS: halftime and final wagers (and Q5 wagers in other modes)
// A team stakes up to a maximum number of points on one question.
// ============================================================================
// Halftime and final wagers are identical except for range, labels and setters.
function renderSpecialWager(type) {
  const isFinal = type === "final";
  const data = wagerStore(type);
  const max = wagerMax(type);
  const sectionCls = isFinal
    ? "special-section final-wager"
    : "special-section";
  const titleSub = isRivals()
    ? `WAGER ON #1 (1-${max})`
    : `BONUS WAGER (1-${max})`;
  const SETTERS = {
    wager1: ["setW1", "setC1"],
    halftime: ["setHW", "setHC"],
    wager3: ["setW3", "setC3"],
    final: ["setFW", "setFC"],
  };
  const [wSet, cSet] = SETTERS[type];
  const beer = !isRivals() && isSpecialBeerRound(type); // Rivals has no Beer Round
  const swN = activeTeamCount();
  let swDone = 0;
  for (let ti = 0; ti < gameState.teams.length; ti++) {
    if (isPaused(ti)) continue;
    const d = data[ti];
    if (d && d.wager != null && d.wager !== "" && d.correct != null) swDone++;
  }
  const swRi = roundWagerTypeIndex(type);
  const swLocked = swRi >= 0 && bonusLocked(swRi, type);
  let swBadge = "";
  if (swLocked)
    swBadge = `<span class="q-badge q-locked-badge" title="${esc(bonusLockedMessage(swRi))}">${LOCK_BADGE_SVG}Score Q4 first</span>`;
  else if (swN) {
    if (beer)
      swBadge = `<span class="q-badge q-beer">${ICON_BEER} Beer Round!</span>`;
    else if (swDone === swN)
      swBadge = `<span class="q-badge q-complete">${ICON_DONE} Done</span>`;
    else
      swBadge = `<span class="q-badge q-remaining">${swN - swDone} left</span>`;
  }
  const swCollapsed = collapsedSpecialWagers.has(type);
  const swKey = "sw-" + type;
  // Same "Crowd-Wisdom Percentage" gate the regular Q1-4 rows use (see
  // renderQStatsRow's other call site) — this row was showing the correct/incorrect tally unconditionally,
  // ignoring the toggle entirely, so turning the setting Off didn't hide it here like it does
  // everywhere else.
  const swResultToggle = !!loadPrefs().qResultToggle;
  const sortBtns = `${sortBtnHtml(swKey, (ti) => swAnswered(type, ti), `sortSpecialWager('${type}')`)}`;
  let h = `<div class="${sectionCls}${beer ? " beer-round" : ""}${swLocked ? " q-locked" : ""}${swCollapsed ? " sw-collapsed" : ""}" id="swblock-${type}"><div class="sw-header"><div class="sw-header-left" role="button" tabindex="0" onclick="toggleSpecialWager('${type}')"><span class="q-chevron">\u25BC</span><h3 class="sw-title">${swRi >= 0 ? `<span class="q-round-tag rt-${Math.min(swRi, 3) + 1}" aria-hidden="true">${esc(roundTitle(swRi))}</span>` : ""}<span class="sw-title-row">Q5${swBadge}</span><span class="sw-title-sub">${titleSub}</span></h3></div><div class="q-header-right">${sortBtns}</div>${swResultToggle ? renderQStatsRow(scoreBreakdown(data, swN)) : ""}</div>`;
  // No "Beer Round! Everyone got it right!" stripe under the header. The header's own Beer Round
  // badge is two inches away and says the same thing, and the whole block is already washed gold
  // with a gold border — three statements of one fact. Same call, same reasoning, as removing the
  // bonus questions' version of this line in v18.57.
  h += `<div class="sw-body">`;
  const swTeamOrder = questionTeamOrder(questionSortPending[swKey]);
  swTeamOrder.forEach((ti) => {
    const t = gameState.teams[ti];
    if (t.paused) return;
    const d = data[ti] || {};
    const w = d.wager != null && d.wager !== "" ? +d.wager : null;
    let pts = `<span class="ta-pts pts-zero">\u2014</span>`;
    if (w != null && d.correct != null) {
      const p = d.correct ? w : -w;
      pts = `<span class="ta-pts ${p > 0 ? "pts-pos" : p < 0 ? "pts-neg" : "pts-nil"}">${p > 0 ? "+" : ""}${p}</span>`;
    }
    let selOpts = `<option value=""${w == null ? " selected" : ""}>\u2014</option>`;
    for (let n = 1; n <= max; n++) {
      selOpts += `<option value="${n}"${w === n ? " selected" : ""}>${n}</option>`;
    }
    const selectHtml = `<select class="sw-select" aria-label="Wager amount (1\u2013${max})" onchange="${wSet}(${ti},this.value)">${selOpts}</select>`;
    h += `<div class="special-wager-row" data-ta="${type}-${ti}">
      <span class="ta-name ta-name-clickable" role="button" tabindex="0" title="${esc(t.name || "Team " + (ti + 1))} \u2014 ${tapWord()} to view team report" onclick="openAudit(${ti})">${esc(t.name || "T" + (ti + 1))}</span>
      ${selectHtml}
      <div class="ta-result">
        <button class="result-btn ${d.correct === true ? "correct-sel" : ""}" onclick="${cSet}(${ti},true)" aria-label="Mark correct">${ICON_MARK_CORRECT}${d.correct === true ? `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>` : ""}</button>
        <button class="result-btn ${d.correct === false ? "incorrect-sel" : ""}" onclick="${cSet}(${ti},false)" aria-label="Mark incorrect">${ICON_MARK_INCORRECT}${d.correct === false ? `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>` : ""}</button>
      </div>
      ${pts}
    </div>`;
  });
  // Only a Beer Round gets banter here — "next question" doesn't fit since this wager is
  // immediately followed by a new round (or Final Results), not another question.
  if (beer) h += renderBanter("beer", `sw-${type}-beer`, { sm: true });
  return h + `</div></div>`;
}
function toggleSpecialWager(type) {
  if (collapsedSpecialWagers.has(type)) collapsedSpecialWagers.delete(type);
  else collapsedSpecialWagers.add(type);
  toggleCollapse(document.getElementById("swblock-" + type), "sw-collapsed", ".sw-body");
}
function renderHT() {
  return renderSpecialWager("halftime");
}
function renderFW() {
  return renderSpecialWager("final");
}


// ============================================================================
// SECTION: SIDEBAR SCOREBOARD: the live standings column (a swipe-up sheet on phones)
// renderSB() -> renderSBBody() -> buildScores() builds the ranked list with medals and tooltips.
// ============================================================================
function toggleSidebar() {
  // A just-finished swipe on the peek strip or the sheet's grab handle (see the drag IIFE near
  // the bottom of this file) fires a click on release — swallow that one so the drag doesn't
  // also re-toggle right back.
  if (suppressNextSheetClick) {
    suppressNextSheetClick = false;
    return;
  }
  const sb = document.getElementById("sidebar");
  const open = sb.classList.toggle("open");
  document.getElementById("sidebarBackdrop")?.classList.toggle("show", open);
  // Lock the page behind the open sheet (see html.sheet-open in styles.css) so a swipe never
  // scrolls the background while the scores sit still.
  document.documentElement.classList.toggle("sheet-open", open);
  if (!open) closeSbMenu();
  const peek = document.getElementById("mobileScoresPeek");
  if (peek) {
    peek.setAttribute("aria-expanded", String(open));
    peek.setAttribute("aria-label", open ? "Close scores" : "Open scores");
    peek.classList.toggle("msp-hidden", open);
  }
}

function renderSB() {
  withScoreMemo(() => {
    renderSBBody();
    // The score race panel follows every score change (js/host-tools.js loads later).
    if (typeof renderScoreRace === "function") renderScoreRace();
  });
}
function renderSBBody() {
  const body = document.getElementById("sidebarBody");
  if (!body) return;
  // .scores-list — not sidebarBody — is the element that actually scrolls (see its own CSS
  // comment in styles.css): sidebarBody is a flex column sized to exactly fit its children
  // (sort-controls + sort-mode-label + scores-list), so its own scrollTop is always 0 and a
  // write to it is a no-op. buildScores() below rebuilds .scores-list from scratch on every
  // render — a brand-new element via innerHTML — which silently resets ITS scrollTop to 0
  // unless something restores it on THAT element specifically. Nothing did: every tap on Entry/
  // Shuffle/Asc/Desc (and, at enough teams to actually overflow the list, every craft-prize tap
  // too) was snapping the scores list back to its very top, which read as "the view moves" —
  // sidebarBody's own scrollTop, the thing this used to read/write, never moved at all.
  const oldList = body.querySelector(".scores-list");
  const sy = oldList ? oldList.scrollTop : 0;
  // Anchor on whatever score-row was just tapped (see lastSBClickAnchorSel / the shared click
  // listener above), the same technique renderLeft's pinAnchor uses and for the same reason —
  // see the comment on renderSB above.
  const anchorSel = lastSBClickAnchorSel;
  lastSBClickAnchorSel = null;
  const anchorBefore = anchorSel
    ? body.querySelector(anchorSel)?.getBoundingClientRect().top
    : undefined;
  const newBody = `<div class="sort-controls">
    <button class="sort-btn ${scoreSortMode === "entry" ? "active" : ""}" onclick="setSortMode('entry')">Entry</button>
    <button class="sort-btn ${scoreSortMode === "random" ? "active" : ""}" onclick="setSortMode('random')" title="Shuffle" aria-label="Shuffle">${ICON_SHUFFLE}<span class="sr-only">Shuffle</span></button>
    <button class="sort-btn ${scoreSortMode === "asc" ? "active" : ""}" onclick="setSortMode('asc')">${ICON_ARROW_UP} Asc</button>
    <button class="sort-btn ${scoreSortMode === "desc" ? "active" : ""}" onclick="setSortMode('desc')">${ICON_ARROW_DOWN} Desc</button>
  </div><div class="sort-mode-label">${sortModeLabel()}</div>${buildScores()}`;
  // Same no-op-write skip as renderLeft() above — compared against the cached string actually
  // assigned last time, not body.innerHTML read back from the DOM. See renderLeft()'s comment
  // for why the DOM's own serialization isn't a reliable equality check here.
  if (newBody !== lastRenderedSBHTML) {
    body.innerHTML = newBody;
    lastRenderedSBHTML = newBody;
  }
  const list = body.querySelector(".scores-list");
  const anchorEl =
    anchorBefore === undefined ? null : body.querySelector(anchorSel);
  // Puts the anchor back at the exact on-screen offset it had before the re-render — see
  // renderLeft's pinAnchor for the full reasoning. Returns false (never moving anything) when
  // there's no anchor or no list, so callers fall back to the raw sy restore below.
  const pinAnchor = () => {
    if (!anchorEl || !list) return false;
    const delta = anchorEl.getBoundingClientRect().top - anchorBefore;
    // list is a brand-new element (buildScores() rebuilt it via innerHTML above), not the same
    // node sy was read from — its scrollTop starts at 0, so this has to be sy+delta, not the
    // += renderLeft's pinAnchor uses on #mainContent, which (unlike .scores-list) persists
    // across the render and so already carries sy into this line on its own.
    if (Math.abs(delta) < 0.5) {
      list.scrollTop = sy;
      return true;
    }
    list.scrollTop = sy + delta;
    return true;
  };
  if (!pinAnchor() && list) list.scrollTop = sy;
  // Batched with renderLeft()'s own reassert — see scheduleScrollReassert's comment.
  scheduleScrollReassert(() => {
    if (!pinAnchor() && list) list.scrollTop = sy;
  });
}

function buildScores() {
  if (!gameState.teams.length)
    return '<div class="scores-list" style="color:var(--text-muted);padding:12px;">Add teams to begin.</div>';
  const rm = rankMap();
  const order = getDisplayOrder();
  let h = '<div class="scores-list">';
  order.forEach((ti) => {
    const t = gameState.teams[ti],
      rank = rm[ti],
      rc = rank <= 3 ? "sr-rank-" + rank : "";
    // r1..r4/ht/fw/bi/nj/adj are exactly the addends grandTotal(ti) itself would sum — computed
    // once here and reused for both the total and the tooltip's own breakdown, rather than
    // calling grandTotal(ti) (which re-sums roundSub() across all 4 rounds internally) AND
    // separately calling roundSub() another 4 times just for the tooltip, on every team, on
    // every sidebar render.
    const r1 = roundSub(ti, 0),
      r2 = roundSub(ti, 1),
      r3 = roundSub(ti, 2),
      r4 = roundSub(ti, 3);
    const ht = htPts(ti),
      fw = fwPts(ti),
      bi = t.bonusItem ? 5 : 0,
      nj = t.njcb ? 3 : 0,
      adj = t.adjustment || 0;
    const w1 = w1Pts(ti),
      w3 = w3Pts(ti);
    // grandTotal() is the single source of truth (it also adds the Q5 wager stores w1/w3 that
    // Theme Night, Tune and Rivals use), so the sidebar can never drift from Final Results/ranking.
    const tot = grandTotal(ti);
    const sg = (n) => (n >= 0 ? "+" : "") + n;
    const tip = ["R1:" + r1];
    if (hasQ5Wagers()) tip.push("W1:" + sg(w1));
    tip.push("HT:" + sg(ht), "R2:" + r2, "R3:" + r3);
    if (isTune() || isRivals()) tip.push("W3:" + sg(w3));
    tip.push("FW:" + sg(fw), "R4:" + r4);
    if (bi) tip.push("Item:+5");
    if (nj) tip.push("NJCB:+3");
    if (adj) tip.push("Adj:" + (adj > 0 ? "+" : "") + adj);
    const cb = t.craftPrize ? " cb-prize" : "";
    const cbTag = t.craftPrize
      ? ` <span class="cb-tag">${ICON_BEER} CB Prize</span>`
      : "";
    const menuOpen = sbMenuTeamId === t.id;
    h += `<div class="score-row${cb}${rc ? " " + rc : ""}${menuOpen ? " sr-menu-open" : ""}" data-ti="${ti}" title="${tip.join(" | ")}" onclick="onScoreRowClick(event,${ti})" oncontextmenu="onScoreRowContextMenu(event,${ti})"><span class="sr-rank ${rc}">${rank}</span><span class="sr-name sr-name-clickable" role="button" tabindex="0" aria-expanded="${menuOpen}" title="${tip.join(" | ")}&#10;${tapWordCap()} for team options">${esc(t.name || "Team " + (ti + 1))}${cbTag}</span><span class="sr-score">${tot}</span>${menuOpen ? sbMenuHtml(ti) : ""}</div>`;
  });
  return h + "</div>";
}

// The row menu: opens under a team's row on a tap, click or right-click.
function sbMenuHtml(ti) {
  const drawing = !!(craftDrawState && craftDrawState.active);
  const name = esc(gameState.teams[ti].name || "Team " + (ti + 1));
  return `<div class="sr-menu" role="group" aria-label="Options for ${name}" title="">
    <button type="button" class="btn sr-menu-btn" onclick="openAuditFromSbMenu(${ti})">Team Report</button>
    <button type="button" class="btn sr-menu-btn" onclick="chooseCraftWinnerFromSbMenu(${ti})"${drawing ? " disabled" : ""}>${gameState.teams[ti].craftPrize ? "Clear Craft Prize winner" : "Set as Craft Prize winner"}</button>
    ${drawing ? '<p class="sr-menu-note">Wait for the drumroll to finish.</p>' : ""}
  </div>`;
}
// Redraws the list, then puts keyboard focus back on the row the redraw replaced.
function setSbMenu(ti, open) {
  const t = gameState.teams[ti];
  if (!t) return;
  const body = document.getElementById("sidebarBody");
  const hadFocus = !!body && body.contains(document.activeElement);
  sbMenuTeamId = open ? t.id : null;
  renderSB();
  if (hadFocus) body.querySelector(`.score-row[data-ti="${ti}"] .sr-name`)?.focus({ preventScroll: true });
  // A menu opened on the bottom row would be below the fold. After renderSB's own scroll restore.
  if (open) setTimeout(revealSbMenu, 60);
}
function revealSbMenu() {
  const list = document.querySelector("#sidebarBody .scores-list");
  const row = list?.querySelector(".sr-menu-open");
  if (!row) return;
  const below = row.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
  if (below > 0) list.scrollTop += below;
}
function closeSbMenu() {
  if (sbMenuTeamId === null) return false;
  const ti = gameState.teams.findIndex((t) => t.id === sbMenuTeamId);
  if (ti < 0) sbMenuTeamId = null;
  else setSbMenu(ti, false);
  return true;
}
function onScoreRowClick(e, ti) {
  if (e.target.closest(".sr-menu")) return; // the menu's own buttons and the space around them
  setSbMenu(ti, sbMenuTeamId !== gameState.teams[ti]?.id);
}
// Right-click or two-finger click (and a long press on Android) opens the same menu.
function onScoreRowContextMenu(e, ti) {
  e.preventDefault();
  if (sbMenuTeamId !== gameState.teams[ti]?.id) setSbMenu(ti, true);
}
function openAuditFromSbMenu(ti) {
  closeSbMenu();
  openAudit(ti);
}
// Setting a winner by hand asks first when it would replace one, or pick a team the draw would skip.
async function chooseCraftWinnerFromSbMenu(ti) {
  const t = gameState.teams[ti];
  if (!t || craftDrawState?.active) return;
  closeSbMenu();
  if (!t.craftPrize) {
    const name = t.name || "Team " + (ti + 1);
    const current = gameState.teams.find((x) => x.craftPrize);
    const notes = [];
    if (t.paused) notes.push(`${name} is paused.`);
    else if (!craftEligiblePool().includes(ti))
      notes.push(`${name} is in a top place that the drawing leaves out.`);
    if (current)
      notes.push(`Replace ${current.name || "Team " + (gameState.teams.indexOf(current) + 1)} with ${name} as the Craft Prize winner?`);
    else if (notes.length) notes.push("Set them as the Craft Prize winner anyway?");
    if (notes.length && !(await appConfirm(notes.join("\n\n"), { okLabel: current ? "Replace" : "Set winner" }))) return;
  }
  // The roster or a drumroll may have changed while the question was up.
  const at = gameState.teams.indexOf(t);
  if (at < 0 || craftDrawState?.active) return;
  toggleCraftPrize(at);
}
// A press anywhere else closes the menu.
document.addEventListener("click", (e) => {
  if (!e.target.closest(".score-row")) closeSbMenu();
});


// ============================================================================
// SECTION: TEAM MANAGEMENT: add, remove, pause, rename and re-sort teams
// Removing a team has to shift every index stored in gameState, which is what reindexAfterRemoval() does.
// ============================================================================
// Indices into gameState.teams in the order the Teams section shows them: entry order, or by name
// (blank names last) when the A-Z / Z-A view is on. Nothing is reordered in the data.
function teamEntryOrder() {
  const idx = gameState.teams.map((_, i) => i);
  if (!teamAlphaSort && !teamGuessSort) return idx;
  if (!teamSortSnapshot) teamSortSnapshot = computeTeamSort();
  // Teams added (or renamed) since the last tap stay put: new ones land at the end until A-Z is tapped again.
  const seen = new Set(teamSortSnapshot);
  return teamSortSnapshot.concat(idx.filter((i) => !seen.has(i)));
}
function computeTeamSort() {
  const idx = gameState.teams.map((_, i) => i);
  const dir = teamAlphaSort === "za" ? -1 : 1;
  const nm = (i) => (gameState.teams[i].name || "").trim();
  const noGuess = (i) => {
    const g = gameState.teams[i].scoreGuess;
    return g === "" || g == null;
  };
  return idx.sort((a, b) => {
    if (teamGuessSort && noGuess(a) !== noGuess(b)) return noGuess(a) === (teamGuessSort === "first") ? -1 : 1;
    if (!teamAlphaSort) return a - b;
    const x = alphaSortKey(nm(a)),
      y = alphaSortKey(nm(b));
    if (!x !== !y) return x ? -1 : 1;
    return dir * x.localeCompare(y, undefined, { sensitivity: "base", numeric: true }) || a - b;
  });
}
// True when the frozen team order has drifted from what a fresh sort would give (teams added or renamed).
function teamResortPending() {
  return (
    !!(teamAlphaSort || teamGuessSort) &&
    computeTeamSort().join() !== teamEntryOrder().join()
  );
}
function toggleTeamGuessSort() {
  if (!teamAlphaSort && teamResortPending()) {
    teamSortSnapshot = undefined; // dot showing: re-sort in place instead of turning the sort off
    renderAll();
    return;
  }
  teamGuessSort = { false: "first", first: "last", last: false }[teamGuessSort];
  teamSortSnapshot = undefined;
  renderAll();
}
function cycleTeamAlphaSort() {
  if (teamResortPending()) {
    teamSortSnapshot = undefined; // dot showing: re-sort in place instead of advancing A-Z to Z-A
    renderAll();
    return;
  }
  teamAlphaSort = { undefined: "az", az: "za", za: undefined }[teamAlphaSort];
  teamSortSnapshot = undefined;
  renderAll();
}
// The Teams section's name field. Everything else that shows the name is redrawn, but the Teams rows
// are left in place: they don't re-sort until A-Z is tapped, and focus can move on to the next field.
function setTeamName(ti, v) {
  if (!gameState.teams[ti]) return;
  gameState.teams[ti].name = v;
  autosave();
  renderSB();
  afterPointerRelease(() => renderLeft("sec-teams"));
}
// Leaving a field by pressing something else fires "change" before that click lands, so redrawing right
// away could replace the button under the pointer and lose the click. Wait until the press is over.
let pointerIsDown = false;
document.addEventListener("pointerdown", () => (pointerIsDown = true), true);
["pointerup", "pointercancel"].forEach((type) =>
  document.addEventListener(type, () => (pointerIsDown = false), true),
);
function afterPointerRelease(fn) {
  if (!pointerIsDown) return fn();
  const done = () => {
    document.removeEventListener("pointerup", done);
    document.removeEventListener("pointercancel", done);
    setTimeout(fn, 0); // after the click that follows pointerup
  };
  document.addEventListener("pointerup", done);
  document.addEventListener("pointercancel", done);
}
// Team Report's name field: same edit as the Teams section, then refresh the rest of the app.
function setAuditTeamName(ti, v) {
  if (!gameState.teams[ti]) return;
  gameState.teams[ti].name = v.slice(0, FIELD_MAX.teamName);
  autosave();
  renderAll();
}
function addTeam() {
  if (gameState.teams.length >= MAX_TEAMS) return;
  gameState.teams.push(freshTeam(""));
  autosave();
  renderAll();
}
// The + Add Team button: the cursor goes straight into the new name field, ready for typing.
// addTeam() itself leaves focus alone, because the tour also calls it.
function addTeamAndFocus() {
  const before = gameState.teams.length;
  addTeam();
  if (gameState.teams.length === before) return;
  // Found by team number, since an A-Z or No guess sort can show the new team out of last place.
  document.querySelector(`#sec-teams .team-entry[data-ti="${before}"] input[type="text"]`)?.focus();
}
// Shift all integer keys above the removed index down by one (returns a new map).
function reindexAfterRemoval(map, ti) {
  const out = {};
  for (const k in map) {
    const i = parseInt(k, 10);
    if (i < ti) out[i] = map[k];
    else if (i > ti) out[i - 1] = map[k];
  }
  return out;
}
const PAUSE_ICON_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><line x1="9" y1="6" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="18"/></svg>';
function togglePause(ti) {
  const t = gameState.teams[ti];
  if (!t) return;
  t.paused = !t.paused;
  announce(`${teamLabel(ti)} ${t.paused ? "paused" : "resumed"}`);
  autosave();
  renderAll();
}
async function removeTeam(ti) {
  const name = gameState.teams[ti]?.name || "Team " + (ti + 1);
  const msg = checkGameStarted()
    ? 'Remove "' +
      name +
      '"? This also deletes every round, bonus, and wager score already entered for them — it can’t be undone.'
    : 'Remove "' + name + '"?';
  if (!(await appConfirm(msg, { danger: true, okLabel: "Remove" }))) return;
  removeTeamAt(ti);
  autosave();
  renderAll();
}
// Deletes team ti and reindexes everything that points at teams. No confirm, save, or render — callers do those.
function removeTeamAt(ti) {
  gameState.teams.splice(ti, 1);
  // The craft prize winner stores a team INDEX; follow the team by its id, and drop the winner if
  // that team is the one removed (otherwise the index would now name the next team along).
  const cw = gameState.craftPrizeWinner;
  if (cw && cw.teamId) {
    const at = gameState.teams.findIndex((t) => t.id === cw.teamId);
    if (at < 0) gameState.craftPrizeWinner = null;
    else cw.ti = at;
  }
  const reindex = (list) => list.filter((i) => i !== ti).map((i) => (i > ti ? i - 1 : i));
  if (teamSortSnapshot) teamSortSnapshot = reindex(teamSortSnapshot);
  for (const key in questionSortPending) questionSortPending[key] = new Set(reindex([...questionSortPending[key]]));
  const newAdj = new Set();
  adjOpenTeams.forEach((i) => {
    if (i < ti) newAdj.add(i);
    else if (i > ti) newAdj.add(i - 1);
  });
  adjOpenTeams = newAdj;
  for (let ri = 0; ri < 4; ri++) {
    for (let qi = 0; qi < 4; qi++)
      gameState.rounds[ri].questions[qi] = reindexAfterRemoval(
        gameState.rounds[ri].questions[qi],
        ti,
      );
    gameState.rounds[ri].bonus = reindexAfterRemoval(
      gameState.rounds[ri].bonus,
      ti,
    );
  }
  gameState.wager1 = reindexAfterRemoval(gameState.wager1, ti);
  gameState.wager3 = reindexAfterRemoval(gameState.wager3, ti);
  gameState.halftime = reindexAfterRemoval(gameState.halftime, ti);
  gameState.finalWager = reindexAfterRemoval(gameState.finalWager, ti);
  // Exclude Top can never cover the whole remaining roster (at least one team must stay
  // eligible for the craft prize) — a removal can push a previously-valid setting over that
  // new N-1 ceiling, so pull it back in line rather than leaving a stale, now-invalid number.
  const maxExcludeN = Math.max(1, activeTeamCount() - 1);
  if ((gameState.meta.excludeTopN || 2) > maxExcludeN)
    gameState.meta.excludeTopN = maxExcludeN;
}
// Advanced Settings > Shuffle Teams: randomise the entry order (Fisher-Yates), e.g. after importing
// the same regulars from a previous game. Only before scoring starts, so no score is ever
// reattached to a different team; per-team state that follows a team by position is reset.
function syncShuffleBtn() {
  const b = document.getElementById("shuffleTeamsBtn");
  if (b) b.disabled = gameState.teams.length < 2 || checkGameStarted();
}
function shuffleTeams() {
  if (gameState.teams.length < 2) return showToast("Add at least two teams to shuffle.");
  if (checkGameStarted()) return showToast("Scoring has started, so the team order is locked.");
  const order = gameState.teams.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const newIdx = new Map(order.map((old, ni) => [old, ni]));
  gameState.teams = order.map((old) => gameState.teams[old]);
  const cw = gameState.craftPrizeWinner;
  if (cw && cw.teamId) {
    const at = gameState.teams.findIndex((t) => t.id === cw.teamId);
    if (at < 0) gameState.craftPrizeWinner = null;
    else cw.ti = at;
  }
  adjOpenTeams = new Set([...adjOpenTeams].map((i) => newIdx.get(i)).filter((i) => i != null));
  for (const key in questionSortPending)
    questionSortPending[key] = new Set([...questionSortPending[key]].map((i) => newIdx.get(i)).filter((i) => i != null));
  teamSortSnapshot = undefined;
  announce("Team order shuffled");
  autosave();
  renderAll();
}
// Advanced Settings: delete every team that has no Final score guess (never leaves the roster empty).
async function removeTeamsWithoutGuess() {
  const missing = [];
  gameState.teams.forEach((t, i) => {
    if (t.scoreGuess === "" || t.scoreGuess == null) missing.push(i);
  });
  if (!missing.length) {
    await appConfirm("Every team already has a score guess — nothing to delete.", { okLabel: "OK" });
    return;
  }
  if (missing.length === gameState.teams.length) {
    await appConfirm("No team has a score guess, so deleting them all would empty the roster. Nothing was deleted.", { okLabel: "OK" });
    return;
  }
  const names = missing.map((i) => gameState.teams[i].name || "Team " + (i + 1)).join(", ");
  const extra = checkGameStarted() ? " This also deletes every score already entered for them." : "";
  const msg = `Delete ${missing.length} team${missing.length === 1 ? "" : "s"} with no score guess (${names})?${extra} It can’t be undone.`;
  if (!(await appConfirm(msg, { danger: true, okLabel: "Delete" }))) return;
  for (let k = missing.length - 1; k >= 0; k--) removeTeamAt(missing[k]);
  announce(`Deleted ${missing.length} team${missing.length === 1 ? "" : "s"} with no score guess`);
  autosave();
  renderAll();
}
function toggleAdj(ti) {
  if (adjOpenTeams.has(ti)) adjOpenTeams.delete(ti);
  else adjOpenTeams.add(ti);
  renderLeft();
}
function adjPts(ti, d) {
  if (!gameState.teams[ti]) return;
  gameState.teams[ti].adjustment = (gameState.teams[ti].adjustment || 0) + d;
  autosave();
  renderAll();
}

// ---- GAME SUBMISSION STEPS (Game Submission) ----------------------------------------------
// One numbered list, top to bottom, each step carrying its own button: a backup file (Optional),
// Winner Photos (with the team names to paste under its link), the PDF, then Game Confirmation
// (submit the saved PDF). Nothing is gated or forced, so any step
// can be skipped. Which steps were tapped is kept in memory only; reset by resetBoardUi() for a new game. The guided tour never ticks it.
function finishActionHtml(k) {
  const rect = (icon, label, sub) =>
    `${icon}<span class="finish-rect-text"><span class="finish-rect-label">${label}</span>${sub ? `<span class="finish-rect-sub">${sub}</span>` : ""}</span>`;
  if (k === "backup") return `<button class="btn finish-rect" onclick="saveToFile()" title="Save backup" aria-label="Save backup">${rect(ICON_SAVE, "Save backup")}</button>`;
  if (k === "pdf") return `<button class="btn finish-rect" onclick="exportPDF()" title="Download PDF" aria-label="Download PDF">${rect(ICON_PDF, "Download PDF")}</button>`;
  if (k === "confirm")
    return `<a class="btn finish-rect jd-upload-btn" href="${FINISH_CONFIRM_URL}" target="_blank" rel="noopener noreferrer" title="Game Confirmation" aria-label="Game Confirmation" onclick="markFinish('confirm')">${rect(ICON_FAWKES, "Open the Game Confirmation Form")}</a>`;
  if (k === "photos") {
    const w = gameState.craftPrizeWinner;
    const note = w && gameState.teams[w.ti] ? "" : `<p class="finish-warn">No Craft Prize winner drawn yet.</p>`;
    return `<a class="btn finish-rect photo-upload-btn" href="${FINISH_PHOTOS_URL}" target="_blank" rel="noopener noreferrer" title="Upload winner photos" aria-label="Upload winner photos" onclick="markFinish('photos')">${rect(ICON_CAMERA, "Open the Winner Photos Form")}</a>${winnerCopyButtonsHtml()}${note}`;
  }
  return "";
}
function finishChecklistHtml() {
  let h = `<ol class="finish-list">`;
  FINISH_STEPS.forEach((x, i) => {
    h += `<li class="finish-item"><span class="finish-box" aria-hidden="true">${i + 1}</span><div class="finish-body"><span class="finish-text">${x.label}${x.hint ? `<span class="finish-hint">${x.hint}</span>` : ""}</span>${finishActionHtml(x.k)}</div></li>`;
  });
  return h + "</ol>";
}
// Remembers which steps were tapped. Nothing is ticked on screen, because the app can't tell whether a
// form was really submitted; this only drives the "no backup yet" warning and the step 4 clear prompt.
function markFinish(key) {
  if (typeof Tutorial !== "undefined" && Tutorial.isActive && Tutorial.isActive()) return;
  finishDone.add(key);
  // The clear-this-scoresheet prompt only appears once the host taps step 4 (Game Confirmation).
  if (key === "confirm") document.getElementById("exportPrompt")?.classList.add("show");
}
// "Yes" on the post-export prompt: same safety net as Clear Session when no backup was saved.
function clearAfterExport() {
  if (gameState.teams.length && !finishDone.has("backup")) confirmClearSession();
  else startNewGame();
}

// ============================================================================
// SECTION: SCORE-CHANGING ACTIONS: the functions your clicks end up in
// cycleW cycles a team's wager button (unscored -> correct -> incorrect -> cleared); markAll does the whole table at once; adjPts is a manual +/- fix.
// ============================================================================
function cycleW(ri, qi, ti, w) {
  if (!canScore()) return;
  if (questionLocked(ri, qi)) return showToast(questionLockedMessage(ri, qi));
  const q = gameState.rounds[ri].questions[qi];
  const a = q[ti] || {};
  if (a.wager === w) {
    // same wager re-clicked: correct -> incorrect -> fully cleared (remove the slot entirely)
    if (a.correct === true) a.correct = false;
    else delete q[ti];
  } else {
    // blocked duplicate returns without ever creating an empty slot
    if (usedW(ti, ri).find((u) => u.wager === w && u.qi !== qi)) return;
    a.wager = w;
    a.correct = true;
    q[ti] = a;
  }
  // Say what just happened. The row updates visually, but focus never moves, so without this a
  // screen-reader user gets nothing back from the tap that just scored a team.
  const now = q[ti];
  announce(
    !now
      ? `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1} cleared`
      : `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1}, wager ${now.wager}, ${now.correct ? "correct, plus " + now.wager : "incorrect, 0"} points. Total ${grandTotal(ti)}`,
  );
  const wasBeer = beerRoundToasted.has(ri + "-" + qi);
  lastAction = { ri, qi, ti };
  gameState.gameStarted = true;
  autosave();
  // Check beer round BEFORE re-render so we can set beer flash context
  const nowBeer = isBeerRound(ri, qi);
  if (nowBeer && !wasBeer) {
    lastAction.beerRound = true;
  }
  renderAll();
  checkBeerRound(ri, qi);
  setTimeout(() => {
    lastAction = null;
  }, 900);
}
// Rivals Q1-4: set the survey place a team's answer landed on. Tapping the selected place again
// clears it (a place is a single choice, so there is no correct -> incorrect -> clear cycle).
function setPlace(ri, qi, ti, place) {
  if (!canScore()) return;
  if (questionLocked(ri, qi)) return showToast(questionLockedMessage(ri, qi));
  const q = gameState.rounds[ri].questions[qi];
  if (q[ti] && q[ti].place === place) delete q[ti];
  else q[ti] = { place };
  const now = q[ti];
  announce(
    !now
      ? `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1} cleared`
      : `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1}, ${now.place ? "number " + now.place + ", plus " + RIVALS_PLACE_POINTS[now.place] : "not in the top 3, 0"} points. Total ${grandTotal(ti)}`,
  );
  lastAction = { ri, qi, ti };
  gameState.gameStarted = true;
  autosave();
  renderAll();
  setTimeout(() => {
    lastAction = null;
  }, 900);
}
function markAll(ri, qi, correct) {
  if (!canScore()) return;
  announce(
    `All wagered teams marked ${correct ? "correct" : "incorrect"} for round ${ri + 1} question ${qi + 1}`,
  );
  const wasBeer = beerRoundToasted.has(ri + "-" + qi);
  gameState.teams.forEach((_, ti) => {
    const a = gameState.rounds[ri].questions[qi][ti];
    if (a && a.wager !== undefined) a.correct = correct;
  });
  lastAction = null;
  gameState.gameStarted = true;
  autosave();
  renderAll();
  if (correct && !wasBeer) checkBeerRound(ri, qi);
}

// ============================================================================
// SECTION: VALIDATION + canScore(): scoring stays locked until Event Details are filled in properly
// isQuizIdValid / isLocationValid / isHostNameValid feed the red 'required' labels.
// ============================================================================
// Accepts 1-5 letters, optional dash, 1-4 digits (e.g. "AB-123", "ABCDE1234").
function isQuizIdValid(v) {
  const s = (v || "").trim();
  return /^[A-Za-z]{1,5}-?\d{1,4}$/.test(s);
}
// Required-ness is just "something's in the field" — deliberately separate from isQuizIdValid
// so the format hint stays advisory-only and doesn't start blocking scoring on its own.
function isQuizIdEntered(v) {
  return !!(v || "").trim();
}
function isLocationValid(v) {
  return !!(v || "").trim();
}
function isHostNameValid(v) {
  return !!(v || "").trim();
}

// Guard: before the very first scoring action, a Quiz ID, Host Name, and Location must all be
// entered, and every team must have a guess. Quiz ID's format is still free-entry — it just
// has to be non-empty, not match any particular pattern. After the game has started once,
// this check is bypassed.
function canScore() {
  if (gameState.gameStarted) return true;
  // Each blocked case says why in a toast with a shrinking timer bar (not a modal), opens the
  // section where the host can fix it, and scrolls there.
  const block = (msg, secId, rerender) => {
    showToast(msg, 7000);
    const sec = document.getElementById(secId);
    if (sec) {
      if (sec.classList.contains("collapsed")) sec.classList.remove("collapsed");
      sec.scrollIntoView({ behavior: smoothBehavior(), block: "start" });
    }
    if (rerender) renderLeft();
    return false;
  };
  // Required means entered, not "matches the pattern" — Quiz ID's format hint stays purely
  // advisory (v16.41), so a value that just doesn't look typical still satisfies this gate.
  if (!isQuizIdEntered(gameState.meta.quizId))
    return block("Scoring is locked: enter a Quiz ID in Event Details first.", "sec-meta", true);
  if (isTheme() && !(gameState.meta.themeName || "").trim())
    return block("Scoring is locked: enter a Theme Name in Event Details first.", "sec-meta", true);
  if (!isHostNameValid(gameState.meta.hostName))
    return block("Scoring is locked: enter a Host Name in Event Details first.", "sec-meta", true);
  if (!isLocationValid(gameState.meta.location))
    return block("Scoring is locked: enter a Location in Event Details first.", "sec-meta", true);
  const missing = gameState.teams.reduce((acc, t, i) => {
    if (!t.paused && (t.scoreGuess === "" || t.scoreGuess == null))
      acc.push(t.name || "Team " + (i + 1));
    return acc;
  }, []);
  if (missing.length === 0) return true;
  return block(
    "Scoring is locked until every team has a score guess.\nMissing guess:\u00a0" + missing.join(", "),
    "sec-teams",
    false,
  );
}

// ============================================================================
// SECTION: BONUS / WAGER SETTERS: record a team's bonus pick, wager amount and whether it was correct
// setHW/setHC = halftime wager/correct, setW1/setC1 and setW3/setC3 = Q5 wagers, setFW/setFC = final wager/correct.
// ============================================================================
function setB(ri, ti, v) {
  if (!canScore()) return;
  if (bonusLocked(ri)) return showToast(bonusLockedMessage(ri));
  const cur = gameState.rounds[ri].bonus[ti];
  if (cur === v) {
    delete gameState.rounds[ri].bonus[ti];
    announce(`${teamLabel(ti)}, round ${ri + 1} bonus cleared`);
  } else {
    gameState.rounds[ri].bonus[ti] = v;
    announce(
      `${teamLabel(ti)}, round ${ri + 1} bonus, ${v} of 4 correct, plus ${v * 5} points`,
    );
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function clearB(ri, ti) {
  delete gameState.rounds[ri].bonus[ti];
  autosave();
  renderAll();
}
function specialLocked(type) {
  const ri = roundWagerTypeIndex(type);
  return ri >= 0 && bonusLocked(ri, type);
}
function setHW(ti, v) {
  if (!canScore()) return;
  if (specialLocked("halftime")) return showToast(bonusLockedMessage(roundWagerTypeIndex("halftime")));
  if (!gameState.halftime[ti]) gameState.halftime[ti] = {};
  if (("" + v).trim() === "") {
    delete gameState.halftime[ti].wager;
  } else {
    gameState.halftime[ti].wager = Math.max(1, Math.min(10, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setHC(ti, v) {
  if (!canScore()) return;
  if (specialLocked("halftime")) return showToast(bonusLockedMessage(roundWagerTypeIndex("halftime")));
  const d = gameState.halftime[ti];
  if (!d || d.wager == null || d.wager === "") return;
  /* need a wager first */ const c = d.correct;
  if (c === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
// Theme Night's Round 1 Q5 wager (cap 5) — same shape as setHW/setHC, own store.
function setW1(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager1")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager1")));
  if (!gameState.wager1[ti]) gameState.wager1[ti] = {};
  if (("" + v).trim() === "") {
    delete gameState.wager1[ti].wager;
  } else {
    gameState.wager1[ti].wager = Math.max(1, Math.min(5, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setC1(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager1")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager1")));
  const d = gameState.wager1[ti];
  if (!d || d.wager == null || d.wager === "") return;
  if (d.correct === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
// Name That Tune's Round 3 Q5 wager (cap 15) - same shape again, own store.
function setW3(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager3")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager3")));
  if (!gameState.wager3[ti]) gameState.wager3[ti] = {};
  if (("" + v).trim() === "") {
    delete gameState.wager3[ti].wager;
  } else {
    gameState.wager3[ti].wager = Math.max(1, Math.min(15, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setC3(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager3")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager3")));
  const d = gameState.wager3[ti];
  if (!d || d.wager == null || d.wager === "") return;
  if (d.correct === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setFW(ti, v) {
  if (!canScore()) return;
  if (specialLocked("final")) return showToast(bonusLockedMessage(roundWagerTypeIndex("final")));
  if (!gameState.finalWager[ti]) gameState.finalWager[ti] = {};
  if (("" + v).trim() === "") {
    delete gameState.finalWager[ti].wager;
  } else {
    gameState.finalWager[ti].wager = Math.max(1, Math.min(20, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setFC(ti, v) {
  if (!canScore()) return;
  if (specialLocked("final")) return showToast(bonusLockedMessage(roundWagerTypeIndex("final")));
  const d = gameState.finalWager[ti];
  if (!d || d.wager == null || d.wager === "") return;
  /* need a wager first */ const c = d.correct;
  if (c === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
document.addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    document.getElementById("confirmOverlay").classList.contains("show")
  )
    confirmDialogRespond(false);
});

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
    // One press closes one layer: the report, then a row menu, then the scores sheet.
    if (o && o.classList.contains("show")) return closeAudit();
    if (closeSbMenu()) return;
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
    QT_MIN_SEC,
    Math.min(QT_MAX_SEC, p.qtDurationSec || QT_DEFAULT_SEC),
  );
  const sel = document.getElementById("qtDurationSelect");
  if (sel) sel.value = qtDurationSec;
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
