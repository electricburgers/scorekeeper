/* ==========================================================================
   js/tutorial.js — the guided TOUR ENGINE ('Take the Tour' button)  (READ ME FIRST)

   The steps themselves (what each step says, spotlights and waits for) are in js/tutorial-steps.js.

   Lazy-loaded by startTutorial() in app.js the first time it's needed. It swaps in a throwaway
   practice game with 5 fake teams (by reassigning the global `gameState`), wraps a few app.js
   functions like renderAll so it can watch what the host does, and spotlights each step with
   overlays and tooltips (styles in css/tutorial.css). It works because every file shares one
   global scope. Everything lives inside one `Tutorial` object built by an IIFE (a function that
   runs immediately), which keeps its variables private.
   ========================================================================== */
/* TUTORIAL MODE
   Spotlight walkthrough that runs a throwaway 5-team practice game start to finish, automating
   the tedious parts so the tour takes minutes instead of the length of a real match.

   Design note (see TUTORIAL_MODE_DESIGN.md for the original sketch and its review): this file
   is deliberately the ONLY thing that changes for this feature — app.js is untouched. That's
   possible because renderAll/renderLeft/renderSB/autosave/startNewGame are plain `function`
   declarations at global scope in a classic (non-module) script, which — like every other
   <script> tag on this page — shares one global lexical environment with app.js. That means:
     - reassigning them here (e.g. `renderAll = function(){...}`) is visible to every call site
       inside app.js too, since identifiers are resolved at call time, not bound at definition
       time — so wrapping them is a real, working hook, not a copy that nothing calls.
     - the practice game state can be swapped in with a plain `gameState = practiceState`
       assignment, and every function in app.js that reads `gameState` picks it up immediately.
   This is what lets the whole tour live in one additive file: it observes and drives the app
   through the exact same globals the app already exposes to itself.

   Re-`querySelector`ing the target after every render (rather than holding a node reference) is
   required, not a style choice — renderLeft/renderSB rebuild whole subtrees via innerHTML on
   nearly every tap (see the comment at js/app.js:4426), which destroys whatever node a spotlight
   was pointing at.

   Lazy-loaded, not a blocking <script> tag: this file (~1400 lines) is only needed once someone
   actually clicks "Take the Tour" — loadTutorialLib()/startTutorial() in js/app.js fetch it on
   demand, the same loadScriptOnce() pattern js/export.js already uses for jsPDF/fflate. Deciding
   whether to OFFER the tour in the first place — the "New here? Take the tour." nudge for a
   genuine first-time visitor — has to run on every page load regardless, so that one small piece
   (maybeOfferFirstRun/dismissFirstRun, formerly here) now lives in its own tiny eager file,
   js/tutorial-firstrun.js — see its own top comment.
*/
const Tutorial = (function () {
  const SEEN_KEY = "trivRev6_tutorialSeen";
  // The first team is named (and guessed) by the host for real practice (see the "add + name
  // your first team" step) — these four fill out the rest of the 5-team roster automatically.
  const PRACTICE_TEAMS = [
    "Sample Size Six",
    "Dry Run Dynasty",
    "Tutorial Trivia Titans",
    "No Score No Foul",
  ];

  let active = false;
  let stepIndex = -1;
  let stepReady = false; // whether the current step's Next button should be showing yet
  let reviewing = false; // arrived by Back: already completed, so Next is always offered
  let snapshot = null; // real app state, restored on Skip (kept as the live session on Finish)
  let orig = null; // original renderAll/renderLeft/renderSB/autosave/startNewGame, restored on exit
  let sidebarOpenedByTour = false;
  let repositionRaf = null;
  let advancing = false; // guards checkOnClickDone against scheduling more than one advance
  let origCraftDrawSeconds = null; // real saved drumroll length, restored on exit
  let origCraftManualEnd = null; // real saved Manual Drumroll Control setting, restored on exit
  let origQtState = null; // real Question Timer's idle/running/paused state, restored on exit
  let origQtDurationSec = null; // real Question Timer's configured duration, restored on exit
  let origQtEndEpoch = 0; // real Question Timer's absolute end time (if running), restored on exit
  let origQtRemainMs = 0; // real Question Timer's frozen remaining time (if paused), restored on exit
  let batching = false; // see runBatched() below
  let pendingRenderKind = null; // "all"|"left"|"sb" — the broadest render still owed once batching ends

  // ── PRACTICE STATE ──────────────────────────────────────────────────────────────────────
  // Built the same way loadSampleGame() builds its demo, but 5 teams instead of 11 and every
  // score empty — the tour fills them in live instead of loading a finished game.
  function buildPracticeState() {
    const s = migrateState(freshState());
    // Tour the mode the host is actually in. Theme Name is left blank like Quiz ID and Host Name:
    // it gates scoring too, so the tour has the host type it in for real.
    s.meta.mode = gameMode();
    s.meta.date = localISODate();
    s.meta.location = "The Tutorial Tavern";
    s.meta.craftPartner = "Practice Run Brewing";
    s.meta.craftPartnerTown = "Sandboxville";
    s.meta.bonusItem = "A rubber duck";
    s.meta.staffNames = "your imaginary bar staff";
    // Quiz ID and Host Name are left blank on purpose — the tour has the host type these in
    // for real, since they're two of the fields every real game actually needs filled by hand.
    // gameStarted is deliberately left false here, same as a fresh real game: Event Details
    // (including the two fields above) locks the moment it flips true (see metaLocked in
    // renderLeft), so forcing it early would make Quiz ID/Host Name uneditable before the host
    // ever got to type them. It flips true on its own, exactly like a real game, the moment the
    // first real score is entered — by which point Quiz ID, Location and Host Name are already
    // filled, so canScore()'s gate never has anything left to block with an alert().
    // Teams start empty on purpose — the host adds and names (and guesses) the first one by
    // hand, and the tour adds the rest visibly, one at a time, rather than everyone being there
    // already.
    return s;
  }

  // steps() is rebuilt fresh on every call (see the STEP TABLE note below), so this can read
  // gameState.teams[0] live and always reflect whatever the host actually typed as their first
  // team's name, rather than a name baked in when the step table was first defined. Left
  // un-escaped here — renderCallout() escapes the whole step.text as one string, so escaping
  // this piece too would double-escape it (an apostrophe in a team name showing as &amp;#39;).
  function team0Name() {
    return gameState.teams[0]?.name || "your team";
  }

  // Layout only: which Question Timer is on screen. 768px matches the app's own mobile-layout
  // breakpoint (see styles.css).
  function isMobileViewport() {
    return window.innerWidth <= 768;
  }
  // tapWord()/tapWordCap() come from js/dom-utils.js. Like team0Name() above, they're read when
  // steps() is called, so each render uses the host's current input.
  function tappingWord() {
    return tapWord() === "tap" ? "tapping" : "clicking";
  }

  // ── AUTO-FILL GENERATORS ────────────────────────────────────────────────────────────────
  // There's no existing "realistic score generator" in the app to reuse — loadSampleGame()'s
  // data is a static hand-authored fixture, not something built by runtime logic — so this is
  // new, tutorial-only logic. It drives the real cycleW/setB/setHW/setHC/setFW/setFC functions
  // rather than writing gameState by hand, so auto-filled answers are indistinguishable from
  // real ones to every other part of the app (audit trail, standings, exports, all of it).
  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }
  // Skewed towards "mostly right" so the tour's standings look like a real competent room,
  // not a coin flip.
  function plausibleCorrect() {
    return Math.random() < 0.72;
  }
  // The first unused wager for this team/round — shared by every fill helper below so none of
  // them ever hand out a wager amount a team has already spent on another question this round.
  function nextUnusedWager(ri, ti) {
    return roundWagers(ri).find(
      (w) => !usedW(ti, ri).some((u) => u.wager === w),
    );
  }
  // skipCell: a single {ti, qi} slot to leave alone — used only for Round 1, where the host
  // hand-scores Q1 for their own team (through the full correct/incorrect/clear cycle) and this
  // only has to fill in that one skipped slot's teammates, the same team's other 3 questions.
  function autoFillRound(ri, skipCell, skipBonus) {
    const wagers = roundWagers(ri).slice();
    const orders = gameState.teams.map(() => wagers.slice().sort(() => Math.random() - 0.5));
    // One question at a time, every team, like a real night. Filling a whole team at a time ran into
    // the question lock: the first team's Q3 and Q4 were refused (nobody else was scored yet), which
    // left gaps in the round and put the lock message on screen over the tour.
    for (let qi = 0; qi < 4; qi++) {
      gameState.teams.forEach((_, ti) => {
        if (skipCell && skipCell.ti === ti && skipCell.qi === qi) return;
        const already = gameState.rounds[ri].questions[qi][ti];
        if (already && (already.wager != null || already.noAnswer)) return;
        const w = orders[ti].find((x) => !usedW(ti, ri).some((u) => u.wager === x && u.qi !== qi)) ?? wagers[qi];
        cycleW(ri, qi, ti, w); // 1st tap: select wager + mark correct
        if (!plausibleCorrect()) cycleW(ri, qi, ti, w); // 2nd tap on same wager: flip to incorrect
      });
    }
    if (!skipBonus && hasBonusQ(ri)) autoFillBonus(ri);
  }
  function autoFillBonus(ri) {
    gameState.teams.forEach((_, ti) => {
      if (gameState.rounds[ri].bonus[ti] != null) return;
      setB(ri, ti, randInt(0, 4));
    });
  }
  function autoFillSpecialWager(type, skipTi) {
    const max = wagerMax(type);
    const [wSet, cSet] = {
      wager1: [setW1, setC1],
      halftime: [setHW, setHC],
      wager3: [setW3, setC3],
      final: [setFW, setFC],
    }[type];
    const data = wagerStore(type);
    gameState.teams.forEach((_, ti) => {
      if (skipTi === ti) return; // already placed live
      if (data[ti] && data[ti].wager != null) return;
      wSet(ti, randInt(1, max));
      cSet(ti, plausibleCorrect());
    });
  }
  // Marks every team correct on one question, no matter what — the only way to guarantee the
  // Beer Round banner actually appears (isBeerRound() requires every team's answer to be
  // correct) rather than leaving it to the usual ~72% chance and maybe never showing up at all.
  function forceBeerRound(ri, qi) {
    gameState.teams.forEach((_, ti) => {
      if (gameState.rounds[ri].questions[qi][ti]?.wager != null) return;
      // Picking nextUnusedWager() straight would hand every team the same lowest amount, since
      // nothing's used yet this early in the round — shuffle towards the higher wagers instead
      // so the forced beer round doesn't look suspiciously uniform.
      const preferred = roundWagers(ri).slice(-3).sort(() => Math.random() - 0.5);
      const w =
        preferred.find((x) => !usedW(ti, ri).some((u) => u.wager === x)) ??
        nextUnusedWager(ri, ti);
      if (w == null) return;
      cycleW(ri, qi, ti, w); // 1st tap: correct
    });
  }
  // Answers a question for only the given team indices — used to demonstrate the Sort button
  // with a realistic "some teams answered, some didn't" spread rather than the tidy top-to-
  // bottom fills every other auto-fill does.
  function partialFillTeams(ri, qi, tis) {
    tis.forEach((ti) => {
      if (gameState.rounds[ri].questions[qi][ti]?.wager != null) return;
      const w = nextUnusedWager(ri, ti);
      if (w == null) return;
      cycleW(ri, qi, ti, w);
      if (!plausibleCorrect()) cycleW(ri, qi, ti, w);
    });
  }
  // Forces two of the auto-filled teams to land on the exact same total (via the real manual
  // adjustment field grandTotal() already reads — this doesn't fake any answers) so Final
  // Results visibly demonstrates its "closer guess wins" tie-break rule instead of that only
  // ever showing up by chance. Teams 1 and 2 (both auto-added, both with distinct random score
  // guesses by construction) always exist by the time this runs.
  function forceTieBreakDemo() {
    const [a, b] = [1, 2];
    if (!gameState.teams[a] || !gameState.teams[b]) return;
    const diff = grandTotal(a) - grandTotal(b);
    gameState.teams[b].adjustment = (gameState.teams[b].adjustment || 0) + diff;
  }
  // Adds the remaining 4 practice teams after the host's own hand-added first one. Guarded
  // against re-running with a full roster already in place — going Back to the previous step
  // and forward again re-enters this step's fill(), and without the guard it would add a
  // second batch of 4 on top of the first.
  function addTeamsSequentially(ready) {
    if (gameState.teams.length > PRACTICE_TEAMS.length) {
      ready();
      return;
    }
    let i = 0;
    const step = () => {
      if (i >= PRACTICE_TEAMS.length) {
        ready();
        return;
      }
      addTeam(); // real function: pushes a fresh empty team and re-renders
      const t = gameState.teams[gameState.teams.length - 1];
      t.name = PRACTICE_TEAMS[i];
      t.scoreGuess = 60 + Math.floor(Math.random() * 60);
      // Varied on purpose (independent coin flips, not "half get one, half get the other") so
      // the roster ends up with a realistic mix: some teams with neither bonus, some with one,
      // a couple maybe with both — not a tidy, unrealistic pattern.
      t.bonusItem = Math.random() < 0.5;
      t.njcb = Math.random() < 0.4;
      renderAll();
      i++;
      setTimeout(step, 220);
    };
    step();
  }

  // Runs fn() with renderAll/renderLeft/renderSB (installHooks' own wrappers, active for the
  // whole tour) swallowed instead of actually rendering, then does exactly one real render
  // afterward — the broadest one anything inside fn() asked for. autoFillRound alone calls
  // cycleW() up to 20 times (5 practice teams × 4 questions), and every real cycleW() call
  // renders AND (via installHooks' afterRender) reflows the spotlight via reposition()'s
  // getBoundingClientRect() — up to 20 full re-renders plus 20 forced layouts, synchronously,
  // for a single step, before the host ever sees any of the intermediate frames. The step at
  // "Round 4" chains three of these bulk-fill calls back to back (~45 cycleW/setFW/setFC calls
  // total) and was the worst of it. Wrapping each fill() body that calls an auto-fill helper in
  // this collapses that down to the one render that was ever actually going to be visible.
  function runBatched(fn) {
    batching = true;
    pendingRenderKind = null;
    try {
      fn();
    } finally {
      batching = false;
      const kind = pendingRenderKind;
      pendingRenderKind = null;
      if (kind === "all") renderAll();
      else if (kind === "left") renderLeft();
      else if (kind === "sb") renderSB();
    }
  }

  // ── STEP TABLE ───────────────────────────────────────────────────────────────────────────
  // The steps live in js/tutorial-steps.js (loaded alongside this file). They reach the engine only
  // through this context. Built on first use, once, so the steps' own flags persist across steps().
  let stepsFn = null;
  function steps() {
    if (!stepsFn) {
      stepsFn = createTutorialSteps({
        PRACTICE_TEAMS,
        team0Name,
        isMobileViewport,
        tappingWord,
        runBatched,
        addTeamsSequentially,
        autoFillRound,
        autoFillSpecialWager,
        forceBeerRound,
        partialFillTeams,
        forceTieBreakDemo,
        hookSectionClicks,
        checkOnClickDone,
        reposition,
      });
    }
    return stepsFn();
  }


  // ── SNAPSHOT / RESTORE ──────────────────────────────────────────────────────────────────
  // More module-level state than just gameState/collapsedSections drives what's on screen —
  // every one of these is snapshotted and restored so the tour can never leak into, or leak
  // out of, the real session.
  function stateVars() {
    return [
      ["gameState", (v) => (gameState = v), () => gameState],
      ["scoreSortMode", (v) => (scoreSortMode = v), () => scoreSortMode],
      ["randomOrder", (v) => (randomOrder = v), () => randomOrder],
      [
        "standingsSortMode",
        (v) => (standingsSortMode = v),
        () => standingsSortMode,
      ],
      [
        "standingsRandomOrder",
        (v) => (standingsRandomOrder = v),
        () => standingsRandomOrder,
      ],
      [
        "collapsedStandings",
        (v) => (collapsedStandings = v),
        () => collapsedStandings,
      ],
      [
        "collapsedSections",
        (v) => (collapsedSections = v),
        () => collapsedSections,
      ],
      [
        "collapsedQuestions",
        (v) => (collapsedQuestions = v),
        () => collapsedQuestions,
      ],
      [
        "collapsedBonusQuestions",
        (v) => (collapsedBonusQuestions = v),
        () => collapsedBonusQuestions,
      ],
      [
        "collapsedSpecialWagers",
        (v) => (collapsedSpecialWagers = v),
        () => collapsedSpecialWagers,
      ],
      [
        "questionSortPending",
        (v) => (questionSortPending = v),
        () => questionSortPending,
      ],
      ["adjOpenTeams", (v) => (adjOpenTeams = v), () => adjOpenTeams],
      [
        "beerRoundToasted",
        (v) => (beerRoundToasted = v),
        () => beerRoundToasted,
      ],
      ["lastAction", (v) => (lastAction = v), () => lastAction],
      ["banterState", (v) => (banterState = v), () => banterState],
      ["craftFlowOpen", (v) => (craftFlowOpen = v), () => craftFlowOpen],
    ];
  }
  function snapshotAppState() {
    const s = {};
    stateVars().forEach(([name, , get]) => (s[name] = get()));
    return s;
  }
  function restoreAppState(s) {
    stateVars().forEach(([name, set]) => set(s[name]));
  }

  // ── HOOKS ────────────────────────────────────────────────────────────────────────────────
  // Wraps the app's own render/autosave/startNewGame functions rather than editing them — see
  // the file-top note. autosave is suspended entirely for the tour (a no-op), and every render
  // additionally repositions the spotlight and checks whether the active 'on-click' step just
  // completed.
  function installHooks() {
    orig = { renderAll, renderLeft, renderSB, autosave, persistGameStateNow, startNewGame };
    const afterRender = () => {
      if (active) {
        checkOnClickDone();
        reposition();
      }
    };
    // While batching, swallow every render instead of running it — see runBatched() below for
    // why — but still remember the broadest one asked for ("all" beats "left" beats "sb", same
    // ordering the real functions nest in), so runBatched can run exactly that one for real once
    // the loop that triggered all of them is done.
    const rankOf = { all: 3, left: 2, sb: 1 };
    const noteRender = (kind) => {
      if (!pendingRenderKind || rankOf[kind] > rankOf[pendingRenderKind])
        pendingRenderKind = kind;
    };
    renderAll = function (...a) {
      if (batching) return noteRender("all");
      orig.renderAll.apply(this, a);
      afterRender();
    };
    renderLeft = function (...a) {
      if (batching) return noteRender("left");
      orig.renderLeft.apply(this, a);
      afterRender();
    };
    renderSB = function (...a) {
      if (batching) return noteRender("sb");
      orig.renderSB.apply(this, a);
      afterRender();
    };
    autosave = function () {}; // real gameState is untouched; nothing to persist during a tour
    // autosave() isn't the only way to write: typing in a team-name field goes through
    // autosaveDebounced(), and flushAutosave() runs when the page is hidden or closed. Both end
    // in persistGameStateNow(), so silencing that one function covers every path — otherwise the
    // practice game would overwrite the host's real saved night in localStorage.
    persistGameStateNow = function () {
      return JSON.stringify(gameState);
    };
    // The last step points the host at Clear Session, which calls startNewGame() — and
    // startNewGame() resets exactly the same module-level vars snapshotAppState() captured
    // (gameState, collapsedSections, sort modes, all of it) plus wipes real storage via
    // clearSaved(). Left alone, tapping it mid-tour would build the host a genuine fresh game
    // and then exit() would silently throw it away, restoring the stale pre-tour session
    // instead — exactly backwards from what tapping Clear Session is supposed to do. So: run
    // the real reset, keep its result as the state to carry forward, and end the tour
    // immediately since there's nothing meaningful left to spotlight in an empty game.
    startNewGame = function (...a) {
      orig.startNewGame.apply(this, a);
      if (active) exit({ keepCurrent: true });
    };
  }
  function removeHooks() {
    if (!orig) return;
    renderAll = orig.renderAll;
    renderLeft = orig.renderLeft;
    renderSB = orig.renderSB;
    autosave = orig.autosave;
    persistGameStateNow = orig.persistGameStateNow;
    startNewGame = orig.startNewGame;
    orig = null;
  }

  // ── ENGINE ───────────────────────────────────────────────────────────────────────────────
  async function start() {
    if (active) return;
    // Same "are you sure" pattern loadSampleGame() already uses for the same reason: starting
    // the tour swaps in a throwaway practice game, and while that's safely reversible via Skip
    // (the real one comes right back), finishing the tour normally instead keeps the practice
    // game as the live session — so a host with real, unsaved work in progress could genuinely
    // lose it if they don't realize that going in.
    if (
      gameState.teams.length &&
      !(await appConfirm(
        "The tutorial uses a separate " + gameModeName() + " practice game. Skip Tutorial brings your current game back. If you go all the way to the end, the practice game replaces it, so if you need to keep your current game, cancel and tap Save first. Start the tutorial?",
        { okLabel: "Start Tutorial" },
      ))
    )
      return;
    if (loadPrefs().settingsOpen) closeSettingsPanel();
    // A typing burst may still be waiting on its debounce timer; write the real game now, before
    // the practice game replaces it in memory.
    flushAutosave();
    snapshot = snapshotAppState();
    document.getElementById("tutorialFirstRun")?.remove();
    syncLayoutTop();
    installHooks();
    active = true;
    stepIndex = -1;
    gameState = buildPracticeState();
    // Round 1-4, Craft Prize, and Export all start collapsed by default on any fresh game (see
    // collapsedSections' own initial value in app.js) — every step below spotlights something
    // inside one of those, so leaving them collapsed would target a real element sitting at
    // zero size. Round 1-4 and Export stay open for the whole tour since steps reach into them
    // from early on; Craft Prize is left collapsed here on purpose, same as a real game, and
    // its own step below opens it right when the tour actually gets there.
    collapsedSections = new Set(["sec-craftprize"]);
    // The per-ITEM collapse sets have to be cleared too, and used not to be. Unlike
    // collapsedSections they start empty on a fresh game rather than pre-populated, so nothing
    // here re-created them — they simply carried the host's real session straight into the tour.
    // A host who had tidied away a couple of finished questions before opening the tutorial
    // (which is exactly what that control is for, and what the collapse step below teaches) got
    // a tour whose steps pointed at question blocks that were still shut: the spotlight lands on
    // a zero-height element and the instruction refers to controls that are not on screen.
    // All three are in stateVars() below, so the host's real collapse state is restored on exit
    // the same as everything else the tour touches.
    collapsedQuestions = new Set();
    collapsedBonusQuestions = new Set();
    collapsedSpecialWagers = new Set();
    // The drumroll length is a Settings slider, not part of gameState, so it survives the
    // gameState swap untouched — left alone, the tour would run whatever the host's real game
    // is set to (3-30s). Pinning it to a fixed 6s here makes the one step that needs a real
    // gesture predictable to walk through; the host's real preference is restored on exit.
    const p = loadPrefs();
    origCraftDrawSeconds = p.craftDrawSeconds;
    p.craftDrawSeconds = 6;
    // Manual Drumroll Control adds Stop Drumroll/Play Horn buttons alongside Start Drumroll —
    // real, useful for a host, but extra controls the drumroll step's single on-click detection
    // doesn't expect the host to reach for instead. Forced off for the tour regardless of the
    // host's real setting; restored on exit either way.
    origCraftManualEnd = !!p.craftManualEnd;
    p.craftManualEnd = false;
    savePrefs(p);
    // Same reasoning as the drumroll length above: the Question Timer isn't part of gameState
    // either, so a real countdown mid-flight — or a duration the host customized in Settings —
    // would otherwise carry straight into the tour's own timer steps untouched. Snapshot it and
    // force a clean idle state at the true 3-minute default; the host's real timer is restored
    // byte-for-byte on exit.
    origQtState = qtState;
    origQtDurationSec = qtDurationSec;
    origQtEndEpoch = qtEndEpoch;
    origQtRemainMs = qtRemainMs;
    qtDurationSec = QT_DEFAULT_SEC;
    resetQTimer();
    renderAll();
    goToStep(0);
  }
  // Shared teardown for both ways out of the tour.
  //   - Skip (bailing out early, at any point): restores the real pre-tour session untouched —
  //     the safe default when the host didn't actually finish setting anything up.
  //   - Finish (reached the last step and tapped it): keepCurrent leaves the practice game
  //     itself as the live session instead of discarding it, so the host can keep playing with
  //     it — Clear Session (pointed at on that last step) is the deliberate, explicit way to
  //     wipe it and start a real one. This is the same "keep whatever's current" pattern the
  //     startNewGame hook above already uses for the Clear Session case, just generalized.
  // Restoring gameState alone was never enough either way: the Craft Prize step leaves a real,
  // timer-driven async chain running (craftDrawTimeouts / activeWebAudio), keyed to team indices
  // from the throwaway practice roster. If that's still in flight when the tour exits, leaving
  // it to fire later would flag the wrong team (or index out of range) against whichever
  // gameState is now live — so it's torn down explicitly here, every time, not just when the
  // craft prize step happens to be current.
  function exit(opts) {
    if (!active) return;
    stopAllDrumAudio();
    clearCraftDrawTimers();
    craftDrawState = null;
    if (sidebarOpenedByTour) {
      toggleSidebar();
      sidebarOpenedByTour = false;
    }
    document.getElementById("auditOverlay")?.classList.remove("show");
    taMenuKey = null;
    frMenuTeamId = null;
    if (loadPrefs().settingsOpen) closeSettingsPanel();
    teardownOverlay();
    removeHooks();
    if (opts && opts.keepCurrent) snapshot = snapshotAppState();
    restoreAppState(snapshot);
    snapshot = null;
    if (origCraftDrawSeconds != null || origCraftManualEnd != null) {
      const p = loadPrefs();
      if (origCraftDrawSeconds != null)
        p.craftDrawSeconds = origCraftDrawSeconds;
      if (origCraftManualEnd != null) p.craftManualEnd = origCraftManualEnd;
      savePrefs(p);
      origCraftDrawSeconds = null;
      origCraftManualEnd = null;
    }
    if (origQtState != null) {
      // Byte-for-byte restore, not a fresh reset: qtEndEpoch/qtRemainMs are exactly what they
      // were the moment the tour started, so a real timer that was running keeps reflecting
      // genuine elapsed wall-clock time (as if the tour had never touched it) instead of losing
      // or gaining time relative to what the host actually experienced.
      qtState = origQtState;
      qtDurationSec = origQtDurationSec;
      qtEndEpoch = origQtEndEpoch;
      qtRemainMs = origQtRemainMs;
      qtSetDisplayText(
        fmtQt(
          qtState === "running"
            ? (qtEndEpoch - Date.now()) / 1000
            : qtState === "paused"
              ? qtRemainMs / 1000
              : qtDurationSec,
        ),
      );
      qtSetDisplayClass(null); // tickQTimer()'s own setInterval recomputes warn/crit/over next tick
      renderQtControls();
      origQtState = null;
    }
    active = false;
    stepIndex = -1;
    TRStore.setItem(SEEN_KEY, "1");
    renderAll();
    const el = document.getElementById("tutorialFirstRun");
    if (el) el.remove();
  }
  function skip() {
    exit();
  }

  function currentStep() {
    return steps()[stepIndex];
  }
  // opts.skipArrivalCheck: used when navigating Back to review an already-completed 'on-click'
  // step — without it, arriving would immediately re-trigger the "already done" catch-up below
  // and snap straight back forward again, defeating the point of going back to look at it.
  function goToStep(i, opts) {
    if (i < 0) return; // nothing before the first step
    const all = steps();
    if (i >= all.length) {
      // The only way to reach here is tapping Finish on the last step (see the step table's
      // own note — it's the sole 'last' step and nothing else advances past the end) — a
      // deliberate completion, so the practice game carries forward as the live session.
      exit({ keepCurrent: true });
      return;
    }
    stepIndex = i;
    reviewing = !!(opts && opts.skipArrivalCheck);
    advancing = false; // this step hasn't scheduled its own advance yet
    stepReady = false; // Next/Done stays hidden (or disabled) until fill() (if any) says ready
    const step = all[i];
    const markReady = () => {
      stepReady = true;
      renderCallout();
    };
    if (step.fill) step.fill(markReady);
    // 'confirm' steps show their Done button as soon as done() is already true — relevant on
    // arrival mainly when navigating Back to a field the host already filled in.
    else if (step.advance === "confirm")
      stepReady = !!(step.done && step.done());
    else stepReady = true;
    renderCallout();
    reposition();
    // checkOnClickDone otherwise only runs from the render hook — if an on-click step's
    // condition is already true the moment the tour arrives here (a fast tap that landed
    // before this step became current, or a coincidental side effect of an earlier fill()),
    // nothing would ever re-check it and the tour would sit on an already-satisfied step
    // forever, since arriving at a step doesn't by itself trigger an app render.
    if (!(opts && opts.skipArrivalCheck)) checkOnClickDone();
  }
  function next() {
    goToStep(stepIndex + 1);
  }
  function back() {
    // Close anything the later step left open so it doesn't cover the earlier one. Steps that
    // need the panel or the report open it again in their own fill().
    document.getElementById("auditOverlay")?.classList.remove("show");
    if (loadPrefs().settingsOpen) closeSettingsPanel();
    goToStep(stepIndex - 1, { skipArrivalCheck: true });
  }
  // Multiple renders can land while a step's done() stays true (e.g. the halftime step fires
  // one render from its <select> and another from its correct/incorrect tap) — without a guard,
  // each render would independently schedule its own advance, and stacked setTimeouts would
  // walk stepIndex forward more than once for a single completed step.
  // Adds one click listener per section for the whole page's life (the section survives re-renders,
  // its rows don't). The guard makes it do nothing once the tour is over. `fn` runs after the app's
  // own handler has finished, so it sees the menu or report the tap opened.
  function hookSectionClicks(secId, flag, fn) {
    const sec = document.getElementById(secId);
    if (!sec || sec.dataset[flag]) return;
    sec.dataset[flag] = "1";
    sec.addEventListener("click", () =>
      setTimeout(() => {
        if (active) fn();
      }, 0),
    );
  }
  function checkOnClickDone() {
    if (!active) return;
    const step = currentStep();
    if (!step || !step.done) return;
    if (step.advance === "on-click") {
      if (advancing) return;
      if (step.done()) {
        advancing = true;
        setTimeout(() => goToStep(stepIndex + 1), 500); // let the tap's own feedback land first
      }
    } else if (step.advance === "confirm") {
      // Text fields are typo-prone, so 'confirm' steps never auto-advance — this only
      // reveals/enables the Done button as the field's content changes; the host still has to
      // tap it, same as any other step, giving them a chance to fix a typo before moving on.
      const ready = step.done();
      if (ready !== stepReady) {
        stepReady = ready;
        renderCallout();
      }
    }
  }

  // ── SPOTLIGHT DOM ────────────────────────────────────────────────────────────────────────
  // The overlay's own bars/ring/callout are created once and held — only the app's TARGET
  // element has to be re-queried after every render (see file-top note).
  let dom = null;
  function ensureOverlay() {
    if (dom) return dom;
    const mk = (cls) => {
      const d = document.createElement("div");
      d.className = cls;
      document.body.appendChild(d);
      return d;
    };
    dom = {
      top: mk("tutorial-bar tutorial-bar-top"),
      bottom: mk("tutorial-bar tutorial-bar-bottom"),
      left: mk("tutorial-bar tutorial-bar-left"),
      right: mk("tutorial-bar tutorial-bar-right"),
      ring: mk("tutorial-ring"),
      callout: mk("tutorial-callout"),
    };
    return dom;
  }
  function teardownOverlay() {
    if (!dom) return;
    Object.values(dom).forEach((el) => el.remove());
    dom = null;
  }
  function renderCallout() {
    if (!dom) ensureOverlay();
    const all = steps();
    const step = currentStep();
    // fallbackNext: shows Next from the very start regardless of advance mode or stepReady —
    // for 'on-click' steps whose detection depends on a listener that isn't 100% guaranteed to
    // land (e.g. a step's target getting rebuilt by some unrelated render between fill() wiring
    // the listener and the host's tap, orphaning it) — see the PDF/JD Upload steps. The real
    // click, if it IS detected, still auto-advances as normal; this only guarantees the host is
    // never stuck if it isn't.
    const showNext =
      reviewing ||
      (step.advance !== "on-click" && stepReady) ||
      step.fallbackNext;
    // alwaysShowDone renders the button from the very start of the step (disabled until
    // stepReady) instead of hiding it behind a hint — see the STEP TABLE note above.
    const showDisabledDone =
      !showNext && step.advance === "confirm" && step.alwaysShowDone;
    const showBack = stepIndex > 0;
    const nextLabel = step.last ? "Close Tutorial" : step.doneLabel || "Next →";
    dom.callout.innerHTML =
      `<div class="tutorial-callout-step">Step ${stepIndex + 1} of ${all.length}</div>` +
      `<div class="tutorial-callout-text">${esc(step.text)}</div>` +
      `<div class="tutorial-callout-row">` +
      `<div class="tutorial-callout-nav">` +
      (showBack
        ? `<button class="tutorial-callout-back" onclick="Tutorial.back()">← Back</button>`
        : "") +
      (showNext
        ? `<button class="tutorial-callout-next" onclick="Tutorial.next()">${nextLabel}</button>`
        : showDisabledDone
          ? `<button class="tutorial-callout-next" disabled>${nextLabel}</button>`
          : step.advance === "on-click"
            ? `<span class="tutorial-callout-hint">${step.waitHint || `${tapWordCap()} the highlighted button to continue`}</span>`
            : step.advance === "confirm"
              ? `<span class="tutorial-callout-hint">${step.waitHint || `Type in the field and ${tapWord()} Next when you're finished`}</span>`
              : `<span class="tutorial-callout-hint">One moment…</span>`) +
      `</div>` +
      // Nothing left to skip on the last step — Skip Tutorial there would just be a second,
      // confusing way to do the same thing Close Tutorial already does.
      (step.last
        ? ""
        : `<button class="tutorial-callout-skip" onclick="Tutorial.skip()">Skip Tutorial</button>`) +
      `</div>`;
  }
  // A step's target is usually a fixed selector, but some steps point at different elements
  // depending on state reached mid-step (see the "add your first team" step, which starts on
  // the Add Team button and has to follow the spotlight onto the name and guess fields as they
  // appear) — so target can be a selector string or a function returning one, resolved fresh on
  // every reposition.
  function stepTarget(step) {
    return typeof step.target === "function" ? step.target() : step.target;
  }
  function stepTargetEnd(step) {
    if (!step.targetEnd) return null;
    return typeof step.targetEnd === "function"
      ? step.targetEnd()
      : step.targetEnd;
  }
  // Waits a beat before measuring on mobile — spotlighting anything inside the sidebar sheet
  // needs toggleSidebar() first, and that panel animates open over ~280ms (see .col-right's
  // transition in styles.css); measuring immediately would grab a mid-transition rect.
  function withTargetReady(step, cb) {
    // Sidebar is only a separate surface on the mobile layout (.col-right becomes the bottom
    // sheet there) — on desktop the same markup is already visible in place, so there's
    // nothing to open or wait on. None of the current steps target it, but future ones (e.g.
    // spotlighting live standings) would need exactly this.
    const mobile = window.matchMedia("(max-width: 900px)").matches;
    const sel = stepTarget(step);
    const target = sel ? document.querySelector(sel) : null;
    const inSidebar = target && !!target.closest("#sidebar");
    if (mobile && inSidebar && !sidebarOpenedByTour) {
      toggleSidebar();
      sidebarOpenedByTour = true;
      setTimeout(cb, 300);
      return;
    }
    if ((!mobile || !inSidebar) && sidebarOpenedByTour) {
      toggleSidebar();
      sidebarOpenedByTour = false;
      setTimeout(cb, 300);
      return;
    }
    cb();
  }
  function reposition() {
    if (repositionRaf) cancelAnimationFrame(repositionRaf);
    repositionRaf = requestAnimationFrame(() => {
      const step = currentStep();
      if (!step) return;
      withTargetReady(step, () => doReposition(step));
    });
  }
  function doReposition(step) {
    if (!dom) ensureOverlay();
    // target: null is deliberate — a purely narrative step (the welcome step) with nothing to
    // spotlight. Distinct from "not rendered yet", which retries; a null target never will
    // resolve to an element, so retrying it would loop forever.
    const hasTarget = step.target !== null && step.target !== undefined;
    const sel = hasTarget ? stepTarget(step) : null;
    const el = sel ? document.querySelector(sel) : null;
    if (hasTarget && !el) {
      // Target not on screen yet (e.g. a render is still catching up) — try again next frame
      // rather than leaving the spotlight stranded on a stale rect.
      requestAnimationFrame(() => reposition());
      return;
    }
    // Never scrolls the page itself — only ever reads the target's current position and draws
    // the spotlight around wherever that is. This used to call scrollIntoView() to bring a new
    // target into view, but that fights the host's own scrolling: combined with the
    // capture-phase "scroll" listener below (which re-triggers reposition() on ANY scroll,
    // including the ones scrollIntoView itself produces), a forced scroll could settle into a
    // feedback loop — inside a nested scrollable container (the Settings panel, which has its
    // own overflow-y:auto) that stranded the callout off-screen and made the page feel stuck.
    // Leaving the view entirely under the host's control avoids that outright.
    let r = el ? el.getBoundingClientRect() : null;
    // Some steps spotlight two adjacent elements as one box (e.g. a section header together
    // with one specific row below it) via targetEnd — union the two rects rather than the
    // whole section in between, which would sweep in every other team's row too.
    const endSel = el ? stepTargetEnd(step) : null;
    if (endSel) {
      const elEnd = document.querySelector(endSel);
      if (elEnd) {
        const r2 = elEnd.getBoundingClientRect();
        const top = Math.min(r.top, r2.top);
        const left = Math.min(r.left, r2.left);
        const right = Math.max(r.right, r2.right);
        const bottom = Math.max(r.bottom, r2.bottom);
        r = {
          top,
          left,
          right,
          bottom,
          width: right - left,
          height: bottom - top,
        };
      }
    }
    const pad = 6;
    const vw = window.innerWidth,
      vh = window.innerHeight;
    // getBoundingClientRect() is viewport-relative, and with the forced scroll gone above, the
    // target can now genuinely sit outside the viewport (simply because the host hasn't
    // scrolled there yet) rather than always being wherever a scrollIntoView call just put it.
    // .tutorial-callout is position:fixed, so blindly computing its top/left from an off-screen
    // rect pins it at a viewport-relative offset that can land past the visible area — and
    // since fixed elements don't move with page scroll at all, no amount of scrolling would
    // ever bring it back; that's what "stuck off-screen" actually was. So: only draw a cutout
    // around the target when it's actually on screen, and always clamp the callout itself
    // (Next/Back/Skip) into the visible viewport regardless — the host can never lose access to
    // the controls, even while the thing being described is still scrolled out of view. A
    // no-target step reuses this exact same "nothing to cut a hole around" path, landing the
    // callout dead center.
    const onScreen =
      !!r && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    if (onScreen) {
      dom.ring.style.display = "";
      dom.top.style.display =
        dom.bottom.style.display =
        dom.left.style.display =
        dom.right.style.display =
          "";
      dom.top.style.top = "0";
      dom.top.style.left = "0";
      dom.top.style.right = "0";
      dom.top.style.height = Math.max(0, r.top - pad) + "px";
      dom.bottom.style.top = r.bottom + pad + "px";
      dom.bottom.style.left = "0";
      dom.bottom.style.right = "0";
      dom.bottom.style.bottom = "0";
      dom.left.style.top = Math.max(0, r.top - pad) + "px";
      dom.left.style.left = "0";
      dom.left.style.width = Math.max(0, r.left - pad) + "px";
      dom.left.style.height = r.height + pad * 2 + "px";
      dom.right.style.top = Math.max(0, r.top - pad) + "px";
      dom.right.style.left = r.right + pad + "px";
      dom.right.style.right = "0";
      dom.right.style.height = r.height + pad * 2 + "px";
      dom.ring.style.top = r.top - pad + "px";
      dom.ring.style.left = r.left - pad + "px";
      dom.ring.style.width = r.width + pad * 2 + "px";
      dom.ring.style.height = r.height + pad * 2 + "px";
    } else {
      // Nothing on-screen to cut a hole around — dim the whole viewport in two bands instead of
      // computing a cutout position from an off-screen rect (a zero-width/height cutout at a
      // stale spot reads as a bug, not "scroll to find it").
      dom.ring.style.display = "none";
      dom.left.style.display = dom.right.style.display = "none";
      dom.top.style.top = "0";
      dom.top.style.left = "0";
      dom.top.style.right = "0";
      dom.top.style.height = "50%";
      dom.bottom.style.top = "50%";
      dom.bottom.style.left = "0";
      dom.bottom.style.right = "0";
      dom.bottom.style.bottom = "0";
    }
    // The callout is always clamped fully inside the viewport — never anchored purely off the
    // target's (possibly off-screen) rect the way the ring/bars are. calloutPosition:"above"
    // prefers the callout above the target — for steps that spotlight a header/button with
    // content the host actually needs to watch sitting right beneath it (e.g. the Sort demo),
    // where the callout landing below would cover exactly that.
    //
    // Measures the callout's REAL rendered height rather than guessing one: a fixed guess here
    // used to be shorter than the callout could actually get (longer step text, or the Back
    // button's row growing it), so "prefer above" could still compute a top that left the
    // callout's real bottom edge overlapping the ring — which is exactly what made the Sort
    // button unreachable. renderCallout() already ran before this (same afterRender() sequence
    // that calls reposition()), so the callout's content — and therefore its real height — is
    // already current.
    const calloutH = dom.callout.offsetHeight || 170;
    const gap = pad + 10;
    let top, left;
    // calloutClears: a selector for something the spotlighted control OPENS, which the callout
    // has to clear as well as the control itself — the Color Vision dropdown is the only one so
    // far. Placing against the button alone isn't enough: the whole point of that step is to look
    // at the open menu, and the menu is taller than the button and lands on whichever side has
    // room (toggleCvMenu flips it above when opening downward would overflow the viewport).
    // Unioning the two rects pushes the callout clear of whichever side the menu took, while
    // still leaving it directly against it. The ring and the dimming bars keep using the
    // control's own rect, so the spotlight itself doesn't grow.
    let cr = r;
    if (step.calloutClears) {
      const extra = document.querySelector(step.calloutClears);
      if (extra) {
        const e = extra.getBoundingClientRect();
        if (e.width && e.height)
          cr = {
            top: Math.min(r.top, e.top),
            bottom: Math.max(r.bottom, e.bottom),
            left: r.left,
          };
      }
    }
    if (onScreen) {
      const spaceBelow = vh - cr.bottom - gap;
      const spaceAbove = cr.top - gap;
      const preferAbove = step.calloutPosition === "above";
      if (preferAbove && spaceAbove >= calloutH) top = cr.top - gap - calloutH;
      else if (!preferAbove && spaceBelow >= calloutH) top = cr.bottom + gap;
      // Neither preferred side actually fits the real height — use whichever side has more
      // room instead of blindly clamping to the preferred one and risking an overlap anyway.
      else if (spaceBelow >= spaceAbove) top = cr.bottom + gap;
      else top = cr.top - gap - calloutH;
      left = cr.left;
    } else {
      top = vh / 2 - calloutH / 2;
      left = vw / 2 - 160;
    }
    dom.callout.style.bottom = "auto";
    dom.callout.style.top =
      Math.min(Math.max(10, top), vh - calloutH - 10) + "px";
    dom.callout.style.left = Math.min(Math.max(10, left), vw - 336) + "px";
  }

  window.addEventListener("resize", () => {
    if (!active) return;
    // Re-render the callout too, not just reposition it.
    renderCallout();
    reposition();
  });
  // The host switched between touch and mouse: reword the open step. Only the text changes, because
  // rebuilding the callout would drop a button that is being pressed.
  document.addEventListener("inputtypechange", () => {
    if (!active) return;
    const step = steps()[stepIndex];
    const text = dom.callout.querySelector(".tutorial-callout-text");
    const hint = dom.callout.querySelector(".tutorial-callout-hint");
    if (text) text.textContent = step.text;
    if (hint && step.advance === "on-click")
      hint.textContent = step.waitHint || `${tapWordCap()} the highlighted button to continue`;
    else if (hint && step.advance === "confirm")
      hint.textContent =
        step.waitHint || `Type in the field and ${tapWord()} Next when you're finished`;
  });
  window.addEventListener(
    "scroll",
    () => {
      if (active) reposition();
    },
    true,
  );

  // ── ENTRY POINTS ─────────────────────────────────────────────────────────────────────────
  // maybeOfferFirstRun/dismissFirstRun used to live here, running once on this file's own
  // script load. Moved to js/tutorial-firstrun.js (tutorialMaybeOfferFirstRun/
  // dismissTutorialFirstRun) so that decision — offer the tour to a genuine first-time visitor
  // — can still run on every page load even though the tour engine itself (this file) no longer
  // does; see that file's own top comment.

  return {
    start,
    finish: () => exit({ keepCurrent: true }),
    skip,
    next,
    back,
    isActive: () => active,
  };
})();
