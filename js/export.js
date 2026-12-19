/* ==========================================================================
   js/export.js — EXPORT: the PDF scoresheet  (READ ME FIRST)

   jsPDF is big, so it loads lazily: loadExportLibs() fetches it only the first time someone
   clicks an export button.
     - buildRows()/expCols(): flatten gameState into table rows/columns.
     - exportPDF(): draws the whole scoresheet with jsPDF (very long; mostly layout coordinates).
   ========================================================================== */
"use strict";

// Export library — jsPDF (412KB) — is only ever touched by the PDF button, something most
// visits never click. index.html no longer loads them as blocking <script> tags; this loads
// each exactly once, on first actual use, as a real classic <script> (so it lands in the same
// shared global scope every other file here does, same as if it had always been on the page —
// see index.html's own comment on that), and caches the in-flight/settled promise so a second
// export in the same session doesn't refetch anything. A failed load (offline, blocked) clears
// the cached promise rather than poisoning it forever, so a later retry gets a fresh attempt.
const EXPORT_LIB_SRCS = [
  "js/vendor/jspdf.min.js",
];
let exportLibsPromise = null;
function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load " + src));
    document.head.appendChild(s);
  });
}
function loadExportLibs() {
  if (!exportLibsPromise) {
    exportLibsPromise = Promise.all(EXPORT_LIB_SRCS.map(loadScriptOnce)).catch(
      (err) => {
        exportLibsPromise = null;
        throw err;
      },
    );
  }
  return exportLibsPromise;
}

function buildRows() {
  const rm = rankMap();
  return gameState.teams.map((team, ti) => {
    const r = {};
    r.Date = isoToMDY(gameState.meta.date);
    r.Location = gameState.meta.location;
    r.QuizID = gameState.meta.quizId;
    r.BonusItemDesc = gameState.meta.bonusItem || "";
    r.TeamName = team.name;
    r.ScoreGuess = team.scoreGuess;
    r.BonusItem = team.bonusItem ? 1 : 0;
    r.NJCB = team.njcb ? 1 : 0;
    for (let qi = 0; qi < 4; qi++) {
      const a = gameState.rounds[0].questions[qi][ti] || {};
      r["R1Q" + (qi + 1) + "Wager"] = a.wager != null ? a.wager : "";
      if (isRivals()) r["R1Q" + (qi + 1) + "Place"] = a.place != null ? a.place : "";
      r["R1Q" + (qi + 1) + "Correct"] =
        a.correct != null ? (a.correct ? 1 : 0) : "";
    }
    const b1 = gameState.rounds[0].bonus[ti];
    r.R1BonusCount = b1 != null ? b1 : "";
    r.R1BonusPts = b1 != null ? b1 * 5 : "";
    r.R1Subtotal = roundSub(ti, 0);
    const ht = gameState.halftime[ti] || {};
    r.HalftimeWager = ht.wager != null && ht.wager !== "" ? ht.wager : "";
    r.HalftimeCorrect = ht.correct != null ? (ht.correct ? 1 : 0) : "";
    r.HalfTimePts = htPts(ti);
    for (let qi = 0; qi < 4; qi++) {
      const a = gameState.rounds[1].questions[qi][ti] || {};
      r["R2Q" + (qi + 1) + "Wager"] = a.wager != null ? a.wager : "";
      if (isRivals()) r["R2Q" + (qi + 1) + "Place"] = a.place != null ? a.place : "";
      r["R2Q" + (qi + 1) + "Correct"] =
        a.correct != null ? (a.correct ? 1 : 0) : "";
    }
    r.R2Subtotal = roundSub(ti, 1);
    for (let qi = 0; qi < 4; qi++) {
      const a = gameState.rounds[2].questions[qi][ti] || {};
      r["R3Q" + (qi + 1) + "Wager"] = a.wager != null ? a.wager : "";
      if (isRivals()) r["R3Q" + (qi + 1) + "Place"] = a.place != null ? a.place : "";
      r["R3Q" + (qi + 1) + "Correct"] =
        a.correct != null ? (a.correct ? 1 : 0) : "";
    }
    const b3 = gameState.rounds[2].bonus[ti];
    r.R3BonusCount = b3 != null ? b3 : "";
    r.R3BonusPts = b3 != null ? b3 * 5 : "";
    r.R3Subtotal = roundSub(ti, 2);
    const fw = gameState.finalWager[ti] || {};
    r.FinalWager = fw.wager != null && fw.wager !== "" ? fw.wager : "";
    r.FinalWagerCorrect = fw.correct != null ? (fw.correct ? 1 : 0) : "";
    r.FinalWagerPts = fwPts(ti);
    for (let qi = 0; qi < 4; qi++) {
      const a = gameState.rounds[3].questions[qi][ti] || {};
      r["R4Q" + (qi + 1) + "Wager"] = a.wager != null ? a.wager : "";
      if (isRivals()) r["R4Q" + (qi + 1) + "Place"] = a.place != null ? a.place : "";
      r["R4Q" + (qi + 1) + "Correct"] =
        a.correct != null ? (a.correct ? 1 : 0) : "";
    }
    r.R4Subtotal = roundSub(ti, 3);
    r.Adjustment = team.adjustment || 0;
    r.GrandTotal = grandTotal(ti);
    r.Rank = rm[ti];
    return r;
  });
}
function expCols() {
  const cols = [
    "Date",
    "Location",
    "QuizID",
    "BonusItemDesc",
    "TeamName",
    "ScoreGuess",
    "BonusItem",
    "NJCB",
    "R1Q1Wager",
    "R1Q1Correct",
    "R1Q2Wager",
    "R1Q2Correct",
    "R1Q3Wager",
    "R1Q3Correct",
    "R1Q4Wager",
    "R1Q4Correct",
    "R1BonusCount",
    "R1BonusPts",
    "R1Subtotal",
    "HalftimeWager",
    "HalftimeCorrect",
    "HalfTimePts",
    "R2Q1Wager",
    "R2Q1Correct",
    "R2Q2Wager",
    "R2Q2Correct",
    "R2Q3Wager",
    "R2Q3Correct",
    "R2Q4Wager",
    "R2Q4Correct",
    "R2Subtotal",
    "R3Q1Wager",
    "R3Q1Correct",
    "R3Q2Wager",
    "R3Q2Correct",
    "R3Q3Wager",
    "R3Q3Correct",
    "R3Q4Wager",
    "R3Q4Correct",
    "R3BonusCount",
    "R3BonusPts",
    "R3Subtotal",
    "FinalWager",
    "FinalWagerCorrect",
    "FinalWagerPts",
    "R4Q1Wager",
    "R4Q1Correct",
    "R4Q2Wager",
    "R4Q2Correct",
    "R4Q3Wager",
    "R4Q3Correct",
    "R4Q4Wager",
    "R4Q4Correct",
    "R4Subtotal",
    "Adjustment",
    "GrandTotal",
    "Rank",
  ];
  // Revolution Rivals: each Q1-4 also exports the survey place (1 / 2 / 3 / 0 = other).
  return isRivals() ? cols.flatMap((c) => (/^R\dQ\dCorrect$/.test(c) ? [c, c.replace("Correct", "Place")] : [c])) : cols;
}

