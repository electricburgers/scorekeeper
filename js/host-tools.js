/* ==========================================================================
   js/host-tools.js — HOST EXTRAS: keyboard shortcuts, progress chart, backups dialog  (READ ME FIRST)

   Loaded after app.js because it only uses things app.js defines.
     - SHORTCUT_LIST + the '?' help overlay; shortcutsBlocked() stops letter shortcuts while typing.
     - Score progression chart: progressionData() computes each team's running score by round,
       drawChartCanvas() paints it on a <canvas> (no chart library), and the download/copy/share
       functions turn it into an image.
     - Backups dialog: openBackups()/restoreBackup() list and restore the snapshots made by storage.js.
   ========================================================================== */
"use strict";

// ===== HOST TOOLS: keyboard shortcuts + score progression chart / shareable image =====
// Loaded after js/app.js. Everything here only reads gameState through the same scoring helpers
// the rest of the app uses (roundSub, wagerPts, ranked, ...), so the chart's last point for a
// team is always exactly its grandTotal().

// ---------------------------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------------------------
const SHORTCUT_LIST = [
  ["N", "Jump to the next unscored question"],
  ["1 – 4", "Jump to Round 1 – 4 (when no team row is selected)"],
  ["F", "Jump to Final Results"],
  ["E", "Scoreboard: entry order"],
  ["R", "Scoreboard: shuffle"],
  ["A", "Scoreboard: ascending (reveal order)"],
  ["D", "Scoreboard: descending (leaderboard)"],
  ["G", "Score progression chart"],
  ["?", "Show / hide this list"],
  ["Esc", "Close the open panel or deselect the team row"],
];
// Keys that act on the highlighted team row (see KEYBOARD SCORING below).
const ROW_SHORTCUT_LIST = [
  ["N", "Select the next unscored team (or click a team’s row)"],
  ["↑ ↓", "Previous / next team"],
  ["Enter", "Next team"],
  ["Number", "Questions: the wager, marked correct. Type 12 as 1 then 2"],
  ["X", "Mark wrong"],
  ["C", "Mark correct"],
  ["⌫", "Clear this score"],
  ["0 – 4", "Bonus Question: how many parts were correct"],
  ["Number", "Q5 wagers: the amount, then C or X"],
  ["1 2 3 O", "Revolution Rivals: survey place, or Other"],
  ["Esc", "Deselect the row"],
];

// True while typing into a field or while a modal/overlay owns the keyboard — plain-letter
// shortcuts must never fire then (a team named "Dragons" must not reshuffle the scoreboard).
function shortcutsBlocked(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  const t = e.target;
  if (t && t.closest) {
    if (t.closest("input, textarea, select, [contenteditable]")) return true;
  }
  return !!document.querySelector(
    ".audit-overlay.show, .confirm-overlay.show, .tutorial-callout",
  );
}

function ensureOverlay(id) {
  let o = document.getElementById(id);
  if (o) return o;
  o = document.createElement("div");
  o.id = id;
  o.className = "audit-overlay";
  o.addEventListener("click", (ev) => {
    if (ev.target === o) o.classList.remove("show");
  });
  document.body.appendChild(o);
  return o;
}

function shortcutTableHtml(list) {
  return (
    `<table class="ht-keys"><tbody>` +
    list.map(([k, d]) => `<tr><th scope="row"><kbd>${esc(k)}</kbd></th><td>${esc(d)}</td></tr>`).join("") +
    `</tbody></table>`
  );
}

function toggleShortcutsHelp(force) {
  const o = ensureOverlay("shortcutsOverlay");
  const show = force === undefined ? !o.classList.contains("show") : force;
  if (show) {
    o.innerHTML =
      `<div class="audit-modal ht-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">` +
      `<div class="ht-head"><h2>Keyboard shortcuts</h2><button type="button" class="btn" onclick="toggleShortcutsHelp(false)" aria-label="Close">Close</button></div>` +
      shortcutTableHtml(SHORTCUT_LIST) +
      `<h3 class="ht-keys-sub">Scoring from the keyboard</h3>` +
      shortcutTableHtml(ROW_SHORTCUT_LIST) +
      `<p class="fr-note">Shortcuts pause while you are typing in a field or a panel is open.</p></div>`;
  }
  o.classList.toggle("show", show);
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    ["shortcutsOverlay", "chartOverlay", "backupsOverlay"].forEach((id) =>
      document.getElementById(id)?.classList.remove("show"),
    );
    kbClearRow(true);
    return;
  }
  // The help list is itself an .audit-overlay, which shortcutsBlocked() treats as "a modal owns the
  // keyboard", so "?" would never reach the toggle below to close it again. Let that one key through.
  if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !e.target.closest?.("input, textarea, select, [contenteditable]") && document.getElementById("shortcutsOverlay")?.classList.contains("show")) {
    toggleShortcutsHelp(false);
    return e.preventDefault();
  }
  if (shortcutsBlocked(e)) return;
  if (kbHandleRowKey(e)) return e.preventDefault();
  if (e.repeat) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const rounds = roundCount();
  let handled = true;
  if (k === "?") toggleShortcutsHelp();
  else if (k === "n") kbJumpToNextUnscored();
  else if (k === "f") jumpToSection("sec-final");
  else if (k === "e") setSortMode("entry");
  else if (k === "r") setSortMode("random");
  else if (k === "a") setSortMode("asc");
  else if (k === "d") setSortMode("desc");
  else if (k === "g") openProgressChart();
  else if (/^[1-4]$/.test(k) && +k <= rounds) jumpToSection("sec-r" + k);
  else handled = false;
  if (handled) e.preventDefault();
});

// ---------------------------------------------------------------------------------------------
// Keyboard scoring
// ---------------------------------------------------------------------------------------------
// One team row at a time can be "selected" (highlighted); score keys act on that row only. A row
// is selected by pressing N or by clicking it, and dropped by Esc, or by clicking or tabbing
// elsewhere. A tap doesn't select a row: the selection outline showed as a box on touch screens.
// Rows are redrawn after every score, so the selection is kept as the row's data-ta id:
// "ri-qi-ti" (question), "bq-ri-ti" (bonus question) or "type-ti" (special wager).
const KB_DIGIT_MS = 900; // how long a first digit waits for a second one (10, 12, 20...)
let kbRowId = null;
let kbDigits = "";
let kbDigitAt = 0;
let kbHintShown = false;

