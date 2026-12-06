/* ==========================================================================
   js/settings.js — PREFERENCES, SETTINGS PANEL, GAME MODE

   Saved preferences (theme, text size, toggles): loadPrefs / savePrefs / applyPrefs.
   The Settings panel's toggle and set actions, each of which flips one pref, saves it and
   refreshes the page. Game-mode switching (Regular Trivia / Theme Night / Name That Tune /
   Revolution Rivals) and closeSettingsPanel().

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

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
  const lts = document.getElementById("lockTeamsSelect");
  if (lts) lts.value = lockMode();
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
function setLockMode(mode) {
  if (!["one", "two", "most", "most3"].includes(mode)) return;
  const p = loadPrefs();
  p.lockMode = mode;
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
