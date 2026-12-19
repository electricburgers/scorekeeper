/* ==========================================================================
   js/teams.js — TEAM MANAGEMENT

   Add, remove, pause, rename and re-sort teams, plus the Game Submission checklist steps.

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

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
  taMenuKey = null; // a question-row menu is keyed by team index, which just shifted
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
    if (gameState.rounds[ri].bonusNone)
      gameState.rounds[ri].bonusNone = reindexAfterRemoval(gameState.rounds[ri].bonusNone, ti);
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
    return `<a class="btn finish-rect jd-upload-btn" href="${FINISH_CONFIRM_URL}" target="_blank" rel="noopener noreferrer" title="Game Confirmation" onclick="markFinish('confirm')">${rect(ICON_FAWKES, "Open the Game Confirmation Form")}</a>`;
  if (k === "photos") {
    const w = gameState.craftPrizeWinner;
    const note = w && gameState.teams[w.ti] ? "" : `<p class="finish-warn">No Craft Prize winner drawn yet.</p>`;
    return `<a class="btn finish-rect photo-upload-btn" href="${FINISH_PHOTOS_URL}" target="_blank" rel="noopener noreferrer" title="Upload winner photos" onclick="markFinish('photos')">${rect(ICON_CAMERA, "Open the Winner Photos Form")}</a>${winnerCopyButtonsHtml()}${note}${cohostCopyHtml()}`;
  }
  return "";
}
// Winner Photos step helper for a host scoring with a co-host: one tap copies every winner (same
// text as Settings > Prize Winners for Photos) so it can be texted to the partner. Hidden with no teams.
function cohostCopyHtml() {
  if (!gameState.teams.length) return "";
  return `<p class="finish-hint cohost-hint">Scorekeeping with a co-host? Copy all the winners at once to easily text them to your partner.</p><button class="btn cohost-copy" onclick="copyPrizeWinners(this)" title="Copy every winner (top places, then the craft prize winner) as one text block"><span class="cc-stack"><span class="cc-idle">${ICON_CLIPBOARD} Copy all winners</span><span class="cc-done" aria-hidden="true">${ICON_DONE} Copied</span></span></button>`;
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