function kbRowEl(id) {
  return id ? document.querySelector(`#mainContent [data-ta="${id}"]`) : null;
}
const KB_COLLAPSED = ".section.collapsed, .q-collapsed, .bq-collapsed, .sw-collapsed";
function kbRows(root) {
  return [...(root || document.getElementById("mainContent")).querySelectorAll("[data-ta]")].filter(
    (el) => !el.closest(KB_COLLAPSED),
  );
}
function kbParseRow(id) {
  const p = id.split("-");
  if (p[0] === "bq") return { kind: "bonus", ri: +p[1], ti: +p[2] };
  if (p.length === 2) return { kind: "wager", type: p[0], ti: +p[1] };
  return { kind: "question", ri: +p[0], qi: +p[1], ti: +p[2] };
}
function kbIsAnswered(id) {
  const r = kbParseRow(id);
  if (r.kind === "bonus") return bonusAnswered(r.ri, r.ti);
  if (r.kind === "wager") return swAnswered(r.type, r.ti);
  return qAnswered(r.ri, r.qi, r.ti);
}
function kbMarkRow(el) {
  el.classList.add("kb-row");
  el.setAttribute("tabindex", "-1");
}
function kbClearRow(blur) {
  const el = kbRowEl(kbRowId);
  kbRowId = null;
  kbDigits = "";
  if (!el) return;
  el.classList.remove("kb-row");
  el.removeAttribute("tabindex");
  if (blur && el.contains(document.activeElement)) document.activeElement.blur();
}
function kbSelectRow(el, opts) {
  const id = el.getAttribute("data-ta");
  if (id !== kbRowId) kbClearRow(false);
  kbRowId = id;
  kbMarkRow(el);
  if (opts?.focus) el.focus({ preventScroll: true });
  if (opts?.scroll && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
}
// Called by renderLeft(): re-marks the selected row, and takes focus back only if the redraw
// dropped it (never from a field or button the host has moved to).
function kbRestoreRow() {
  if (!kbRowId) return;
  const el = kbRowEl(kbRowId);
  if (!el || el.closest(KB_COLLAPSED)) {
    kbRowId = null;
    return;
  }
  kbMarkRow(el);
  const ae = document.activeElement;
  if (!ae || ae === document.body) el.focus({ preventScroll: true });
}
function kbKeyboardSelect(el) {
  kbSelectRow(el, { focus: true, scroll: true });
  if (kbHintShown) return;
  kbHintShown = true;
  showToast("Keyboard scoring: type the wager, X = wrong, ↑↓ to move, Esc to stop. Press ? for all keys.", 7000);
}
function kbJumpToNextUnscored() {
  const s = currentProgressSummary();
  kbClearRow(false);
  jumpToFirstUnanswered();
  if (!s || s.ri == null) return;
  const section = document.getElementById("sec-r" + (s.ri + 1));
  const next = section && kbRows(section).find((el) => !kbIsAnswered(el.getAttribute("data-ta")));
  // No scroll here: jumpToFirstUnanswered() is already scrolling to this question's header.
  if (!next) return;
  kbKeyboardSelect(next);
}
// A score key must never change a row the host can't see.
function kbRowVisible(el) {
  const r = el.getBoundingClientRect();
  if (!r.height) return true; // no layout to judge by (tests)
  const main = document.getElementById("mainContent").getBoundingClientRect();
  return r.top >= Math.max(0, main.top) && r.bottom <= Math.min(window.innerHeight, main.bottom);
}
// Collects typed digits into a value from `valid`. Returns null while waiting or if invalid.
function kbDigitValue(d, valid) {
  const joined = kbDigits + d;
  if (kbDigits && Date.now() - kbDigitAt < KB_DIGIT_MS && valid.includes(+joined)) {
    kbDigits = "";
    return +joined;
  }
  kbDigits = d;
  kbDigitAt = Date.now();
  if (valid.includes(+d)) return +d;
  if (!valid.some((v) => String(v).startsWith(d))) {
    kbDigits = "";
    showToast(
      valid.length > 5
        ? `Type a number from ${valid[0]} to ${valid[valid.length - 1]}.`
        : `The wagers here are ${valid.join(", ")}.`,
    );
  }
  return null;
}
// The key actions go through the same functions as the buttons, so locks and checks still apply.
// cycleW cycles correct -> wrong -> cleared, so each target state is reached by stepping it.
function kbScoreQuestion(r, k) {
  const get = () => gameState.rounds[r.ri].questions[r.qi][r.ti];
  if (isRivals()) {
    const place = k === "o" || k === "0" ? 0 : /^[1-3]$/.test(k) ? +k : null;
    if (place != null) {
      if (get()?.place !== place) setPlace(r.ri, r.qi, r.ti, place);
    } else if (k === "Backspace" && get()) setPlace(r.ri, r.qi, r.ti, get().place);
    else return k === "Backspace";
    return true;
  }
  const step = (w) => cycleW(r.ri, r.qi, r.ti, w);
  const a = get();
  if (/^\d$/.test(k)) {
    const w = kbDigitValue(k, roundWagers(r.ri));
    if (w == null) return true;
    if (usedW(r.ti, r.ri).some((u) => u.wager === w && u.qi !== r.qi)) {
      showToast(`${teamLabel(r.ti)} already used ${w} in this round.`);
      return true;
    }
    if (a?.wager === w && a.correct === true) return true;
    if (a?.wager === w) step(w); // wrong -> cleared, then the call below marks it correct
    step(w);
    return true;
  }
  if (k !== "c" && k !== "x" && k !== "Backspace") return false;
  if (!a || a.wager === undefined) {
    if (k !== "Backspace") showToast("Type the wager first.");
    return true;
  }
  const w = a.wager;
  if (k === "x") {
    if (a.correct !== false) step(w);
  } else if (k === "c") {
    if (a.correct !== true) {
      step(w);
      if (get()?.wager === undefined) step(w);
    }
  } else {
    step(w);
    if (get()?.wager !== undefined) step(w);
  }
  return true;
}
function kbScoreBonus(r, k) {
  const cur = gameState.rounds[r.ri].bonus[r.ti];
  if (/^[0-4]$/.test(k)) {
    if (cur !== +k) setB(r.ri, r.ti, +k);
  } else if (k === "Backspace") {
    if (cur != null) setB(r.ri, r.ti, cur);
  } else return false;
  return true;
}
function kbScoreWager(r, k) {
  const [setWager, setCorrect] = {
    wager1: [setW1, setC1],
    halftime: [setHW, setHC],
    wager3: [setW3, setC3],
    final: [setFW, setFC],
  }[r.type];
  const d = () => wagerStore(r.type)[r.ti] || {};
  if (/^\d$/.test(k)) {
    const w = kbDigitValue(k, Array.from({ length: wagerMax(r.type) }, (_, i) => i + 1));
    if (w != null) setWager(r.ti, w);
  } else if (k === "c" || k === "x") {
    if (d().wager == null) showToast("Type the wager first.");
    else if (d().correct !== (k === "c")) setCorrect(r.ti, k === "c");
  } else if (k === "Backspace") {
    if (d().correct !== undefined) setCorrect(r.ti, d().correct);
    if (d().wager != null) setWager(r.ti, "");
  } else return false;
  return true;
}
// Returns true when the key was used on the selected row.
function kbHandleRowKey(e) {
  const el = kbRowEl(kbRowId);
  if (!el || el.closest(KB_COLLAPSED)) return false;
  let k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === "Delete") k = "Backspace";
  if (k === "Enter" && e.target.closest?.('button, a, [role="button"], [role="separator"]')) return false;
  if (k === "ArrowUp" || k === "ArrowDown" || k === "Enter") {
    const rows = kbRows();
    const next = rows[rows.indexOf(el) + (k === "ArrowUp" ? -1 : 1)];
    kbDigits = "";
    if (next) kbKeyboardSelect(next);
    else el.scrollIntoView?.({ block: "nearest" });
    return true;
  }
  if (!/^(\d|c|x|o|Backspace)$/.test(k)) return false;
  if (e.repeat) return true;
  if (!kbRowVisible(el)) {
    el.scrollIntoView({ block: "center" });
    showToast("Scrolled back to the selected team. Press the key again to score.");
    return true;
  }
  const r = kbParseRow(kbRowId);
  if (r.kind === "bonus") return kbScoreBonus(r, k);
  if (r.kind === "wager") return kbScoreWager(r, k);
  return kbScoreQuestion(r, k);
}
// Capture phase: the row is noted before the click's own handler redraws the list. Safari doesn't
// focus a clicked button, so clicks are tracked here and not left to focus alone.
document.addEventListener(
  "click",
  (e) => {
    if (e.target.closest(".audit-overlay, .confirm-overlay, .app-toast")) return;
    const row = e.target.closest("#mainContent [data-ta]");
    if (row && !touchInput && !e.target.closest(".ta-name-clickable")) {
      kbDigits = "";
      kbSelectRow(row, { focus: !e.target.closest("select") });
    } else kbClearRow(false);
  },
  true,
);
// Tabbing anywhere outside the selected row ends the selection.
document.addEventListener("focusin", (e) => {
  if (!kbRowId || e.target.closest(".audit-overlay, .confirm-overlay")) return;
  const el = kbRowEl(kbRowId);
  if (el && !el.contains(e.target)) kbClearRow(false);
});

// ---------------------------------------------------------------------------------------------
// Score progression: data
// ---------------------------------------------------------------------------------------------
// Running total per team after each round (the wager that closes a round counts in that round).
// Bonus Item / NJCB / manual adjustments are not tied to a round, so they land on the last
// plotted point — that way the line always ends on the team's real grand total.
function progressionData() {
  let last = -1;
  for (let ri = 0; ri < roundCount(); ri++) {
    if (roundProgress(ri).done > 0) last = ri;
  }
  const labels = [];
  for (let ri = 0; ri <= last; ri++) labels.push("R" + (ri + 1));
  const series = gameState.teams.map((t, ti) => {
    let run = 0;
    const pts = [];
    for (let ri = 0; ri <= last; ri++) {
      run += roundSub(ti, ri);
      const wt = roundWagerType(ri);
      if (wt) run += wagerPts(wt, ti);
      pts.push(run);
    }
    if (pts.length) {
      pts[pts.length - 1] +=
        (t.bonusItem ? 5 : 0) + (t.njcb ? 3 : 0) + (t.adjustment || 0);
    }
    return { index: ti, name: t.name || "Team " + (ti + 1), pts };
  });
  return { labels, series };
}

