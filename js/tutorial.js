/* ==========================================================================
   js/tutorial.js — the guided TOUR ('Take the Tour' button)  (READ ME FIRST)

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
  let sawSectionCollapsed = false; // tracks the collapse->expand sequence for that practice step
  let sawTeamPaused = false; // same idea for the pause->resume practice step
  let r1CycleSeen = null; // tracks correct->incorrect->cleared->back-to-correct on one question
  let auditOpened = false; // real click on a team name to open the Team Report modal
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
    gameState.teams.forEach((_, ti) => {
      const order = wagers.slice().sort(() => Math.random() - 0.5);
      let wi = 0;
      for (let qi = 0; qi < 4; qi++) {
        if (skipCell && skipCell.ti === ti && skipCell.qi === qi) continue;
        const already = gameState.rounds[ri].questions[qi][ti];
        if (already && already.wager != null) continue;
        while (
          wi < order.length &&
          usedW(ti, ri).some((u) => u.wager === order[wi] && u.qi !== qi)
        )
          wi++;
        const w = wi < order.length ? order[wi++] : wagers[qi];
        cycleW(ri, qi, ti, w); // 1st tap: select wager + mark correct
        if (!plausibleCorrect()) cycleW(ri, qi, ti, w); // 2nd tap on same wager: flip to incorrect
      }
    });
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
  // Declarative: each step names what to spotlight, what to say, and how it ends.
  //   'manual' — waits on the callout's own Next button, always, even ones that run an
  //     auto-fill (fill(ready) does its work, real onclick/onchange handlers and all, then
  //     calls ready() to reveal Next; the host still has to tap it, the same as any other step,
  //     instead of the tour silently moving on by itself on a timer).
  //   'on-click' — waits on the real onclick handler already wired to the target — no shadow
  //     event system, the tour just watches the resulting state (done()) on every render — and
  //     advances on its own the moment that's satisfied, since that real tap already **is** the
  //     host's explicit action; nothing further to click. Reserved for button/checkbox-style
  //     taps where there's nothing to double-check afterward.
  //   'confirm' — a real action is required (typing into a typo-prone free-text field, or a
  //     click that opens something worth exploring, like the Team Report), but the tour never
  //     auto-advances the instant done() goes true: it only reveals a Next/Done button, and the
  //     host reviews what they typed (or plays around with what just opened) and taps it
  //     themselves. waitHint/doneLabel on the step override the default "type here"/"Next →"
  //     copy for steps where that phrasing doesn't fit (e.g. a click-triggered one).
  //     alwaysShowDone: true renders that Done button from the very start of the step too,
  //     just disabled until done() goes true — for the free-text fields, where a host typing a
  //     typo-prone value benefits from seeing the control is coming, not having it pop in.
  //   target/targetEnd — target is a selector (or a function returning one, for steps that
  //     follow the spotlight across a sequence of elements). targetEnd, when present, unions
  //     the two elements' rects into one spotlight box spanning both — e.g. a section's header
  //     together with one specific row below it, without the whole section in between.
  //   calloutPosition: "above" — forces the callout above the target even when there'd be room
  //     to place it below, for steps where the host needs to watch content sitting just below
  //     the target itself (e.g. the Sort demo) that the callout would otherwise cover.
  function steps() {
    return isTheme()
      ? themeSteps(regularSteps())
      : isTune()
        ? tuneSteps(regularSteps())
        : regularSteps();
  }
  // Name That Tune's tour is the Regular tour with surgery too: Regular's four rounds and point
  // budgets stay, but the multi-part bonus questions go and EVERY round ends in a Q5 wager
  // (5 / 10 / 15 / 20), a 1-126 guess range, and each round says what the teams must name.
  function tuneSteps(base) {
    const out = [];
    base.forEach((s) => {
      const t = s.target;
      if (t === '.team-entry:first-child input[type="number"]') {
        out.push({ ...s, text: s.text.replace("1-146", "1-126") });
      } else if (t === "#bqblock-0 .q-header") {
        // Round 1's wager comes after the rest of Round 1 is filled in (next step), not here.
      } else if (t === "#sec-r1") {
        out.push({
          ...s,
          text: `Now I'll fill in the rest of Round 1 - ${TUNE_ROUND_TITLES[0]}. Take a look around before ${tappingWord()} Next.`,
        });
        q5WagerSteps("wager1", 1, 5).forEach((w, i) => {
          if (i === 1) w.text = `Every round ends with a Q5 bonus wager. Round 1's is the first time teams put points on the line: win and the bet is added, lose and it's subtracted. Pick an amount from 1 to 5 for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`;
          out.push(w);
        });
      } else if (t === "#sec-r2" && /Scroll down to Round 2/.test(s.text)) {
        out.push({
          ...s,
          text: `Scroll down to Round 2 - ${TUNE_ROUND_TITLES[1]}. The wager amounts change (1, 3, 5, 7). I'll fill in everyone's Q1.`,
        });
      } else if (t === "#sec-r2") {
        out.push({
          ...s,
          text: "I'll fill the rest of Round 2. Next, we'll cover the scores before the Round 2 wager and the wager itself.",
        });
      } else if (t === "#standings-halftime") {
        q5WagerSteps("halftime", 2, 10).forEach((w) => out.push(w));
      } else if (t === "#swblock-halftime .sw-header" || t === "#swblock-halftime") {
        // replaced by q5WagerSteps("halftime") above
      } else if (t === "#sec-r3") {
        out.push({
          ...s,
          text: `Scroll down to Round 3 - ${TUNE_ROUND_TITLES[2]}. The wagers are 2, 4, 6 and 8. I'll fill in Q1-4.`,
        });
        q5WagerSteps("wager3", 3, 15).forEach((w) => out.push(w));
      } else if (t === "#sec-r4") {
        out.push({
          ...s,
          text: `Scroll to Round 4 - ${TUNE_ROUND_TITLES[3]}. The wagers are 3, 6, 9 and 12 and the Q5 wager can go up to 20. I'll fill in Q1-4, then we'll do the last wager.`,
          fill: (ready) => {
            runBatched(() => autoFillRound(3));
            ready();
          },
        });
        q5WagerSteps("final", 4, 20, () => forceTieBreakDemo()).forEach((w) => out.push(w));
      } else {
        out.push(s);
      }
    });
    return out;
  }
  // The Q5 wager trio shared by Theme Night and Name That Tune: the scores before the wager, the
  // host placing the first wager live, then the rest filled in.
  function q5WagerSteps(type, n, cap, filler) {
    return [
      {
        target: "#standings-" + type,
        text: `Scroll down to the end of Round ${n} and you'll see the Scores before this round's wager. Read them out so teams know how many points to bet on Q5.`,
        advance: "manual",
      },
      {
        target: `#swblock-${type} .sw-header`,
        targetEnd: `.special-wager-row[data-ta="${type}-0"]`,
        text: `Every round ends with a Q5 bonus wager. Pick an amount from 1 to ${cap} for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`,
        advance: "confirm",
        doneLabel: "Next →",
        waitHint: "Pick a wager and a result to continue",
        // The Q5 is locked until the round's Q4 has a response (v22.50), so quietly fill the
        // round's Q1-4 first; the "fill the rest" step later skips cells that are already scored.
        fill: () => runBatched(() => autoFillRound(roundWagerTypeIndex(type), null, true)),
        done: () => {
          const d = wagerStore(type)[0];
          return !!(d && d.wager != null && d.correct != null);
        },
      },
      {
        target: "#swblock-" + type,
        text: `I'll fill in everyone else's Round ${n} wagers.`,
        advance: "manual",
        fill: (ready) => {
          runBatched(() => {
            autoFillSpecialWager(type, 0);
            if (filler) filler();
          });
          ready();
        },
      },
    ];
  }
  // Theme Night's tour is the Regular tour with surgery, so every shared step (teams, sorting,
  // Final Results, Team Report, Craft Prize, export...) stays a single source of truth. The
  // differences: a required Theme Name step, a Q5 wager (with its "scores before" read-out) at
  // the end of EACH of the three rounds in place of the multi-part bonus, new point budgets, a
  // 1-95 guess range, and no Round 4.
  function themeSteps(base) {
    const wagerSteps = q5WagerSteps;
    const out = [];
    base.forEach((s) => {
      const t = s.target;
      if (t === ".quiz-id-input") {
        out.push({
          target: "input[aria-label='Theme Name']",
          calloutPosition: "above",
          text: `Theme Night games need a Theme Name — something like 80s Music, Simpsons or Star Wars. Type one, then ${tapWord()} Next.`,
          advance: "manual",
          alwaysShowDone: true,
          done: () => !!(gameState.meta.themeName || "").trim(),
        });
        out.push(s);
      } else if (t === "#sec-meta") {
        out.push({
          ...s,
          text: "Every game starts with Event Details. I've pre-filled the date and location. You'll fill in Theme Name, Quiz ID and Host Name next. Craft partner, bonus item, restaurant staff and prizes sit in the same card, further down.",
        });
      } else if (t === '.team-entry:first-child input[type="number"]') {
        out.push({ ...s, text: s.text.replace("1-146", "1-95") });
      } else if (t === "#bqblock-0 .q-header") {
        wagerSteps("wager1", 1, 5).forEach((w, i) => {
          // Round 1's own Q5 wager is the first one the host places, so it gets the long intro.
          if (i === 1) w.text = `Scroll down to the Q5 bonus wager at the end of Round 1. It's the first time teams put points on the line: win and the bet is added, lose and it's subtracted. Pick an amount from 1 to 5 for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`;
          out.push(w);
        });
      } else if (t === "#sec-r2" && /Scroll down to Round 2/.test(s.text)) {
        out.push({
          ...s,
          text: "Scroll down to Round 2. Everything's the same, only the wager amounts change (2, 4, 6, 8). I'll fill in everyone's Q1.",
        });
      } else if (t === "#sec-r2") {
        out.push({
          ...s,
          text: "I'll fill the rest of Round 2. Next, we'll cover the scores before the Round 2 wager and the wager itself.",
        });
      } else if (t === "#standings-halftime") {
        wagerSteps("halftime", 2, 10).forEach((w) => out.push(w));
      } else if (t === "#swblock-halftime .sw-header" || t === "#swblock-halftime") {
        // replaced by wagerSteps("halftime") above
      } else if (t === "#sec-r3") {
        out.push({
          ...s,
          text: "Scroll down to Round 3. The wagers are 3, 6, 9 and 12, and it ends with the biggest Q5 wager of the night. I'll fill in Q1-4.",
          fill: (ready) => {
            runBatched(() => autoFillRound(2));
            ready();
          },
        });
        wagerSteps("final", 3, 20, () => forceTieBreakDemo()).forEach((w) => out.push(w));
      } else if (t === "#sec-r4") {
        // no Round 4 in Theme Night
      } else {
        out.push(s);
      }
    });
    return out;
  }
  function regularSteps() {
    return [
      {
        target: null,
        text: "Welcome to the Scorekeeper tutorial! Let's go through a game from start to finish.",
        advance: "manual",
      },
      {
        target: "#sec-meta",
        text: "Every game starts with Event Details. I've pre-filled the date and location. You'll fill in Quiz ID and Host Name next. Craft partner, bonus item, restaurant staff and prizes sit in the same card, further down.",
        advance: "manual",
      },
      {
        target: ".quiz-id-input",
        calloutPosition: "above",
        text: `Type a Quiz ID — the format is generally ABC-012. ${tapWordCap()} Next once you're done.`,
        advance: "manual",
        alwaysShowDone: true,
        done: () => !!(gameState.meta.quizId || "").trim(),
      },
      {
        target: 'input[placeholder="Who\'s hosting"]',
        calloutPosition: "above",
        text: `Type your name in Host Name, then ${tapWord()} Next.`,
        advance: "manual",
        alwaysShowDone: true,
        done: () => !!(gameState.meta.hostName || "").trim(),
      },
      {
        target: ".prize-row input",
        calloutPosition: "above",
        text: `In the Prizes part of Event Details, list your prizes here, 1st place, 2nd place and 3rd. ${tapWordCap()} Add prize for more places, up to 10. Each prize shows in a colored gift pill under the team's name in Final Results. ${tapWordCap()} Next to keep going.`,
        advance: "manual",
      },
      {
        // Starts on the ⚙️ gear icon; once the host actually taps it open, follows the
        // spotlight onto the theme toggle inside. toggleSettings() doesn't call any hooked
        // render function (it only flips a class via applyPrefs()), so nothing would otherwise
        // notice the panel opened and move the spotlight — the listener in fill() below does.
        target: () =>
          loadPrefs().settingsOpen ? "#themeToggle" : "#settingsToggleBtn",
        text: `${tapWordCap()} the gear icon in the top right to open Settings. You can pick Light or Dark mode there. Switch between them, then ${tapWord()} Next once you've settled on the one you like.`,
        advance: "manual",
        fill: (ready) => {
          const gear = document.getElementById("settingsToggleBtn");
          if (gear)
            gear.addEventListener("click", () => reposition(), { once: true });
          ready();
        },
      },
      {
        target: "#cbSelect",
        // Above, not the default below: this is the one step whose target OPENS something
        // downward. The callout's default placement put it directly over the dropdown it is
        // telling the host to look at — measured at 375x812, it covered 89% of the open menu
        // (both named modes entirely, leaving only part of "Off" visible), and at z-index 601
        // against the menu's own layer it painted on top rather than behind. Placing it above
        // clears the menu completely. The menu also now outranks the tutorial layer (see
        // .cv-select-menu in styles.css), which covers the case this flag cannot: a viewport
        // too short for the callout to fit above, where reposition() falls back to below.
        calloutPosition: "above",
        calloutClears: ".cv-select-menu.cv-open",
        text: `There's also a Color Vision mode here, for red-green or blue-yellow color blindness. ${tapWordCap()} Next when you're ready to keep going.`,
        advance: "manual",
        fill: (ready) => {
          if (!loadPrefs().settingsOpen) toggleSettings();
          // Nothing else notices the dropdown opening — it only flips a class and re-parents the
          // menu — so the callout would otherwise keep the position it took while the menu was
          // still shut. Same pattern as the gear icon on the theme step above.
          const cvBtn = document.querySelector("#cbSelect .cv-select-btn");
          if (cvBtn && !cvBtn.dataset.tutHooked) {
            cvBtn.dataset.tutHooked = "1";
            cvBtn.addEventListener("click", () => setTimeout(reposition, 0));
          }
          ready();
        },
      },
      {
        target: "#addTeamBtn",
        text: `Scroll down to Teams. ${tapWordCap()} + Add Team to add your first team.`,
        advance: "on-click",
        // Settings may still be open from the Color Vision step just before this one — close it
        // here rather than leaving it open through the whole Teams section.
        fill: () => {
          if (loadPrefs().settingsOpen) toggleSettings();
        },
        done: () => !!gameState.teams.length,
      },
      {
        target: '.team-entry:first-child input[type="text"]',
        text: `Enter a name for your team, then ${tapWord()} Next.`,
        advance: "manual",
        alwaysShowDone: true,
        doneLabel: "Next →",
        done: () => !!(gameState.teams[0]?.name || "").trim(),
      },
      {
        target: '.team-entry:first-child input[type="number"]',
        text: `In the Guess? box, enter your team's Final Score Guess, from 1-146: the total they think they'll finish with. It helps break ties, and every team needs one before scoring can begin. ${tapWordCap()} Next once it's in.`,
        advance: "manual",
        alwaysShowDone: true,
        doneLabel: "Next →",
        done: () => {
          const t = gameState.teams[0];
          return !!t && t.scoreGuess !== "" && t.scoreGuess != null;
        },
      },
      {
        // The labels, not the bare checkboxes — #bi0/#nj0 themselves are visually covered by
        // their own styled .check-box span (that's what's actually drawn), so a spotlight/click
        // sized around a native input alone would sit on a box the span intercepts pointer
        // events over. The labels wrap both and are what real taps land on.
        target: "label.item-check:has(#bi0)",
        targetEnd: "label.njcb-check:has(#nj0)",
        text: `These boxes add bonus points: CB +3 is for a team that shows an NJCB membership card, and Bonus +5 is for a team that brought tonight's bonus item. Check one or both for ${team0Name()}, then ${tapWord()} Next.`,
        // 'confirm' rather than 'on-click' here on purpose: there are two boxes, and checking
        // the first one shouldn't immediately whisk the host past the second before they get a
        // chance to check that one too.
        advance: "confirm",
        waitHint: "Check a box to continue",
        // The checkboxes' own onchange calls renderSB(), which is already hooked (see
        // installHooks below), so nothing extra needs to be wired up here for the check to run.
        done: () =>
          !!(gameState.teams[0]?.bonusItem || gameState.teams[0]?.njcb),
      },
      {
        target: "#sec-teams",
        text: "I'll add the rest of the teams and guesses.",
        advance: "manual",
        fill: (ready) => addTeamsSequentially(ready),
      },
      {
        // The last auto-added team, not the host's own. Pause then resume, so the rest of the
        // practice game still has all five. togglePause() calls renderAll(), which is hooked.
        target: '.team-entry[data-ti="4"] .pause-team',
        text: `If a team leaves early, you can pause them. They come off the scoring lists, the question lock (it only waits on teams still playing) and the Craft Prize Drawing, but their points are kept and they stay in Final Results. Try it: ${tapWord()} the pause button for ${gameState.teams[4]?.name || PRACTICE_TEAMS[3]}, then ${tapWord()} it again to bring them back.`,
        advance: "on-click",
        fill: () => {
          sawTeamPaused = false;
        },
        done: () => {
          const t = gameState.teams[4];
          if (t?.paused) sawTeamPaused = true;
          return sawTeamPaused && !t?.paused;
        },
      },
      {
        target: "#sec-r1 .section-header",
        text: `Scroll down to Round 1. Every section header collapses and expands the section below it. Handy once a round or question is completed to get it out of the way. ${tapWordCap()} Round 1's header to collapse it, then ${tapWord()} it again to bring it back.`,
        advance: "on-click",
        fill: () => {
          sawSectionCollapsed = false;
          // A host who went Back could leave the pause step with a team still paused.
          if (gameState.teams.some((t) => t.paused)) {
            gameState.teams.forEach((t) => (t.paused = false));
            renderAll();
          }
          // toggleSection() flips collapsedSections and the element's own class directly — it
          // never calls a hooked render function, so nothing would otherwise re-check done()
          // after either tap (same issue as the audit/PDF/JD Upload steps further down).
          const header = document.querySelector("#sec-r1 .section-header");
          if (header)
            header.addEventListener("click", () => checkOnClickDone());
        },
        done: () => {
          if (collapsedSections.has("sec-r1")) sawSectionCollapsed = true;
          return sawSectionCollapsed && !collapsedSections.has("sec-r1");
        },
      },
      {
        // The whole row — all four wager amounts plus the points box on the right, so the host
        // can see a score land there as they go, not just the buttons themselves.
        target: '.team-answer[data-ta="0-0-0"]',
        text: `${tapWordCap()} any of ${team0Name()}'s four wager amounts. Keep ${tappingWord()} the same one to change it: correct (check mark), then incorrect (X), then cleared. Say they got it right: ${tapWord()} it once more so it's back on correct, then ${tapWord()} Next.`,
        advance: "confirm",
        waitHint:
          "Cycle through the states and land back on correct — Next shows up once you do",
        fill: () => {
          r1CycleSeen = { correct: false, incorrect: false, cleared: false };
        },
        done: () => {
          const a = gameState.rounds[0].questions[0][0];
          if (a && a.correct === true) r1CycleSeen.correct = true;
          else if (a && a.correct === false) r1CycleSeen.incorrect = true;
          else if (!a && r1CycleSeen.correct) r1CycleSeen.cleared = true;
          return !!(
            r1CycleSeen.correct &&
            r1CycleSeen.incorrect &&
            r1CycleSeen.cleared &&
            a &&
            a.correct === true
          );
        },
      },
      {
        // Q2 is locked here: only one of the five practice teams is scored on Q1, and the default
        // Unlock Next Question needs all but 3 (two of five). The step explains the lock and why
        // a team that left or never answers has to be paused (paused teams stop counting).
        target: "#qblock-0-1 .q-header",
        calloutPosition: "above",
        text: `See the padlock on Q2? Questions unlock in order: Q2 waits until enough teams are scored on Q1. By default that is every team but three (Settings > Advanced > Unlock Next Question changes it). Teams that left or never answer would hold things up, so pause them with the pause button on their row and they stop counting. ${tapWordCap()} Next.`,
        advance: "manual",
      },
      {
        // Right after the host scores their first real question — a natural pause to show
        // where the Question Timer lives before autofill takes over the rest of Round 1.
        // start() above already forced it to a clean idle state at the true 3-minute default,
        // so this reliably demonstrates that default regardless of any real customized setting.
        target: () =>
          isMobileViewport() ? ".qtimer-mobile" : ".qtimer-desktop",
        text: `The Question Timer is here. ${tapWordCap()} the play button to start a countdown. We'll come back to it at the end.`,
        advance: "on-click",
        // toggleQTimer() only flips module-level timer state and updates the qtimer-* elements
        // directly — it never calls a hooked render function, so nothing would otherwise
        // re-check done() after the tap (same reasoning as the section-header/Team-Report steps
        // above).
        fill: () => {
          const btn = document.querySelector(
            `${isMobileViewport() ? ".qtimer-mobile" : ".qtimer-desktop"} .qtimer-toggle`,
          );
          if (btn)
            btn.addEventListener("click", () => checkOnClickDone(), {
              once: true,
            });
        },
        done: () => qtState === "running",
      },
      {
        target: "#bqblock-0 .q-header",
        targetEnd: '.bonus-row[data-ta="bq-0-0"]',
        text: `Scroll down to the Q5 Bonus at the end of Round 1. For ${team0Name()}, ${tapWord()} the number of parts they got right, from 0 to 4. Each part is worth 5 points, and their total shows on the right. Then ${tapWord()} Next.`,
        advance: "confirm",
        waitHint: `${tapWordCap()} a number to continue`,
        doneLabel: "Next →",
        // Q5 is locked until Q4 has a response (v22.49), so quietly fill Round 1's Q1-4 first.
        fill: () => runBatched(() => autoFillRound(0, null, true)),
        done: () => gameState.rounds[0].bonus[0] != null,
      },
      {
        target: "#sec-r1",
        text: `Now I'll fill in the rest of Round 1. Take a look around before ${tappingWord()} Next.`,
        advance: "manual",
        fill: (ready) => {
          document.getElementById("auditOverlay")?.classList.remove("show");
          runBatched(() => autoFillRound(0, { ti: 0, qi: 0 }));
          ready();
        },
      },
      {
        target: "#sec-r2",
        text: "Scroll down to Round 2. Everything's the same, only the wager amounts change (1, 3, 5, 7). I'll fill in everyone's Q1.",
        advance: "manual",
        fill: (ready) => {
          runBatched(() => forceBeerRound(1, 0));
          ready();
        },
      },
      {
        target: "#qblock-1-0 .q-badge.q-beer",
        text: "The Beer Round badge shows up when every team correctly answers a question. It's a fun moment to call out.",
        advance: "manual",
      },
      {
        // The whole card (header + every team row), not just the header-right strip — the step's
        // own text talks about "scanning every row", so the spotlight should actually show every
        // row while saying that, not just the Sort/Reset corner those rows are about to justify.
        target: "#qblock-1-1",
        calloutPosition: "above",
        text: `For Q2, I'll fill in answers only for two teams. With a full room of teams, scanning every row to find a specific team to score gets tedious. ${tapWordCap()} Next, then we'll try out sorting.`,
        advance: "manual",
        fill: (ready) => {
          runBatched(() => partialFillTeams(1, 1, [0, 2]));
          ready();
        },
      },
      {
        target: "#qblock-1-1 .q-sort-btn",
        calloutPosition: "above",
        text: `${tapWordCap()} the arrows button (Unanswered) to move the teams you haven't scored to the top. Otherwise teams stay A-Z. ${tapWordCap()} it again to update the list as you score; once everyone is scored, it goes back to A-Z. The button stays in view while you scroll a long list. ${tapWordCap()} Next when you're ready.`,
        // 'confirm' rather than 'on-click' here on purpose — the host might want to tap it a
        // few times to get a feel for it, not get whisked away the instant it
        // sorts once.
        advance: "confirm",
        waitHint: `${tapWordCap()} the arrows button to continue`,
        done: () => !!questionSortPending["1-1"],
      },
      {
        target: "#sec-r2",
        text: "I'll fill the rest of Round 2. Next, we'll cover the Before Halftime Wager scores and the Halftime Wager.",
        advance: "manual",
        fill: (ready) => {
          runBatched(() => autoFillRound(1));
          ready();
        },
      },
      {
        target: "#standings-halftime",
        text: "Scroll down to just before the end of Round 2 and you'll see the Before Halftime Wager scores. Read them out so teams know how many points to bet for the Halftime Wager.",
        advance: "manual",
      },
      {
        target: "#swblock-halftime .sw-header",
        targetEnd: '.special-wager-row[data-ta="halftime-0"]',
        text: `Round 2's Q5 is the first time teams put their points on the line. Pick an amount from 1 to 10 for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`,
        advance: "confirm",
        doneLabel: "Next →",
        waitHint: "Pick a wager and a result to continue",
        done: () => {
          const d = gameState.halftime[0];
          return !!(d && d.wager != null && d.correct != null);
        },
      },
      {
        target: "#swblock-halftime",
        text: `I'll fill in the rest of the halftime wagers.`,
        advance: "manual",
        fill: (ready) => {
          runBatched(() => autoFillSpecialWager("halftime", 0));
          ready();
        },
      },
      {
        target: "#staffThanksBlock",
        text: "Right after the Halftime Wager, there's a shout-out to the staff — a good moment for the room to thank them. It pulls the names entered in Event Details.",
        advance: "manual",
      },
      {
        target: "#sec-r3",
        text: "Scroll down to Round 3. Here the wagers are 2, 4, 6, and 8, plus another multi-part Bonus Question. I'll fill it all in.",
        advance: "manual",
        fill: (ready) => {
          runBatched(() => autoFillRound(2));
          ready();
        },
      },
      {
        target: "#sec-r4",
        text: "Scroll to Round 4. Just like Round 2, there are scores to read out before the last wager. On the final question of the night, teams can bet up to 20 points. I'll fill it all in before we head down to Final Results.",
        advance: "manual",
        fill: (ready) => {
          // The worst offender before runBatched(): three bulk-fill calls back to back, ~45
          // cycleW/setFW/setFC calls between them, each one a real synchronous render+reflow —
          // see runBatched's own comment. forceTieBreakDemo() only mutates gameState directly
          // (no render of its own), which is exactly why the explicit renderAll() below used to
          // exist — runBatched's pending-kind tracking already covers it now: autoFillRound and
          // autoFillSpecialWager both ask for "all" during the batch, so the one real render
          // runBatched issues afterward already reflects forceTieBreakDemo's adjustment too.
          runBatched(() => {
            autoFillRound(3);
            autoFillSpecialWager("final");
            forceTieBreakDemo();
          });
          ready();
        },
      },
      {
        target: "#sec-final",
        text: "Scroll down to Final Results. Teams are listed from last place up to first, so you can read down the list to announce the winners. It also shows each team's score guess and how far off it was. In a tie, the team with the closer guess ranks higher.",
        advance: "manual",
        // Defensive: Craft Prize Drawing starts collapsed (see start(), below) and its own step
        // further down is what deliberately opens it — this just re-asserts that collapsed
        // state one more time on the way there, in case it ever got toggled open along the way.
        fill: (ready) => {
          collapsedSections.add("sec-craftprize");
          ready();
        },
      },
      {
        // The team's row in the Final Results table, not Round 1 Q1 — this step comes after
        // the whole game is scored, so the audit is naturally reached from the standings the
        // host is already looking at. openAudit(0) is baked into the row's own onclick
        // regardless of where that team lands in the ranking, so this is stable no matter the
        // final order.
        target: '#sec-final tr[onclick="openAudit(0)"] .ta-name-clickable',
        text: `${tapWordCap()} ${team0Name()}'s name to open their Team Report. It shows their rank, the game date, any prize they won, and where every point came from, which helps if a team questions their score. ${tapWordCap()} a team name during a real game to open it too.`,
        advance: "on-click",
        fill: () => {
          auditOpened = false;
          // openAudit() only toggles a class on the modal directly — no hooked render function
          // runs, so nothing would otherwise re-check done() after the tap (same reasoning as
          // the section-header step above).
          const nameEl = document.querySelector(
            '#sec-final tr[onclick="openAudit(0)"] .ta-name-clickable',
          );
          if (nameEl)
            nameEl.addEventListener(
              "click",
              () => {
                auditOpened = true;
                checkOnClickDone();
              },
              { once: true },
            );
        },
        done: () => auditOpened,
      },
      {
        target: ".audit-close",
        text: `Take a look, then ${tapWord()} the X button at the top to close the report.`,
        advance: "on-click",
        // closeAudit() only toggles the same class directly — same reasoning as the step that
        // opened it: nothing hooked runs on its own, so wire up a listener here too.
        fill: () => {
          // Already open going forward; reopens it when the host comes Back to this step.
          openAudit(0);
          const btn = document.querySelector(".audit-close");
          if (btn)
            btn.addEventListener("click", () => checkOnClickDone(), {
              once: true,
            });
        },
        done: () =>
          !document.getElementById("auditOverlay")?.classList.contains("show"),
      },
      {
        target: "#sec-craftprize",
        text: `Scroll down to the Craft Prize Drawing. It plays a drumroll and picks a random winner. In a real game, you'd ${tapWord()} Choose Craft Prize Winner first; I've done that for you.`,
        advance: "manual",
        fill: (ready) => {
          // Starts collapsed, same as a real game — expand it here, right when the tour
          // actually reaches it, rather than forcing it open from the very start of the tour.
          collapsedSections.delete("sec-craftprize");
          openCraftPrizeFlow();
          ready();
        },
      },
      {
        target: "#sec-craftprize",
        text: `Exclude Top leaves the top teams, who've already won gift cards, out of the drawing. Their names are listed so you can check. Drumroll (sec) sets how long the drumroll lasts. Try it out: ${tapWord()} Start Drumroll.`,
        advance: "on-click",
        done: () => !!gameState.craftPrizeWinner,
      },
      {
        target: ".cp-winner",
        targetEnd: ".cp-script",
        text: `There's the Craft Prize Drawing winner! And right below it, a ready-to-read announcement with the craft partner's name and town filled in. You can ${tapWord()} Clear to wipe the choice and draw again.`,
        advance: "manual",
      },
      {
        // One last look at the Question Timer before wrapping up — by now it's been running
        // (or overflowed past 0:00) since Round 1, a real demonstration of elapsed time rather
        // than a fresh countdown.
        target: () =>
          isMobileViewport() ? ".qtimer-mobile" : ".qtimer-desktop",
        text: `Before we wrap up, let's revisit the Question Timer to see how much time has elapsed since Round 1. ${tapWordCap()} the reset button to put it back to 3:00 for the next question.`,
        advance: "on-click",
        fill: () => {
          const btn = document.querySelector(
            `${isMobileViewport() ? ".qtimer-mobile" : ".qtimer-desktop"} .qtimer-reset`,
          );
          if (btn)
            btn.addEventListener("click", () => checkOnClickDone(), {
              once: true,
            });
        },
        done: () => qtState === "idle",
      },
      // These three follow the numbered Game Confirmation list on screen. The two forms are the
      // real live ones, so each of those steps tells the host not to submit anything.
      {
        target: "a.photo-upload-btn",
        text: `Scroll down to Game Confirmation, your end-of-game checklist. Step 1, Save backup, is optional. Step 2 opens the Winner Photos form, where you submit the winning teams' names and photos. The Copy buttons under it copy each name so you can paste it in. This is practice, so don't submit the form. ${tapWordCap()} Next.`,
        advance: "manual",
      },
      {
        target: 'button[onclick="exportPDF()"]',
        text: `Step 3: ${tapWord()} Download PDF to save a copy of the finished scoresheet to your device, then ${tapWord()} Next. In a real game, you'll attach it to the form in step 4.`,
        advance: "manual",
      },
      {
        target: 'a[href="https://app.jotform.com/261954293403156"]',
        text: `Step 4 opens the Game Confirmation form in a new tab. In a real game, you attach your PDF there and submit it, and the app then asks whether to clear the scoresheet. This is practice, so don't submit anything. ${tapWordCap()} Next.`,
        advance: "manual",
      },
      {
        // target: null — no spotlight on Clear Session itself; this closing step just narrates
        // where it lives, so the callout lands dead center on the page instead (same no-target
        // path the welcome step uses — see the comment on that path in doReposition()).
        target: null,
        text: `That's a full game! Close Tutorial leaves this practice game on screen, so you can keep trying things. When you're ready for a real game, ${tapWord()} Clear Session at the bottom of Game Confirmation. For more help, open Settings and ${tapWord()} FAQ.`,
        advance: "manual",
        last: true,
      },
    ];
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
            ? `<span class="tutorial-callout-hint">${tapWordCap()} the highlighted button to continue</span>`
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
      hint.textContent = `${tapWordCap()} the highlighted button to continue`;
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
