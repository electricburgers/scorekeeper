# Scorekeeper

A live scoring tool for trivia nights. It is a static, no-build-step web app in plain HTML, CSS and JavaScript. It runs in any modern browser, on phones, tablets and desktops, and installs as a PWA.

**Current version:** v23.166 (2026-12-22). See the [CHANGELOG](docs/CHANGELOG.md).
**Live site:** <https://scorekeeper.revolutionontap.com/> (the host's name for it is "AutoScore Scorekeeper"; the [FAQ & Tips](faq/index.html) site lives under `/faq/`).

## What it does

Scorekeeper is built for a trivia host running a game with many teams. All game state stays in the browser. There is no login, account or server, and nothing syncs between devices (move a game with Save to file / Load).

- **Four game modes**, chosen in Settings > Game Mode:
  - **Regular Trivia**: 4 rounds, each with a Q5 bonus (rounds 2 and 4 pin it), halftime and final wagers, and a Craft Partner question in R4 Q4.
  - **Theme Night**: 3 rounds, each closed by a Q5 wager, plus a Theme Name field.
  - **Name That Tune**: 4 rounds, each closed by a Q5 wager.
  - **Revolution Rivals**: survey style. Q1-4 score by the answer's place (#1 / #2 / #3 / Other = 10 / 7 / 4 / 0) and Q5 is a wager on the #1 answer. A perfect night is 210.

  Each mode has its own accent color, score-guess limit, exports and guided tour. Switching modes always clears the board (Event Details and team names stay) and asks first if there are scores.
- **Question flow.** Mark teams correct or incorrect, set wagers, adjust points per team, and review or undo. **Unlock Next Question** (Settings > Advanced > Scoring: 1 team, 2 teams, All but 1, All but 3) keeps questions, Bonuses and each round's Q1 in order, and locked questions say how many teams still need scoring.
- **Teams tools.** Pause a team that sits out, sort A-Z (ignoring a leading The / An / A) or by missing guess, shuffle entry order, track the CB +3 and Bonus +5 chips, and open a per-team **Team Report** (rename pencil, game date, prize won). Team names autofill from past games, with a Saved Team Names manager that can export and import `.txt` lists or pull names from saved games.
- **Event Details.** One card for Date, Quiz ID, Host Name and Location, with sections for Craft Partner, Game Extras and 1st-3rd place Prizes. Fields lock once scoring starts so they can't drift mid-game.
- **Standings and results.** A live Scores sidebar (always visible on wide screens, a bottom sheet on phones), halftime and final standings, and Final Results with prize pills. Tap a sidebar row for Team Report or Set as Craft Prize winner.
- **Craft Prize drawing.** A drumroll animation with gapless Web Audio playback (start, loop and end clips plus a horn), with automatic or manual finish and guards against replacing a winner by accident.
- **Charts** (Advanced Settings > Tools > Score progression), picked from one Chart menu:
  - Score progression
  - Points by round
  - Questions correct per round
  - Gap to leader
  - Catch leaders (clinched / alive / out, percent chance of 1st or top 3, and points needed, as of now, any round or any question)
  - Rank by round
  - Question difficulty (includes bonus questions; R4 Q4 can be labeled Craft Partner)

  Choose the teams (Top 3 / 5 / 7 / 10 / All / None, or tick individual teams), switch the chart image to Light mode, then Download, Copy or Share it. Titles carry the quiz ID, and files are named `date_location_quiz-id_chart.png`. Colors use the Okabe-Ito set and work under red-green and blue-yellow color blindness.
- **Exports.** The Game Submission section offers Download Scoresheet (PDF, named after the mode) and Submit Results (Winner Photos, Game Confirmation).
- **Safety nets.** Autosave, rolling backups (last 10, restorable from Settings), Save to file / Load, a resume banner, and import of team names, host and location from a saved game.
- **Timer and shortcuts.** An optional question timer with stepper buttons, and keyboard shortcuts (press `?` for the list).
- **Themes and accessibility.** Dark, Light and Auto themes, Red-Green and Blue-Yellow Color Vision modes, text size A- / A / A+, row density and zebra options, and touch-friendly targets. Colors are checked against WCAG AA in tests, in every theme and mode.
- **Help built in.** A guided tour (about 40 steps, per mode), a "What's new" list in Settings, and the standalone FAQ with dark and light screenshots. A one-page [Quick-Start guide](docs/AutoScore-Scorekeeper-Quick-Start.md) ([PDF](docs/AutoScore-Scorekeeper-Quick-Start.pdf)) is for new hosts.