// Points each team earned IN each round (Q1-4 plus the wager that closes it). Bonus Item / NJCB /
// manual adjustments are left out because they belong to no round.
function roundPointsData() {
  const { labels } = progressionData();
  const series = gameState.teams.map((t, ti) => {
    const pts = labels.map((_, ri) => {
      const wt = roundWagerType(ri);
      return roundSub(ti, ri) + (wt ? wagerPts(wt, ti) : 0);
    });
    return { index: ti, name: t.name || "Team " + (ti + 1), pts };
  });
  return { labels, series };
}
// Questions each team got right in each round: Q1-Q4 plus the round's wager question. Bonus parts
// and Revolution Rivals places (no right/wrong there) are not counted.
function correctData() {
  const { labels } = progressionData();
  const series = gameState.teams.map((t, ti) => {
    const pts = labels.map((_, ri) => {
      let n = 0;
      for (let qi = 0; qi < 4; qi++) {
        const a = gameState.rounds[ri].questions[qi][ti];
        if (a && a.correct === true && a.place === undefined) n++;
      }
      const wt = roundWagerType(ri);
      const w = wt ? wagerStore(wt)[ti] : null;
      if (w && w.correct === true && w.place === undefined) n++;
      return n;
    });
    return { index: ti, name: t.name || "Team " + (ti + 1), pts };
  });
  return { labels, series };
}
// Each team's place after each round (1 = leading). Teams level on points share a place.
function rankData() {
  const { labels, series } = progressionData();
  return {
    labels,
    series: series.map((s) => ({
      index: s.index,
      name: s.name,
      pts: s.pts.map((v, ri) => 1 + series.filter((o) => o.pts[ri] > v).length),
    })),
  };
}
// How many points each team trails the round's leader by (0 = leading), after each round.
function gapData() {
  const { labels, series } = progressionData();
  return {
    labels,
    series: series.map((s) => ({
      index: s.index,
      name: s.name,
      pts: s.pts.map((v, ri) => Math.max(...series.map((o) => o.pts[ri])) - v),
    })),
  };
}
// The most points a team could still add: every unscored Q1-4 at the biggest wager it has left in
// that round, an unscored bonus question at its best, and every wager that is not scored yet at its cap.
function remainingMax(ti) {
  let left = 0;
  for (let ri = 0; ri < roundCount(); ri++) {
    const rd = gameState.rounds[ri];
    const unused = roundWagers(ri).slice();
    let open = 0;
    for (let qi = 0; qi < 4; qi++) {
      const a = rd.questions[qi][ti];
      if (!isAnswered(a)) {
        open++;
        continue;
      }
      if (isRivals()) continue;
      const at = unused.indexOf(a.wager);
      if (at >= 0) unused.splice(at, 1);
    }
    if (isRivals()) left += open * RIVALS_PLACE_POINTS[1];
    else left += unused.sort((x, y) => y - x).slice(0, open).reduce((t, v) => t + v, 0);
    if (hasBonusQ(ri) && rd.bonus[ti] == null) left += 20;
    const wt = roundWagerType(ri);
    if (wt) {
      const w = wagerStore(wt)[ti];
      if (!w || w.correct == null) left += wagerMax(wt);
    }
  }
  return left;
}
// ---- Catch the leaders -------------------------------------------------------------------------
// Each team's hit rate so far (right / scored), pulled toward the whole field's rate so a team that
// has only answered a few questions is not read as perfect or hopeless. The pull is worth
// SHRINK_K questions, so it fades as a team's own record builds up.
const CATCH_SHRINK_K = 8;
const CATCH_SIMS = 2000;
function teamRecords() {
  const rec = new Map();
  const field = { right: 0, n: 0 };
  const places = [0, 0, 0, 0]; // Rivals: how often the field landed #1, #2, #3, elsewhere
  const tally = (ti, right, n) => {
    const r = rec.get(ti) || { right: 0, n: 0 };
    r.right += right;
    r.n += n;
    rec.set(ti, r);
    field.right += right;
    field.n += n;
  };
  gameState.teams.forEach((t, ti) => {
    if (isPaused(ti)) return;
    for (let ri = 0; ri < roundCount(); ri++) {
      const rd = gameState.rounds[ri];
      for (let qi = 0; qi < 4; qi++) {
        const a = rd.questions[qi][ti];
        if (!isAnswered(a)) continue;
        if (a.place !== undefined) places[a.place ? a.place - 1 : 3]++;
        else tally(ti, a.correct ? 1 : 0, 1);
      }
      if (hasBonusQ(ri) && rd.bonus[ti] != null) tally(ti, rd.bonus[ti], 4);
      const wt = roundWagerType(ri);
      const w = wt && wagerStore(wt)[ti];
      if (w && w.correct != null) tally(ti, w.correct ? 1 : 0, 1);
    }
  });
  const fieldRate = field.n ? field.right / field.n : 0.5;
  const rate = (ti) => {
    const r = rec.get(ti) || { right: 0, n: 0 };
    return (r.right + CATCH_SHRINK_K * fieldRate) / (r.n + CATCH_SHRINK_K);
  };
  return { rate, fieldRate, places };
}
// What is still to be played for one team: the wagers it has not used in each round (it may
// assign them to the open questions in any order), the open bonus questions, and the closing
// wagers, with their chosen amount when one is already entered.
function teamFuture(ti) {
  const f = { qWagers: [], qOpen: 0, bonus: 0, wagers: [] };
  for (let ri = 0; ri < roundCount(); ri++) {
    const rd = gameState.rounds[ri];
    const unused = roundWagers(ri).slice();
    let open = 0;
    for (let qi = 0; qi < 4; qi++) {
      const a = rd.questions[qi][ti];
      if (!isAnswered(a)) {
        open++;
        continue;
      }
      const at = unused.indexOf(a.wager);
      if (at >= 0) unused.splice(at, 1);
    }
    f.qOpen += open;
    if (open) f.qWagers.push({ open, unused });
    if (hasBonusQ(ri) && rd.bonus[ti] == null) f.bonus++;
    const wt = roundWagerType(ri);
    if (wt) {
      const w = wagerStore(wt)[ti];
      if (!w || w.correct == null) {
        const set = w && w.wager != null && w.wager !== "" ? +w.wager : 0;
        f.wagers.push({ amount: set, max: wagerMax(wt) });
      }
    }
  }
  return f;
}
// A small seeded generator: the same game always gives the same estimate, so the figures do not
// wobble each time the chart is redrawn or saved.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Plays the rest of the game CATCH_SIMS times and returns, per team, the share of those games it
// finishes first and in the top 3. A team's open questions are right with its own (shrunk) hit
// rate, it spreads its unused wagers over them at random, and a closing wager it has not picked is
// a random amount up to the cap. Ties count in the team's favor, so the figures lean slightly up.
function catchupOdds(active) {
  const { rate, fieldRate, places } = teamRecords();
  const rivals = isRivals();
  const placeTotal = places.reduce((t, v) => t + v, 0);
  const placeWeights = placeTotal ? places.map((v) => v / placeTotal) : [0.1, 0.1, 0.1, 0.7];
  const placePts = [10, 7, 4, 0];
  const info = active.map((ti) => ({ ti, p: rivals ? fieldRate : rate(ti), now: grandTotal(ti), fut: teamFuture(ti) }));
  let seed = 7;
  info.forEach((x) => (seed = (Math.imul(seed, 31) + x.now * 131 + x.fut.qOpen * 7 + x.fut.wagers.length) >>> 0));
  const rnd = seededRandom(seed);
  const sims = info.length > 40 ? 1000 : CATCH_SIMS;
  const wins = new Array(info.length).fill(0);
  const podium = new Array(info.length).fill(0);
  const totals = new Array(info.length);
  const topN = Math.min(3, info.length);
  for (let s = 0; s < sims; s++) {
    info.forEach((x, k) => {
      let t = x.now;
      if (rivals) {
        for (let q = 0; q < x.fut.qOpen; q++) {
          let u = rnd(),
            i = 0;
          while (i < 3 && u >= placeWeights[i]) u -= placeWeights[i++];
          t += placePts[i];
        }
      } else {
        x.fut.qWagers.forEach((g) => {
          const pool = g.unused.slice();
          for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(rnd() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
          }
          for (let q = 0; q < g.open && q < pool.length; q++) if (rnd() < x.p) t += pool[q];
        });
        for (let b = 0; b < x.fut.bonus; b++) for (let q = 0; q < 4; q++) if (rnd() < x.p) t += 5;
      }
      x.fut.wagers.forEach((w) => {
        const amt = w.amount || 1 + Math.floor(rnd() * w.max);
        t += rnd() < x.p ? amt : -amt;
      });
      totals[k] = t;
    });
    const sortedDesc = totals.slice().sort((a, b) => b - a);
    const topBar = sortedDesc[0];
    const podiumBar = sortedDesc[topN - 1];
    totals.forEach((t, k) => {
      if (t >= topBar) wins[k]++;
      if (t >= podiumBar) podium[k]++;
    });
  }
  return new Map(info.map((x, k) => [x.ti, { first: wins[k] / sims, third: podium[k] / sims }]));
}
// Can each team still reach 1st, or the top 3, and how likely is it? Three layers per cell:
//   - "Clinched": no one else can pass it even with a perfect finish (exact, no estimate).
//   - "Out": it cannot get there even with a perfect finish while the others add nothing (exact).
//   - otherwise a percent chance from catchupOdds(), plus how many points it needs to draw level.
let catchupCache = { key: "", rows: null };
// "As of" point for the chart: by "now" (live), by "round" (after a whole round) or by "question"
// (after one question, bonus or closing wager). `key` names one step from catchupSteps().
let catchupAt = { by: "now", key: "" };
// Every step of the game in play order, flagged with whether any team has been scored on it.
function catchupSteps() {
  const steps = [];
  for (let ri = 0; ri < roundCount(); ri++) {
    const rd = gameState.rounds[ri];
    const live = (get) => gameState.teams.some((t, ti) => !isPaused(ti) && get(ti));
    for (let qi = 0; qi < 4; qi++)
      steps.push({ key: ri + ":q" + qi, ri, label: "R" + (ri + 1) + " Q" + (qi + 1), has: live((ti) => isAnswered(rd.questions[qi][ti])) });
    if (hasBonusQ(ri)) steps.push({ key: ri + ":b", ri, label: "R" + (ri + 1) + " Bonus", has: live((ti) => rd.bonus[ti] != null) });
    const wt = roundWagerType(ri);
    if (wt) {
      const st = wagerStore(wt);
      const name = wt === "halftime" ? "Halftime" : wt === "final" ? "Final" : "Q5";
      steps.push({ key: ri + ":w", ri, label: "R" + (ri + 1) + " " + name, has: live((ti) => st[ti] && st[ti].correct != null), last: true });
    }
    steps[steps.length - 1].last = true; // the round's closing step
  }
  return steps;
}
// The steps offered for the current "by": only up to the last one anyone has been scored on.
function catchupChoices(by) {
  const steps = catchupSteps();
  let end = -1;
  steps.forEach((s, i) => s.has && (end = i));
  const upTo = steps.slice(0, end + 1);
  if (by === "round") return upTo.filter((s) => s.last).map((s) => ({ ...s, label: "After round " + (s.ri + 1) }));
  return upTo.map((s) => ({ ...s, label: "After " + s.label }));
}
// The pick that is really in effect: null when live or when the saved pick no longer exists.
function catchupPick() {
  if (catchupAt.by === "now") return null;
  return catchupChoices(catchupAt.by).find((s) => s.key === catchupAt.key) || null;
}
function catchupSetBy(by) {
  catchupAt = { by, key: "" };
  const list = by === "now" ? [] : catchupChoices(by);
  if (list.length) catchupAt.key = list[list.length - 1].key;
  else catchupAt.by = "now";
  renderChartModal();
}
function catchupSetKey(key) {
  catchupAt.key = key;
  renderChartModal(true);
}
// A copy of the game as it stood right after `pick`: everything scored later is blanked, and the
// Bonus Item / NJCB / manual adjustments (tied to no round) are left out.
function gameAsOf(pick) {
  const copy = JSON.parse(JSON.stringify(gameState));
  const steps = catchupSteps();
  const at = steps.findIndex((s) => s.key === pick.key);
  steps.slice(at + 1).forEach((s) => {
    const rd = copy.rounds[s.ri];
    const [, what] = s.key.split(":");
    if (what[0] === "q") rd.questions[+what[1]] = {};
    else if (what === "b") (rd.bonus = {}), (rd.bonusNone = {});
    else {
      const wt = roundWagerType(s.ri);
      const store = wt === "wager1" ? copy.wager1 : wt === "wager3" ? copy.wager3 : wt === "final" ? copy.finalWager : copy.halftime;
      Object.keys(store).forEach((k) => delete store[k]);
    }
  });
  copy.teams.forEach((t) => {
    t.bonusItem = false;
    t.njcb = false;
    t.adjustment = 0;
  });
  return copy;
}
function catchupData() {
  // The simulation is the slow part and the chart asks twice per draw (picture and alt text), so
  // the last answer is kept until the game itself changes.
  const pick = catchupPick();
  const key = JSON.stringify(gameState) + "|" + (pick ? pick.key : "");
  if (catchupCache.key === key) return catchupCache.rows;
  let rows;
  if (!pick) rows = catchupRows();
  else {
    // Score the trimmed copy with the same code, then put the live game back.
    const live = gameState,
      memo = scoreMemo;
    gameState = gameAsOf(pick);
    scoreMemo = null;
    try {
      rows = catchupRows();
    } finally {
      gameState = live;
      scoreMemo = memo;
    }
  }
  catchupCache = { key, rows };
  return rows;
}
function catchupRows() {
  const active = ranked().map((r) => r.index).filter((ti) => !isPaused(ti));
  const total = (ti) => grandTotal(ti);
  const left = new Map(active.map((ti) => [ti, remainingMax(ti)]));
  const sorted = active.map(total).sort((a, b) => b - a);
  const bars = { first: sorted[0], third: sorted[Math.min(2, sorted.length - 1)] };
  const odds = catchupOdds(active);
  const target = (ti, kind, place, label) => {
    const bar = bars[kind];
    const need = bar - total(ti);
    const reach = left.get(ti);
    // Clinched: fewer than `place` others could still end level with or above this team.
    const rivalsAbove = active.filter((o) => o !== ti && total(o) + left.get(o) >= total(ti)).length;
    const clinched = rivalsAbove < place;
    if (clinched) return { text: "Clinched", state: "in", prob: 1, need: 0 };
    if (need > reach) return { text: "Out (" + need + " back)", state: "out", prob: 0, need };
    const prob = odds.get(ti)[kind];
    const shown = Math.max(1, Math.min(99, Math.round(prob * 100)));
    return need <= 0
      ? { text: label + " " + shown + "%", state: "in", prob, need }
      : { text: shown + "%, needs " + need, state: "alive", prob, need };
  };
  return active.map((ti) => ({
    index: ti,
    name: gameState.teams[ti].name || "Team " + (ti + 1),
    total: total(ti),
    left: left.get(ti),
    first: target(ti, "first", 1, "Leading"),
    third: target(ti, "third", 3, "In top 3"),
  }));
}
// Percent of scoring teams that got each scored question right, in game order. A question nobody
// has been scored on yet is left out, as are Revolution Rivals places (no right/wrong there).
let diffCraftQ = true; // true = Round 4 Q4 was the Craft Partner question: kept, but labeled "Craft"
function diffSetCraftQ(on) {
  diffCraftQ = !!on;
  renderChartModal();
}
// A labeled on/off switch (a checkbox with role=switch), used for the chart-only options.
function chartToggle(id, label, on, handler) {
  return `<label class="ht-toggle"><input type="checkbox" role="switch" id="${id}" ${on ? "checked" : ""} onchange="${handler}(this.checked)"><span>${label}</span></label>`;
}
function difficultyControls() {
  return chartToggle("chartCraftSw", "R4 Q4 was the Craft Partner question", diffCraftQ, "diffSetCraftQ");
}
function difficultyData() {
  const items = [];
  const add = (label, round, answers) => {
    const done = answers.filter((a) => a && a.correct != null && (a.place !== undefined || (a.wager != null && a.wager !== "")));
    const real = answers.filter((a) => a && a.correct != null && a.place === undefined);
    if (!real.length || !done.length) return;
    const right = real.filter((a) => a.correct).length;
    items.push({ label, round, n: real.length, right, pct: Math.round((right / real.length) * 100) });
  };
  for (let ri = 0; ri < roundCount(); ri++) {
    for (let qi = 0; qi < 4; qi++) {
      const answers = [];
      gameState.teams.forEach((t, ti) => {
        if (!isPaused(ti)) answers.push(gameState.rounds[ri].questions[qi][ti]);
      });
      add(diffCraftQ && ri === 3 && qi === 3 ? "Craft" : "Q" + (qi + 1), ri + 1, answers);
    }
    if (hasBonusQ(ri)) {
      // A bonus is four parts per team; the bar is the share of all parts answered right.
      let n = 0,
        right = 0;
      gameState.teams.forEach((t, ti) => {
        const b = gameState.rounds[ri].bonus[ti];
        if (!isPaused(ti) && b != null) {
          n += 4;
          right += b;
        }
      });
      if (n) items.push({ label: "Bonus", round: ri + 1, n, right, pct: Math.round((right / n) * 100) });
    }
    const wt = roundWagerType(ri);
    if (wt) {
      const st = wagerStore(wt);
      const answers = [];
      gameState.teams.forEach((t, ti) => {
        if (!isPaused(ti)) answers.push(st[ti]);
      });
      add(wt === "halftime" ? "Half" : wt === "final" ? "Final" : "Q5", ri + 1, answers);
    }
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// Chart modal (team picker + canvas preview + share/download)
// ---------------------------------------------------------------------------------------------
const CHART_COLORS = [
  "#56B4E9", "#E69F00", "#009E73", "#F0E442", "#CC79A7",
  "#D55E00", "#F2F4F7", "#56B4E9", "#E69F00", "#009E73",
];
// Seven distinct colors (Okabe-Ito, checked for color blindness); teams 8-10 repeat the first three as dashed lines.
// Chart-only light mode (independent of the app theme). Each is picked to be 3:1+ on white (4.5:1+ where drawn as text, e.g. Catch the leaders).
let chartLight = false;
const CHART_LIGHT_SWAP = { "#F0E442": "#9A6700", "#F2F4F7": "#333333", "#56B4E9": "#0A84E0", "#FF6B5B": "#E02929", "#E69F00": "#E07B00", "#CC79A7": "#E0207F" };
function cc(c) {
  return chartLight && CHART_LIGHT_SWAP[c] ? CHART_LIGHT_SWAP[c] : c;
}
let chartSheetOpen = false; // the Options bottom sheet (teams, as-of, theme, Craft Partner)
function chartSheet(on) {
  chartSheetOpen = !!on;
  renderChartModal();
  document.getElementById(on ? "chartSheet" : "chartOptionsBtn")?.querySelector?.("button,select")?.focus?.({ preventScroll: true });
}
// One row under the chart: what is currently set, each a button that opens the Options sheet.
function chartSummaryRow(diff) {
  const pick = chartKind === "catchup" ? catchupPick() : null;
  const bits = [
    diff ? "R4 Q4: " + (diffCraftQ ? "Craft" : "trivia") : "Teams: " + chartTeamsLabel(),
    chartKind === "catchup" ? "As of: " + (pick ? pick.label : "now") : "",
    "Theme: " + (chartLight ? "light" : "dark"),
  ].filter(Boolean);
  return `<div class="ht-summary" id="chartOptionsBtn"><span class="ht-sumtext">${esc(bits.join("  ·  "))}</span>` +
    `<button type="button" class="btn btn-accent" aria-expanded="${chartSheetOpen}" onclick="chartSheet(true)">Options</button></div>`;
}
function chartSetLight(on) {
  chartLight = !!on;
  renderChartModal();
}
function chartLightControl() {
  const opt = (v, label) =>
    `<label class="ht-radio"><input type="radio" name="chartTheme" value="${v}" ${chartLight === (v === "light") ? "checked" : ""} onchange="chartSetLight(${v === "light"})"><span>${label}</span></label>`;
  return `<div class="ht-theme" role="radiogroup" aria-label="Chart theme"><span class="ht-sub">Theme</span>${opt("light", "Light")}${opt("dark", "Dark")}</div>`;
}
const CHART_DASHES = [[], [], [], [], [], [], [], [7, 5], [7, 5], [7, 5]];
const CHART_KINDS = {
  progress: { tab: "Score progression", title: "Score progression", file: "score-progression" },
  rounds: { tab: "Points by round", title: "Points by round", file: "points-by-round" },
  correct: { tab: "Questions correct", title: "Questions correct per round", file: "questions-correct-by-round" },
  gap: { tab: "Gap to leader", title: "Gap to leader", file: "gap-to-leader" },
  catchup: { tab: "Catch the leaders", title: "Can they catch the leaders?", file: "catch-the-leaders" },
  rank: { tab: "Rank by round", title: "Rank by round", file: "rank-by-round" },
  difficulty: { tab: "Question difficulty", title: "Question difficulty", file: "question-difficulty" },
};
let chartKind = "progress";
let chartTabPop = null; // tab just tapped, so only it plays the pop animation
function chartSetKind(k) {
  if (!CHART_KINDS[k]) return;
  chartKind = k;
  chartTabPop = k;
  renderChartModal();
  chartTabPop = null;
}
// The label/point series for the team charts of the current kind.
function chartSeriesData() {
  return chartKind === "rounds"
    ? roundPointsData()
    : chartKind === "correct"
      ? correctData()
    : chartKind === "rank"
      ? rankData()
      : chartKind === "gap"
        ? gapData()
        : progressionData();
}
let chartSelection = null; // Set of team indices; null = pick the default on first open

function chartDefaultSelection() {
  const top = ranked().map((r) => r.index);
  return new Set(top.slice(0, 5));
}

function openProgressChart() {
  const o = ensureOverlay("chartOverlay");
  if (!chartSelection) chartSelection = chartDefaultSelection();
  // Teams can be removed between opens — drop any index that no longer exists.
  chartSelection = new Set(
    [...chartSelection].filter((i) => i < gameState.teams.length),
  );
  // Never open on an empty chart: fall back to the top 5 so there is always something to see.
  if (!chartSelection.size) chartSelection = chartDefaultSelection();
  // The chart starts in whatever theme the app is in; the Options radio can override it for this view.
  chartLight = document.documentElement.getAttribute("data-theme") === "light";
  o.classList.add("show");
  renderChartModal();
}
function closeProgressChart() {
  document.getElementById("chartOverlay")?.classList.remove("show");
}
function chartPick(ti, on) {
  if (on) chartSelection.add(ti);
  else chartSelection.delete(ti);
  renderChartModal(true);
}
function chartPickPreset(kind) {
  const order = ranked().map((r) => r.index);
  chartSelection =
    kind === "all"
      ? new Set(order)
      : kind === "none"
        ? new Set()
        : new Set(order.slice(0, { top3: 3, top5: 5, top7: 7, top10: 10 }[kind] || 5));
  renderChartModal();
}

// A preset button is highlighted while the chart's team selection is exactly what it would pick.
function chartPresetActive(kind) {
  const order = ranked().map((r) => r.index);
  const want = kind === "all" ? order : kind === "none" ? [] : order.slice(0, { top3: 3, top5: 5, top7: 7, top10: 10 }[kind]);
  return want.length === chartSelection.size && want.every((i) => chartSelection.has(i));
}
function chartPresetBtn(kind, label) {
  const on = chartPresetActive(kind);
  return `<button type="button" class="btn${on ? " btn-accent" : ""}" aria-pressed="${on}" onclick="chartPickPreset('${kind}')">${label}</button>`;
}

function renderChartModal(keepFocus) {
  const o = document.getElementById("chartOverlay");
  if (!o) return;
  const prevFocus = keepFocus && document.activeElement?.id;
  // Re-rendering rebuilds the modal, which would snap both scrollers back to the top.
  const prevChipScroll = o.querySelector(".ht-chips")?.scrollTop || 0;
  const prevModalScroll = o.querySelector(".ht-modal")?.scrollTop || 0;
  const prevOverlayScroll = o.scrollTop;
  // Already open: this is a re-render (chart type, team picks), so skip the opening pop-in.
  const reopen = o.classList.contains("show") && o.firstElementChild ? " no-pop" : "";
  const { labels, series } = chartSeriesData();
  const kind = CHART_KINDS[chartKind];
  const diff = chartKind === "difficulty";
  const hasData = diff ? difficultyData().length > 0 : labels.length > 0 || (chartKind === "catchup" && gameState.teams.length > 0);
  const order = ranked().map((r) => r.index);
  const chips = order
    .map((ti) => {
      const s = series[ti];
      const on = chartSelection.has(ti);
      const col = CHART_COLORS[order.indexOf(ti) % CHART_COLORS.length];
      return (
        `<label class="ht-chip${on ? " on" : ""}"><input type="checkbox" id="chartTeam${ti}" ${on ? "checked" : ""} onchange="chartPick(${ti},this.checked)">` +
        `<span class="ht-dot" style="background:${col}" aria-hidden="true"></span>${esc(s.name)}</label>`
      );
    })
    .join("");
  o.innerHTML =
    `<div class="audit-modal ht-modal ht-modal-wide${reopen}${chartSheetOpen ? " sheet-open" : ""}" role="dialog" aria-modal="true" aria-label="${kind.title}">` +
    `<div class="ht-head"><h2>${kind.title}</h2><button type="button" class="btn" onclick="closeProgressChart()">Close</button></div>` +
    `<div class="ht-tabs"><label class="ht-sub" for="chartKindSel">Chart</label><select id="chartKindSel" class="ht-kind" onchange="chartSetKind(this.value)">` +
    Object.keys(CHART_KINDS)
      .map((k) => `<option value="${k}"${k === chartKind ? " selected" : ""}>${CHART_KINDS[k].tab}</option>`)
      .join("") +
    `</select></div>` +
    (hasData
      ? `<canvas id="chartCanvas" class="ht-canvas" width="1200" height="675" role="img" aria-label="${esc(chartAltText(series, labels))}"></canvas>`
      : `<p class="fr-note">${diff ? "Score a question to see how hard each one was." : "Score a round to see how the teams are doing."}</p>`) +
    chartSummaryRow(diff) +
    (hasData
      ? `<div class="ht-actions"><button type="button" class="btn btn-accent" onclick="downloadChartImage()">Download image</button>` +
        `<button type="button" class="btn" id="chartCopyBtn" onclick="copyChartImage()" hidden>Copy image</button>` +
        `<button type="button" class="btn" id="chartShareBtn" onclick="shareChartImage()" hidden>Share…</button></div>`
      : "") +
    `</div>` +
    `<div class="ht-sheet" id="chartSheet" role="dialog" aria-label="Chart options"${chartSheetOpen ? "" : " hidden"}>` +
    `<div class="ht-head"><h2>Options</h2><button type="button" class="btn btn-accent" onclick="chartSheet(false)">Done</button></div>` +
    (chartKind === "catchup" ? catchupControls() : "") +
    (diff ? difficultyControls() : "") +
    (diff ? "" : `<div class="ht-presets"><span class="ht-sub">Teams</span>` +
    [["top3","Top 3"],["top5","Top 5"],["top7","Top 7"],["top10","Top 10"],["all","All"]].map(([k,t])=>chartPresetBtn(k,t)).join("") +
    chartPresetBtn("none","None") + `</div>` +
    `<div class="ht-chips">${chips}</div>`) +
    chartLightControl() +
    `</div>`;
  const share = document.getElementById("chartShareBtn");
  if (share && navigator.canShare && typeof File === "function")
    share.hidden = false;
  const copy = document.getElementById("chartCopyBtn");
  if (copy && navigator.clipboard && typeof ClipboardItem === "function")
    copy.hidden = false;
  drawChartCanvas();
  const chipBox = o.querySelector(".ht-chips");
  if (chipBox) chipBox.scrollTop = prevChipScroll;
  const modalBox = o.querySelector(".ht-modal");
  if (modalBox) modalBox.scrollTop = prevModalScroll;
  o.scrollTop = prevOverlayScroll;
  if (prevFocus) document.getElementById(prevFocus)?.focus({ preventScroll: true });
}

function catchupControls() {
  const pick = catchupPick();
  const by = pick ? catchupAt.by : "now";
  const btn = (k, t) => `<button type="button" class="btn${by === k ? " btn-accent" : ""}" aria-pressed="${by === k}" onclick="catchupSetBy('${k}')">${t}</button>`;
  const sel = pick
    ? `<select id="catchupAtSel" aria-label="Point in the game" onchange="catchupSetKey(this.value)">` +
      catchupChoices(by).map((c) => `<option value="${c.key}"${c.key === pick.key ? " selected" : ""}>${esc(c.label)}</option>`).join("") +
      `</select>`
    : "";
  return `<div class="ht-presets"><span class="ht-sub">As of</span>${btn("now", "Now")}${btn("round", "By round")}${btn("question", "By question")}${sel}</div>`;
}
// "Top 3", "Top 10", "All teams" when the picked teams are the leaders; otherwise a count.
function chartTeamsLabel() {
  const order = ranked().map((r) => r.index);
  const n = chartSelection ? chartSelection.size : 0;
  if (n && n === order.length) return "all teams";
  if (n && order.slice(0, n).every((ti) => chartSelection.has(ti))) return "top " + n;
  return n + (n === 1 ? " team" : " teams");
}
function chartTitle() {
  const pick = chartKind === "catchup" ? catchupPick() : null;
  const quizId = (gameState.meta.quizId || "").trim();
  return CHART_KINDS[chartKind].title + (pick ? " · " + pick.label.toLowerCase() : "") + (chartKind === "difficulty" ? "" : " · " + chartTeamsLabel()) + (quizId ? " · " + quizId : "");
}

function chartAltText(series, labels) {
  if (chartKind === "difficulty")
    return "Bar chart of the percent of teams that got each question right. " + difficultyData().map((d) => "Round " + d.round + " " + d.label + " " + d.pct + "%").join(", ");
  if (chartKind === "catchup")
    return chartTitle() + ". Table of whether each team can still catch first place or the top 3. " + catchupData().filter((r) => chartSelection.has(r.index)).map((r) => r.name + ": first " + r.first.text + ", top 3 " + r.third.text).join("; ");
  const picked = series.filter((s) => chartSelection.has(s.index));
  if (!picked.length || !labels.length) return "No teams selected";
  return (
    (chartKind === "correct" ? "Bar chart of questions answered correctly in " : chartKind === "rounds" ? "Bar chart of points earned in " : chartKind === "rank" ? "Line chart of each team's place after " : chartKind === "gap" ? "Line chart of points behind the leader after " : "Line chart of running score after ") +
    labels.join(", ") +
    ". " +
    picked
      .map((s) => s.name + (chartKind === "rank" ? " ends in place " : chartKind === "gap" ? " ends " : chartKind === "correct" ? " got " : chartKind === "rounds" ? " earned " : " finishes at ") + s.pts[s.pts.length - 1] + (chartKind === "gap" ? " behind" : ""))
      .join("; ")
  );
}

// Picks "nice" y-axis tick values covering [0, max] in roughly `want` steps.
function niceTicks(min, max, want) {
  const span = Math.max(1, max - min);
  const raw = span / want;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  return ticks;
}

// The one renderer for both the on-screen preview and the exported PNG. Always drawn on a fixed
// card (dark by default, light via the chart's own toggle; never the app theme) so the image looks and reads the same wherever it is shared.
function drawChartCanvas(canvasArg) {
  const cv = canvasArg || document.getElementById("chartCanvas");
  const ctx = cv && cv.getContext && cv.getContext("2d");
  if (!ctx) return;
  const kind = chartKind;
  const { labels, series } = chartSeriesData();
  const order = ranked().map((r) => r.index);
  const picked = order.filter((ti) => chartSelection.has(ti));
  const W = cv.width,
    H = cv.height;
  const BG = chartLight ? "#FFFFFF" : "#111418",
    FG = chartLight ? "#000000" : "#F2F4F7",
    MUTED = chartLight ? "#595959" : "#A9B0BB",
    GRID = chartLight ? "#E3E3E3" : "#2A2F37";
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  const font = (px, w) => `${w || 400} ${px}px Inter, system-ui, sans-serif`;
  const g = { ctx, W, H, FG, MUTED, GRID, font };

  // Header
  ctx.fillStyle = FG;
  ctx.font = font(34, 700);
  ctx.fillText(chartTitle(), 40, 56);
  const sub = [
    gameState.meta.location,
    isoToPretty(gameState.meta.date),
    gameState.teams.length && gameState.teams.length + (gameState.teams.length === 1 ? " team" : " teams"),
  ]
    .filter(Boolean)
    .join("  ·  ");
  if (sub) {
    ctx.fillStyle = MUTED;
    ctx.font = font(20, 400);
    ctx.fillText(sub, 40, 86);
  }
  const footer = (note) => {
    ctx.textAlign = "left";
    if (note) {
      ctx.fillStyle = MUTED;
      ctx.font = font(16, 400);
      ctx.fillText(note, 40, H - 22);
    }
    ctx.textAlign = "right";
    ctx.fillStyle = MUTED;
    ctx.font = font(16, 400);
    ctx.fillText("Scorekeeper · revolutionontap.com", W - 40, H - 22);
    ctx.textAlign = "left";
  };
  if (kind === "difficulty") return footer(drawDifficultyPlot(g));
  if (kind === "catchup") return footer(drawCatchupPlot(g, picked));

  // Plot area (left) and legend column (right)
  const legendW = 330;
  const px0 = 90,
    px1 = W - legendW - 50,
    py0 = 120,
    py1 = H - 70;
  if (!picked.length) {
    ctx.fillStyle = MUTED;
    ctx.font = font(24, 400);
    ctx.fillText("Pick one or more teams below", px0, (py0 + py1) / 2);
    return footer();
  }
  // Rank and gap read best with the leader at the top: 1st place / zero gap is the top edge.
  const flip = kind === "rank" || kind === "gap";
  let max = 0,
    min = 0;
  picked.forEach((ti) =>
    series[ti].pts.forEach((v) => {
      if (v > max) max = v;
      if (v < min) min = v;
    }),
  );
  let ticks;
  if (kind === "rank") {
    const n = Math.max(2, max);
    const step = Math.ceil(n / 8);
    ticks = [];
    for (let v = 1; v <= n; v += step) ticks.push(v);
    if (ticks[ticks.length - 1] !== n) ticks.push(n);
  } else ticks = niceTicks(min, max, 5);
  const yMin = ticks[0],
    yMax = ticks[ticks.length - 1];
  const X =
    kind === "rounds" || kind === "correct"
      ? (i) => px0 + ((px1 - px0) * (i + 0.5)) / labels.length
      : (i) =>
          labels.length === 1
            ? (px0 + px1) / 2
            : px0 + ((px1 - px0) * i) / (labels.length - 1);
  const Y = flip
    ? (v) => py0 + ((py1 - py0) * (v - yMin)) / (yMax - yMin || 1)
    : (v) => py1 - ((py1 - py0) * (v - yMin)) / (yMax - yMin || 1);

  ctx.font = font(18, 400);
  ctx.textAlign = "right";
  ticks.forEach((v) => {
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px0, Y(v));
    ctx.lineTo(px1, Y(v));
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.fillText(String(v), px0 - 12, Y(v) + 6);
  });
  ctx.textAlign = "center";
  labels.forEach((l, i) => {
    ctx.fillStyle = MUTED;
    ctx.fillText(l, X(i), py1 + 32);
  });
  ctx.textAlign = "left";

  if (kind === "rounds" || kind === "correct") {
    // Grouped bars: one cluster per round, one bar per picked team in rank order.
    const groupW = ((px1 - px0) / labels.length) * 0.8;
    const bw = groupW / picked.length;
    picked.forEach((ti, n) => {
      const col = cc(CHART_COLORS[order.indexOf(ti) % CHART_COLORS.length]);
      series[ti].pts.forEach((v, i) => {
        const x = X(i) - groupW / 2 + n * bw;
        const top = Y(v),
          base = Y(0);
        ctx.fillStyle = col;
        ctx.fillRect(x + 1, Math.min(top, base), Math.max(1, bw - 2), Math.abs(base - top));
        if (bw >= 26) {
          ctx.fillStyle = FG;
          ctx.font = font(14, 700);
          ctx.textAlign = "center";
          ctx.fillText(String(v), x + bw / 2, Math.min(top, base) - 6);
        }
      });
    });
    ctx.textAlign = "left";
  } else {
    // Lines. Colors follow the team's overall rank so the legend order and colors line up.
    picked.forEach((ti) => {
      const rank = order.indexOf(ti);
      const col = cc(CHART_COLORS[rank % CHART_COLORS.length]);
      const pts = series[ti].pts;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 4;
      ctx.lineJoin = "round";
      ctx.setLineDash(CHART_DASHES[rank % CHART_DASHES.length]);
      ctx.beginPath();
      pts.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
      ctx.stroke();
      ctx.setLineDash([]);
      pts.forEach((v, i) => {
        ctx.beginPath();
        ctx.arc(X(i), Y(v), 6, 0, Math.PI * 2);
        ctx.fill();
      });
    });
  }

  // Legend: ranked best-first, with the final figure. Row height shrinks to fit many teams, and
  // anything that still will not fit is summarized rather than clipped.
  const legendVal = (pts) =>
    kind === "rank"
      ? "#" + pts[pts.length - 1]
      : kind === "gap"
        ? pts[pts.length - 1] === 0
          ? "Lead"
          : "-" + pts[pts.length - 1]
        : String(kind === "rounds" || kind === "correct" ? pts.reduce((t, v) => t + v, 0) : pts[pts.length - 1]);
  const lx = W - legendW - 10;
  const avail = H - 120 - 40;
  const rowH = Math.min(34, avail / Math.max(1, picked.length));
  const fs = Math.max(12, Math.min(20, Math.floor(rowH * 0.62)));
  const fit = Math.max(1, Math.floor(avail / Math.max(rowH, 18)));
  const shown = picked.length > fit ? picked.slice(0, fit - 1) : picked;
  shown.forEach((ti, n) => {
    const y = 140 + n * Math.max(rowH, 18);
    const rank = order.indexOf(ti);
    ctx.fillStyle = cc(CHART_COLORS[rank % CHART_COLORS.length]);
    ctx.fillRect(lx, y - fs * 0.7, 14, 14);
    ctx.fillStyle = FG;
    ctx.font = font(fs, 400);
    let nm = series[ti].name;
    const maxNameW = legendW - 120;
    while (nm.length > 1 && ctx.measureText(nm).width > maxNameW)
      nm = nm.slice(0, -1);
    if (nm !== series[ti].name) nm = nm.trimEnd() + "…";
    ctx.textAlign = "left";
    ctx.fillText(nm, lx + 24, y + 4);
    ctx.textAlign = "right";
    ctx.font = font(fs, 700);
    ctx.fillText(legendVal(series[ti].pts), lx + legendW - 14, y + 4);
  });
  if (shown.length < picked.length) {
    ctx.textAlign = "left";
    ctx.fillStyle = MUTED;
    ctx.font = font(fs, 400);
    ctx.fillText(
      "+" + (picked.length - shown.length) + " more",
      lx + 24,
      140 + shown.length * Math.max(rowH, 18) + 4,
    );
  }
  footer(
    kind === "correct"
      ? "Questions answered right in each round, wager question included. Bonus parts and Revolution Rivals places are not counted."
      : kind === "rounds"
      ? "Points earned in each round, wager included. Bonus Item, NJCB and adjustments are not counted."
      : kind === "gap"
        ? "Points behind whoever led after each round. Lead = in first."
        : "",
  );
}

// Question difficulty: a bar per scored question showing the percent of teams that got it right.
// The hardest and easiest are marked in words too, not just color. Returns the footer note.
function drawDifficultyPlot(g) {
  const { ctx, W, H, FG, MUTED, GRID, font } = g;
  const items = difficultyData();
  const px0 = 80,
    px1 = W - 40,
    py0 = 130,
    py1 = H - 90;
  if (!items.length) {
    ctx.fillStyle = MUTED;
    ctx.font = font(24, 400);
    ctx.fillText("Score a question to see how hard each one was", px0, (py0 + py1) / 2);
    return "";
  }
  const Y = (v) => py1 - ((py1 - py0) * v) / 100;
  ctx.font = font(18, 400);
  ctx.textAlign = "right";
  [0, 20, 40, 60, 80, 100].forEach((v) => {
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px0, Y(v));
    ctx.lineTo(px1, Y(v));
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.fillText(v + "%", px0 - 12, Y(v) + 6);
  });
  const pcts = items.map((d) => d.pct);
  const lo = Math.min(...pcts),
    hi = Math.max(...pcts);
  const slot = (px1 - px0) / items.length;
  const bw = Math.min(70, slot * 0.7);
  // Only say "Easiest" in words when exactly one question is the easiest; ties keep the color + percent.
  const easyCount = items.filter((d) => d.pct === hi).length;
  const EASY = cc("#F0E442"); // yellow: far lighter than the red/blue bars, so it holds up for color blindness
  let lastRound = 0;
  items.forEach((d, i) => {
    const cx = px0 + slot * (i + 0.5);
    const hard = lo !== hi && d.pct === lo,
      easy = lo !== hi && d.pct === hi;
    ctx.fillStyle = hard ? cc("#FF6B5B") : easy ? EASY : cc("#56B4E9");
    const word = hard || (easy && easyCount === 1);
    ctx.fillRect(cx - bw / 2, Y(d.pct), bw, Y(0) - Y(d.pct));
    ctx.textAlign = "center";
    ctx.fillStyle = FG;
    ctx.font = font(slot >= 48 ? 18 : 14, 700);
    ctx.fillText(d.pct + "%", cx, Y(d.pct) - (word ? 28 : 8));
    if (word) {
      ctx.font = font(slot >= 48 ? 14 : 11, 700);
      ctx.fillStyle = hard ? cc("#FF6B5B") : EASY;
      ctx.fillText(hard ? "Hardest" : "Easiest", cx, Y(d.pct) - 10);
    }
    ctx.fillStyle = MUTED;
    ctx.font = font(slot >= 48 ? 16 : 12, 400);
    ctx.fillText(d.label, cx, py1 + 26);
    if (d.round !== lastRound) {
      ctx.font = font(slot >= 48 ? 16 : 12, 700);
      ctx.fillText("R" + d.round, cx, py1 + 50);
      lastRound = d.round;
    }
  });
  ctx.textAlign = "left";
  const name = (d) => "R" + d.round + " " + d.label + " (" + d.pct + "%)";
  const hardest = items.find((d) => d.pct === lo),
    easiest = items.find((d) => d.pct === hi);
  const easyNote = easyCount === 1 ? name(easiest) : easyCount + " questions tied (" + hi + "%)";
  return (lo === hi ? "Every scored question was answered right by " + lo + "% of teams." : "Hardest: " + name(hardest) + "  ·  Easiest: " + easyNote);
}

