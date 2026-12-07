/* ==========================================================================
   js/team-audit.js — TEAM REPORT: the per-team breakdown popup (formerly called Score Audit)  (READ ME FIRST)

   openAudit(ti) shows a modal listing every question a team answered, how many points each was
   worth, and a check of the team's guess against the computed score. buildAudit() assembles the
   HTML; auditQLine / auditOverallStats / auditGuessDiff are its building blocks. Read-only
   except for editAuditName(), which renames the team.
   ========================================================================== */
"use strict";


// ===== TEAM REPORT (formerly "Score Audit") =====
function openAudit(ti) {
  const el = document.getElementById("auditModal");
  if (!el) return;
  el.innerHTML = buildAudit(ti);
  document.getElementById("auditOverlay").classList.add("show");
}
// Pencil next to the name in the Team Report: swaps the name for a text field (Enter / blur saves,
// Esc cancels), then back to plain text.
function editAuditName(ti) {
  const row = document.querySelector("#auditModal .aud-name-row");
  const t = gameState.teams[ti];
  if (!row || !t || row.querySelector("input")) return;
  row.innerHTML = `<input type="text" class="aud-name-input" maxlength="${FIELD_MAX.teamName}" value="${esc(t.name)}" placeholder="Team ${ti + 1}" aria-label="Team name" list="teamNameList" autocomplete="off">`;
  const inp = row.querySelector("input");
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save) setAuditTeamName(ti, inp.value);
    const label = document.querySelector("#auditModal .audit-head");
    if (label) openAudit(ti);
  };
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    else if (e.key === "Escape") {
      e.stopPropagation();
      finish(false);
    }
  });
  inp.addEventListener("blur", () => finish(true));
  inp.focus();
  inp.select();
}
function closeAudit() {
  document.getElementById("auditOverlay").classList.remove("show");
}