## Running locally

There is no build step. Serve the folder over HTTP so `localStorage` and the service worker work:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/index.html`. Any other static server works too.

## Project structure

| Path | What it is |
|---|---|
| `index.html` | The app's markup: settings panel, modals and containers that JS fills in. |
| `css/styles.css`, `css/tutorial.css` | Design system (themes, color-vision modes, layout) and guided-tour styles. |
| `css/theme-ios.css`, `css/theme-android.css`, `css/themes.css`, `js/themes.js` | The optional iOS 27 and Android looks (Settings > Look). Classic loads them but none of their rules apply. |
| `js/app.js` | Game state, resume banner, accessibility and scroll handling, and the startup sequence. Loads last of the app files. |
| `js/settings.js`, `js/standings.js`, `js/render.js`, `js/question-render.js`, `js/sidebar.js`, `js/teams.js`, `js/score-actions.js` | The rest of what was once one big `app.js`: preferences and game mode, standings, the render pipeline, question renderers, the sidebar, team management, and the score-changing actions. They only declare functions and register listeners, so they load before `app.js`. |
| `js/scoring.js` | Pure scoring, ranking and game-mode rules. |
| `js/storage.js` | Autosave, rolling backups, save/load, import, team-name history and sample games. |
| `js/host-tools.js` | Charts, keyboard shortcuts and the backups dialog. |
| `js/export.js`, `js/craft-prize.js`, `js/team-audit.js`, `js/question-timer.js` | PDF export, Craft Prize drawing and drumroll, Team Report, and the timer. |
| `js/tutorial.js`, `js/tutorial-steps.js`, `js/tutorial-firstrun.js`, `js/content.js` | Guided tour and shared text. |
| `js/confirm-dialog.js`, `js/dom-utils.js`, `js/icons.js`, `js/shared-ui.js` | Shared UI helpers (also used by the FAQ). |
| `js/vendor/` | The bundled jsPDF library. |
| `assets/audio/` | Drumroll start / loop / end and horn FLAC clips. |
| `fonts/`, `icons/` | Self-hosted Inter, Space Grotesk and Google Sans Flex (Android look only) (no Google Fonts request) and the app icons. |
| `sw.js`, `manifest.json`, `version.json` | Service worker (offline), PWA manifest, and the version file the app checks for stale builds. |
| `faq/` | Standalone FAQ & Tips site with its own `CHANGELOG.md` and version. |
| `docs/` | [ARCHITECTURE](docs/ARCHITECTURE.md), [CHANGELOG](docs/CHANGELOG.md), [TESTING](docs/TESTING.md) (manual QA checklist), the Quick-Start guide and the Rivals design notes (`rivals-mode-plan.md`). |
| `tests/` | Node test suite that runs the real page in jsdom. |
| `e2e/` | Playwright browser tests (Chromium and WebKit). |
| `.github/workflows/` | GitHub Pages deploy workflow. |

## Deployment

The site is deployed from `main` with GitHub Pages (`.github/workflows/pages.yml`) at the custom domain in `CNAME`. Pushing to `main` publishes it.

Each release bumps `APP_VERSION` and `APP_VERSION_DATE` in `js/app.js`, mirrors them in `version.json`, and adds a `docs/CHANGELOG.md` entry. The FAQ has its own version in `faq/js/faq.js`.

## Development

```bash
npm install
npm run lint   # ESLint, Stylelint, html-validate
npm test       # node --test "tests/**/*.test.js"
```

Tests cover scoring and ranking, end-to-end flows, score accuracy across the sidebar, exports and Final Results, charts, PWA and service-worker integrity, HTML and CSS structure, and color contrast (WCAG AA, including color-vision simulation). See [ARCHITECTURE](docs/ARCHITECTURE.md) for a short orientation before reading the code.

## Browser support

Current Chrome, Firefox, Safari and Edge on desktop and mobile. It needs Web Audio, `localStorage` and service workers, and installs to the home screen on iOS, Android and desktop. Once loaded it works offline.

## License

MIT. See [LICENSE](LICENSE).

## Built with

- Plain JavaScript, with no frameworks and no build tools.
- Web Audio API for the drumroll.
- Canvas for the chart images.
- CSS custom properties for themes and color-vision modes.
- A service worker for offline use.
- Developed with AI assistance (Claude), so double-check anything that matters.

---

**Questions?** Open the [FAQ & Tips](faq/index.html) or file an issue on GitHub.