// Catch the leaders: for each picked team, the most points it could still add, and what it would
// take to reach 1st and the top 3. Returns the footer note.
function drawCatchupPlot(g, picked) {
  const { ctx, W, H, FG, MUTED, GRID, font } = g;
  const rows = catchupData();
  const byTeam = new Map(rows.map((r) => [r.index, r]));
  const list = picked.map((ti) => byTeam.get(ti)).filter(Boolean);
  const top = 130;
  if (!list.length) {
    ctx.fillStyle = MUTED;
    ctx.font = font(24, 400);
    ctx.fillText("Pick one or more teams below", 40, 200);
    return "";
  }
  const cols = { name: 40, total: 470, left: 610, first: 660, third: 930 };
  ctx.fillStyle = MUTED;
  ctx.font = font(17, 700);
  ctx.textAlign = "right";
  ctx.fillText(catchupPick() ? "Then" : "Now", cols.total, top);
  ctx.fillText("Can still add", cols.left, top);
  ctx.textAlign = "left";
  ctx.fillText("Catch 1st", cols.first, top);
  ctx.fillText("Catch top 3", cols.third, top);
  ctx.fillText("Team", cols.name, top);
  ctx.strokeStyle = GRID;
  ctx.beginPath();
  ctx.moveTo(40, top + 12);
  ctx.lineTo(W - 40, top + 12);
  ctx.stroke();
  const avail = H - 70 - (top + 34);
  const rowH = Math.min(38, avail / Math.max(1, list.length));
  const fs = Math.max(12, Math.min(20, Math.floor(rowH * 0.58)));
  const fit = Math.max(1, Math.floor(avail / Math.max(rowH, 18)));
  const shown = list.length > fit ? list.slice(0, fit - 1) : list;
  const col = { in: cc("#56B4E9"), alive: cc("#F0E442"), out: cc("#FF6B5B") };
  shown.forEach((r, n) => {
    const y = top + 40 + n * Math.max(rowH, 18);
    ctx.font = font(fs, 400);
    ctx.fillStyle = FG;
    let nm = r.name;
    while (nm.length > 1 && ctx.measureText(nm).width > cols.total - cols.name - 90) nm = nm.slice(0, -1);
    if (nm !== r.name) nm = nm.trimEnd() + "…";
    ctx.textAlign = "left";
    ctx.fillText(nm, cols.name, y);
    ctx.textAlign = "right";
    ctx.font = font(fs, 700);
    ctx.fillText(String(r.total), cols.total, y);
    ctx.fillStyle = MUTED;
    ctx.fillText(String(r.left), cols.left, y);
    ctx.textAlign = "left";
    [[r.first, cols.first], [r.third, cols.third]].forEach(([c, x]) => {
      ctx.fillStyle = col[c.state];
      ctx.fillText(c.text, x, y);
    });
  });
  if (shown.length < list.length) {
    ctx.fillStyle = MUTED;
    ctx.font = font(fs, 400);
    ctx.fillText("+" + (list.length - shown.length) + " more", cols.name, top + 40 + shown.length * Math.max(rowH, 18));
  }
  ctx.textAlign = "left";
  return "Chance = share of 2,000 simulated finishes, using each team's hit rate so far. Needs = points to draw level. Clinched and Out are certain.";
}

