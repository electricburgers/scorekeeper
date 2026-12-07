/* ==========================================================================
   js/standings.js — STANDINGS + FINAL RESULTS

   The halftime / final standings tables and the end-of-night Final Results summary, with the
   sort modes (entry order, shuffled, ascending, descending) the host uses to reveal winners.

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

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
  const ins = document.querySelectorAll("#sec-meta .prize-row input");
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
  rows.forEach((r, ri) => {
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
      `<tr class="${r.tie ? "fr-tie" : ""}${medal}${pausedRowCls(r.index)}${ri % 2 ? " fr-alt" : ""}" role="button" tabindex="0" title="${esc(r.name)} \u2014 ${tapWord()} for team options" aria-expanded="${frMenuTeamId === gameState.teams[r.index].id}" onclick="toggleFrMenu(${r.index})">` +
      `<td class="fr-place" data-label="Place">${ordinal(r.place)}</td>` +
      `<td class="fr-name" data-label="Team"><span class="ta-name-clickable">${esc(r.name)}</span>${pausedMark(r.index)}${r.tie ? ` <span class="fr-tiebadge${r.tieWinner ? " fr-win" : ""}">${r.tieWinner ? CHECK_ICON_SVG + " closer" : "tie"}</span>` : ""}${prizeLineHtml(r.place, r.index)}</td>` +
      `<td class="fr-score" data-label="Score">${r.score}</td>` +
      `<td class="fr-guess" data-label="Guess">${r.guess == null ? "\u2014" : r.guess}</td>` +
      `<td class="fr-diff${r.tieWinner ? " fr-diff-win" : ""}" data-label="Diff *">${r.guess == null ? "\u2014" : diffSigned}</td>` +
      `</tr>`;
    if (frMenuTeamId === gameState.teams[r.index].id) h += frMenuRowHtml(r.index, `${r.tie ? "fr-tie" : ""}${medal}${pausedRowCls(r.index)}${ri % 2 ? " fr-alt" : ""}`);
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

// The Final Results row menu: tap a team's name and a menu opens under that row with Team Report and
// the Craft Prize button (same two buttons, same rules, as the Scores sidebar's row menu). Only one
// is open at a time (frMenuTeamId, by team id). Esc or a tap anywhere else closes it.
// `rowCls` is the tapped row's own classes, so the menu row wears the same zebra, tie or medal color.
function frMenuRowHtml(ti, rowCls) {
  const t = gameState.teams[ti];
  const name = esc(t.name || "Team " + (ti + 1));
  const drawing = !!(craftDrawState && craftDrawState.active);
  const anim = frMenuAnimate ? " ta-menu-in" : "";
  frMenuAnimate = false;
  return `<tr class="fr-menu-tr ${rowCls || ""}"><td colspan="5"><div class="sr-menu fr-menu${anim}" role="group" aria-label="Options for ${name}">
    <button type="button" class="btn sr-menu-btn" onclick="openAuditFromFrMenu(${ti})">Team Report</button>
    <button type="button" class="btn sr-menu-btn sr-menu-craft" onclick="chooseCraftWinnerFromFrMenu(${ti})"${drawing ? " disabled" : ""}>${t.craftPrize ? "Clear Craft Prize winner" : "Set as Craft Prize winner"}</button>
    ${drawing ? '<p class="sr-menu-note">Wait for the drumroll to finish.</p>' : ""}
  </div></td></tr>`;
}
// Drawer motion like the other row menus (see setSbMenu in js/sidebar.js): slides down on open, up before
// it is removed on close. Skipped with reduced motion, and where matchMedia is missing (the jsdom tests).
let frMenuAnimate = false;
function setFrMenu(ti, open) {
  const t = gameState.teams[ti];
  if (!t) return;
  const slide = typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.querySelector("#sec-final .fr-menu");
  if (!open && el && slide) {
    if (el.classList.contains("ta-menu-out")) return;
    el.style.setProperty("--ta-h", el.offsetHeight + "px");
    el.classList.add("ta-menu-out");
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        applyFrMenu(ti, t, false);
      }
    };
    el.addEventListener("animationend", finish, { once: true });
    setTimeout(finish, 200);
    return;
  }
  frMenuAnimate = open && slide && frMenuTeamId !== t.id;
  applyFrMenu(ti, t, open);
}
// The menu row is added and removed in place, never by redrawing the table, so the page keeps its scroll position.
function frRowEl(ti) {
  return document.querySelector('#sec-final .final-table tr[onclick="toggleFrMenu(' + ti + ')"]');
}
function applyFrMenu(ti, t, open) {
  frMenuTeamId = open ? t.id : null;
  const row = frRowEl(ti);
  if (!row) return refreshFinalResults();
  document.querySelectorAll("#sec-final .fr-menu-tr").forEach((m) => {
    m.previousElementSibling?.setAttribute("aria-expanded", "false");
    m.remove();
  });
  if (open) {
    const rowCls = row.className.replace(/\s*fr-menu-tr/, "");
    row.insertAdjacentHTML("afterend", frMenuRowHtml(ti, rowCls));
    row.setAttribute("aria-expanded", "true");
  }
  row.focus({ preventScroll: true });
}
function toggleFrMenu(ti) {
  setFrMenu(ti, frMenuTeamId !== gameState.teams[ti]?.id);
}
function closeFrMenu() {
  if (frMenuTeamId === null) return false;
  const ti = gameState.teams.findIndex((t) => t.id === frMenuTeamId);
  if (ti < 0) {
    frMenuTeamId = null;
    refreshFinalResults();
  } else setFrMenu(ti, false);
  return true;
}
function openAuditFromFrMenu(ti) {
  frMenuTeamId = null;
  refreshFinalResults();
  openAudit(ti);
}
function chooseCraftWinnerFromFrMenu(ti) {
  frMenuTeamId = null;
  refreshFinalResults();
  return chooseCraftWinnerFromSbMenu(ti);
}
// A press anywhere outside the table closes the menu.
document.addEventListener("click", (e) => {
  if (!e.target.closest(".final-table")) closeFrMenu();
});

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


