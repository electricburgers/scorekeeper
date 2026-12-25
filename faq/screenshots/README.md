# FAQ screenshots

`index.html` references the files below by these exact names. Drop a WEBP in
here with the matching filename and it appears automatically — no HTML
changes needed. Until a file exists, that spot in the FAQ shows a small
dashed placeholder instead of a broken image.

Load the sample game first (Settings → 🧪 Try Example) so every screenshot
shows real, believable data instead of an empty form. For the tutorial and
mobile bottom dock shots specifically, use Settings → 🎓 Take the Tour (or
a phone-width window) instead — see the table below.

## Light theme variants

Every screenshot of the app UI ships **twice**: `<name>.webp` captured in Dark
theme, and `<name>-light.webp` captured in Light, from the same viewport and
scroll position so the two are the same frame in two themes. `js/faq.js`
(`faqApplyThemedShots`) swaps to the `-light` file whenever the reader's FAQ is
in Light theme and back again when it isn't, so a Light-theme reader never gets
a dark rectangle in the middle of a light page. The swap keys off the
`data-shot-base` attribute on the `<img>` — add one when you add a shot, and add
both files.

Three shots deliberately have **no** `-light` variant and no `data-shot-base`,
because none of them is a picture of the app UI and none changes with the
theme: `pdf-export` (a rendered
PDF page) and `jd-upload-form` (a third-party form). Giving them the attribute
only makes the page probe for a file that will never exist.

The `theme-*` comparison shots below are likewise excluded — each one is
deliberately showing a specific theme, so swapping it would defeat the
comparison it exists to make.