// File name: date, location, quiz ID, then the chart, e.g. 2024-02-29_the-fawkes-and-firkin_XYZ-000_score-progression.png
// (date first so downloads sort in game order; any part that is blank is left out).
function chartImageName() {
  const slug = (t) =>
    String(t || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
  const m = gameState.meta;
  const parts = [m.date || localISODate(), slug(m.location).toLowerCase(), slug(m.quizId), CHART_KINDS[chartKind].file];
  return parts.filter(Boolean).join("_") + ".png";
}
// Draws a fresh full-size canvas (never the on-screen element, which CSS may scale) and hands
// back the PNG blob.
function chartImageBlob() {
  return new Promise((resolve) => {
    const cv = document.createElement("canvas");
    cv.width = 1200;
    cv.height = 675;
    drawChartCanvas(cv);
    if (!cv.toBlob) return resolve(null);
    cv.toBlob((b) => resolve(b), "image/png");
  });
}
async function downloadChartImage() {
  const b = await chartImageBlob();
  if (!b) return appAlert("Your browser could not create the image.");
  dl(b, chartImageName());
}
async function copyChartImage() {
  const b = await chartImageBlob();
  if (!b) return;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]);
    announce("Chart image copied");
    const btn = document.getElementById("chartCopyBtn");
    if (btn) {
      btn.style.width = btn.offsetWidth + "px"; // hold the width so the row doesn't shift
      btn.innerHTML = ICON_DONE + " Copied";
      btn.classList.remove("ht-copied");
      void btn.offsetWidth; // restart the animation on a second copy
      btn.classList.add("ht-copied");
      setTimeout(() => {
        btn.textContent = "Copy image";
        btn.style.width = "";
        btn.classList.remove("ht-copied");
      }, 1600);
    }
  } catch (e) {
    appAlert("Could not copy the image — use Download image instead.");
  }
}
async function shareChartImage() {
  const b = await chartImageBlob();
  if (!b) return;
  const file = new File([b], chartImageName(), { type: "image/png" });
  try {
    if (navigator.canShare({ files: [file] }))
      await navigator.share({ files: [file], title: CHART_KINDS[chartKind].title });
    else dl(b, chartImageName());
  } catch (e) {
    /* share sheet dismissed */
  }
}

