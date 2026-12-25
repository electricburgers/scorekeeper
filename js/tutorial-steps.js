/* ==========================================================================
   js/tutorial-steps.js — the guided tour's STEP TABLE  (READ ME FIRST)

   Lazy-loaded with js/tutorial.js by loadTutorialLib() in app.js. This file is only the script of the
   tour: what each step spotlights, says, and waits for. The engine that runs the steps (overlay,
   snapshot/restore, hooks, advancing) is js/tutorial.js, which calls createTutorialSteps(ctx) once
   and then steps() to get a fresh array each time.

   The steps call back into the engine through `ctx` (reposition, checkOnClickDone,
   hookSectionClicks and the practice-game fill helpers), because those share the engine's private
   state. The four "saw it happen" flags below are used only by steps, so they live here.
   Like every other file it reads the app's globals (gameState, tapWord, ...) directly.
   Top level only declares one function, so loading it has no side effects.
   ========================================================================== */
"use strict";
function createTutorialSteps(ctx) {
  const {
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
  } = ctx;
  let sawSectionCollapsed = false; // tracks the collapse->expand sequence for that practice step
  let sawTeamPaused = false; // same idea for the pause->resume practice step
  let r1CycleSeen = null; // tracks correct->incorrect->cleared->back-to-correct on one question
  let auditOpened = false; // real click on a team name to open the Team Report modal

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
          text: `The app now fills in the rest of Round 1 - ${TUNE_ROUND_TITLES[0]}. Look around, then ${tapWord()} Next.`,
        });
        q5WagerSteps("wager1", 1, 5).forEach((w, i) => {
          if (i === 1) w.text = `Every round ends with a Q5 bonus wager. Round 1's is the first time teams put points on the line: win and the bet is added, lose and it's subtracted. Pick an amount from 1 to 5 for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`;
          out.push(w);
        });
      } else if (t === "#sec-r2" && /Scroll down to Round 2/.test(s.text)) {
        out.push({
          ...s,
          text: `Scroll down to Round 2 - ${TUNE_ROUND_TITLES[1]}. The wager amounts change (1, 3, 5, 7). The app fills in everyone's Q1.`,
        });
      } else if (t === "#sec-r2") {
        out.push({
          ...s,
          text: "The app fills in the rest of Round 2. Next up are the scores before the Round 2 wager, and the wager itself.",
        });
      } else if (t === "#standings-halftime") {
        q5WagerSteps("halftime", 2, 10).forEach((w) => out.push(w));
      } else if (t === "#swblock-halftime .sw-header" || t === "#swblock-halftime") {
        // replaced by q5WagerSteps("halftime") above
      } else if (t === "#sec-r3") {
        out.push({
          ...s,
          text: `Scroll down to Round 3 - ${TUNE_ROUND_TITLES[2]}. The wagers are 2, 4, 6 and 8. The app fills in Q1-4.`,
        });
        q5WagerSteps("wager3", 3, 15).forEach((w) => out.push(w));
      } else if (t === "#staffThanksBlock") {
        out.push({ ...s, text: s.text.replace("the Halftime Wager", "the Round 2 wager") });
      } else if (t === "#sec-r4") {
        out.push({
          ...s,
          text: `Scroll to Round 4 - ${TUNE_ROUND_TITLES[3]}. The wagers are 3, 6, 9 and 12 and the Q5 wager can go up to 20. The app fills in Q1-4, then you place the last wager.`,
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
        text: `At the end of Round ${n} you'll see everyone's scores so far. Read them out so teams know how many points they can bet on Q5.`,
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
        text: `The app fills in everyone else's Round ${n} wagers.`,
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
          text: `Theme Night games need a Theme Name, like 80s Music, Simpsons or Star Wars. Type one, then ${tapWord()} Next.`,
          advance: "manual",
          alwaysShowDone: true,
          done: () => !!(gameState.meta.themeName || "").trim(),
        });
        out.push(s);
      } else if (t === "#sec-meta") {
        out.push({
          ...s,
          text: "Every game starts with Event Details. The date and location are already filled in. Next you'll add the Theme Name, Quiz ID and your name. The craft partner, bonus item, staff names and prizes are in the same card, further down.",
        });
      } else if (t === '.team-entry:first-child input[type="number"]') {
        out.push({ ...s, text: s.text.replace("1-146", "1-95") });
      } else if (t === "#bqblock-0 .q-header") {
        // Round 1's wager comes after the rest of Round 1 is filled in (next step), not here.
      } else if (t === "#sec-r1") {
        out.push(s);
        wagerSteps("wager1", 1, 5).forEach((w, i) => {
          // Round 1's own Q5 wager is the first one the host places, so it gets the long intro.
          if (i === 1) w.text = `Scroll down to the Q5 bonus wager at the end of Round 1. It's the first time teams put points on the line: win and the bet is added, lose and it's subtracted. Pick an amount from 1 to 5 for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`;
          out.push(w);
        });
      } else if (t === "#sec-r2" && /Scroll down to Round 2/.test(s.text)) {
        out.push({
          ...s,
          text: "Scroll down to Round 2. It works the same way, only the wager amounts change (2, 4, 6, 8). The app fills in everyone's Q1.",
        });
      } else if (t === "#sec-r2") {
        out.push({
          ...s,
          text: "The app fills in the rest of Round 2. Next up are the scores before the Round 2 wager, and the wager itself.",
        });
      } else if (t === "#standings-halftime") {
        wagerSteps("halftime", 2, 10).forEach((w) => out.push(w));
      } else if (t === "#swblock-halftime .sw-header" || t === "#swblock-halftime") {
        // replaced by wagerSteps("halftime") above
      } else if (t === "#sec-r3") {
        out.push({
          ...s,
          text: "Scroll down to Round 3. The wagers are 3, 6, 9 and 12, and it ends with the biggest Q5 wager of the night. The app fills in Q1-4.",
          fill: (ready) => {
            runBatched(() => autoFillRound(2));
            ready();
          },
        });
        wagerSteps("final", 3, 20, () => forceTieBreakDemo()).forEach((w) => out.push(w));
      } else if (t === "#staffThanksBlock") {
        out.push({ ...s, text: s.text.replace("the Halftime Wager", "the Round 2 wager") });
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
        text: "Welcome! This is a practice game that walks you through a whole trivia night, start to finish. You can't break anything here.",
        advance: "manual",
      },
      {
        target: "#sec-meta",
        text: "Every game starts with Event Details. The date and location are already filled in. Next you'll add the Quiz ID and your name. The craft partner, bonus item, staff names and prizes are in the same card, further down.",
        advance: "manual",
      },
      {
        target: ".quiz-id-input",
        calloutPosition: "above",
        text: `Type the Quiz ID. It usually looks like ABC-012. Then ${tapWord()} Next.`,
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
        text: `List your prizes here: 1st, 2nd and 3rd place. ${tapWordCap()} Add prize for more places, up to 10. Each prize shows under the winning team's name in Final Results. ${tapWordCap()} Next to keep going.`,
        advance: "manual",
      },
      {
        // Starts on the ⚙️ gear icon; once the host actually taps it open, follows the
        // spotlight onto the theme toggle inside. toggleSettings() doesn't call any hooked
        // render function (it only flips a class via applyPrefs()), so nothing would otherwise
        // notice the panel opened and move the spotlight — the listener in fill() below does.
        target: () =>
          loadPrefs().settingsOpen ? "#themeToggle" : "#settingsToggleBtn",
        text: `${tapWordCap()} the gear icon at the top to open Settings. Pick Light or Dark, whichever is easier on your eyes, or Auto to match your device. ${tapWordCap()} Next when you're ready.`,
        advance: "manual",
        fill: (ready) => {
          // Again once the panel's pop-in (.22s) is over: measured mid-animation, the ring lands
          // beside the buttons. The panel is hooked too, for a host who closes it with its own X.
          const follow = () => {
            reposition();
            setTimeout(reposition, 300);
          };
          hookSectionClicks("settingsToggleBtn", "tutGear", follow);
          hookSectionClicks("settingsPanel", "tutPanel", follow);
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
        text: `Type a name for your team, then ${tapWord()} Next.`,
        advance: "manual",
        alwaysShowDone: true,
        doneLabel: "Next →",
        done: () => !!(gameState.teams[0]?.name || "").trim(),
      },
      {
        target: '.team-entry:first-child input[type="number"]',
        text: `In the Guess? box, type the score your team thinks they'll finish with, from 1-146. It helps break ties, and every team needs one before you can start scoring. ${tapWordCap()} Next once it's in.`,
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
        text: `These two boxes add bonus points. CB +3 is for a team that shows an NJCB membership card. Bonus +5 is for a team that brought tonight's bonus item. Check one or both for ${team0Name()}, then ${tapWord()} Next.`,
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
        text: "Now the app adds four more teams, with guesses, so you don't have to type them all. If a guess is ever missing, the No guess button at the top of Teams moves those teams to the top.",
        advance: "manual",
        fill: (ready) => addTeamsSequentially(ready),
      },
      {
        // The last auto-added team, not the host's own. Pause then resume, so the rest of the
        // practice game still has all five. togglePause() calls renderAll(), which is hooked.
        target: '.team-entry[data-ti="4"] .pause-team',
        text: `If a team leaves early, you can pause them. They disappear from the scoring lists and the Craft Prize Drawing, and the game stops waiting on them. Their points are kept, and they stay in Final Results. Try it: ${tapWord()} the pause button for ${gameState.teams[4]?.name || PRACTICE_TEAMS[3]}, then ${tapWord()} it again to bring them back.`,
        advance: "on-click",
        waitHint: "Pause the team, then resume it to continue",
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
        text: `Scroll down to Round 1. ${tapWordCap()} Round 1's header to fold the round away, then ${tapWord()} it again to open it. This is handy for tidying up a round you're done with.`,
        advance: "on-click",
        waitHint: "Fold the round, then open it to continue",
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
        text: `Each team picks a wager amount for every question. ${tapWordCap()} one of ${team0Name()}'s four amounts. Keep ${tappingWord()} the same one to switch between correct (check mark), incorrect (X) and cleared. Finish on correct, then ${tapWord()} Next.`,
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
        text: `See the padlock on Q2? Questions open in order. Q2 stays locked until enough teams are scored on Q1. By default that means every team but three. You can change this in Settings > Advanced Settings > Scoring > Unlock Next Question. ${tapWordCap()} Next.`,
        advance: "manual",
      },
      {
        // A second team on Q1 (the host already scored their own team above). Tapping the team's name
        // opens the menu inside the row, so the whole row is the spotlight. No Answer scores 0 with no
        // wager and counts as a response, so it also counts towards unlocking Q2.
        target: '.team-answer[data-ta="0-0-1"]',
        calloutPosition: "above",
        text: `Sometimes a team sits a question out. ${tapWordCap()} ${gameState.teams[1]?.name || PRACTICE_TEAMS[0]}'s name. A menu opens with Team Report and No Answer. ${tapWordCap()} No Answer. They get 0 points and no wager. No Answer works on every question, including the Bonus and the wagers.`,
        advance: "on-click",
        waitHint: `${tapWordCap()} the team's name, then ${tapWord()} No Answer`,
        fill: () => {
          taMenuKey = null;
          // Opening the menu and choosing No Answer both redraw the row: follow it, then check.
          hookSectionClicks("sec-r1", "tutNoAns", () => {
            reposition();
            checkOnClickDone();
          });
        },
        done: () => !!gameState.rounds[0].questions[0][1]?.noAnswer,
      },
      {
        // Right after the host scores their first real question — a natural pause to show
        // where the Question Timer lives before autofill takes over the rest of Round 1.
        // start() above already forced it to a clean idle state at the true 3-minute default,
        // so this reliably demonstrates that default regardless of any real customized setting.
        target: () =>
          isMobileViewport() ? ".qtimer-mobile" : ".qtimer-desktop",
        text: `This is the Question Timer. ${tapWordCap()} the play button to start a countdown. The reset button puts it back to the starting time for the next question.`,
        advance: "on-click",
        waitHint: `${tapWordCap()} the play button to continue`,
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
        text: `Scroll down to the Q5 Bonus at the end of Round 1. It has four parts. For ${team0Name()}, ${tapWord()} how many parts they got right, from 0 to 4. Each part is worth 5 points. Then ${tapWord()} Next.`,
        advance: "confirm",
        waitHint: `${tapWordCap()} a number to continue`,
        doneLabel: "Next →",
        // Q5 is locked until Q4 has a response (v22.49), so quietly fill Round 1's Q1-4 first.
        fill: () => runBatched(() => autoFillRound(0, null, true)),
        done: () => gameState.rounds[0].bonus[0] != null,
      },
      {
        target: "#sec-r1",
        text: `The app now fills in the rest of Round 1 for you. Look around, then ${tapWord()} Next.`,
        advance: "manual",
        fill: (ready) => {
          document.getElementById("auditOverlay")?.classList.remove("show");
          runBatched(() => autoFillRound(0, { ti: 0, qi: 0 }));
          ready();
        },
      },
      {
        target: "#sec-r2",
        text: "Scroll down to Round 2. It works the same way, only the wager amounts change (1, 3, 5, 7). The app fills in everyone's Q1.",
        advance: "manual",
        fill: (ready) => {
          runBatched(() => forceBeerRound(1, 0));
          ready();
        },
      },
      {
        target: "#qblock-1-0 .q-badge.q-beer",
        text: "When every team gets a question right, a Beer Round badge appears. It's a fun moment to call out to the room.",
        advance: "manual",
      },
      {
        // The whole card (header + every team row), not just the header-right strip — the step's
        // own text talks about "scanning every row", so the spotlight should actually show every
        // row while saying that, not just the Sort/Reset corner those rows are about to justify.
        target: "#qblock-1-1",
        calloutPosition: "above",
        text: `For Q2, the app scores only two teams. In a big room, hunting for the teams you haven't scored yet is slow. ${tapWordCap()} Next to see an easier way.`,
        advance: "manual",
        fill: (ready) => {
          runBatched(() => partialFillTeams(1, 1, [0, 2]));
          ready();
        },
      },
      {
        target: "#qblock-1-1 .q-sort-btn",
        calloutPosition: "above",
        text: `${tapWordCap()} the arrows button (Unanswered on wider screens) to move the teams you haven't scored to the top. As you score, a dot on the button means the list is out of date: ${tapWord()} it again to refresh. Once everyone is scored, ${tapWord()} it again to go back to A-Z. ${tapWordCap()} Next when you're ready.`,
        // 'confirm' rather than 'on-click' here on purpose — the host might want to tap it a
        // few times to get a feel for it, not get whisked away the instant it
        // sorts once.
        advance: "confirm",
        waitHint: `${tapWordCap()} the arrows button to continue`,
        done: () => !!questionSortPending["1-1"],
      },
      {
        target: "#sec-r2",
        text: "The app fills in the rest of Round 2. Next up are the scores before the Halftime Wager, and the wager itself.",
        advance: "manual",
        fill: (ready) => {
          runBatched(() => autoFillRound(1));
          ready();
        },
      },
      {
        target: "#standings-halftime",
        text: "Near the end of Round 2 you'll see everyone's scores so far. Read them out so teams know how many points they can bet on the Halftime Wager.",
        advance: "manual",
      },
      {
        target: "#swblock-halftime .sw-header",
        targetEnd: '.special-wager-row[data-ta="halftime-0"]',
        text: `Round 2's Q5 is the Halftime Wager, the first time teams bet their own points. Win and the bet is added. Lose and it's taken away. Pick an amount from 1 to 10 for ${team0Name()}, mark it right or wrong, then ${tapWord()} Next.`,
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
        text: `The app fills in everyone else's halftime wagers.`,
        advance: "manual",
        fill: (ready) => {
          runBatched(() => autoFillSpecialWager("halftime", 0));
          ready();
        },
      },
      {
        target: "#staffThanksBlock",
        text: "Right after the Halftime Wager is a thank-you to your staff, a good moment for the room to cheer for them. It uses the names from Event Details.",
        advance: "manual",
      },
      {
        target: "#sec-r3",
        text: "Scroll down to Round 3. The wagers are 2, 4, 6 and 8, and there's another four-part Bonus Question. The app fills it all in.",
        advance: "manual",
        fill: (ready) => {
          runBatched(() => autoFillRound(2));
          ready();
        },
      },
      {
        target: "#sec-r4",
        text: "Scroll to Round 4. Like Round 2, you read out the scores before the last wager. On the final question of the night, teams can bet up to 20 points. The app fills it all in, then we'll look at Final Results.",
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
        text: "Scroll down to Final Results. Teams are listed from last place up to first, so you can read down the list to announce the winners. It also shows each team's score guess and how far off they were. If two teams tie, the team with the closer guess ranks higher.",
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
        // Tapping a name in Final Results opens a menu under its row (Team Report + Craft Prize button).
        // toggleFrMenu() redraws the table body, so the listener sits on the section, which survives.
        target: '#sec-final tr[onclick="toggleFrMenu(0)"] .ta-name-clickable',
        text: `${tapWordCap()} ${team0Name()}'s name. A menu opens under it with two buttons: Team Report, and Set as Craft Prize winner for when you pick the winner your own way. You can do this for any team.`,
        advance: "on-click",
        waitHint: `${tapWordCap()} the team's name to continue`,
        fill: () => {
          frMenuTeamId = null;
          hookSectionClicks("sec-final", "tutFrMenu", () => {
            reposition();
            checkOnClickDone();
          });
        },
        done: () => frMenuTeamId !== null && frMenuTeamId === gameState.teams[0]?.id,
      },
      {
        target: "#sec-final .fr-menu .sr-menu-btn:first-child",
        text: `${tapWordCap()} Team Report. It shows their rank, the game date, any prize they won and where every point came from. It's handy when a team asks how they got their score.`,
        advance: "on-click",
        fill: () => {
          auditOpened = false;
          // Back lands here with the menu closed, so open it again.
          if (frMenuTeamId !== gameState.teams[0]?.id) setFrMenu(0, true);
          hookSectionClicks("sec-final", "tutFrReport", () => {
            if (document.getElementById("auditOverlay")?.classList.contains("show")) auditOpened = true;
            checkOnClickDone();
          });
        },
        done: () => auditOpened,
      },
      {
        target: "#auditModal .audit-close",
        text: `Take a look around, then ${tapWord()} the X at the top to close the report.`,
        advance: "on-click",
        waitHint: `${tapWordCap()} the X to continue`,
        // closeAudit() only toggles a class directly, so nothing hooked runs: wire up a listener here.
        fill: () => {
          // Already open going forward; reopens it when the host comes Back to this step.
          openAudit(0);
          const btn = document.querySelector("#auditModal .audit-close");
          if (btn)
            btn.addEventListener("click", () => checkOnClickDone(), { once: true });
        },
        done: () =>
          !document.getElementById("auditOverlay")?.classList.contains("show"),
      },
      {
        target: "#sec-craftprize",
        text: `Scroll down to the Craft Prize Drawing. It plays a drumroll and picks a random winner. Exclude Top keeps the top teams, who already won gift cards, out of the drawing. Drumroll (sec) sets how long the drumroll lasts. Try it: ${tapWord()} Start Drumroll.`,
        advance: "on-click",
        waitHint: `${tapWordCap()} Start Drumroll to continue`,
        fill: () => {
          // Starts collapsed, same as a real game: open it right when the tour reaches it. In a
          // real game you'd pick Choose Craft Prize Winner first; the tour does that part.
          collapsedSections.delete("sec-craftprize");
          openCraftPrizeFlow();
        },
        done: () => !!gameState.craftPrizeWinner,
      },
      {
        target: ".cp-winner",
        targetEnd: ".cp-script",
        text: `There's your winner! Right below is an announcement you can read out loud, with the craft partner's name and town already filled in. ${tapWordCap()} the X (Clear on wider screens) to wipe the choice and draw again.`,
        advance: "manual",
      },
      // These follow the numbered Game Confirmation list on screen. The two forms are the
      // real live ones, so each of those steps tells the host not to submit anything.
      {
        target: "a.photo-upload-btn",
        text: `Scroll down to Game Confirmation, your checklist for the end of the night. Step 1, Save backup, is optional. Step 2 opens the Winner Photos form, where you send in the winning teams' names and photos. The Copy buttons copy each name so you can paste it in, and Copy all winners copies the whole list to text to a co-host. This is practice, so don't submit the form. ${tapWordCap()} Next.`,
        advance: "manual",
      },
      {
        target: 'button[onclick="exportPDF()"]',
        targetEnd: 'a[href="https://app.jotform.com/261954293403156"]',
        text: `Step 3: ${tapWord()} Download PDF to save a copy of the finished scoresheet. Step 4 opens the Game Confirmation form in a new tab. In a real game, you attach the PDF there and submit it, and then the app asks if you want to clear the scoresheet. This is practice, so don't submit anything. ${tapWordCap()} Next.`,
        advance: "manual",
      },
      {
        // target: null — no spotlight on Clear Session itself; this closing step just narrates
        // where it lives, so the callout lands dead center on the page instead (same no-target
        // path the welcome step uses — see the comment on that path in doReposition()).
        target: null,
        text: `That's a full game! Close Tutorial leaves this practice game on screen, so you can keep trying things. When you're ready for a real game, ${tapWord()} Clear Session at the bottom of Game Confirmation. Need help later? Open Settings and ${tapWord()} FAQ.`,
        advance: "manual",
        last: true,
      },
    ];
  }

  return steps;
}
