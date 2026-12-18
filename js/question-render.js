/* ==========================================================================
   js/question-render.js — QUESTION, BONUS AND SPECIAL-WAGER RENDERERS

   renderWQ (one regular question), renderBQ (the bonus question, Q5), and renderSpecialWager
   (halftime and final wagers, and the Q5 wagers in the other game modes).

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

// ============================================================================
// SECTION: QUESTION RENDERERS: one regular question, the bonus question (Q5), and the special wagers
// Each draws a list of team rows with correct/incorrect and wager buttons, plus sort controls.
// ============================================================================
// Revolution Rivals' Q1-4 row buttons: which survey place the team's answer landed on.
const RIVALS_PLACES = [
  { place: 1, label: "#1", name: "number 1" },
  { place: 2, label: "#2", name: "number 2" },
  { place: 3, label: "#3", name: "number 3" },
  { place: 0, label: "Other", name: "not in the top 3" },
];
function renderWQ(ri, qi) {
  const rivals = isRivals();
  const wagers = rivals ? [] : roundWagers(ri);
  const qs = qScored(ri, qi);
  const beer = isBeerRound(ri, qi);
  const qKey = ri + "-" + qi;
  const isCollapsed = collapsedQuestions.has(qKey);
  // Crowd-Wisdom Percentage (Advanced Settings): shows/hides the live
  // correct/incorrect percentage next to Sort/Reset below — see renderQStatsRow.
  const qResultToggle = !!loadPrefs().qResultToggle;

  // Block-level state class
  let blockCls = "question-block";
  if (beer) blockCls += " beer-round";
  else if (qs.total > 0 && qs.done === qs.total) blockCls += " q-done";
  else if (qs.done > 0) blockCls += " q-active";
  if (isCollapsed) blockCls += " q-collapsed";
  const locked = questionLocked(ri, qi);
  if (locked) blockCls += " q-locked";

  const badgeCls = beer
    ? "q-badge q-beer"
    : qs.done === qs.total
      ? "q-badge q-complete"
      : "q-badge q-remaining";
  const badgeText =
    qs.total === 0
      ? ""
      : beer
        ? `${ICON_BEER} Beer Round!`
        : qs.done === qs.total
          ? `${ICON_DONE} Done`
          : qs.total - qs.done + " left";

  const sortBtns = `${sortBtnHtml(qKey, (ti) => qAnswered(ri, qi, ti), `sortQuestion(${ri},${qi})`)}`;
  let h = `<div class="${blockCls}" id="qblock-${ri}-${qi}">`;

  // Collapsible header
  h += `<div class="q-header">
    <div class="q-header-left" role="button" tabindex="0" onclick="toggleQuestion(${ri},${qi})">
      <span class="q-chevron">▼</span>
      <div class="question-title">
        <span class="q-round-tag rt-${Math.min(ri, 3) + 1}" aria-hidden="true">${esc(roundTitle(ri))}</span>
        <span>Q${qi + 1}</span>
        ${locked ? `<span class="q-badge q-locked-badge" title="${esc(questionLockedMessage(ri, qi))}">${LOCK_BADGE_SVG}${questionLockedBadge(ri, qi)}</span>` : qs.total ? `<span class="${badgeCls}">${badgeText}</span>` : ""}
      </div>
    </div>
    <div class="q-header-right">
      ${sortBtns}
    </div>
    ${qResultToggle && !rivals ? renderQStatsRow(scoreBreakdown(gameState.rounds[ri].questions[qi], gameState.teams.length)) : ""}
  </div>`;

  // Body (collapsible)
  h += `<div class="q-body">`;
  const teamOrder = questionTeamOrder(questionSortPending[qKey]);
  teamOrder.forEach((ti) => {
    const t = gameState.teams[ti];
    if (t.paused) return;
    const ans = gameState.rounds[ri].questions[qi][ti] || {};
    const uw = usedW(ti, ri);
    const sel = ans.wager;
    const hasW = rivals ? ans.place !== undefined : sel !== undefined,
      hasR = rivals ? hasW : ans.correct !== undefined;
    const isFlash =
      lastAction &&
      lastAction.ri === ri &&
      lastAction.qi === qi &&
      lastAction.ti === ti;
    const isBeerFlash =
      lastAction &&
      lastAction.ri === ri &&
      lastAction.qi === qi &&
      lastAction.beerRound &&
      !isFlash;
    let ptsHtml;
    const noAns = ans.noAnswer === true;
    if (noAns) ptsHtml = `<span class="ta-pts pts-nil">0</span>`;
    else if (hasW && hasR) {
      const p = answerPoints(ans);
      ptsHtml =
        p > 0
          ? `<span class="ta-pts pts-pos">+${p}</span>`
          : `<span class="ta-pts pts-nil">0</span>`;
    } else ptsHtml = `<span class="ta-pts pts-zero">\u2014</span>`;

    let rowCls = "team-answer";
    if (isBeerFlash) rowCls += " beer-flash";
    else if (isFlash) rowCls += " flash";
    const taKey = "q-" + ri + "-" + qi + "-" + ti;
    const menuOpen = taMenuKey === taKey;
    if (menuOpen) rowCls += " ta-menu-open";

    h += `<div class="${rowCls}" data-ta="${ri}-${qi}-${ti}">${taNameHtml(taKey, ti)}<div class="ta-wagers">`;
    if (noAns) h += taNoAnswerHtml();
    else if (rivals)
      RIVALS_PLACES.forEach((pl) => {
        const on = ans.place === pl.place;
        h += `<button class="wager-btn place-btn${on ? " selected" : ""}${pl.place === 0 ? " place-other" : ""}" aria-pressed="${on}" aria-label="${pl.name}, ${RIVALS_PLACE_POINTS[pl.place]} points" onclick="setPlace(${ri},${qi},${ti},${pl.place})"${locked ? ' aria-disabled="true"' : ""}>${pl.label}<span class="place-pts">${RIVALS_PLACE_POINTS[pl.place]}</span>${on ? (pl.place === 0 ? `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>` : `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>`) : ""}</button>`;
      });
    (noAns ? [] : wagers).forEach((w) => {
      const isSel = sel === w,
        isUsed = !isSel && uw.some((u) => u.wager === w && u.qi !== qi);
      let cls = "wager-btn",
        badge = "";
      if (isSel && ans.correct === true) {
        cls += " correct";
        badge = `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>`;
      } else if (isSel && ans.correct === false) {
        cls += " incorrect";
        badge = `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>`;
      } else if (isUsed) cls += " used";
      h += `<button class="${cls}" onclick="cycleW(${ri},${qi},${ti},${w})" ${isUsed ? "disabled" : locked ? 'aria-disabled="true"' : ""}>${w}${badge}</button>`;
    });
    h += `</div>${ptsHtml}${menuOpen ? taMenuHtml(ti, noAns, ans.wager !== undefined || ans.place !== undefined, `toggleNoAnswer(${ri},${qi},${ti})`) : ""}</div>`;
  });
  // Banter lives inside .q-body (not after it) so collapsing the question via CSS
  // (.q-collapsed .q-body{display:none}) hides the banter along with the rest of
  // the body instead of leaving it visible as an orphaned sibling.
  const v = qVerdict(ri, qi);
  h += renderBanter(v, `q-${ri}-${qi}-${v}`, { sm: true });
  h += `</div>`;
  h += `</div>`;
  return h;
}

function toggleQuestion(ri, qi) {
  const key = ri + "-" + qi;
  if (collapsedQuestions.has(key)) collapsedQuestions.delete(key);
  else collapsedQuestions.add(key);
  toggleCollapse(document.getElementById("qblock-" + ri + "-" + qi), "q-collapsed", ".q-body");
}
// "Answered" per sort kind, shared by the sort actions and the Sort button's can-re-sort hint.
function qAnswered(ri, qi, ti) {
  const a = gameState.rounds[ri].questions[qi][ti];
  return isAnswered(a);
}
function bonusAnswered(ri, ti) {
  return gameState.rounds[ri].bonus[ti] != null;
}
function swAnswered(type, ti) {
  const d = wagerStore(type)[ti];
  return wagerDone(d);
}
// Every question list is A-Z, with the teams in `pending` (unanswered when Sort was tapped) on top.
// The lists and the Sort button's dot both use this, so the dot always matches what is on screen.
function questionTeamOrder(pending) {
  return applyAlphaSort(
    gameState.teams.map((_, ti) => ti),
    pending,
  );
}
function unansweredTeams(answered) {
  return new Set(gameState.teams.map((_, ti) => ti).filter((ti) => !answered(ti)));
}
// How many (non-paused) rows would change place if Sort ran right now. 0 = nothing to re-sort.
function sortMoveCount(key, answered) {
  const shown = (pending) => questionTeamOrder(pending).filter((ti) => !gameState.teams[ti].paused);
  const now = shown(questionSortPending[key]);
  const next = shown(unansweredTeams(answered));
  return now.reduce((c, ti, i) => c + (ti !== next[i] ? 1 : 0), 0);
}
// The "Sort" button. Grey outline when no row would move; solid fill plus a notification dot when a
// tap would move rows (v21.42, dot-only from v21.43). Once every team is scored, a tap returns the
// list to plain A-Z.
function sortBtnHtml(key, answered, onclick) {
  const moves = sortMoveCount(key, answered);
  const waiting = gameState.teams.some((t, ti) => !t.paused && !answered(ti));
  const title = moves
    ? `Re-sort: ${moves} team${moves === 1 ? "" : "s"} would move (${waiting ? "unanswered teams go to the top" : "back to A-Z"})`
    : "Move unanswered teams to the top (nothing to re-sort right now)";
  return `<button class="q-sort-btn${questionSortPending[key] ? " active" : ""}${moves ? " can-resort" : ""}" onclick="${onclick}" title="${title}" aria-label="Sort unanswered to top${moves ? `, ${moves} team${moves === 1 ? "" : "s"} would move` : ""}">${ICON_SORT}<span class="btn-label">Unanswered</span>${moves ? `<span class="resort-dot" aria-hidden="true"></span>` : ""}</button>`;
}
function applyQuestionSort(key, answered) {
  questionSortPending[key] = unansweredTeams(answered);
  renderAll();
}
function sortQuestion(ri, qi) {
  applyQuestionSort(ri + "-" + qi, (ti) => qAnswered(ri, qi, ti));
}
function sortBonusQuestion(ri) {
  applyQuestionSort("b" + ri, (ti) => bonusAnswered(ri, ti));
}
function sortSpecialWager(type) {
  applyQuestionSort("sw-" + type, (ti) => swAnswered(type, ti));
}
function toggleBonusQ(ri) {
  const key = "b" + ri;
  if (collapsedBonusQuestions.has(key)) collapsedBonusQuestions.delete(key);
  else collapsedBonusQuestions.add(key);
  toggleCollapse(document.getElementById("bqblock-" + ri), "bq-collapsed", ".q-body");
}


// ============================================================================
// SECTION: BONUS QUESTION (Q5) renderer
// Rounds 1 and 3 end with a bonus question where each team picks how many bonus points to claim.
// ============================================================================
function renderBQ(ri) {
  const n = activeTeamCount();
  let subDone = 0;
  for (let ti = 0; ti < gameState.teams.length; ti++) {
    if (isPaused(ti)) continue;
    if (gameState.rounds[ri].bonus[ti] != null) subDone++;
  }
  const beer = isBonusBeerRound(ri);
  const bqLocked = bonusLocked(ri);
  let badge = "";
  if (bqLocked)
    badge = `<span class="q-badge q-badge-lg q-locked-badge" title="${esc(bonusLockedMessage(ri))}">${LOCK_BADGE_SVG}Score Q4 first</span>`;
  else if (n) {
    if (beer)
      badge =
        `<span class="q-badge q-badge-lg q-beer">${ICON_BEER} Beer Round!</span>`;
    else if (subDone === n)
      badge = `<span class="q-badge q-badge-lg q-complete">${ICON_DONE} Done</span>`;
    else
      badge = `<span class="q-badge q-badge-lg q-remaining">${n - subDone} left</span>`;
  }
  const isCollapsedBQ = collapsedBonusQuestions.has("b" + ri);
  let blockCls = "question-block";
  if (beer) blockCls += " beer-round";
  else if (n > 0 && subDone === n) blockCls += " q-done";
  else if (subDone > 0) blockCls += " q-active";
  if (isCollapsedBQ) blockCls += " bq-collapsed";
  if (bqLocked) blockCls += " q-locked";
  const bqStyle = BONUS_Q_STYLE[ri] || { cls: "" };
  const bqKey = "b" + ri;
  const sortBtns = `${sortBtnHtml(bqKey, (ti) => bonusAnswered(ri, ti), `sortBonusQuestion(${ri})`)}`;
  let h = `<div class="${blockCls}" id="bqblock-${ri}"><div class="q-header"><div class="q-header-left" role="button" tabindex="0" onclick="toggleBonusQ(${ri})"><span class="q-chevron">\u25BC</span><div class="question-title bonus-title"><span class="q-round-tag rt-${Math.min(ri, 3) + 1}" aria-hidden="true">${esc(roundTitle(ri))}</span><div class="bonus-title-top"><span class="${bqStyle.cls}">Q5</span>${badge}</div><span class="${bqStyle.cls} bonus-title-sub">BONUS (0-4 \u00D7 5)</span></div></div><div class="q-header-right">${sortBtns}</div>${loadPrefs().qResultToggle ? renderQStatsRow(bonusBreakdown(gameState.rounds[ri].bonus, gameState.teams.length, gameState.rounds[ri].bonusNone), " parts") : ""}</div><div class="q-body">`;
  const bqTeamOrder = questionTeamOrder(questionSortPending[bqKey]);
  bqTeamOrder.forEach((ti) => {
    const t = gameState.teams[ti];
    if (t.paused) return;
    const v = gameState.rounds[ri].bonus[ti];
    const submitted = v != null;
    const c = submitted ? v : 0;
    const noAns = bonusNoAnswer(ri, ti);
    const taKey = "bq-" + ri + "-" + ti;
    const menuOpen = taMenuKey === taKey;
    let ptsHtml;
    if (!submitted) ptsHtml = `<span class="bonus-pts pts-zero">\u2014</span>`;
    else if (c > 0)
      ptsHtml = `<span class="bonus-pts pts-pos">+${c * 5}</span>`;
    // No tick before the 0. A checkmark reads as "correct" everywhere else in this app, and a
    // team that got none of the four bonus questions right is the opposite of that — the mark
    // was only ever there to say "submitted, not skipped", which .submitted-zero's own styling
    // (and the row's .is-submitted state) already carry.
    else ptsHtml = `<span class="bonus-pts submitted-zero">0</span>`;
    const choices = [0, 1, 2, 3, 4]
      .map((k) => {
        const isSel = submitted && c === k;
        let cls = "bonus-choice-btn",
          cbadge = "";
        if (isSel && k === 0) {
          cls += " incorrect";
          cbadge = `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>`;
        } else if (isSel && k > 0) {
          cls += " correct";
          cbadge = `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>`;
        }
        return `<button class="${cls}" onclick="setB(${ri},${ti},${k})" title="${k} correct \u2014 +${k * 5} pts \u2014 ${tapWord()} again to unselect">${k}${cbadge}</button>`;
      })
      .join("");
    h += `<div class="bonus-row${submitted ? " is-submitted" : ""}${menuOpen ? " ta-menu-open" : ""}" data-ta="bq-${ri}-${ti}">${taNameHtml(taKey, ti)}
      <div class="bonus-right"><div class="bonus-choice">${noAns ? taNoAnswerHtml() : choices}</div>
      ${ptsHtml}</div>${menuOpen ? taMenuHtml(ti, noAns, submitted && !noAns, `toggleNoAnswerBonus(${ri},${ti})`) : ""}</div>`;
  });
  // Only a Beer Round gets banter here — "next question" doesn't fit since a bonus question
  // is immediately followed by a new round, not another question.
  if (beer) h += renderBanter("beer", `bq-${ri}-beer`, { sm: true });
  return h + `</div></div>`;
}


// ============================================================================
// SECTION: SPECIAL WAGERS: halftime and final wagers (and Q5 wagers in other modes)
// A team stakes up to a maximum number of points on one question.
// ============================================================================
// ============================================================================
// SECTION: NO ANSWER MENU: tap a team's name on a question row to open an inline menu
// The menu holds Team Report and No Answer. No Answer scores 0 with no wager and counts as a response
// for the Unlock Next Question gate. It is stored as { noAnswer: true } in a Q1-4 slot or a wager
// store; a Bonus (a plain 0-4 number) is stored as 0 plus rounds[ri].bonusNone[ti] = true.
// The setters live in js/score-actions.js. Only one menu is open at a time (taMenuKey).
// ============================================================================
let taMenuKey = null;
function taNameHtml(key, ti) {
  const t = gameState.teams[ti];
  const open = taMenuKey === key;
  return `<span class="ta-name ta-name-clickable" role="button" tabindex="0" data-tak="${key}" aria-expanded="${open}" title="${esc(t.name || "Team " + (ti + 1))} \u2014 ${tapWord()} for team options" onclick="toggleTaMenu('${key}')">${esc(t.name || "T" + (ti + 1))}</span>`;
}
function taNoAnswerHtml() {
  return `<span class="ta-noanswer" title="No Answer: 0 points, no wager"><span aria-hidden="true">\u2014</span> No Answer</span>`;
}
function taMenuHtml(ti, isNo, hasScore, toggleCall) {
  const name = esc(gameState.teams[ti].name || "Team " + (ti + 1));
  // The tail goes in a span so a phone can break the label onto a second line (see .ta-sub)
  const label = isNo ? `Clear<span class="ta-sub"> No Answer</span>` : hasScore ? `No Answer<span class="ta-sub"> (replaces score)</span>` : "No Answer";
  const anim = taMenuAnimate ? " ta-menu-in" : "";
  taMenuAnimate = false;
  return `<div class="sr-menu ta-menu${anim}" role="group" aria-label="Options for ${name}">
    <button type="button" class="btn sr-menu-btn" onclick="openAuditFromTaMenu(${ti})">Team Report</button>
    <button type="button" class="btn sr-menu-btn sr-menu-noanswer" onclick="${toggleCall}">${label}</button>
  </div>`;
}
function focusTaName(key) {
  document.querySelector(`[data-tak="${key}"]`)?.focus({ preventScroll: true });
}
// Drawer motion: a freshly opened menu slides down (taMenuAnimate is read once, by taMenuHtml) and the
// open one slides up before it is removed. Re-renders while it stays open do not replay the slide.
// Skipped with reduced motion, and where matchMedia is missing (the jsdom tests), so state stays synchronous.
let taMenuAnimate = false;
function taMenuSet(next, key) {
  const el = document.querySelector(".ta-menu");
  const slide = typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const go = () => {
    taMenuKey = next;
    taMenuAnimate = next !== null && slide;
    renderAll();
    focusTaName(key);
  };
  if (next !== null || !el || !slide) return go();
  if (el.classList.contains("ta-menu-out")) return;
  el.style.setProperty("--ta-h", el.offsetHeight + "px"); // collapse from the real height so there is no dead time, then a snap
  el.classList.add("ta-menu-out");
  let done = false;
  const finish = () => { if (!done) { done = true; go(); } };
  el.addEventListener("animationend", finish, { once: true });
  setTimeout(finish, 200);
}
function toggleTaMenu(key) {
  taMenuSet(taMenuKey === key ? null : key, key);
}
// Esc: close the open menu and put focus back on the name that opened it. False when none is open.
function closeTaMenu() {
  if (taMenuKey === null) return false;
  taMenuSet(null, taMenuKey);
  return true;
}
function openAuditFromTaMenu(ti) {
  taMenuKey = null;
  renderAll();
  openAudit(ti);
}

// Halftime and final wagers are identical except for range, labels and setters.
function renderSpecialWager(type) {
  const isFinal = type === "final";
  const data = wagerStore(type);
  const max = wagerMax(type);
  const sectionCls = isFinal
    ? "special-section final-wager"
    : "special-section";
  const titleSub = isRivals()
    ? `WAGER ON #1 (1-${max})`
    : `BONUS WAGER (1-${max})`;
  const SETTERS = {
    wager1: ["setW1", "setC1"],
    halftime: ["setHW", "setHC"],
    wager3: ["setW3", "setC3"],
    final: ["setFW", "setFC"],
  };
  const [wSet, cSet] = SETTERS[type];
  const beer = !isRivals() && isSpecialBeerRound(type); // Rivals has no Beer Round
  const swN = activeTeamCount();
  let swDone = 0;
  for (let ti = 0; ti < gameState.teams.length; ti++) {
    if (isPaused(ti)) continue;
    const d = data[ti];
    if (wagerDone(d)) swDone++;
  }
  const swRi = roundWagerTypeIndex(type);
  const swLocked = swRi >= 0 && bonusLocked(swRi, type);
  let swBadge = "";
  if (swLocked)
    swBadge = `<span class="q-badge q-locked-badge" title="${esc(bonusLockedMessage(swRi))}">${LOCK_BADGE_SVG}Score Q4 first</span>`;
  else if (swN) {
    if (beer)
      swBadge = `<span class="q-badge q-beer">${ICON_BEER} Beer Round!</span>`;
    else if (swDone === swN)
      swBadge = `<span class="q-badge q-complete">${ICON_DONE} Done</span>`;
    else
      swBadge = `<span class="q-badge q-remaining">${swN - swDone} left</span>`;
  }
  const swCollapsed = collapsedSpecialWagers.has(type);
  const swKey = "sw-" + type;
  // Same "Crowd-Wisdom Percentage" gate the regular Q1-4 rows use (see
  // renderQStatsRow's other call site) — this row was showing the correct/incorrect tally unconditionally,
  // ignoring the toggle entirely, so turning the setting Off didn't hide it here like it does
  // everywhere else.
  const swResultToggle = !!loadPrefs().qResultToggle;
  const sortBtns = `${sortBtnHtml(swKey, (ti) => swAnswered(type, ti), `sortSpecialWager('${type}')`)}`;
  let h = `<div class="${sectionCls}${beer ? " beer-round" : ""}${swLocked ? " q-locked" : ""}${swCollapsed ? " sw-collapsed" : ""}" id="swblock-${type}"><div class="sw-header"><div class="sw-header-left" role="button" tabindex="0" onclick="toggleSpecialWager('${type}')"><span class="q-chevron">\u25BC</span><h3 class="sw-title">${swRi >= 0 ? `<span class="q-round-tag rt-${Math.min(swRi, 3) + 1}" aria-hidden="true">${esc(roundTitle(swRi))}</span>` : ""}<span class="sw-title-row">Q5${swBadge}</span><span class="sw-title-sub">${titleSub}</span></h3></div><div class="q-header-right">${sortBtns}</div>${swResultToggle ? renderQStatsRow(scoreBreakdown(data, swN)) : ""}</div>`;
  // No "Beer Round! Everyone got it right!" stripe under the header. The header's own Beer Round
  // badge is two inches away and says the same thing, and the whole block is already washed gold
  // with a gold border — three statements of one fact. Same call, same reasoning, as removing the
  // bonus questions' version of this line in v18.57.
  h += `<div class="sw-body">`;
  const swTeamOrder = questionTeamOrder(questionSortPending[swKey]);
  swTeamOrder.forEach((ti) => {
    const t = gameState.teams[ti];
    if (t.paused) return;
    const d = data[ti] || {};
    const noAns = d.noAnswer === true;
    const taKey = "sw-" + type + "-" + ti;
    const menuOpen = taMenuKey === taKey;
    const w = d.wager != null && d.wager !== "" ? +d.wager : null;
    let pts = `<span class="ta-pts pts-zero">\u2014</span>`;
    // A wager with no right/wrong yet scores nothing — flag it so it isn't forgotten.
    const pending = !noAns && w != null && d.correct == null;
    if (noAns) pts = `<span class="ta-pts pts-nil">0</span>`;
    else if (pending)
      pts = `<span class="ta-pts pts-pending" title="Mark this wager right or wrong" aria-label="Wager entered, not marked right or wrong yet">?</span>`;
    else if (w != null && d.correct != null) {
      const p = d.correct ? w : -w;
      pts = `<span class="ta-pts ${p > 0 ? "pts-pos" : p < 0 ? "pts-neg" : "pts-nil"}">${p > 0 ? "+" : ""}${p}</span>`;
    }
    let selOpts = `<option value=""${w == null ? " selected" : ""}>\u2014</option>`;
    for (let n = 1; n <= max; n++) {
      selOpts += `<option value="${n}"${w === n ? " selected" : ""}>${n}</option>`;
    }
    const selectHtml = `<select class="sw-select" aria-label="Wager amount (1\u2013${max})" onchange="${wSet}(${ti},this.value)">${selOpts}</select>`;
    h += `<div class="special-wager-row${menuOpen ? " ta-menu-open" : ""}${pending ? " row-pending" : ""}" data-ta="${type}-${ti}">
      ${taNameHtml(taKey, ti)}
      ${noAns ? taNoAnswerHtml() : selectHtml}
      ${noAns ? "" : `<div class="ta-result">
        <button class="result-btn ${d.correct === true ? "correct-sel" : ""}" onclick="${cSet}(${ti},true)" aria-label="Mark correct">${ICON_MARK_CORRECT}${d.correct === true ? `<span class="wager-badge bg-correct">${CORRECT_BADGE_SVG}</span>` : ""}</button>
        <button class="result-btn ${d.correct === false ? "incorrect-sel" : ""}" onclick="${cSet}(${ti},false)" aria-label="Mark incorrect">${ICON_MARK_INCORRECT}${d.correct === false ? `<span class="wager-badge bg-incorrect">${ICON_INCORRECT}</span>` : ""}</button>
      </div>`}
      ${pts}
      ${menuOpen ? taMenuHtml(ti, noAns, w != null, `toggleNoAnswerSpecial('${type}',${ti})`) : ""}
    </div>`;
  });
  // Only a Beer Round gets banter here — "next question" doesn't fit since this wager is
  // immediately followed by a new round (or Final Results), not another question.
  if (beer) h += renderBanter("beer", `sw-${type}-beer`, { sm: true });
  return h + `</div></div>`;
}
function toggleSpecialWager(type) {
  if (collapsedSpecialWagers.has(type)) collapsedSpecialWagers.delete(type);
  else collapsedSpecialWagers.add(type);
  toggleCollapse(document.getElementById("swblock-" + type), "sw-collapsed", ".sw-body");
}
function renderHT() {
  return renderSpecialWager("halftime");
}
function renderFW() {
  return renderSpecialWager("final");
}