// ---------------------------------------------------------------------------------------------
// Backups (Settings > Backups): restore one of the rolling snapshots from js/storage.js
// ---------------------------------------------------------------------------------------------
const BACKUP_WHY = {
  question: "After a question",
  timer: "Every 3 minutes",
  restore: "Before a restore",
};
function backupWhen(ts) {
  return new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
// Venue name (Event Details > location) stored inside a backup's state string; "" if unreadable.
function backupVenue(b) {
  try {
    const loc = JSON.parse(b.state).meta.location;
    return typeof loc === "string" ? loc.trim() : "";
  } catch (e) {
    return "";
  }
}
function openBackups() {
  const o = ensureOverlay("backupsOverlay");
  const list = loadBackups();
  o.innerHTML =
    `<div class="audit-modal ht-modal" role="dialog" aria-modal="true" aria-label="Backups">` +
    `<div class="ht-head"><h2>Backups</h2><button type="button" class="btn" onclick="closeBackups()">Close</button></div>` +
    `<p class="fr-note">The last ${BACKUP_MAX} snapshots, saved after each finished question and every 3 minutes while a game is running. Restoring replaces the current game (it is backed up first).</p>` +
    (list.length
      ? `<ul class="ht-backups">` +
        list
          .map(
            (b, i) => {
              const venue = backupVenue(b);
              return `<li><div class="ht-b-info"><b>${esc(backupWhen(b.ts))}</b><span>${venue ? esc(venue) + " · " : ""}${esc(BACKUP_WHY[b.why] || b.why)} · ${b.q} question${b.q === 1 ? "" : "s"} scored · ${b.teams} team${b.teams === 1 ? "" : "s"}</span></div>` +
              `<button type="button" class="btn" onclick="restoreBackup(${i})">Restore</button></li>`;
            },
          )
          .join("") +
        `</ul>`
      : `<p class="fr-note">No backups yet — the first one is saved when a question is fully scored.</p>`) +
    `</div>`;
  o.classList.add("show");
}
function closeBackups() {
  document.getElementById("backupsOverlay")?.classList.remove("show");
}
async function restoreBackup(i) {
  const entry = loadBackups()[i];
  if (!entry) return;
  const ok = await appConfirm(
    "Restore the backup from " +
      backupWhen(entry.ts) +
      "? This replaces the game on screen with that snapshot (" +
      entry.q +
      " question" +
      (entry.q === 1 ? "" : "s") +
      " scored). The current game is backed up first.",
    { okLabel: "Restore" },
  );
  if (!ok) return;
  let restored;
  try {
    restored = migrateState(JSON.parse(entry.state));
  } catch (e) {
    return appAlert("That backup could not be read.");
  }
  addBackup("restore", TRStore.getItem(STORAGE_KEY));
  gameState = restored;
  resetBoardUi();
  autosave();
  renderAll();
  closeBackups();
  closeSettingsPanel();
  announce("Backup restored");
}

// ---------------------------------------------------------------------------------------------
// Developer Tools (hidden): partially-played test games
// ---------------------------------------------------------------------------------------------
// Settings > Advanced Settings > Developer Tools appears after tapping the version label 7 times
// (tap 7 more to hide it again). Every button loads one ready-made game in one mode, in a state a
// finished game can't show: locked Q5 bonuses, halftime/final wagers waiting, ties, paused teams...
// Fixtures are generated (not stored) and deterministic, so the same button always gives the same
// board. They are ordinary saves: migrateState() -> autosave() -> renderAll(), like loadSampleGame().
const DEV_TOOLS_KEY = "tr-dev-tools";
const DEV_TAP_COUNT = 7;
const DEV_MODES = ["regular", "theme", "tune", "rivals"];
// progress = how many of Q1-4 are scored in each round; q5 = which rounds' Q5 (bonus / wager) is entered.
const DEV_FIXTURES = [
  { key: "pregame", label: "Pre-game", n: 6, desc: "Teams and guesses entered, nothing scored" },
  { key: "r1-mid", label: "R1 mid-round", n: 6, desc: "R1 Q1-3 scored, Q4 empty: R1 Q5 locked" },
  { key: "lock-r2", label: "R2 wager locked", n: 6, desc: "R1 done, R2 Q1-3 scored: halftime wager locked" },
  { key: "lock-final", label: "Last-round wager locked", n: 6, desc: "Last round Q1-3 scored: final wager locked" },
  { key: "halftime-pending", label: "Halftime pending", n: 8, desc: "R2 Q1-4 scored, halftime wagers not entered" },
  { key: "before-final", label: "Before Final wager", n: 8, desc: "Everything scored except the Final wager" },
  { key: "craft-ready", label: "Craft Prize ready", n: 10, desc: "Finished game, no Craft Prize winner drawn yet" },
  { key: "edge-ties", label: "Tied scores", n: 8, desc: "Finished game, teams paired up with identical results" },
  { key: "edge-paused", label: "Paused teams", n: 8, desc: "Mid-game with two paused teams" },
  { key: "edge-noguess", label: "No-guess teams", n: 8, desc: "Finished game, two teams without a score guess" },
  { key: "edge-maxteams", label: "MAX_TEAMS", n: 0, desc: "A full roster (MAX_TEAMS) in the middle of Round 2" },
];
const DEV_TEAM_NAMES = [
  "Quizzy McQuizface", "Trivia Newton John", "The Fifth of November", "Sherlock Homies",
  "Mastermind Alliance", "Two Heads, One Trophy", "Lanterns & Lore", "Remember Remember",
  "Powder Keg of Knowledge", "The Usual Suspecters", "Parliamentary Procedure", "Bar Mitzvah Brain Trust",
];
// Q5 store per round, per mode (null = the 4-part bonus, which lives in rounds[ri].bonus).
const DEV_Q5_TYPES = {
  regular: [null, "halftime", null, "final"],
  theme: ["wager1", "halftime", "final"],
  tune: ["wager1", "halftime", "wager3", "final"],
  rivals: ["wager1", "halftime", "wager3", "final"],
};
const DEV_Q5_CAPS = {
  regular: { halftime: 10, final: 20 },
  theme: { wager1: 5, halftime: 10, final: 20 },
  tune: { wager1: 5, halftime: 10, wager3: 15, final: 20 },
  rivals: { wager1: 5, halftime: 10, wager3: 15, final: 20 },
};
// Per fixture: [Q1-4 scored count per round] and the rounds whose Q5 is entered, for a mode with
// `rc` rounds. "Full" = every round complete with every Q5.
function devFixturePlan(key, rc) {
  const all = (v) => Array.from({ length: rc }, () => v);
  const upTo = (full, partial) => Array.from({ length: rc }, (_, i) => (i < full ? 4 : i === full ? partial : 0));
  const q5 = (n) => Array.from({ length: rc }, (_, i) => i < n);
  switch (key) {
    case "pregame": return { prog: all(0), q5: q5(0) };
    case "r1-mid": return { prog: upTo(0, 3), q5: q5(0) };
    case "lock-r2": return { prog: upTo(1, 3), q5: q5(1) };
    case "lock-final": return { prog: upTo(rc - 1, 3), q5: q5(rc - 1) };
    case "halftime-pending": return { prog: upTo(2, 0), q5: q5(1) };
    case "before-final": return { prog: all(4), q5: q5(rc - 1) };
    case "edge-paused": return { prog: upTo(1, 2), q5: q5(1) };
    case "edge-maxteams": return { prog: upTo(1, 2), q5: q5(1) };
    default: return { prog: all(4), q5: q5(rc) }; // craft-ready, edge-ties, edge-noguess
  }
}
function devBuildFixture(mode, key) {
  const fx = DEV_FIXTURES.find((f) => f.key === key);
  const rc = mode === "theme" ? 3 : 4;
  const n = fx.n || MAX_TEAMS;
  const plan = devFixturePlan(key, rc);
  const tied = key === "edge-ties";
  const paused = key === "edge-paused" ? [1, 4] : [];
  const noGuess = key === "edge-noguess" ? [2, 5] : [];
  const limit = GUESS_LIMITS[mode];
  const wagerSets = mode === "theme" ? THEME_ROUND_WAGERS : ROUND_WAGERS;
  const s = freshState();
  s.meta = {
    ...s.meta,
    location: "Dev Fixture Tavern",
    quizId: "DEV-" + mode.toUpperCase().slice(0, 3) + "-" + key,
    hostName: "Dev Host",
    craftPartner: "Dev Brewing Co",
    craftPartnerTown: "Testville",
    bonusItem: "Test Mug",
    staffNames: "Alex, Sam",
    mode,
    themeName: mode === "theme" ? "Dev Theme Night" : "",
    excludeTopN: 2,
    // Two or three prizes, varying by mode, so Final Results and the Craft Prize list have some to show.
    prizes: { regular: ["$25 gift card", "$15 gift card", "$10 gift card"], theme: ["$30 gift card", "Swag bag"], tune: ["$25 gift card", "Round of drinks", "$10 gift card"], rivals: ["$40 gift card", "$20 gift card"] }[mode],
  };
  s.gameStarted = key !== "pregame";
  // tied pairs (0&1, 2&3, ...) share every result; seed is what results are derived from.
  const seedOf = (ti) => (tied ? ti >> 1 : ti);
  for (let ti = 0; ti < n; ti++) {
    const t = freshTeam(ti < DEV_TEAM_NAMES.length ? DEV_TEAM_NAMES[ti] : "Team " + (ti + 1));
    const g = Math.round(limit * (0.45 + (0.5 * ((ti * 37) % 11)) / 11));
    t.scoreGuess = noGuess.includes(ti) ? "" : tied && ti < 2 ? Math.round(limit * 0.6) : g;
    t.bonusItem = seedOf(ti) % 3 === 0;
    t.njcb = seedOf(ti) % 4 === 1;
    t.paused = paused.includes(ti);
    s.teams.push(t);
  }
  const storeKey = { wager1: "wager1", halftime: "halftime", wager3: "wager3", final: "finalWager" };
  for (let ri = 0; ri < rc; ri++) {
    for (let qi = 0; qi < plan.prog[ri]; qi++) {
      for (let ti = 0; ti < n; ti++) {
        if (s.teams[ti].paused) continue;
        const sd = seedOf(ti);
        const ok = (sd * 3 + qi * 5 + ri * 7) % 4 !== 0;
        s.rounds[ri].questions[qi][ti] =
          mode === "rivals"
            ? { place: ok ? 1 + ((sd + qi + ri) % 3) : 0 }
            : { wager: wagerSets[ri][(qi + sd) % 4], correct: ok };
      }
    }
    if (!plan.q5[ri]) continue;
    const type = DEV_Q5_TYPES[mode][ri];
    for (let ti = 0; ti < n; ti++) {
      if (s.teams[ti].paused) continue;
      const sd = seedOf(ti);
      if (type) {
        const cap = DEV_Q5_CAPS[mode][type];
        s[storeKey[type]][ti] = { wager: 1 + ((sd * 3 + ri) % cap), correct: (sd + ri) % 3 !== 0 };
      } else {
        s.rounds[ri].bonus[ti] = (sd + ri) % 5;
      }
    }
  }
  return migrateState(s);
}
async function loadDevFixture(mode, key) {
  const fx = DEV_FIXTURES.find((f) => f.key === key);
  const msg = (gameState.teams.length ? "Replace the current game with " : "Load ") +
    "the developer test game “" + fx.label + "” (" + gameModeName(mode) + ")?" +
    (gameState.teams.length ? " This wipes every team, score, and Event Details field currently entered — it can’t be undone." : "");
  if (!(await appConfirm(msg, { okLabel: "Load" }))) return;
  gameState = devBuildFixture(mode, key);
  resetBoardUi();
  autosave();
  renderAll();
  document.getElementById("resumeBanner")?.classList.remove("show");
  closeSettingsPanel();
}
function devToolsEnabled() {
  return TRStore.getItem(DEV_TOOLS_KEY) === "1";
}
function renderDevTools() {
  const group = document.getElementById("devToolsGroup");
  if (!group) return;
  const on = devToolsEnabled();
  group.hidden = !on;
  syncQtDurationOptions();
  const list = document.getElementById("devFixtureList");
  if (!on || !list || list.childElementCount) return;
  list.innerHTML = DEV_MODES.map(
    (m) =>
      `<div class="dev-fixture-mode"><span class="size-label">${esc(gameModeName(m))}</span><div class="dev-fixture-btns">` +
      DEV_FIXTURES.map(
        (f) =>
          `<button class="settings-btn" type="button" title="${esc(f.desc)}" onclick="loadDevFixture('${m}','${f.key}')">${esc(f.label)}</button>`,
      ).join("") +
      "</div></div>",
  ).join("");
}
// 7 quick taps on the version label toggle Developer Tools.
(function initDevToolsTap() {
  let taps = 0;
  let last = 0;
  window.addEventListener("DOMContentLoaded", () => {
    renderDevTools();
    const vl = document.getElementById("versionLabel");
    if (!vl) return;
    vl.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) return;
      const now = Date.now();
      taps = now - last > 1500 ? 1 : taps + 1;
      last = now;
      if (taps < DEV_TAP_COUNT) return;
      taps = 0;
      const on = !devToolsEnabled();
      TRStore.setItem(DEV_TOOLS_KEY, on ? "1" : "0");
      renderDevTools();
      showToast(on ? "Developer Tools unlocked (Advanced Settings)" : "Developer Tools hidden");
    });
  });
})();