// Same guess/diff math as finalResultsRows() (Bonus Item/NJCB stripped out before comparing to
// the guess), just for one team instead of the whole sorted table — shown right under Grand
// Total so the host can see how close the team's pre-game guess landed without leaving the audit.
function auditGuessDiff(ti, score) {
  const t = gameState.teams[ti];
  const bonuses = (t.bonusItem ? 5 : 0) + (t.njcb ? 3 : 0);
  const hasG = !(t.scoreGuess === "" || t.scoreGuess == null);
  const guess = hasG ? parseInt(t.scoreGuess, 10) : null;
  const adjusted = score - bonuses;
  const diff = hasG ? Math.abs(adjusted - guess) : null;
  const diffSign = hasG ? Math.sign(guess - adjusted) : 0;
  const diffTxt =
    diff == null
      ? "—"
      : diffSign > 0
        ? "+" + diff
        : diffSign < 0
          ? "-" + diff
          : diff;
  const guessCell = `<div class="aud-cell"><span class="aud-stat-n">${guess == null ? "—" : guess}</span><span class="aud-stat-pct">Score Guess</span></div>`;
  const diffCell = `<div class="aud-cell"><span class="aud-stat-n">${diffTxt}</span><span class="aud-stat-pct">Diff</span></div>`;
  // No bonuses: just Diff then Score Guess — Adj. Score would equal the raw score, so
  // there's nothing for it to clarify and it's left out entirely, and Grand Total above stays
  // the sole score anchor.
  if (!bonuses) return `<div class="aud-grid aud-grid-2">${diffCell}${guessCell}</div>`;
  // Bonus Item/NJCB collapse into one combined "Diff Adj *" figure instead of separate -5/-3
  // cells, sitting left of Adj. Score so the whole chain (adjustment -> adjusted score ->
  // diff -> guess) reads as a single divided card.
  const adjCell = `<div class="aud-cell aud-stat-wrong"><span class="aud-stat-n">-${bonuses}</span><span class="aud-stat-pct">Diff Adj *</span></div>`;
  const adjustedCell = `<div class="aud-cell"><span class="aud-stat-n">${adjusted}</span><span class="aud-stat-pct">Adj. Score</span></div>`;
  return `<div class="aud-grid aud-grid-4">${adjCell}${adjustedCell}${diffCell}${guessCell}</div>`;
}
// Tally of every question a team has been marked on — the 16 regular Q1-4 x Round 1-4 answers,
// the 4-question Beer Round bonus in Round 1 and Round 3 (rounds.bonus[ti] is a 0-4 count of how
// many of those 4 were correct), and the single Halftime/Final wagers after Round 2/4 — 26
// questions total when every one has been marked. Shown as a correct/incorrect count under the
// Grand Total.
function auditOverallStats(ti) {
  let correct = 0,
    incorrect = 0;
  for (let ri = 0; ri < 4; ri++) {
    for (let qi = 0; qi < 4; qi++) {
      const a = gameState.rounds[ri].questions[qi][ti];
      if (a && a.place !== undefined) {
        // Revolution Rivals: any top-3 place counts as "correct".
        if (a.place > 0) correct++;
        else incorrect++;
      } else if (a && a.wager != null && a.wager !== "" && a.correct != null) {
        if (a.correct) correct++;
        else incorrect++;
      }
    }
    if (hasBonusQ(ri)) {
      const v = gameState.rounds[ri].bonus[ti];
      // A Bonus marked No Answer is not four wrong parts: the team sat it out.
      if (v != null && !bonusNoAnswer(ri, ti)) {
        correct += v;
        incorrect += 4 - v;
      }
    }
  }
  [gameState.wager1[ti], gameState.halftime[ti], gameState.wager3[ti], gameState.finalWager[ti]].forEach(
    (w) => {
      if (w && w.wager != null && w.wager !== "" && w.correct != null) {
        if (w.correct) correct++;
        else incorrect++;
      }
    },
  );
  const total = correct + incorrect;
  if (!total) return "";
  const correctPct = Math.round((correct / total) * 100);
  const incorrectPct = 100 - correctPct;
  return (
    `<div class="aud-grid aud-grid-2">` +
    `<div class="aud-cell aud-stat-correct"><span class="aud-stat-n">${correct}/${total} correct</span><span class="aud-stat-pct">${correctPct}%</span></div>` +
    `<div class="aud-cell aud-stat-wrong"><span class="aud-stat-n">${incorrect}/${total} incorrect</span><span class="aud-stat-pct">${incorrectPct}%</span></div>` +
    `</div>`
  );
}
function auditQLine(ri, qi, ti) {
  const a = gameState.rounds[ri].questions[qi][ti] || {};
  if (a.place !== undefined) {
    // Revolution Rivals: a survey place, not a wager.
    const label = a.place ? "#" + a.place : "Other";
    const p = answerPoints(a);
    const res = p
      ? `<span class="aud-res aud-correct">${CHECK_ICON_SVG} top 3</span>`
      : `<span class="aud-res aud-wrong">${ICON_AUDIT_WRONG} not in top 3</span>`;
    return `<div class="aud-line"><span class="aud-q">Q${qi + 1}</span><span class="aud-wager">${label}</span>${res}<span class="aud-p ${p ? "pos" : "zero"}">${p ? "+" + p : "0"}</span></div>`;
  }
  if (a.noAnswer)
    return `<div class="aud-line"><span class="aud-q">Q${qi + 1}</span><span class="aud-wager">\u2014</span><span class="aud-res aud-noans">No Answer</span><span class="aud-p zero">0</span></div>`;
  const hasW = a.wager !== undefined,
    hasR = a.correct !== undefined;
  let res, pts, pcls;
  if (!hasW) {
    res = '<span class="aud-res aud-none">no wager placed</span>';
    pts = "\u2014";
    pcls = "none";
  } else if (!hasR) {
    res =
      '<span class="aud-res aud-pending">wager ' +
      a.wager +
      " \u2014 not marked</span>";
    pts = "\u2014";
    pcls = "none";
  } else if (a.correct) {
    res = `<span class="aud-res aud-correct">${CHECK_ICON_SVG} correct</span>`;
    pts = "+" + a.wager;
    pcls = "pos";
  } else {
    res = `<span class="aud-res aud-wrong">${ICON_AUDIT_WRONG} incorrect</span>`;
    pts = "0";
    pcls = "zero";
  }
  const wtxt = hasW ? "wager " + a.wager : "\u2014";
  return `<div class="aud-line"><span class="aud-q">Q${qi + 1}</span><span class="aud-wager">${wtxt}</span>${res}<span class="aud-p ${pcls}">${pts}</span></div>`;
}

