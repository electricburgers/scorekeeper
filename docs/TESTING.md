# Scorekeeper Test Plan

Automated tests first, then a manual QA checklist for what a script can't judge. Run
`npm test` and `npm run test:e2e` before the manual cases; they are fast and repeatable. The
manual cases are the slower, human-judgment checks (visual legibility, gesture feel,
cross-device behavior). This is a static HTML/CSS/JS app with no build step. Run the
**Desktop** cases in a window wider than 1024px and the **Mobile** cases on an actual phone or an
emulated viewport (≤430px wide). Cases marked **Both** should be run once on each.

Legend: **Platform** = Desktop / Mobile / Both.

## Automated test commands

Run from the repo root (Node's built-in `node:test` runner with jsdom; no build step).

```sh
npm test                                                    # whole suite
node --test tests/unit-score-accuracy.test.js               # 25 unit tests: scoring edge cases
node --test tests/integration-score-accuracy.test.js        # 25 integration tests: scripted games, every surface and export
node --test tests/unit-score-accuracy.test.js tests/integration-score-accuracy.test.js   # both score-accuracy files
node --test tests/score-calculations.test.js                # random games checked against an independent oracle
node --test --test-name-pattern="Theme Night" tests/integration-score-accuracy.test.js   # one test by name
npm run lint                                                # JS, CSS and HTML lint
npm run test:e2e                                            # real-browser tests (Playwright; first run: npx playwright install chromium webkit)
npm run test:e2e:built                                      # the same tests on the published build (comments stripped); CI runs this one
npm run test:quick                                          # pre-push set: lint + jsdom + Chromium desktop only (about 3 min); CI runs the phone and WebKit projects
npm run test:visual                                         # light/dark screenshot diff (sample game, and Final Results with a menu open); refresh with -- --update-snapshots
npm run test:perf                                           # timed real-browser budgets (CPU slowed 4x, one worker)
node --test tests/property-ranking.test.js                  # random games: ranking and place invariants
node --test tests/fuzz-import.test.js                       # malformed saves and oversized files
node --test tests/xss.test.js                               # attack strings in every text field
node --test tests/perf-budget.test.js                       # scoring and render time budgets
node --test tests/feature-import-dialogs.test.js              # Import, Saved Team Names, preferences file
node --test tests/feature-autosave-backup-timer.test.js       # autosave, backups, question timer (fake clock)
node --test tests/feature-craft-prize.test.js                 # craft prize eligibility, draw, copy/export
node --test tests/feature-keyboard-scoring.test.js            # shortcuts and keyboard scoring
node --test tests/feature-charts.test.js                      # chart data, image save/copy/share, score race
node --test tests/feature-no-answer.test.js                  # No Answer menu: Q1-4, Bonus, wager stores, unlock gate, report
node --test tests/final-results-row-menu.test.js          # Final Results team menu: slide, zebra colors, keyboard, stale team
node --test tests/light-palette-quality.test.js              # Light mode looks coherent, not only legible
node --test tests/color-vision-pairs.test.js                 # chips, swatches, mode accents under color blindness
node --test tests/script-load-order.test.js                   # section files only declare and register listeners
```

Every `tests/*.test.js` file runs under `npm test`; the commands above are a sample, not a full
list. Run any one with `node --test tests/<file>.test.js`, or one test by name with
`--test-name-pattern`.

### Real-browser specs (`e2e/`)

`npm run test:e2e` runs each spec at a desktop (1280×800) and a phone (390×844, touch) viewport,
in both Chromium and WebKit (Safari's engine). `@visual` and `@perf` run in Chromium only. In CI
they have their own jobs, which report a failure without blocking the deploy.
Use these for what jsdom can't check: layout, scroll position, painted colors, the service worker,
downloads and real storage.

| Spec | Covers |
| --- | --- |
| `app.spec.js` | shell loads clean, resume after reload, XSS, save/load, oversize file, offline service worker, PDF |
| `game-flow.spec.js` | a host's first game through the real controls |
| `modes.spec.js`, `paused-teams.spec.js` | per-mode rules, pausing teams |
| `keyboard.spec.js` | scoring and navigation shortcuts |
| `phone-sheet.spec.js` | phone scores sheet and timer dock |
| `final-results-menu.spec.js` | Final Results team menu: no page jump, colors, slide |
| `no-answer-menu.spec.js` | question-row team menu: open/close, No Answer and Clear, unlock, Team Report, keyboard |
| `tutorial.spec.js` | first-run card, start/skip/back, and every step's callout and spotlight on screen |
| `a11y-axe.spec.js` | axe-core WCAG A/AA scan: both themes, all color-vision modes, Settings, confirm dialog |
| `a11y-wcag.spec.js` | reflow, text spacing, focus, target size, keyboard, dialogs, status messages, motion, forced colors |
| `two-tabs.spec.js` | the same game open in two tabs (the banner that offers either copy, and the backup of the copy that loses) |
| `resilience.spec.js` | blocked or full storage, damaged saves, odd names, 60 teams, offline, no outside requests |
| `theme.spec.js` | Auto / Light / Dark, the browser bar color, hover contrast, Light text contrast |
| `failures.spec.js` | a failed PDF library download, an unreadable save file |
| `visual.spec.js` | `@visual` screenshots; run only with `npm run test:visual` (macOS snapshots; CI runs them on a macOS runner) |
| `perf.spec.js` | `@perf` timings for a 60-team game: load, render, tap, save, report, theme, resume, PDF; run only with `npm run test:perf` |

Extra tooling, all run by hand (not in CI):

- `npm run test:coverage` records Chromium V8 coverage while the browser specs run and prints a
  percentage per file in `js/`. It counts only the browser tests, so a low number can still be
  covered by the jsdom unit tests.
- `npm run test:mutation` runs Stryker over `scoring.js` and `storage.js`: it changes the code one
  small way at a time and checks that a test fails. Narrow it with `--mutate "js/scoring.js:93-150"`;
  a full run is slow. It only uses `tests/unit-scoring` and `tests/unit-score-accuracy`, so a surviving
  mutant may be caught by a test outside those two files.
- `npm run lint:types` type-checks the files that start with `// @ts-check` (`scoring.js`, `storage.js`)
  against `tsconfig.lint.json`. Globals defined in other files are declared in `js/globals.d.ts`.

A test marked `test.fail(..., "KNOWN: ...")` or `{ todo: "KNOWN: ..." }` records a real bug that is
not fixed yet; remove the mark with the fix.

The score-accuracy files check totals in the sidebar, Final Results, Team Report, export data rows
and PDF standings against hand-computed numbers, in all four game modes.

## Event Details & Location Field

1. **(Both)** Open the app — the first section reads **Event Details**.
2. **(Both)** Click into the Location field and start typing "cap" — a native dropdown
   appears listing "Capital Craft East Hanover" and "Capital Craft Green brook".
3. **(Both)** Select "Village Saloon" from the dropdown — the input fills with the exact
   value and the dropdown closes.
4. **(Both)** Type a venue not on the list (e.g. "My Backyard BBQ") and tab out — the value
   is accepted, no validation error appears, and it persists after a page reload.
5. **(Both)** Confirm the value typed/selected in Location is what appears in the exported
   PDF scoresheet (Game Submission section).
6. **(Both)** Clear the Location field entirely and tab out — field stays empty, no console
   errors.
7. **(Both)** Switch through every theme (Dark, Light, Auto — via Settings → Theme) and confirm the Location field's dropdown chevron and
   text color remain legible (not black-on-black or white-on-white) in each.
8. **(Desktop)** Tab to the Location field via keyboard only (no mouse) — the dropdown is
   reachable and navigable with arrow keys + Enter.

## Team Management

9. **(Both)** Add a new team — it appears in the Teams list and in the Scores sidebar.
10. **(Both)** Remove a team mid-session — a confirm dialog appears; confirming removes the
    team and re-indexes all round/bonus/wager data without throwing errors.
11. **(Both)** Add teams up to `MAX_TEAMS` — the "Add Team" control stops adding beyond the
    cap instead of erroring.
12. **(Both)** Rename a team mid-game — the new name propagates to Scores sidebar, Final
    Results, and Craft Prize Drawing immediately.

## Round Scoring

13. **(Both)** Mark a question correct for a wager value — the team's round subtotal updates
    live in the sidebar.
14. **(Both)** Re-click the same wager on a scored question — it cycles correct → incorrect →
    cleared, per the existing cycle behavior.
15. **(Both)** Attempt to assign the same wager value twice in one round for one team — the
    second attempt is blocked (no duplicate wager slot created).
16. **(Both)** Complete all 4 questions in Round 1 for every team — the round header shows a
    "✓ Done" badge.
17. **(Desktop)** Use a wide viewport to confirm all 4 rounds' wager columns are visible
    without horizontal scrolling in the main content column.
18. **(Mobile)** Confirm each round's question grid stacks/scrolls usably on a narrow screen
    without overlapping text.

## Halftime & Final Wager

19. **(Both)** Enter a halftime wager and mark it correct — the point total adds `+wager` to
    the team's running score.
20. **(Both)** Enter a halftime wager and mark it incorrect — the point total subtracts
    `wager` from the team's running score.
21. **(Both)** Leave a team's final wager blank — that team's final-wager contribution is `0`,
    not an error or `NaN`.
22. **(Both)** Confirm "Scores — Before Halftime Wager" and "Scores — Before Final Wager"
    standings panels reflect point totals excluding the wager not yet resolved.

## Final Results & the "Diff is minus Bonuses" Rule

23. **(Both)** With at least one team having Bonus Item and/or NJCB checked, open Final
    Results — the `|Diff|*` column value equals `|(score − bonuses) − guess|`, not
    `|score − guess|`.
24. **(Both)** Open "* How ties and Diff work" under the Final Results table — it explains ties
    and Diff, says "Bonus Item (+5) and NJCB (+3) points don't count when working out Diff.",
    and ends with the "Tell players" line.
25. **(Both)** Create a tie in total score between two teams with different guesses — the
    team whose bonus-adjusted diff is smaller is marked "✓ closer" and placed higher.
26. **(Both)** Leave a team's score guess blank — its Guess and `|Diff|*` cells show "—"
    instead of `0` or blank-causing errors.
27. **(Mobile)** Confirm the Final Results table collapses into the card/list layout (Place,
    Team, Score, Guess, Diff stacked) instead of a clipped horizontal table.

## Craft Prize Drawing

28. **(Both)** With teams scored, tap **Choose Craft Prize Winner**, then **Start Drumroll** —
    the countdown runs and audio plays.
29. **(Both)** After the drawing completes, a winner is shown with a "🏆 … won!" banner and a
    **Clear** button next to it.
30. **(Both)** Click **Clear** — a confirmation prompt appears; confirming resets
    `craftPrizeWinner` to null, unchecks every team's `craftPrize` flag, and makes the
    draw button available again.
31. **(Both)** After clearing, run the drawing again — a new (potentially different) winner
    can be chosen without needing a page reload.
32. **(Both)** Dismiss the Clear confirmation prompt (Cancel) — the existing winner and
    script remain unchanged.
33. **(Both)** Raise **Exclude Top** as far as it goes — it stops before covering every team. With
    every other team paused, the draw button is disabled and a note says why.

## Game Submission

34. **(Both)** The section lists four steps: Save a Scoresheet backup (Optional), Submit the
    winners' names and photos, Save the Scoresheet, Submit your Game Confirmation.
35. **(Both)** Tap **Download PDF** — the scoresheet downloads and its note about Diff and bonuses
    is visible.
36. **(Both)** Tap **Open the Winner Photos Form** and **Open the Game Confirmation Form** — each
    opens its Jotform page in a new tab and the app tab stays as it was.
37. **(Both)** After tapping the Game Confirmation step, the prompt to clear the scoresheet
    appears. Keeping it changes nothing; clearing without a saved backup asks again first.

## Settings & Themes

38. **(Both)** Toggle Dark → Light and confirm no section (Event Details, Teams, Rounds, Final
    Results, Craft Prize, Export) has unreadable/invisible text in either theme.
39. **(Both)** Adjust font size (A−/A/A+) — layout doesn't break or overlap at either extreme.
40. **(Both)** Toggle Density (Normal/Compact) — spacing changes without clipping content.
41. **(Both)** Enable Color Vision mode (deuteranopia/tritanopia) — pass/fail score colors
    remain distinguishable.

## PWA / Safe-Area & Responsive Layout (Mobile-focused)

42. **(Mobile)** Install the app to the home screen on an iPhone with a Dynamic Island/notch
    — the header (Score Keeper title, Save/Load/Settings buttons) is not clipped by the
    notch.
43. **(Mobile)** With the Scores sheet closed, confirm the scores bar at the bottom is fully
    visible above the home-indicator area, not clipped.
44. **(Mobile)** Open the Scores sheet — it reaches up to just under the header, and its list
    scrolls without the page behind it scrolling.
45. **(Mobile)** Rotate the device/viewport between portrait and landscape — layout
    reflows without leaving dead space or clipped controls.
46. **(Desktop)** Resize the browser window down to below 768px width — the layout switches from
    the two-column desktop layout to the stacked mobile layout at the expected breakpoint.
47. **(Desktop)** Drag the column resize handle between the main content and the Scores
    sidebar — the sidebar resizes smoothly and respects its min/max width.
48. **(Both)** Reload the page mid-session — the "Saved session found" resume banner appears,
    and clicking Resume restores all team scores, Event Details, and Craft Prize state
    exactly as left.