// ---------------------------------------------------------------------------------------------
// Score race panel (very wide windows)
// ---------------------------------------------------------------------------------------------
// The current top five are drawn in colour and everyone else in grey. A team keeps its colour for
// as long as it stays in the top five, however the order changes: the colour follows the team.
const RACE_TOP = 5;
const raceSlots = new Map(); // team id -> colour slot 0-4

function raceColourSlots(topIds) {
  for (const id of [...raceSlots.keys()]) if (!topIds.includes(id)) raceSlots.delete(id);
  const used = new Set(raceSlots.values());
  for (const id of topIds) {
    if (raceSlots.has(id)) continue;
    let slot = 0;
    while (used.has(slot)) slot++;
    used.add(slot);
    raceSlots.set(id, slot);
  }
  return topIds.map((id) => raceSlots.get(id));
}

// A gridline step of 10, 25, 50, 100... that gives about six lines.
function raceStep(span) {
  return [5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => span / s <= 6) || 1000;
}

function raceSvg(width, height, labels, series, order, slots, partial) {
  const L = 36;
  const R = 30;
  const T = 10;
  const B = 24;
  const n = labels.length;
  const all = series.flatMap((s) => s.pts);
  const step = raceStep(Math.max(10, Math.max(...all) - Math.min(0, ...all)));
  const lo = Math.floor(Math.min(0, ...all) / step) * step;
  const hi = Math.max(lo + step, Math.ceil(Math.max(...all) / step) * step);
  const X = (i) => (n === 1 ? (L + width - R) / 2 : L + ((width - L - R) * i) / (n - 1));
  const Y = (v) => T + (height - T - B) * (1 - (v - lo) / (hi - lo));
  let g = "";
  for (let v = lo; v <= hi; v += step)
    g += `<line class="race-grid" x1="${L}" x2="${width - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  labels.forEach((l, i) => {
    const text = l + (partial && i === n - 1 ? " so far" : "");
    // The end labels are anchored inward so "R4 so far" can't run off the drawing.
    const anchor = n > 1 && i === n - 1 ? "end" : "middle";
    g += `<text x="${anchor === "end" ? X(i) + 12 : X(i)}" y="${height - 6}" text-anchor="${anchor}">${text}</text>`;
  });
  const title = (ti) =>
    `<title>${esc(series[ti].name)}: ${series[ti].pts.map((v, i) => labels[i] + " " + v).join(", ")}</title>`;
  const line = (ti, colour, w, o) => {
    const pts = series[ti].pts.map((v, i) => X(i) + "," + Y(v)).join(" ");
    // The wide invisible polyline is the pointer target: the drawn line alone is too thin to hit.
    return (
      `<polyline class="race-line" points="${pts}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-opacity="${o}" stroke-linejoin="round" stroke-linecap="round"/>` +
      `<polyline class="race-hit" points="${pts}" fill="none" stroke="transparent" stroke-width="12" stroke-linejoin="round" stroke-linecap="round"/>`
    );
  };
  // One group per team, so pointing at any part of it (or its legend entry) highlights all of it.
  const team = (ti, body) => `<g data-race="${ti}">${title(ti)}${body}</g>`;
  order.slice(RACE_TOP).forEach((ti) => (g += team(ti, line(ti, "var(--race-rest)", 1.5, 0.45))));
  const top = order.slice(0, RACE_TOP);
  // Drawn from fifth to first, so the leader's line is on top.
  for (let k = top.length - 1; k >= 0; k--) {
    const ti = top[k];
    const colour = `var(--race-${slots[k] + 1})`;
    const dots = series[ti].pts.map(
      (v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="4.5" fill="${colour}" stroke="var(--bg-card-alt)" stroke-width="2"/>`,
    );
    g += team(ti, line(ti, colour, 2.5, 1) + dots.join(""));
  }
  // Rank numbers at the line ends, spread apart where scores are close.
  let last = -Infinity;
  const ends = top
    .map((ti, k) => ({ k, y: Y(series[ti].pts[n - 1]) }))
    .sort((a, b) => a.y - b.y || a.k - b.k)
    .map((e) => ({ ...e, ly: (last = Math.max(e.y, last + 15)) }));
  ends.forEach((e) => {
    g += `<text class="race-end" x="${X(n - 1) + 12}" y="${e.ly + 4}">${e.k + 1}</text>`;
  });
  return g;
}

function drawRaceChart() {
  const box = document.getElementById("raceChart");
  if (!box || !box.clientWidth || !renderScoreRace.data) return;
  const d = renderScoreRace.data;
  const w = box.clientWidth;
  const h = box.clientHeight;
  box.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(d.alt)}">${raceSvg(w, h, d.labels, d.series, d.order, d.slots, d.partial)}</svg>`;
}

function renderScoreRace() {
  const panel = document.getElementById("racePanel");
  // Hidden below the breakpoint: nothing to draw until the window is wide enough.
  if (!panel || !panel.offsetWidth) return;
  const { labels, series } = progressionData();
  const head = `<h2 class="race-title">Score race</h2>`;
  if (!labels.length) {
    renderScoreRace.data = null;
    panel.innerHTML = head + `<p class="race-sub">Score a question to start the race.</p>`;
    return;
  }
  const order = ranked().map((r) => r.index);
  const top = order.slice(0, RACE_TOP);
  const slots = raceColourSlots(top.map((ti) => gameState.teams[ti].id));
  const progress = roundProgress(labels.length - 1);
  const alt =
    "Line chart of running totals by round. " +
    top.map((ti, k) => `${k + 1}: ${series[ti].name}, ${series[ti].pts.at(-1)} points`).join("; ");
  renderScoreRace.data = { labels, series, order, slots, alt, partial: progress.done < progress.total };
  const legend = top
    .map(
      (ti, k) =>
        `<li><button type="button" data-race="${ti}" onclick="openAudit(${ti})" title="${esc(series[ti].name)}: view team report"><span class="race-key" style="background:var(--race-${slots[k] + 1})" aria-hidden="true"></span><span class="race-rank">${k + 1}</span><span class="race-name">${esc(series[ti].name)}</span><span class="race-pts">${series[ti].pts.at(-1)}</span></button></li>`,
    )
    .join("");
  const rest = order.length - top.length;
  panel.innerHTML =
    head +
    `<p class="race-sub">Running totals by round.${rest ? " Top 5 in colour." : ""}</p>` +
    `<div class="race-chart" id="raceChart"></div>` +
    `<ol class="race-legend">${legend}</ol>` +
    (rest ? `<p class="race-note">Grey lines: the other ${rest} team${rest === 1 ? "" : "s"}. Point at a line to see its team.</p>` : "");
  drawRaceChart();
}

// Highlights one team in both the chart and the legend, or none when ti is null.
function raceHighlight(ti) {
  document.querySelectorAll("#racePanel [data-race]").forEach((el) => {
    el.classList.toggle("race-on", el.dataset.race === ti);
  });
}

// Bound to the panel itself, which survives the re-renders that replace everything inside it.
(function () {
  const panel = document.getElementById("racePanel");
  if (!panel) return;
  const teamAt = (node) => node?.closest?.("[data-race]")?.dataset.race ?? null;
  // Mouse and trackpad only: a finger has no way to move off again, so the highlight would stick.
  panel.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "touch") raceHighlight(teamAt(e.target));
  });
  panel.addEventListener("pointerleave", () => raceHighlight(null));
})();

// Redraws when the panel appears or changes size (window resize, text size).
if (window.ResizeObserver) {
  const racePanelEl = document.getElementById("racePanel");
  let racePanelSize = "";
  if (racePanelEl)
    new ResizeObserver(() => {
      const size = racePanelEl.offsetWidth + "x" + racePanelEl.offsetHeight;
      if (size === racePanelSize) return;
      racePanelSize = size;
      renderScoreRace();
    }).observe(racePanelEl);
}
renderScoreRace();
