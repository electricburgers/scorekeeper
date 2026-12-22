# Plan: don't build folded rounds

Status: done. Tested on a real device and released in v23.163.

## Result
40 teams, other rounds folded (performance tests, Chromium, CPU slowed 4x):

| | main | this branch |
|---|---|---|
| Wager tap, desktop / phone | 172 / 166 ms | 74 / 73 ms |
| Opening a round, desktop / phone | 89 / 119 ms | 214 / 263 ms |

Correction to "Trial results" below: the WebKit keyboard failure was not caused by this change. It also fails on `main`
(10 of 300 runs). The test pressed a key while the row was still scrolling in; it now waits for the whole row,
and the keyboard specs passed 600 of 600.

## Why
Every tap redraws the main column. A folded round is hidden with CSS, but all its team rows are still built.
Hosts usually have more than 30 teams.

Measured on a throwaway copy (desktop Chromium, CPU slowed 4x, Round 1 open, median tap):

| Teams | Now | With the change | Elements |
|---|---|---|---|
| 30 | 122 ms | 65 ms | 11,300 -> 4,700 |
| 100 | 340 ms | 147 ms | 31,900 -> 12,200 |

## Scope
Rounds 1-4 only. Teams, Event Details, Final Results, Craft Prize and Game Confirmation are unchanged.

## What the code audit found
Page lookups across `js/` were listed, and the ones that reach into a round were read.

| Area | Effect |
|---|---|
| `renderLeftBody` (js/render.js) | Folded round renders its header and an empty body. |
| `toggleSection` (js/dom-utils.js) | Must build the rows before opening, so there is something to slide. |
| `jumpToSection`, `jumpToFirstUnanswered` | Already unfold, then redraw. No change. |
| Keyboard scoring (js/host-tools.js) | Already ignores folded rows. See the failing test below. |
| Guided tour | Opens every round at the start. Its "fold Round 1, then reopen it" step needs checking by hand. |
| Scroll anchoring, sticky headers, header title widths | Work on whatever rows exist; new headers are picked up on redraw. |
| Charts, PDF, standings data | Read `gameState`, not the page. No change. |

## Trial results
- Unit tests, change applied: 41 of 1,591 fail.
- Same, with rounds open by default: 1 fails. So 40 only assume folded rows exist.
- The 1 left is the tour walkthrough test: it folds Round 1, then clicks a No Answer button inside it, which a host cannot do.
- Browser tests (Chromium, WebKit): 327 pass, 1 fails.
- That failure, `e2e/keyboard.spec.js:13` on WebKit desktop, also recurred in repeat runs. Without the change it passed 48 of 48.
  The "3" key did not score. Likely cause (not confirmed): the newly built row is still scrolling into place, and
  `kbRowVisible` ignores keys until the row is fully on screen.

## Steps
1. Render: skip the rows of a folded round. The "build this one anyway" flag must be a `var`, because
   the first render runs before later declarations.
2. `toggleSection`: build the rows, then open. A closed round keeps its rows until the next redraw, so the
   closing slide still works.
3. Find the cause of the keyboard failure and fix it. Done when it passes 100 repeats on WebKit.
4. Update the 17 test files to open the rounds they use (`collapsedSections.clear(); renderAll()` in their setup).
   No test-only switch in the app. Fix the walkthrough test to reopen Round 1.
5. Add tests: a folded round has no rows; opening builds them with saved scores; jump-to-unscored, N and
   the tour work from folded; a 40-team tap budget in the performance tests.
6. Run lint, unit, browser, screenshot and performance tests.
7. Try it on the real tablet or phone with 40 teams: open and close rounds, score, jump, take the tour, both themes.
8. Only then: version, changelog, What's new, merge to `main`.

## Risks
- Opening a round now costs one redraw at the moment of the tap. Not yet measured; step 5 should cover it.
- Anything missed by the audit that expects rows in a folded round would fail quietly. Steps 5 and 7 are the check.
- Rollback is a single revert: no saved data or file format changes.