// Per-team totals for the PDF (entry order in `rec`, ranked order in `standings`). Pulled out of
// exportPDF() so a test can check them against grandTotal(): the PDF once left the manual
// adjustment out of every running total and broke ties by entry order instead of guess closeness.
function pdfScoreRecords() {
  const teams = gameState.teams,
    N = teams.length;
  const TRIV_WAGERS = isTheme()
    ? [...THEME_ROUND_WAGERS, []]
    : [
        [1, 2, 3, 4],
        [1, 3, 5, 7],
        [2, 4, 6, 8],
        [3, 6, 9, 12],
      ];

  // ---- per-entry computed totals (entry order) ----
  const qpts = (ri, t) => {
    const out = [];
    const ws = TRIV_WAGERS[ri];
    for (let k = 0; k < 4; k++) {
      const W = ws[k];
      let p = 0;
      const qq = gameState.rounds[ri].questions;
      if (isRivals()) {
        out.push(answerPoints(qq[k][t]));
        continue;
      }
      for (let qi = 0; qi < 4; qi++) {
        const a = qq[qi][t];
        if (a && a.wager === W) {
          p = a.correct === true ? W : 0;
          break;
        }
      }
      out.push(p);
    }
    return out;
  };
  const rec = [];
  for (let t = 0; t < N; t++) {
    const tm = teams[t];
    const r1 = qpts(0, t),
      r2 = qpts(1, t),
      r3 = qpts(2, t),
      r4 = isTheme() ? [0, 0, 0, 0] : qpts(3, t); // Theme Night has no Round 4; leftover data never counts
    const theme = isTheme(),
      q5 = hasQ5Wagers();
    const r1b = q5 ? w1Pts(t) : (gameState.rounds[0].bonus[t] || 0) * 5,
      r3b = theme ? fwPts(t) : isTune() || isRivals() ? w3Pts(t) : (gameState.rounds[2].bonus[t] || 0) * 5;
    const ht = htPts(t),
      fw = theme ? 0 : fwPts(t);
    const njcb3 = tm.njcb ? 3 : 0,
      item5 = tm.bonusItem ? 5 : 0;
    const sum = (a) => a[0] + a[1] + a[2] + a[3];
    const adj = parseInt(tm.adjustment, 10) || 0; // manual +/- points, counted like grandTotal() does
    const tK = njcb3 + adj + item5 + sum(r1) + r1b;
    const tP = tK + sum(r2);
    const tR = tP + ht;
    const tY = tR + sum(r3) + r3b;
    const tAD = tY + sum(r4);
    const tAF = tAD + fw;
    const guess =
      tm.scoreGuess === "" || tm.scoreGuess == null
        ? 0
        : parseInt(tm.scoreGuess, 10);
    rec.push({
      num: t + 1,
      name: tm.name || "Team " + (t + 1),
      craft: !!tm.craftPrize,
      njcb3,
      adj,
      item5,
      r1,
      r2,
      r3,
      r4,
      r1b,
      r3b,
      ht,
      fw,
      tK,
      tP,
      tR,
      sub1: tK - r1b,
      sub3: tR + sum(r3),
      tY,
      tAD,
      fw2: fw,
      tAF,
      guess,
      tAH: tAF - njcb3 - item5 - guess,
    });
  }
  // Same order as the sidebar and Final Results: total, then closest guess, then entry order.
  const standings = ranked().map((r) => rec[r.index]);
  return { rec, standings };
}