function buildAudit(ti) {
  const t = gameState.teams[ti];
  if (!t) return "";
  const name = esc(t.name || "Team " + (ti + 1));
  const rm = rankMap();
  const rank = rm[ti];
  // Header order: what this is (eyebrow) -> who (name, rename, Paused pill) -> where they stand (rank)
  // -> the game it belongs to (mode / venue / quiz). Used to be one run-on "Team Report - mode - rank -
  // venue - quiz" line under the name, which buried the rank among the context.
  const metaBits = [gameModeName(), isoToPretty(gameState.meta.date), isTheme() ? esc((gameState.meta.themeName || "").trim()) : "", esc(gameState.meta.location || ""), gameState.meta.quizId ? "Quiz " + esc(gameState.meta.quizId) : ""].filter(Boolean);
  let h = `<div class="audit-head"><h2><span class="aud-eyebrow">Team Report</span><span class="aud-name-row"><span class="aud-name" id="audName">${name}</span><button type="button" class="aud-edit-btn" onclick="editAuditName(${ti})" title="Rename this team" aria-label="Rename this team">${ICON_PENCIL}</button>${pausedMark(ti)}</span><span class="aud-sub"><span class="aud-rank">Rank #${rank} <span class="aud-rank-of">of ${gameState.teams.length}</span></span>${metaBits.map((m) => `<span class="aud-dot" aria-hidden="true">\u00B7</span><span class="aud-meta">${m}</span>`).join("")}</span>${prizeLineHtml(rank, ti) ? `<span class="aud-prizes">${prizeLineHtml(rank, ti)}</span>` : ""}</h2><button class="audit-close" onclick="closeAudit()" aria-label="Close" title="Close">${X_ICON_SVG}</button></div>`;
  h += `<div class="audit-body">`;

  let run = 0;
  function roundBlock(ri, label, colorCls) {
    let b = `<div class="aud-round"><div class="aud-round-h"><span class="round-label ${colorCls}">${label}</span><span style="color:var(--text-muted);font-weight:400;font-size:max(12px,.68rem);letter-spacing:0;text-transform:none">wagers ${roundWagers(ri).join(", ")}</span></div>`;
    for (let qi = 0; qi < 4; qi++) b += auditQLine(ri, qi, ti);
    if (hasBonusQ(ri)) {
      const v = gameState.rounds[ri].bonus[ti];
      let res, pts, pcls;
      if (bonusNoAnswer(ri, ti)) {
        res = '<span class="aud-res aud-noans">No Answer</span>';
        pts = "0";
        pcls = "zero";
      } else if (v == null) {
        res = '<span class="aud-res aud-none">not marked</span>';
        pts = "\u2014";
        pcls = "none";
      } else if (v > 0) {
        res = `<span class="aud-res aud-correct">${CHECK_ICON_SVG} ${v} of 4 correct</span>`;
        pts = "+" + v * 5;
        pcls = "pos";
      } else {
        res = `<span class="aud-res aud-wrong">${ICON_AUDIT_WRONG} 0 of 4 correct</span>`;
        pts = "0";
        pcls = "zero";
      }
      b += `<div class="aud-line"><span class="aud-q">B</span><span class="aud-wager">bonus \u00D75</span>${res}<span class="aud-p ${pcls}">${pts}</span></div>`;
    }
    const sub = roundSub(ti, ri);
    run += sub;
    b += `<div class="aud-subline"><span class="asl-row"><span class="lbl">Subtotal</span><span class="sub">${sub}</span></span><span class="asl-row"><span class="lbl">total so far</span><span class="run">${run}</span></span></div>`;
    return b + `</div>`;
  }
  function wagerBlock(data, label, colorCls, maxTxt, skipSub) {
    const w =
      data && data.wager != null && data.wager !== "" ? +data.wager : null;
    let res, pts, pcls;
    if (data && data.noAnswer) {
      res = '<span class="aud-res aud-noans">No Answer</span>';
      pts = "0";
      pcls = "zero";
    } else if (w == null) {
      res = '<span class="aud-res aud-none">no wager placed</span>';
      pts = "\u2014";
      pcls = "none";
    } else if (data.correct == null) {
      res =
        '<span class="aud-res aud-pending">wager ' +
        w +
        " \u2014 not marked</span>";
      pts = "\u2014";
      pcls = "none";
    } else if (data.correct) {
      res = `<span class="aud-res aud-correct">${CHECK_ICON_SVG} correct</span>`;
      pts = "+" + w;
      pcls = "pos";
    } else {
      res = `<span class="aud-res aud-wrong">${ICON_AUDIT_WRONG} incorrect</span>`;
      pts = "\u2212" + w;
      pcls = "neg";
    }
    const p = w != null && data.correct != null ? (data.correct ? w : -w) : 0;
    run += p;
    let b = `<div class="aud-round"><div class="aud-round-h"><span class="round-label ${colorCls}">${label}</span><span style="color:var(--text-muted);font-weight:400;font-size:max(12px,.68rem);letter-spacing:0;text-transform:none">${maxTxt}</span></div>`;
    b += `<div class="aud-line"><span class="aud-q">\u2605</span><span class="aud-wager">${w != null ? "wager " + w : "\u2014"}</span>${res}<span class="aud-p ${pcls}">${pts}</span></div>`;
    // Final Wager's own running total always equals Grand Total (nothing scores after it), which
    // sits right below in its own callout \u2014 showing it again here would just repeat that number.
    if (!skipSub)
      b += `<div class="aud-subline"><span class="asl-row"><span class="lbl">after ${label}</span></span><span class="asl-row"><span class="lbl">total so far</span><span class="run">${run}</span></span></div>`;
    return b + `</div>`;
  }

  // Extras \u2014 bonus item and NJCB card are checked in before the game starts, so show them
  // first; the running "total so far" in every later block includes them from the start.
  // No value in the leading .aud-q cell the way scored rows carry a question number: the points
  // are already stated at the end of the row, and printing "+5" at both ends of a two-item line
  // just said the same thing twice. The label carries no verb for the same reason \u2014 "Bonus
  // item" and "NJCB Member Card" are the things being scored, and "brought"/"shown" only restated
  // that they are present, which the row's existence and its points already say.
  const item = t.bonusItem ? 5 : 0,
    nj = t.njcb ? 3 : 0,
    adj = t.adjustment || 0;
  if (item || nj || adj) {
    h += `<div class="aud-round"><div class="aud-round-h"><span class="round-label rl-3">Extras</span></div>`;
    if (item)
      h += `<div class="aud-line"><span class="aud-res aud-correct">Bonus item</span><span class="aud-p pos">+5</span></div>`;
    if (nj)
      h += `<div class="aud-line"><span class="aud-res aud-correct">NJCB Member Card</span><span class="aud-p pos">+3</span></div>`;
    if (adj)
      h += `<div class="aud-line"><span class="aud-res">Manual adjustment</span><span class="aud-p ${adj > 0 ? "pos" : "neg"}">${adj > 0 ? "+" : ""}${adj}</span></div>`;
    const extrasSub = item + nj + adj;
    run += extrasSub;
    // Subtotal only, no "total so far" — Extras is rendered before Round 1, so at this point the
    // two are the same number and printing both would state it twice. Same reason the Final
    // Wager block skips its own running total. The block itself only renders when the team has
    // extras at all, so this line never appears as a lone 0.
    h += `<div class="aud-subline"><span class="asl-row"><span class="lbl">Subtotal</span><span class="sub">${extrasSub}</span></span></div>`;
    h += `</div>`;
  }

  // Two-column desktop layout: column 1 runs through Halftime Bonus, column 2 picks up at
  // Round 3 \u2014 Grand Total and everything after it (Guess/Diff, overall stats, note) stays
  // full-width below both columns rather than living inside either one.
  let col1, col2;
  if (isTune() || isRivals()) {
    // Name That Tune (and Revolution Rivals, whose Q5 is a wager on the #1 answer): four rounds, each headed with what it asks for and closed by its Q5 wager
    // (Round 1 / 2 / 3 / 4 wagers cap at 5 / 10 / 15 / 20).
    col1 = roundBlock(0, roundTitle(0), "rl-1");
    col1 += wagerBlock(gameState.wager1[ti], "Round 1 Wager", "rl-1", "win or lose, 1\u20135");
    col1 += roundBlock(1, roundTitle(1), "rl-2");
    col1 += wagerBlock(gameState.halftime[ti], "Round 2 Wager", "rl-2", "win or lose, 1\u201310");
    col2 = roundBlock(2, roundTitle(2), "rl-3");
    col2 += wagerBlock(gameState.wager3[ti], "Round 3 Wager", "rl-3", "win or lose, 1\u201315");
    col2 += roundBlock(3, roundTitle(3), "rl-4");
    col2 += wagerBlock(gameState.finalWager[ti], "Round 4 Wager", "rl-4", "win or lose, 1\u201320", true);
  } else if (isTheme()) {
    // Theme Night: three rounds, each closed by its Q5 wager (Round 1 / 2 / 3 wagers cap at 5 / 10 / 20).
    col1 = roundBlock(0, "Round 1", "rl-1");
    col1 += wagerBlock(gameState.wager1[ti], "Round 1 Wager", "rl-1", "win or lose, 1\u20135");
    col1 += roundBlock(1, "Round 2", "rl-2");
    col1 += wagerBlock(gameState.halftime[ti], "Round 2 Wager", "rl-2", "win or lose, 1\u201310");
    col2 = roundBlock(2, "Round 3", "rl-3");
    col2 += wagerBlock(gameState.finalWager[ti], "Round 3 Wager", "rl-3", "win or lose, 1\u201320", true);
  } else {
    col1 = roundBlock(0, "Round 1", "rl-1");
    col1 += roundBlock(1, "Round 2", "rl-2");
    col1 += wagerBlock(
      gameState.halftime[ti],
      "Halftime Bonus",
      "rl-2",
      "win or lose, 1\u201310",
    );
    col2 = roundBlock(2, "Round 3", "rl-3");
    col2 += roundBlock(3, "Round 4", "rl-4");
    col2 += wagerBlock(
      gameState.finalWager[ti],
      "Final Wager",
      "rl-4",
      "win or lose, 1\u201320",
      true,
    );
  }
  h += `<div class="aud-columns"><div class="aud-col">${col1}</div><div class="aud-col">${col2}</div></div>`;

  const gt = grandTotal(ti);
  h += `<div class="aud-total"><span>Grand Total</span><span class="val">${gt}</span></div>`;
  h += auditGuessDiff(ti, gt);
  h += auditOverallStats(ti);
  if (run !== gt)
    h += `<div class="aud-note">Note: running figure (${run}) and grand total (${gt}) differ \u2014 if you see this, take a screenshot.</div>`;
  else {
    // Only define the terms this team's report actually shows. auditGuessDiff() renders the
    // "Diff Adj *" and "Adj. Score" cells (and Diff is then measured off Adj. Score) only when the
    // team has Bonus Item and/or NJCB points to strip back out — a manual adjustment alone
    // doesn't. For a team with no bonuses those cells, and the * footnote, never appear, so their
    // definitions are left out rather than explaining a figure that isn't on screen.
    const hasBonuses = !!(item || nj);
    let note =
      "Each round shows that question's wager, whether it was marked correct or incorrect, and the team's running score. To fix a wrong wager, close this and tap the wager button in the round itself. </br> </br>";
    if (hasBonuses)
      note +=
        "<strong>Diff Adj (Difference Adjustment)</strong> is the Bonuses coming back off — Bonus Item (+5) and NJCB (+3). </br><strong>Adj. Score (Adjusted Score)</strong> is the Grand Total with those stripped out. </br>";
    note +=
      "<strong>Diff</strong> is " +
      (hasBonuses ? "Adj. Score" : "the Grand Total") +
      " measured against the team's Score Guess. A plus (+) means they guessed high, a minus (−) means they guessed low, and 0 means they called it exactly.";
    if (hasBonuses)
      note +=
        " </br> </br>* Every team's guess is compared on the same bonus-free footing, which is why the bonuses come off before the guess is scored.";
    h += `<div class="aud-note">${note}</div>`;
  }
  h += `</div>`;
  return h;
}