| File | What to capture | Used in |
|---|---|---|
| `event-details.webp` | The single Event Details card with Date, Quiz ID, Host Name and Location, then the Craft Partner, Game Extras and Prizes sections (Partner Name, Partner Town, Bonus Item, Restaurant Staff, Prizes), sample game loaded. Dark + light. | Event Details |
| `teams-list.webp` | A few rows of the Teams section — name field, the CB +3 / Bonus +5 checkboxes, the Score Guess field, with the grey trash-can delete button on the left of each row and the rounded-rectangle pause button on the right. | Teams |
| `round-scoring.webp` | One round expanded, with a mix of green (correct), red (incorrect), and idle wager buttons across a few teams/questions. | Scoring Rounds |
| `beer-round.webp` | A bonus (Q5) question where every team is marked correct, showing the gold wash and the 🍺 Beer Round! badge. The standalone "Everyone got it right!" banner was removed in app v18.57 — the badge and the gold block are the whole treatment now. Round 3's Q5 in the sample game is one; otherwise mark a question correct for every team by hand. | Scoring Rounds |
| `no-answer.webp` | A team sat a question out | One question with a team's name tapped (menu open with **Team Report** / **No Answer**) and another team already marked No Answer. Dark + light. |
| `sort-buttons.webp` | Close-up of a single question's header showing the badge and the Unanswered sort button on one row (the header pins as one piece). | Tips & Tricks |
| `announce-sort-unanswered.webp` | Phone width: Q1 sorted by Unanswered, two unscored teams above scored ones. Dark + light. | Bell panel (js/announcements.js) |
| `announce-sort-no-guess.webp` | Phone width: Teams sorted by No guess, two teams missing a guess on top. Dark + light. | Bell panel (js/announcements.js) |
| `crowd-wisdom-percentage.webp` | Close-up of a single question's header with Advanced Settings → Crowd-Wisdom Percentage on: the Unanswered sort button, with the correct/incorrect counts as a line of text under them. | Tips & Tricks |
| `unlock-next-question.webp` | Scoring group of Advanced Settings with the Unlock Next Question drop-down at its default, All but 3. | Advanced Settings |
| `locked-toast.webp` | 700x620 phone-ish window: tap a score button on a locked Q4 (R1 mid-round fixture, Q3 scored by 2 of 8 teams) and capture while the bottom message is showing. Dark + light. | Why can't I score a question? |
| `locked-question.webp` | A locked Q4 (R1 mid-round fixture, 6 teams): padlock badge, dashed frame, hatching, grayed answers, with Q3 above it. Dark + light. | Pausing teams / the lock |
| `question-timer.webp` | The desktop-sidebar question timer mid-countdown: large digits, with the rectangular Pause and Reset buttons (same 3rem x 2.5rem rectangle docked or deployed). | Question Timer |
| `timer-stepper-buttons.webp` | The question timer with the −30/+30 stepper buttons visible (Advanced Settings → Timer Stepper Buttons on), same rectangular Pause/Reset buttons. | Tips & Tricks |
| `halftime-wager.webp` | The Halftime Wager card header (Q5 name, DONE badge, bonus description, Unanswered sort button) and the first team rows — wager amount field plus the correct/incorrect toggle. | Halftime & Final Wager |
| `scores-sidebar.webp` | The 📊 Scores sidebar open, with live totals and the Entry / 🎲 RAND / ↑ Asc / ↓ Desc sort buttons visible. | Scores & Standings |
| `sidebar-menu.webp` | The phone-width Scores sheet with one team already tagged **CB Prize** and another team's row menu open (**Team Report** / **Set as Craft Prize winner**), cropped below the next two rows. Dark + light. | Scores & Standings |
| `sidebar-menu-replace.webp` | The "Replace … as the Craft Prize winner?" box with Cancel and Replace. Dark + light. | Scores & Standings |
| `before-wager-scores.webp` | The "Scores — Before Halftime Wager" or "Before Final Wager" standings panel. | Scores & Standings |
| `mobile-bottom-dock.webp` | The mobile bottom dock — the scores peek strip pinned to the bottom of a phone-width screen. Resize the browser window (or use device emulation) to phone width first. The timer shows the rectangular play/reset buttons; hide the first-run "Take the tour" card so it isn't in frame. | Scores & Standings |
| `final-results.webp` | The Final Results table. The sample game has a genuine tie for 2nd place built in (Parliamentary Procedure / The Fifth of November) — capture it so the tie badge and "✓ closer"/"tie" labels are visible, with "* How ties and Diff work" opened below it. | Final Results & Ties |
| `final-results-menu.webp` | Final Results & Ties | The Final Results table with one team's menu open under its row (**Team Report** / **Set as Craft Prize winner**), a few rows above and below. Dark + light. |
| `score-audit.webp` | The Team Report modal for one team (tap a team name): header reads Team Report label, team name + rename pencil (and a Paused pill if paused), then "Rank #N of M" and mode · venue · quiz separated by dots; below it the round-by-round breakdown and Guess/Diff tiles. | Final Results & Ties, Tips & Tricks |
| `craft-prize-choose.webp` | The Craft Prize Drawing section before it's opened — the single square **Choose / Craft Prize / Winner** button with the beer icon (v19.65). Dark + light. | Craft Prize Drawing |
| `craft-prize.webp` | The Craft Prize Drawing section open pre-draw, showing the Exclude Top / Drumroll-seconds steppers and the square **Start Drumroll** button (v19.60). | Craft Prize Drawing |
| `craft-prize-drumroll.webp` | The Craft Prize drumroll actively playing, right after clicking Start Drumroll — the spinning name and countdown bar. | Craft Prize Drawing |
| `craft-prize-winner.webp` | The finished draw — the "Excluded from the draw" top-teams box, the winning team announced with the **Clear** button next to the result, and the Winner Announcement Script below (v22.77). Dark + light. | Craft Prize Drawing |
| `export-bar.webp` | The Game Confirmation section as one numbered list — Save a Scoresheet backup (Optional), Submit the winners' names and photos (📷 form button with the Copy buttons for the top teams and craft prize winner under it), Save the Scoresheet (Download PDF), Submit your Game Confirmation (🎭 form button), then Clear Session. Each step button is a wide rectangle with a gold outline and the picto on the left (v22.74). Dark + light. | Exporting |
| `clear-scoresheet-prompt.webp` | The "Clear the Scoresheet and start a new game?" prompt with the filled Yes and red-outlined No buttons (v22.79). Dark + light. | Exporting |
| `pdf-export.webp` | The downloaded PDF scoresheet — same header plus full standings. | Exporting |
| `jd-upload-form.webp` | The Game Confirmation page, opened in its own browser tab. | Exporting |
| `sound-test-buttons.webp` | The Craft Prize Drawing's Test Sounds bar — the square Roll / Fade out / Crash / Horn buttons (Advanced Settings → Manual Drumroll Control **and** Sound Test Buttons both on). | Tips & Tricks |
| `team-names-dialog.webp` | The Saved team names dialog (Settings → Advanced Settings → Saved Team Names → Manage) with the sample game's names saved: the Import from past games, A-Z, Export names and Import names buttons and the list. Dark + light. | Import from a Saved Game |
| `settings-panel.webp` | The main Settings panel open (gear icon): Game Mode, Theme, Font size, Color Vision, Import info from prev. games, Sample Data, Backups, Help, App Preferences, and the collapsed Advanced Settings toggle. | Getting Started |
| `tutorial-spotlight.webp` | Mid-tour: the dimmed spotlight overlay around a highlighted control, with the callout box (step text, "Step X of Y", Back/Next, Skip Tutorial) visible. | Interactive Tutorial |
| `advanced-settings.webp` | Advanced Settings expanded with every group unfolded: Tools, Display, Scoring, Timer and Craft Prize, with Manual Drumroll Control on so Drumroll Crossfade and Sound Test Buttons show. | Tips & Tricks |
| `row-density-{relaxed,normal,compact}.webp` | The same completed Round 1 question at each Row Density, same frame height — the square wager buttons grow on Relaxed to fill the taller rows and shrink on Compact, always square (v19.65). | Row Density |
| `manual-drumroll-control.webp` | The Craft Prize drawing paused mid-roll with Manual Drumroll Control on — the square **Play Horn** button where Stop Drumroll was (Advanced Settings → Manual Drumroll Control must be on). | Tips & Tricks |
| `resume-banner.webp` | The "⚠️ Saved session found" banner with its Resume / New Game buttons (reload the page mid-session to see it). | Autosave & Resume |
| `save-load-toolbar.webp` | The top toolbar — 💾 Save and 📂 Load buttons next to the ⚙️ Settings gear. | Manual Save & Load |
| `theme-dark.webp` | The app in Dark theme (Settings → Theme → Dark) — any full screen works, Event Details + a scored round is a good choice. | Light Mode & Dark Mode |
| `theme-light.webp` | The same view, switched to Light theme (Settings → Theme → Light), ideally the *same* screen as `theme-dark.webp` so the two are a true side-by-side comparison. | Light Mode & Dark Mode |