async function exportPDF() {
  rememberTeamNames();
  try {
    await loadExportLibs();
    if (typeof window.jspdf === "undefined" || !window.jspdf.jsPDF) {
      appAlert("PDF library not loaded — cannot build PDF.");
      return;
    }
    if (!gameState.teams || !gameState.teams.length) {
      appAlert("No teams yet — nothing to export.");
      return;
    }
    const { jsPDF } = window.jspdf;
    // Text colors below are chosen for >=4.5:1 contrast (WCAG AA, normal text) against both
    // their cell's base background and its zebra-striped (darkened) variant — darkening a
    // light background actually *reduces* contrast against dark text (it moves the
    // background's luminance closer to the text's), so the striped variant is the binding
    // constraint and was checked explicitly for every color pair, not assumed to be safe.
    // The Sub/Diff red (8B0000) and the Round 2/3/4 header colors were also run through
    // protanopia/deuteranopia/tritanopia simulation to confirm they hold up for colorblind
    // readers, not just for typical color vision.
    const SPEC = [
      {
        w: 16,
        k: "rownum",
        df: "DCE6F2",
        dc: "000000",
        b: true,
        l4: "#",
        a: "C",
      },
      {
        w: 150,
        k: "teamname",
        df: "DCE6F2",
        dc: "000000",
        b: true,
        l4: "Team Name",
        a: "L",
      },
      {
        w: 32,
        k: "njcb3",
        df: "F2DCDB",
        dc: "6B2E12",
        b: false,
        l4: "CB=3",
        a: "C",
      },
      {
        w: 30,
        k: "item5",
        df: "CCC1DA",
        dc: "3E2352",
        b: false,
        l4: "B=5",
        a: "C",
      },
      {
        w: 20,
        k: "r1q0",
        df: "FFFFFF",
        dc: "000000",
        b: true,
        l4: "1",
        a: "C",
      },
      {
        w: 20,
        k: "r1q1",
        df: "FFFFFF",
        dc: "000000",
        b: true,
        l4: "2",
        a: "C",
      },
      {
        w: 20,
        k: "r1q2",
        df: "FFFFFF",
        dc: "000000",
        b: true,
        l4: "3",
        a: "C",
      },
      {
        w: 20,
        k: "r1q3",
        df: "FFFFFF",
        dc: "000000",
        b: true,
        l4: "4",
        a: "C",
      },
      {
        w: 26,
        k: "r1bonus",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "Bonus",
        a: "C",
      },
      {
        w: 34,
        k: "tK",
        df: "FFC000",
        dc: "000000",
        b: true,
        l4: "Total",
        a: "C",
      },
      {
        w: 20,
        k: "r2q0",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "1",
        a: "C",
      },
      {
        w: 20,
        k: "r2q1",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "3",
        a: "C",
      },
      {
        w: 20,
        k: "r2q2",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "5",
        a: "C",
      },
      {
        w: 20,
        k: "r2q3",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "7",
        a: "C",
      },
      {
        w: 28,
        k: "tP",
        df: "EFEFEF",
        dc: "8B0000",
        b: true,
        l4: "Sub",
        a: "C",
      },
      {
        w: 40,
        k: "htpts",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "HT 1-10",
        a: "C",
      },
      {
        w: 34,
        k: "tR",
        df: "FFC000",
        dc: "000000",
        b: true,
        l4: "Total",
        a: "C",
      },
      {
        w: 20,
        k: "r3q0",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "2",
        a: "C",
      },
      {
        w: 20,
        k: "r3q1",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "4",
        a: "C",
      },
      {
        w: 20,
        k: "r3q2",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "6",
        a: "C",
      },
      {
        w: 20,
        k: "r3q3",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "8",
        a: "C",
      },
      {
        w: 26,
        k: "r3bonus",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "Bonus",
        a: "C",
      },
      {
        w: 34,
        k: "tY",
        df: "FFC000",
        dc: "000000",
        b: true,
        l4: "Total",
        a: "C",
      },
      {
        w: 20,
        k: "r4q0",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "3",
        a: "C",
      },
      {
        w: 20,
        k: "r4q1",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "6",
        a: "C",
      },
      {
        w: 20,
        k: "r4q2",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "9",
        a: "C",
      },
      {
        w: 22,
        k: "r4q3",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "12",
        a: "C",
      },
      {
        w: 28,
        k: "tAD",
        df: "EFEFEF",
        dc: "8B0000",
        b: true,
        l4: "Sub",
        a: "C",
      },
      {
        w: 46,
        k: "fwpts",
        df: "DCE6F2",
        dc: "000000",
        b: false,
        l4: "Final 1-20",
        a: "C",
      },
      {
        w: 34,
        k: "tAF",
        df: "FFC000",
        dc: "000000",
        b: true,
        l4: "Final",
        a: "C",
      },
    ];
    // group header row: [startIdx,endIdx,label,fillhex,fonthex] — only the 4 rounds get a
    // colored band; the id columns (#, Team Name, CB=3, B=5) stay blank above.
    // Round 2/3/4 use pastel tints of the Okabe-Ito colorblind-safe palette (bluish-green /
    // reddish-purple / vermillion) instead of hues that only differ in lightness — simulating
    // protanopia/deuteranopia/tritanopia on the old purple/rose/olive set showed them collapsing
    // to a worst-case RGB distance of ~34 (barely distinguishable); this set holds ~69 worst-case,
    // roughly double the separation, while every band still hits AAA (>=10:1) with black text.
    const GROUPS = [
      [4, 9, "Round 1", "FFC000", "000000"],
      [10, 16, "Round 2", "73CAB2", "000000"],
      [17, 22, "Round 3", "E3B5CF", "000000"],
      [23, 29, "Round 4", "E8A673", "000000"],
    ];
    // Theme Night has three rounds and no Round 4 / Final columns: each round's Q5 wager takes
    // the slot Regular uses for that round's bonus / halftime net points (r1bonus, htpts,
    // r3bonus), and the Round 4 columns drop out, so the same table serves both modes.
    if (isTheme()) {
      // r3's own running total (tY), r4q0-3, tAD, fwpts all go: with no Round 4, tY and the
      // final total (tAF, "Final") are always the same number, so only the latter stays.
      SPEC.splice(22, 7);
      GROUPS.splice(3, 1);
      // Every round gets a Sub (running total after Q1-4, before the Q5 wager) like Round 2
      // already has: Round 1 and Round 3 gain one just before their wager column.
      const subCol = (k) => ({ w: 28, k, df: "EFEFEF", dc: "8B0000", b: true, l4: "Sub", a: "C" });
      SPEC.splice(SPEC.findIndex((c) => c.k === "r1bonus"), 0, subCol("tS1"));
      SPEC.splice(SPEC.findIndex((c) => c.k === "r3bonus"), 0, subCol("tS3"));
      const ix = (k) => SPEC.findIndex((c) => c.k === k);
      GROUPS[0][0] = ix("r1q0");
      GROUPS[0][1] = ix("tK");
      GROUPS[1][0] = ix("r2q0");
      GROUPS[1][1] = ix("tR");
      GROUPS[2][0] = ix("r3q0");
      GROUPS[2][1] = ix("tAF"); // Round 3 band spans through Final
      THEME_ROUND_WAGERS[1].forEach((w, i) => (SPEC.find((c) => c.k === "r2q" + i).l4 = String(w)));
      THEME_ROUND_WAGERS[2].forEach((w, i) => (SPEC.find((c) => c.k === "r3q" + i).l4 = String(w)));
      SPEC.find((c) => c.k === "r1bonus").l4 = "W 1-5";
      SPEC.find((c) => c.k === "htpts").l4 = "W 1-10";
      SPEC.find((c) => c.k === "r3bonus").l4 = "W 1-20";
    }
    // Name That Tune keeps Regular's four rounds and point budgets, but every round ends in a Q5
    // wager: Round 1 / Round 3's 4-part bonus slots (r1bonus, r3bonus) carry those wagers, the
    // halftime / final slots carry Rounds 2 and 4, and Rounds 1 and 3 gain a Sub just before their
    // wager like Round 2 and 4 already have. Bands are headed with what the round asks for.
    if (isTune() || isRivals()) {
      const subCol = (k) => ({ w: 28, k, df: "EFEFEF", dc: "8B0000", b: true, l4: "Sub", a: "C" });
      SPEC.splice(SPEC.findIndex((c) => c.k === "r1bonus"), 0, subCol("tS1"));
      SPEC.splice(SPEC.findIndex((c) => c.k === "r3bonus"), 0, subCol("tS3"));
      const ix = (k) => SPEC.findIndex((c) => c.k === k);
      GROUPS[0][0] = ix("r1q0");
      GROUPS[0][1] = ix("tK");
      GROUPS[1][0] = ix("r2q0");
      GROUPS[1][1] = ix("tR");
      GROUPS[2][0] = ix("r3q0");
      GROUPS[2][1] = ix("tY");
      GROUPS[3][0] = ix("r4q0");
      GROUPS[3][1] = ix("tAF");
      GROUPS.forEach((g, ri) => (g[2] = roundTitle(ri)));
      // Revolution Rivals: the Q1-4 columns hold place points, so head them Q1-Q4 (the cells
      // below show 10 / 7 / 4 / 0), not wager values.
      if (isRivals())
        for (let ri = 0; ri < 4; ri++)
          for (let k = 0; k < 4; k++) SPEC.find((c) => c.k === "r" + (ri + 1) + "q" + k).l4 = "Q" + (k + 1);
      SPEC.find((c) => c.k === "r1bonus").l4 = "W 1-5";
      SPEC.find((c) => c.k === "htpts").l4 = "W 1-10";
      SPEC.find((c) => c.k === "r3bonus").l4 = "W 1-15";
      SPEC.find((c) => c.k === "fwpts").l4 = "W 1-20";
    }

    function hx(h) {
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
      ];
    }

    // Theme Night: the header GAME field shows just the theme ("Simpsons"; falls back to "Theme
    // Night" if no theme is named) while the Standings title keeps mode + theme
    // ("Theme Night - Simpsons").
    const pdfModeLabel = () =>
      gameModeName() + (isTheme() && (gameState.meta.themeName || "").trim() ? " - " + gameState.meta.themeName.trim() : "");
    const pdfGameLabel = () =>
      (isTheme() && (gameState.meta.themeName || "").trim()) || gameModeName();
    const doc = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a4",
    });
    const PW = doc.internal.pageSize.getWidth(),
      PH = doc.internal.pageSize.getHeight();
    const M = 24,
      usableW = PW - M * 2,
      pageBottom = PH - M;
    const teams = gameState.teams,
      N = teams.length;

    const { rec, standings } = pdfScoreRecords();

    // ---- value getter by kind for entry-row t ----
    const val = (k, t) => {
      const r = rec[t];
      switch (k) {
        case "rownum":
          return String(t + 1);
        case "teamname":
          return r.name;
        case "njcb3":
          // The CB column also carries the manual adjustment.
          return String(r.njcb3 + r.adj);
        case "item5":
          return String(r.item5);
        case "r1q0":
          return String(r.r1[0]);
        case "r1q1":
          return String(r.r1[1]);
        case "r1q2":
          return String(r.r1[2]);
        case "r1q3":
          return String(r.r1[3]);
        case "r1bonus":
          return String(r.r1b);
        case "tK":
          return String(r.tK);
        case "r2q0":
          return String(r.r2[0]);
        case "r2q1":
          return String(r.r2[1]);
        case "r2q2":
          return String(r.r2[2]);
        case "r2q3":
          return String(r.r2[3]);
        case "tS1":
          return String(r.sub1);
        case "tS3":
          return String(r.sub3);
        case "tP":
          return String(r.tP);
        case "htpts":
          return String(r.ht);
        case "tR":
          return String(r.tR);
        case "r3q0":
          return String(r.r3[0]);
        case "r3q1":
          return String(r.r3[1]);
        case "r3q2":
          return String(r.r3[2]);
        case "r3q3":
          return String(r.r3[3]);
        case "r3bonus":
          return String(r.r3b);
        case "tY":
          return String(r.tY);
        case "r4q0":
          return String(r.r4[0]);
        case "r4q1":
          return String(r.r4[1]);
        case "r4q2":
          return String(r.r4[2]);
        case "r4q3":
          return String(r.r4[3]);
        case "tAD":
          return String(r.tAD);
        case "fwpts":
          return String(r.fw);
        case "tAF":
          return String(r.tAF);
      }
      return "";
    };

    // ---- column x positions scaled to fit width ----
    const totalUnits = SPEC.reduce((a, c) => a + c.w, 0);
    const scale = usableW / totalUnits;
    const cw = SPEC.map((c) => c.w * scale);
    const cx = [];
    let acc = M;
    cw.forEach((w) => {
      cx.push(acc);
      acc += w;
    });

    // Subtle zebra striping: darkens a cell's own background by 10% on alternating rows.
    // Darkening a light background only ever raises contrast for the dark text drawn on
    // top of it, so every text/background pair already at AA on the base color stays at
    // (or above) AA once striped — verified against every color used in this table.
    const ZEBRA_FACTOR = 0.9;
    const darken = (hexcolor) => {
      const c = hx(hexcolor);
      return c
        .map((v) => Math.max(0, Math.round(v * ZEBRA_FACTOR)))
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();
    };
    const setFill = (h) => {
      const c = hx(h);
      doc.setFillColor(c[0], c[1], c[2]);
    };
    const setText = (h) => {
      const c = hx(h);
      doc.setTextColor(c[0], c[1], c[2]);
    };
    const fitFs = (txt, wpx, base) => {
      let fs = base;
      doc.setFontSize(fs);
      while (fs > 3 && doc.getTextWidth(txt) > wpx - 2) {
        fs -= 0.25;
        doc.setFontSize(fs);
      }
      return fs;
    };
    const cellText = (txt, ix, yTop, h, fontHex, bold, base, alignL) => {
      if (txt === "") return;
      doc.setFont("helvetica", bold ? "bold" : "normal");
      fitFs(txt, cw[ix], base);
      setText(fontHex);
      const tx = alignL ? cx[ix] + 3 : cx[ix] + cw[ix] / 2;
      doc.text(txt, tx, yTop + h - h * 0.28, {
        align: alignL ? "left" : "center",
      });
    };

    // Header fields (Host, Craft Partner...) used to shrink one line of text from 15pt toward 3pt until it
    // fit, so two host names or a long craft partner came out tiny. fieldLayout() keeps the text at a
    // readable size instead: one line at 15pt, else wrapped onto up to two lines (down to 11pt), else
    // a 9pt floor with a trailing ellipsis. `names` stacks "Alex & Jordan" one name per line.
    const FIELD_BASE = 15,
      FIELD_WRAP_MIN = 11,
      FIELD_FLOOR = 9;
    const clipLine = (txt, wpx) => {
      if (doc.getTextWidth(txt) <= wpx) return txt;
      let t = txt;
      while (t.length > 1 && doc.getTextWidth(t + "\u2026") > wpx) t = t.slice(0, -1);
      return t.trimEnd() + "\u2026";
    };
    const fieldLayout = (value, wpx, names) => {
      doc.setFont("helvetica", "bold");
      const fits = (arr, fs) => {
        doc.setFontSize(fs);
        return arr.every((l) => doc.getTextWidth(l) <= wpx);
      };
      const finish = (arr, fs) => {
        doc.setFontSize(fs);
        return { fs, lines: arr.map((l) => clipLine(l, wpx)) };
      };
      let parts = [value];
      if (names) {
        const split = value.split(/\s*(?:&|\+|,|\band\b)\s*/i).filter(Boolean);
        if (split.length > 1) parts = split.length > 2 ? [split[0], split.slice(1).join(" & ")] : split;
      }
      for (let fs = FIELD_BASE; fs >= FIELD_WRAP_MIN; fs -= 0.5) if (fits(parts, fs)) return finish(parts, fs);
      if (parts.length === 1) {
        doc.setFontSize(FIELD_WRAP_MIN);
        const wrapped = doc.splitTextToSize(value, wpx);
        if (wrapped.length <= 2) return finish(wrapped, FIELD_WRAP_MIN);
      }
      for (let fs = FIELD_WRAP_MIN; fs >= FIELD_FLOOR; fs -= 0.5) {
        if (fits(parts, fs)) return finish(parts, fs);
        if (parts.length === 1) {
          doc.setFontSize(fs);
          const wrapped = doc.splitTextToSize(value, wpx);
          if (wrapped.length <= 2) return finish(wrapped, fs);
        }
      }
      doc.setFontSize(FIELD_FLOOR);
      const lines = parts.length === 1 ? doc.splitTextToSize(value, wpx) : parts;
      return finish(lines.length > 2 ? [lines[0], lines.slice(1).join(" ")] : lines, FIELD_FLOOR);
    };
    const drawFieldValue = (layout, x, yFirst) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(layout.fs);
      setText("000000");
      layout.lines.forEach((l, i) => doc.text(l, x, yFirst + i * layout.fs * 1.1));
    };

    const rowH = 18,
      fsData = Math.min(rowH * 0.6, 9);
    let y = M;

    // "HOSTS" when the Host field names more than one person ("Alex & Jordan", "Sam, Lee").
    const hostLabel = (v) => (String(v || "").split(/\s*(?:&|\+|,|\band\b)\s*/i).filter(Boolean).length > 1 ? "HOSTS" : "HOST");
    function drawInfoHeader() {
      const meta = gameState.meta || {};
      const headerFields = [
        ["LOCATION", meta.location || "—"],
        ["DATE", isoToPretty(meta.date) || "—"], // "Dec 19, 2026": month is always three letters
        ["QUIZ #", meta.quizId || "—"],
        [hostLabel(meta.hostName), meta.hostName || "—"],
      ];
      headerFields.push(["GAME", pdfGameLabel()]);
      // One row of four, as before. Craft Partner and Bonus Item are NOT here — they sit beside
      // the Standings table instead (see drawSideInfo), in the ~360pt of empty page that the
      // 432pt-wide table leaves to its right. A second header row cost 40pt of vertical space on
      // every export for two fields; the space next to Standings was already paid for.
      // Width goes where the text is: each field gets a share proportional to its natural width
      // (clamped), so a long Host or Location borrows from the short Quiz # and Date.
      const drawRow = (fields, rowY) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(FIELD_BASE);
        const nat = fields.map(([label, value]) => Math.min(260, Math.max(70, doc.getTextWidth(value) + 6)));
        const total = nat.reduce((a, b) => a + b, 0);
        const widths = nat.map((n) => (total > 0 ? (usableW * n) / total : usableW / fields.length));
        let fx = M;
        let extra = 0;
        fields.forEach(([label, value], i) => {
          const w = widths[i];
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          setText("595959");
          doc.text(label, fx, rowY + 9);
          const layout = fieldLayout(value, w - 8, label === "HOST" || label === "HOSTS");
          drawFieldValue(layout, fx, rowY + 28);
          extra = Math.max(extra, (layout.lines.length - 1) * layout.fs * 1.1);
          fx += w;
        });
        return extra;
      };
      y += 44 + Math.ceil(drawRow(headerFields, y));
    }
    function drawMainHeaderRows() {
      const groupY = y;
      setFill("FFFFFF");
      doc.rect(M, groupY, usableW, rowH, "F");
      GROUPS.forEach(([s, e, label, fill, font]) => {
        const x0 = cx[s],
          x1 = cx[e] + cw[e];
        setFill(fill);
        doc.rect(x0, groupY, x1 - x0, rowH, "F");
        doc.setFont("helvetica", "bold");
        setText(font);
        fitFs(label, x1 - x0, fsData + 2);
        doc.text(label, (x0 + x1) / 2, groupY + rowH - rowH * 0.28, {
          align: "center",
        });
      });
      y += rowH;
      const labelY = y;
      SPEC.forEach((c, ix) => {
        let fill = "FFFFFF";
        if (["tK", "tR", "tY", "tAF"].includes(c.k)) fill = "FFC000";
        else if (["tP", "tAD", "tS1", "tS3"].includes(c.k)) fill = "EFEFEF";
        setFill(fill);
        doc.rect(cx[ix], labelY, cw[ix], rowH, "F");
        if (c.l4)
          cellText(
            c.l4,
            ix,
            labelY,
            rowH,
            "000000",
            true,
            fsData,
            c.k === "teamname",
          );
      });
      y += rowH;
      return groupY;
    }
    function drawGridLines(topY, bottomY, xs, fullWidthEnd) {
      doc.setDrawColor(180, 180, 185);
      doc.setLineWidth(0.3);
      const rows = Math.round((bottomY - topY) / rowH);
      // horizontal lines are drawn per-row by the caller's row loop already covers fills;
      // here we only need the vertical column separators plus top/bottom borders.
      xs.forEach((x) => doc.line(x, topY, x, bottomY));
      doc.line(fullWidthEnd, topY, fullWidthEnd, bottomY);
      for (let r = 0; r <= rows; r++) {
        const yy = topY + r * rowH;
        doc.line(xs[0], yy, fullWidthEnd, yy);
      }
      doc.setDrawColor(120, 120, 120);
      doc.line(xs[0], topY, fullWidthEnd, topY);
    }

    drawInfoHeader();
    drawMainHeaderRows();
    let dataTop = y;
    for (let t = 0; t < N; t++) {
      if (y + rowH > pageBottom) {
        drawGridLines(dataTop, y, cx, M + usableW);
        doc.addPage();
        y = M;
        drawMainHeaderRows();
        dataTop = y;
      }
      const stripe = t % 2 === 1;
      SPEC.forEach((c, ix) => {
        setFill(stripe ? darken(c.df) : c.df);
        doc.rect(cx[ix], y, cw[ix], rowH, "F");
        cellText(val(c.k, t), ix, y, rowH, c.dc, c.b, fsData, c.a === "L");
      });
      y += rowH;
    }
    drawGridLines(dataTop, y, cx, M + usableW);
    y += 16;

    // ---- standings table (Place / Score / Team Name / Guess / Diff / Adjustment) ----
    // Team Name is sized to the longest name plus a little slack (capped at the old 220pt), not a
    // fixed 220, so short names don't leave a wide gap before the Guess column.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fsData);
    const CRAFT_TAG = "  - CRAFT PRIZE WINNER";
    const longestName = standings.reduce(
      (m, s) =>
        Math.max(
          m,
          doc.getTextWidth(s.craft ? s.name + CRAFT_TAG : s.name),
        ),
      doc.getTextWidth("Team Name"),
    );
    const nameW = Math.min(220, Math.max(90, Math.ceil(longestName) + 24));
    const SCOLS = [
      { w: 44, k: "place", l: "Place", fill: "92D050" },
      { w: 56, k: "score", l: "Score", fill: "FFFFFF" },
      { w: nameW, k: "name", l: "Team Name", fill: "FFFFFF" },
      { w: 56, k: "guess", l: "Guess", fill: "FFFFFF" },
      { w: 56, k: "diff", l: "Diff", fill: "FFFFFF" },
      { w: 56, k: "adj", l: "Adj", fill: "FFFFFF" },
    ];
    const scx = [];
    let sacc = M;
    SCOLS.forEach((c) => {
      scx.push(sacc);
      sacc += c.w;
    });
    const standingsW = scx[SCOLS.length - 1] + SCOLS[SCOLS.length - 1].w;

    if (y + rowH * 3 > pageBottom) {
      doc.addPage();
      y = M;
    }
    function drawStandingsHeader() {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      setText("000000");
      doc.text("STANDINGS - " + pdfModeLabel().toUpperCase(), M, y);
      y += 12;
      const sHeadY = y;
      SCOLS.forEach((c, ix) => {
        setFill(c.fill);
        doc.rect(scx[ix], sHeadY, c.w, rowH, "F");
        doc.setFont("helvetica", "bold");
        setText("000000");
        fitFs(c.l, c.w, fsData);
        doc.text(
          c.l,
          scx[ix] + (c.k === "name" ? 3 : c.w / 2),
          sHeadY + rowH - rowH * 0.28,
          { align: c.k === "name" ? "left" : "center" },
        );
      });
      y += rowH;
      return sHeadY;
    }
    // Craft Partner and Bonus Item, in the empty page beside the Standings table. Standings is
    // 432pt of an ~794pt usable width, so there is roughly 360pt sitting unused to its right on
    // every export — enough for both fields at more than double the width a six-across header row
    // could have given them, for no vertical cost at all. Drawn once, from the top of the
    // Standings heading, and only on the page the table starts on: it is event metadata, not part
    // of the table, so repeating it after a page break would read as a second header.
    function drawSideInfo(topY) {
      const meta = gameState.meta || {};
      const partner = (meta.craftPartner || "").trim();
      const town = (meta.craftPartnerTown || "").trim();
      const x = M + standingsW + 28;
      const w = usableW - standingsW - 28;
      if (w < 90) return; // no room worth using — leave it off rather than crush it
      // Partner and town get their own lines (town smaller and grey) instead of one long
      // "Partner \u2014 Town" string that had to shrink to fit.
      let fy = topY;
      [
        ["CRAFT PARTNER", partner || "\u2014", town],
        ["BONUS ITEM", (meta.bonusItem || "").trim() || "\u2014", ""],
      ].forEach(([label, value, sub]) => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        setText("595959");
        doc.text(label, x, fy);
        const layout = fieldLayout(value, w - 6, false);
        drawFieldValue(layout, x, fy + 19);
        let bottom = fy + 19 + (layout.lines.length - 1) * layout.fs * 1.1;
        if (sub) {
          doc.setFont("helvetica", "normal");
          const subFs = 12;
          doc.setFont("helvetica", "bold");
          doc.setFontSize(subFs);
          setText("000000");
          doc.text(clipLine(sub, w - 6), x, bottom + subFs + 2);
          bottom += subFs + 2;
        }
        fy = bottom + 21;
      });
    }
    const sideInfoY = y;
    drawStandingsHeader();
    drawSideInfo(sideInfoY);
    let sDataTop = y;
    standings.forEach((s, i) => {
      if (y + rowH > pageBottom) {
        drawGridLines(sDataTop, y, scx, standingsW);
        doc.addPage();
        y = M;
        drawStandingsHeader();
        sDataTop = y;
      }
      const rowVals = {
        place: String(i + 1),
        score: String(s.tAF),
        name: s.craft ? s.name + CRAFT_TAG : s.name,
        guess: String(s.guess),
        diff: String(s.tAH),
        adj: s.njcb3 + s.item5 ? "-" + (s.njcb3 + s.item5) : "0",
      };
      const sStripe = i % 2 === 1;
      SCOLS.forEach((c, ix) => {
        const base = c.k === "place" ? "DCE6F2" : "FFFFFF";
        setFill(s.craft && c.k === "name" ? "FFD966" : sStripe ? darken(base) : base);
        doc.rect(scx[ix], y, c.w, rowH, "F");
        doc.setFont(
          "helvetica",
          c.k === "place" || c.k === "score" ? "bold" : "normal",
        );
        setText("000000");
        fitFs(rowVals[c.k], c.w - 4, fsData);
        doc.text(
          rowVals[c.k],
          scx[ix] + (c.k === "name" ? 3 : c.w / 2),
          y + rowH - rowH * 0.28,
          { align: c.k === "name" ? "left" : "center", maxWidth: c.w - 6 },
        );
      });
      y += rowH;
    });
    drawGridLines(sDataTop, y, scx, standingsW);
    y += 14;

    // footnote
    if (y + 10 > pageBottom) {
      doc.addPage();
      y = M + 10;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setText("8B0000");
    doc.text(
      "* Diff is minus Bonuses — Bonus Item and NJCB points are excluded from the score before comparing it to the team's guess. Adj is the points removed.",
      M,
      y,
    );

    dl(doc.output("blob"), exportFn("pdf"));
    markFinish("pdf");
  } catch (e) {
    appAlert("PDF export failed: " + (e && e.message ? e.message : e));
  }
}

// ---- date formatting (display in app + export) ----
// MM-DD-YYYY everywhere. There used to be a Settings toggle offering DD-Mon-YYYY as well, but
// nobody used it, so the alternate format and its chooser are gone rather than carried forever.
function isoToMDY(iso) {
  if (!iso) return "";
  const p = String(iso).split("-");
  if (p.length !== 3) return iso;
  return p[1].padStart(2, "0") + "-" + p[2].padStart(2, "0") + "-" + p[0];
}
// Native <input type="date"> renders its own text in whatever format the browser/OS locale
// picks (mm/dd/yyyy, dd/mm/yyyy, ...), which reads as inconsistent across hosts' devices. This
// builds a fixed "Aug 15, 2026" string ourselves so Event Details always reads the same
// regardless of locale — overlaid on top of the (still fully functional) native input/picker.
// The month names are inlined here rather than hoisted to a top-level const: a brand-new
// session's very first render runs synchronously at script-parse time (see the round-bonus
// note near the top of this file), before a const declared this far down would be out of its
// temporal dead zone.
function isoToPretty(iso) {
  if (!iso) return "";
  const p = String(iso).split("-");
  if (p.length !== 3) return iso;
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const mi = parseInt(p[1], 10) - 1;
  const day = parseInt(p[2], 10);
  if (mi < 0 || mi > 11 || isNaN(mi) || isNaN(day)) return iso;
  return months[mi] + " " + day + ", " + p[0];
}
function sanitizeFile(s) {
  return String(s || "")
    .replace(/'/g, "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function exportFn(ext) {
  const loc = sanitizeFile(gameState.meta.location) || "Trivia";
  const mode = gameModeName(); // every export says which game mode it came from
  const d =
    isoToMDY(gameState.meta.date) || localISODate();
  return loc + " - " + d + " - " + mode + "." + ext;
}

function fn(ext) {
  return `trivia-${gameState.meta.quizId || "NOID"}-${gameState.meta.date || localISODate()}.${ext}`;
}