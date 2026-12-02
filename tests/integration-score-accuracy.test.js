// 25 integration tests aimed at score ACCURACY end to end. Games are played through the app's real
// click handlers (cycleW, setB, setHW/HC, setFW/FC, adjPts, setGuess, ...), with every expected
// number worked out BY HAND in the comments below, then read back from every place a score can
// appear: the Scores sidebar, Final Results table, Team Report, saved/reloaded state, the CSV rows,
// the XLSX backup's cells and the PDF's drawn text.
// Complements integration-flows.test.js (single flows) and score-calculations.test.js (random
// games vs. an oracle): these are scripted nights with known answers, during and after the game.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("integration: score accuracy during, after and in every export", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const J = (expr) => JSON.parse(E(`JSON.stringify(${expr})`));
  const $$ = (sel) => Array.from(w.document.querySelectorAll(sel));

  before(async () => {
    w = await loadAppWindow();
    // Record every string the PDF draws so a test can read the printed standings back.
    await E(`loadExportLibs()`);
    E(`(() => {
      const Orig = window.jspdf.jsPDF; window.__pdfText = [];
      window.jspdf.jsPDF = class extends Orig {
        constructor(...a) { super(...a); const o = this.text.bind(this);
          this.text = (t, ...r) => { window.__pdfText.push(Array.isArray(t) ? t.join(" ") : String(t)); return o(t, ...r); }; }
      };
    })()`);
  });
  after(() => w.close());

  // ---- helpers -------------------------------------------------------------------------------

  // A started game in `mode`: Event Details filled so the scoring gate is open.
  const fresh = (names, mode = "regular") => {
    E(`gameState = freshState(); gameState.meta.mode = "${mode}"; gameState.meta.location = "Test Pub";
       gameState.meta.quizId = "AB-123"; gameState.meta.hostName = "Host"; gameState.meta.themeName = "Movies";
       gameState.meta.date = "2026-03-09"; gameState.gameStarted = true;
       gameState.teams = ${JSON.stringify(names)}.map(freshTeam); renderAll();`);
  };
  // Score one Q1-4 answer through the click handler: a wrong answer is the second tap.
  const answer = (ri, qi, ti, wager, ok) => {
    E(`cycleW(${ri},${qi},${ti},${wager})`);
    if (!ok) E(`cycleW(${ri},${qi},${ti},${wager})`);
  };
  const guess = (ti, v) => E(`setGuess(${ti}, { value: "${v}" })`);

  // Regular-mode night with known answers. Rows: [wager, correct] for Q1..Q4 of each round.
  //   Ada: R1 4✓ 3✓ 2✗ 1✓ = 8 + bonus 3x5 = 23 | R2 7✓ 5✓ 3✗ 1✓ = 13 | HT 10✗ = -10
  //        R3 8✓ 6✓ 4✗ 2✓ = 16 + bonus 2x5 = 26 | R4 12✓ 9✗ 6✓ 3✗ = 18 | Final 20✓ = +20 | Bonus Item +5
  //        total 23+13-10+26+18+20+5 = 95
  //   Bo:  R1 1✓ 2✓ 3✗ 4✗ = 3 + bonus 4x5 = 23 | R2 1✓ 3✓ 5✓ 7✓ = 16 | HT 4✓ = +4
  //        R3 2✓ 4✓ 6✗ 8✗ = 6 + bonus 1x5 = 11 | R4 3✓ 6✓ 9✓ 12✓ = 30 | Final 20✗ = -20 | NJCB +3 | adj -2
  //        total 23+16+4+11+30-20+3-2 = 65
  //   Cy:  R1 2✗ 1✓ 4✓ 3✗ = 5 + bonus 0 = 5 | R2 5✗ 7✗ 1✓ 3✓ = 4 | HT 10✓ = +10
  //        R3 8✓ 6✓ 4✓ 2✓ = 20 + bonus 4x5 = 40 | R4 all ✗ = 0 | Final 5✓ = +5
  //        total 5+4+10+40+0+5 = 64
  // Guesses 90 / 60 / 70 give Diffs (Bonus Item and NJCB stripped): Ada |90-90|=0, Bo |62-60|=2 (guess under),
  // Cy |64-70|=6 (guess over).
  const NIGHT = {
    rounds: [
      [[[4, 1], [3, 1], [2, 0], [1, 1]], [[1, 1], [2, 1], [3, 0], [4, 0]], [[2, 0], [1, 1], [4, 1], [3, 0]]],
      [[[7, 1], [5, 1], [3, 0], [1, 1]], [[1, 1], [3, 1], [5, 1], [7, 1]], [[5, 0], [7, 0], [1, 1], [3, 1]]],
      [[[8, 1], [6, 1], [4, 0], [2, 1]], [[2, 1], [4, 1], [6, 0], [8, 0]], [[8, 1], [6, 1], [4, 1], [2, 1]]],
      [[[12, 1], [9, 0], [6, 1], [3, 0]], [[3, 1], [6, 1], [9, 1], [12, 1]], [[3, 0], [6, 0], [9, 0], [12, 0]]],
    ],
    bonus1: [3, 4, 0],
    bonus3: [2, 1, 4],
    halftime: [[10, 0], [4, 1], [10, 1]],
    final: [[20, 1], [20, 0], [5, 1]],
    totals: [95, 65, 64],
    guesses: [90, 60, 70],
    diffs: [0, 2, 6],
  };
  const playNight = () => {
    fresh(["Ada", "Bo", "Cy"]);
    for (let ri = 0; ri < 4; ri++) {
      for (let qi = 0; qi < 4; qi++)
        for (let ti = 0; ti < 3; ti++) answer(ri, qi, ti, ...NIGHT.rounds[ri][ti][qi]);
      if (ri === 0) for (let ti = 0; ti < 3; ti++) E(`setB(0,${ti},${NIGHT.bonus1[ti]})`);
      if (ri === 2) for (let ti = 0; ti < 3; ti++) E(`setB(2,${ti},${NIGHT.bonus3[ti]})`);
      if (ri === 1)
        NIGHT.halftime.forEach(([v, ok], ti) => E(`setHW(${ti},${v}); setHC(${ti},${!!ok})`));
      if (ri === 3)
        NIGHT.final.forEach(([v, ok], ti) => E(`setFW(${ti},${v}); setFC(${ti},${!!ok})`));
    }
    E(`gameState.teams[0].bonusItem = true; gameState.teams[1].njcb = true; adjPts(1, -2)`);
    NIGHT.guesses.forEach((g, ti) => guess(ti, g));
    E(`renderAll()`);
  };

  // Every place a score is shown, read back by team index.
  const sidebar = () => {
    const out = {};
    $$("#sidebarBody .score-row[data-ti]").forEach((r) => (out[r.dataset.ti] = +r.querySelector(".sr-score").textContent));
    return out;
  };
  const finalTable = () => {
    const out = {};
    $$(".final-table tbody tr").forEach((tr) => {
      out[tr.querySelector(".fr-name .ta-name-clickable").textContent] = {
        place: tr.querySelector(".fr-place").textContent,
        score: +tr.querySelector(".fr-score").textContent,
        guess: tr.querySelector(".fr-guess").textContent,
        diff: tr.querySelector(".fr-diff").textContent,
        row: tr,
      };
    });
    return out;
  };
  // Reads the cached <v> of an XLSX cell (what a viewer that doesn't recalculate would show).
  const xlsx = async () => {
    E(`window.__mockBlobUrls.clear()`);
    await E(`exportXLSXBackup()`);
    const sheet = E(`(() => {
      const blob = [...window.__mockBlobUrls.values()].find(b => b.type.includes("spreadsheetml"));
      return new TextDecoder().decode(fflate.unzipSync(blob.parts[0])["xl/worksheets/sheet1.xml"]);
    })()`);
    return {
      num: (ref) => {
        const m = sheet.match(new RegExp(`<c r="${ref}"[^>]*>(?:<f[^>]*>[^<]*</f>|<f[^>]*/>)?<v>(-?[\\d.]+)</v>`));
        return m ? +m[1] : null;
      },
      str: (ref) => {
        const m = sheet.match(new RegExp(`<c r="${ref}"[^>]*t="inlineStr"[^>]*><is><t[^>]*>([^<]*)</t>`));
        return m ? m[1].replace(/&amp;/g, "&") : null;
      },
    };
  };
  // The Standings table the PDF prints: one row per team, in the PDF's own column order.
  const pdfStandings = async () => {
    E(`window.__pdfText.length = 0`);
    await E(`exportPDF()`);
    const t = J(`window.__pdfText`);
    const at = t.findIndex((s) => s.startsWith("STANDINGS - "));
    assert.ok(at >= 0, "PDF printed a Standings table");
    const end = t.findIndex((s, i) => i > at && s.startsWith("* Diff is minus"));
    // Skip the six header labels, then the Craft Partner / Bonus Item side panel when it was drawn.
    let from = at + 1 + 6;
    if (t[from] === "CRAFT PARTNER") from += 4;
    const cells = t.slice(from, end);
    const rows = [];
    for (let i = 0; i + 5 < cells.length; i += 6)
      rows.push({ place: cells[i], score: +cells[i + 1], name: cells[i + 2], guess: cells[i + 3], diff: cells[i + 4], adj: cells[i + 5] });
    return rows;
  };
  // Asserts every surface shows `want` (totals by team index) and the same ranking everywhere.
  const surfacesAgree = async (want, label) => {
    const names = J(`gameState.teams.map(t => t.name)`);
    const order = J(`ranked().map(r => r.index)`);
    assert.deepEqual(J(`gameState.teams.map((_, i) => grandTotal(i))`), want, `${label}: grandTotal`);
    assert.deepEqual(Object.values(sidebar()).map(Number), want, `${label}: sidebar`);
    const ft = finalTable();
    names.forEach((n, i) => assert.equal(ft[n].score, want[i], `${label}: Final Results ${n}`));
    assert.deepEqual(J(`buildRows().map(r => r.GrandTotal)`), want, `${label}: CSV rows`);
    const x = await xlsx();
    want.forEach((t, i) => {
      assert.equal(x.num("AG" + (i + 5)), t, `${label}: XLSX grand total row ${i + 5}`);
      assert.equal(x.str("B" + (i + 5)), names[i].replace(/&/g, "&"), `${label}: XLSX team name row ${i + 5}`);
    });
    order.forEach((ti, k) => {
      assert.equal(x.num("AL" + (k + 5)), want[ti], `${label}: XLSX standings score #${k + 1}`);
      assert.equal(x.str("AM" + (k + 5)), names[ti], `${label}: XLSX standings name #${k + 1}`);
    });
    const pdf = await pdfStandings();
    assert.deepEqual(pdf.map((r) => r.name), order.map((ti) => names[ti]), `${label}: PDF standings order`);
    assert.deepEqual(pdf.map((r) => r.score), order.map((ti) => want[ti]), `${label}: PDF standings scores`);
  };

  // ---- AFTER THE GAME: one scripted night, read back everywhere (1-9) ----------------------------

  describe("a finished Regular night with known answers", () => {
    before(() => playNight());

    it("1. the Scores sidebar shows the hand-computed totals 95 / 65 / 64 and ranks them 1-2-3", () => {
      assert.deepEqual(sidebar(), { 0: 95, 1: 65, 2: 64 });
      const rank = (ti) => w.document.querySelector(`#sidebarBody .score-row[data-ti="${ti}"] .sr-rank`).textContent.trim();
      assert.deepEqual([0, 1, 2].map(rank), ["1", "2", "3"]);
    });

    it("2. Final Results prints each team's place, score, guess and signed Diff", () => {
      const ft = finalTable();
      assert.deepEqual([ft.Ada.place, ft.Bo.place, ft.Cy.place], ["1st", "2nd", "3rd"]);
      assert.deepEqual([ft.Ada.score, ft.Bo.score, ft.Cy.score], NIGHT.totals);
      assert.deepEqual([ft.Ada.guess, ft.Bo.guess, ft.Cy.guess], ["90", "60", "70"]);
      // Ada exact; Bo's guess is 2 under 62; Cy's guess is 6 over 64.
      assert.deepEqual([ft.Ada.diff, ft.Bo.diff, ft.Cy.diff], ["0", "-2", "+6"]);
    });

    it("3. every team's Team Report shows the same Grand Total as the sidebar", () => {
      [0, 1, 2].forEach((ti) => {
        E(`openAudit(${ti})`);
        const modal = w.document.getElementById("auditModal");
        assert.equal(+modal.querySelector(".aud-total .val").textContent, NIGHT.totals[ti], `team ${ti}`);
        assert.ok(!modal.textContent.includes("differ"), "no 'running total differs' warning");
        E(`closeAudit()`);
      });
    });

    it("4. the score progression chart steps 23 -> 26 -> 52 -> 95 for Ada (round by round, extras on the last)", () => {
      const ada = J(`progressionData().series[0].pts`);
      // R1 23; R2 +13 -10 = 26; R3 +26 = 52; R4 +18 +20 +5 (Bonus Item) = 95
      assert.deepEqual(ada, [23, 26, 52, 95]);
      assert.deepEqual(J(`progressionData().series.map(s => s.pts[s.pts.length - 1])`), NIGHT.totals);
    });

    it("5. the CSV rows carry the right guess, bonus parts, wager points, adjustment, total and rank", () => {
      const rows = J(`buildRows()`);
      assert.deepEqual(rows.map((r) => r.GrandTotal), NIGHT.totals);
      assert.deepEqual(rows.map((r) => r.Rank), [1, 2, 3]);
      assert.deepEqual(rows.map((r) => r.ScoreGuess), NIGHT.guesses);
      assert.deepEqual(rows.map((r) => r.R1BonusPts), [15, 20, 0]);
      assert.deepEqual(rows.map((r) => r.R3BonusPts), [10, 5, 20]);
      assert.deepEqual(rows.map((r) => r.HalfTimePts), [-10, 4, 10]);
      assert.deepEqual(rows.map((r) => r.FinalWagerPts), [20, -20, 5]);
      assert.deepEqual(rows.map((r) => r.Adjustment), [0, -2, 0]);
      assert.deepEqual(rows.map((r) => [r.BonusItem, r.NJCB]), [[1, 0], [0, 1], [0, 0]]);
    });

    it("6. the XLSX backup's cached cells hold the same totals, guesses, extras and standings", async () => {
      const x = await xlsx();
      assert.deepEqual([5, 6, 7].map((r) => x.num("AG" + r)), NIGHT.totals);
      assert.deepEqual([5, 6, 7].map((r) => x.num("AH" + r)), NIGHT.guesses);
      assert.equal(x.num("AI5"), 90 - 95, "the sheet's own diff column is guess minus total");
      assert.equal(x.num("D5"), 5, "Bonus Item column");
      assert.equal(x.num("C6"), 3 - 2, "CB column carries NJCB plus the manual adjustment");
      assert.deepEqual([5, 6, 7].map((r) => x.num("AL" + r)), [95, 65, 64]);
      assert.deepEqual([5, 6, 7].map((r) => x.str("AM" + r)), ["Ada", "Bo", "Cy"]);
    });

    it("7. the PDF's Standings table prints place, score, guess, Diff and Adj for every team", async () => {
      const rows = await pdfStandings();
      assert.deepEqual(rows, [
        { place: "1", score: 95, name: "Ada", guess: "90", diff: "0", adj: "-5" },
        { place: "2", score: 65, name: "Bo", guess: "60", diff: "2", adj: "-3" },
        { place: "3", score: 64, name: "Cy", guess: "70", diff: "-6", adj: "0" },
      ]);
    });

    it("8. Save backup -> wipe -> Load: every total and the ranking come back identical", async () => {
      const json = E(`JSON.stringify(gameState)`);
      E(`gameState = freshState(); renderAll()`);
      assert.equal(E(`gameState.teams.length`), 0);
      const input = w.document.createElement("input");
      Object.defineProperty(input, "files", { value: [new w.File([json], "save.json", { type: "application/json" })] });
      w.loadFromFile({ target: input });
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(J(`gameState.teams.map((_, i) => grandTotal(i))`), NIGHT.totals);
      assert.deepEqual(J(`ranked().map(r => r.index)`), [0, 1, 2]);
      assert.deepEqual(sidebar(), { 0: 95, 1: 65, 2: 64 });
    });

    it("9. a page refresh (autosave -> loadSaved -> migrateState) loses nothing", () => {
      E(`autosave()`);
      const restored = J(`(() => { const s = migrateState(loadSaved()); const keep = gameState; gameState = s;
        const t = s.teams.map((_, i) => grandTotal(i)); const r = ranked().map(x => x.index); gameState = keep; return { t, r }; })()`);
      assert.deepEqual(restored.t, NIGHT.totals);
      assert.deepEqual(restored.r, [0, 1, 2]);
    });
  });

  // ---- DURING THE GAME: every tap moves the total by exactly the right amount (10-21) ------------

  describe("scoring live, one tap at a time", () => {
    beforeEach(() => fresh(["Ada", "Bo", "Cy"]));
    const total = (ti = 0) => sidebar()[ti];

    it("10. a running total after each tap: wagers, bonus set/clear/reset, halftime and its verdict cycle", () => {
      answer(0, 0, 0, 4, true);
      assert.equal(total(), 4);
      answer(0, 1, 0, 3, true);
      assert.equal(total(), 7);
      answer(0, 2, 0, 2, false);
      assert.equal(total(), 7, "a wrong answer adds nothing");
      answer(0, 3, 0, 1, true);
      assert.equal(total(), 8);
      E(`setB(0,0,3)`);
      assert.equal(total(), 23, "3 bonus parts = +15");
      E(`setB(0,0,3)`);
      assert.equal(total(), 8, "tapping the same bonus score again clears it");
      E(`setB(0,0,4)`);
      assert.equal(total(), 28, "4 bonus parts = +20");
      answer(1, 0, 0, 7, true);
      assert.equal(total(), 35);
      answer(1, 1, 0, 5, false);
      answer(1, 2, 0, 3, false);
      answer(1, 3, 0, 1, false);
      assert.equal(total(), 35);
      E(`setHW(0,10); setHC(0,true)`);
      assert.equal(total(), 45, "halftime 10 correct");
      E(`setHC(0,false)`);
      assert.equal(total(), 25, "halftime 10 incorrect is -10");
      E(`setHC(0,false)`);
      assert.equal(total(), 35, "tapping the verdict again un-grades it");
    });

    it("11. questions must be scored in order: a locked question or bonus refuses the tap and the total stays put", () => {
      E(`cycleW(0,1,0,4)`);
      assert.equal(E(`gameState.rounds[0].questions[1][0]`), undefined, "Q2 locked until Q1 has a response");
      E(`setB(0,0,4)`);
      assert.equal(E(`gameState.rounds[0].bonus[0]`), undefined, "bonus locked until Q4 has a response");
      assert.equal(total(), 0);
      answer(0, 0, 0, 1, true);
      answer(0, 1, 0, 2, true);
      answer(0, 2, 0, 3, true);
      answer(0, 3, 0, 4, true);
      E(`setB(0,0,4)`);
      assert.equal(total(), 1 + 2 + 3 + 4 + 20);
    });

    it("12. before the game has started the gate blocks scoring until Event Details and every guess are in", () => {
      E(`gameState = freshState(); gameState.teams = ["Ada", "Bo"].map(freshTeam); renderAll()`);
      E(`cycleW(0,0,0,4)`);
      assert.equal(E(`gameState.rounds[0].questions[0][0]`), undefined, "no Quiz ID / host / location");
      E(`gameState.meta.quizId = "AB-1"; gameState.meta.hostName = "H"; gameState.meta.location = "Pub"; cycleW(0,0,0,4)`);
      assert.equal(E(`gameState.rounds[0].questions[0][0]`), undefined, "still no score guesses");
      guess(0, 50);
      guess(1, 60);
      E(`cycleW(0,0,0,4)`);
      assert.equal(E(`grandTotal(0)`), 4);
      assert.equal(E(`gameState.gameStarted`), true);
    });

    it("13. wager boxes clamp to their caps (halftime 10, final 20) and the clamped value is what scores", () => {
      E(`gameState.rounds[0].questions[3][0] = { wager: 1, correct: false }; gameState.rounds[0].bonus[0] = 0`); // puts the game at Round 2 (Q1 waits on the Round 1 Bonus)
      answer(1, 0, 0, 1, true);
      answer(1, 1, 0, 3, true);
      answer(1, 2, 0, 5, true);
      answer(1, 3, 0, 7, true);
      const base = total();
      E(`setHW(0,99); setHC(0,true)`);
      assert.equal(E(`gameState.halftime[0].wager`), 10);
      assert.equal(total(), base + 10);
      E(`gameState.rounds[3].questions[3][0] = { wager: 3, correct: false }; setFW(0,999)`); // the final wager unlocks once R4-Q4 has a response
      assert.equal(E(`gameState.finalWager[0].wager`), 20);
      E(`setHW(0,0)`);
      assert.equal(E(`gameState.halftime[0].wager`), 1, "0 is raised to the minimum wager of 1");
    });

    it("14. markAll grades every wagered team at once and leaves un-wagered teams at 0", () => {
      E(`cycleW(0,0,0,4); cycleW(0,0,1,2)`); // Cy has not answered
      E(`markAll(0,0,false)`);
      assert.deepEqual(sidebar(), { 0: 0, 1: 0, 2: 0 });
      E(`markAll(0,0,true)`);
      assert.deepEqual(sidebar(), { 0: 4, 1: 2, 2: 0 });
      assert.equal(E(`gameState.rounds[0].questions[0][2]`), undefined, "markAll must not invent an answer for Cy");
    });

    it("15. correcting an earlier mistake after the game re-ranks everyone and every export follows", async () => {
      playNight();
      E(`setFC(0,false)`); // Ada's final wager of 20 was marked correct; make it incorrect: 95 - 40 = 55
      const want = [55, 65, 64];
      assert.deepEqual(J(`ranked().map(r => r.index)`), [1, 2, 0]);
      await surfacesAgree(want, "after correcting Ada's final wager");
      assert.equal(finalTable().Ada.place, "3rd");
    });

    it("16. removing a team re-indexes wagers, bonuses and verdicts so the others keep their own scores", async () => {
      playNight();
      E(`removeTeamAt(0); renderAll()`); // Ada leaves; Bo becomes index 0, Cy index 1
      await surfacesAgree([65, 64], "after removing Ada");
      assert.deepEqual(J(`buildRows().map(r => [r.TeamName, r.HalfTimePts, r.FinalWagerPts])`), [["Bo", 4, -20], ["Cy", 10, 5]]);
    });

    it("17. pausing and resuming a team never changes its score or its place", () => {
      playNight();
      E(`togglePause(2)`);
      assert.deepEqual(sidebar(), { 0: 95, 1: 65, 2: 64 });
      assert.equal(finalTable().Cy.score, 64);
      assert.equal(finalTable().Cy.place, "3rd");
      E(`togglePause(2)`);
      assert.deepEqual(sidebar(), { 0: 95, 1: 65, 2: 64 });
    });

    it("18. a manual adjustment moves the total, is kept in Diff, and shows in the XLSX CB column and PDF", async () => {
      answer(0, 0, 0, 4, true);
      guess(0, 10);
      E(`adjPts(0, 3); adjPts(0, 3); adjPts(0, -1)`);
      assert.equal(sidebar()[0], 4 + 5);
      assert.equal(finalTable().Ada.diff, "+1", "Diff = guess 10 vs 9 (adjustment is NOT stripped)");
      const x = await xlsx();
      assert.equal(x.num("C5"), 5);
      assert.equal(x.num("AG5"), 9);
      assert.equal((await pdfStandings())[0].score, 9);
    });

    it("19. a tied total is broken live by the closer guess, and the badge follows the guess edit", () => {
      answer(0, 0, 0, 4, true);
      answer(0, 0, 1, 4, true);
      guess(0, 10);
      guess(1, 5);
      guess(2, 20);
      E(`renderAll()`);
      let ft = finalTable();
      assert.equal(ft.Bo.place, "1st");
      assert.equal(ft.Ada.place, "2nd");
      assert.ok(ft.Bo.row.querySelector(".fr-win"), "Bo carries the 'closer' badge");
      assert.ok(!ft.Ada.row.querySelector(".fr-win"));
      guess(0, 4); // Ada now exactly right
      ft = finalTable();
      assert.equal(ft.Ada.place, "1st");
      assert.ok(ft.Ada.row.querySelector(".fr-win"), "the badge moved with the better guess");
    });

    it("20. a guess outside 1..the mode's maximum is refused and the old guess survives", () => {
      const tries = (mode, limit) => {
        fresh(["Ada"], mode);
        guess(0, limit);
        assert.equal(E(`gameState.teams[0].scoreGuess`), limit, `${mode} accepts ${limit}`);
        guess(0, limit + 1);
        guess(0, 0);
        guess(0, -5);
        guess(0, 3.5);
        assert.equal(E(`gameState.teams[0].scoreGuess`), limit, `${mode} keeps ${limit} after bad input`);
      };
      tries("regular", 146);
      tries("theme", 95);
      tries("tune", 126);
      tries("rivals", 210);
    });

    it("21. undoing an answer (correct -> wrong -> cleared) removes it from the sidebar, CSV row and XLSX", async () => {
      answer(0, 0, 0, 4, true);
      assert.equal(total(), 4);
      E(`cycleW(0,0,0,4)`);
      assert.equal(E(`buildRows()[0].R1Q1Correct`), 0);
      E(`cycleW(0,0,0,4)`);
      assert.equal(total(), 0);
      assert.equal(E(`buildRows()[0].R1Q1Wager`), "");
      assert.equal((await xlsx()).num("E5"), null, "the wager-4 cell is empty again");
    });
  });

  // ---- EVERY GAME MODE: a scripted game, every surface (22-25) ------------------------------------

  describe("every game mode agrees across the app and all exports", () => {
    it("22. Theme Night: Q5 wagers in all three rounds count once, and a stray Round 4 entry counts nowhere", async () => {
      // Wagers 1-2-3-4 / 2-4-6-8 / 3-6-9-12; Q5 caps 5 / 10 / 20.
      fresh(["Ada", "Bo"], "theme");
      const R = [
        [[[1, 1], [2, 1], [3, 0], [4, 1]], [[4, 1], [3, 0], [2, 1], [1, 0]]],
        [[[2, 1], [4, 0], [6, 1], [8, 1]], [[8, 1], [6, 1], [4, 1], [2, 0]]],
        [[[3, 0], [6, 1], [9, 1], [12, 1]], [[12, 1], [9, 0], [6, 0], [3, 1]]],
      ];
      // Q1 of the next round waits on the previous round's Q5, so each round's wager goes in before the next round.
      const Q5 = [
        `setW1(0,5); setC1(0,true); setW1(1,3); setC1(1,false)`,
        `setHW(0,10); setHC(0,false); setHW(1,6); setHC(1,true)`,
        `setFW(0,20); setFC(0,true); setFW(1,15); setFC(1,false)`,
      ];
      for (let ri = 0; ri < 3; ri++) {
        for (let qi = 0; qi < 4; qi++) for (let ti = 0; ti < 2; ti++) answer(ri, qi, ti, ...R[ri][ti][qi]);
        E(Q5[ri]);
      }
      E(`gameState.rounds[3].questions[0][0] = {wager:12,correct:true}; gameState.rounds[3].bonus[0] = 4; renderAll()`);
      // Ada: R1 1+2+4=7, +5 | R2 2+6+8=16, -10 | R3 6+9+12=27, +20  => 7+5+16-10+27+20 = 65
      // Bo:  R1 4+2=6, -3    | R2 8+6+4=18, +6   | R3 12+3=15, -15    => 6-3+18+6+15-15 = 27
      await surfacesAgree([65, 27], "theme");
    });

    it("23. Name That Tune: all four Q5 wagers (5/10/15/20) reach the sidebar, CSV, XLSX and PDF", async () => {
      fresh(["Ada", "Bo"], "tune");
      for (let ri = 0; ri < 4; ri++) {
        const ws = [[1, 2, 3, 4], [1, 3, 5, 7], [2, 4, 6, 8], [3, 6, 9, 12]][ri];
        for (let qi = 0; qi < 4; qi++) {
          answer(ri, qi, 0, ws[qi], true);
          answer(ri, qi, 1, ws[qi], qi % 2 === 0);
        }
        E(
          [
            `setW1(0,5); setC1(0,true); setW1(1,2); setC1(1,false)`,
            `setHW(0,10); setHC(0,true); setHW(1,4); setHC(1,false)`,
            `setW3(0,15); setC3(0,false); setW3(1,9); setC3(1,true)`,
            `setFW(0,20); setFC(0,true); setFW(1,7); setFC(1,false)`,
          ][ri],
        );
      }
      // Ada: Q1-4 totals 10 + 16 + 20 + 30 = 76; wagers +5 +10 -15 +20 = +20  => 96
      // Bo (even questions only: Q1 and Q3 of each round): 1+3 | 1+5 | 2+6 | 3+9 = 30; wagers -2 -4 +9 -7 = -4  => 26
      await surfacesAgree([96, 26], "tune");
      const x = await xlsx();
      assert.deepEqual(["J5", "Q5", "Y5", "AF5"].map((c) => x.num(c)), [5, 10, -15, 20], "Ada's four Q5 net cells");
    });

    it("24. Revolution Rivals: places 10/7/4/0 flow to the sidebar, CSV Place columns, XLSX and PDF", async () => {
      fresh(["Ada", "Bo"], "rivals");
      const Q5 = [`setW1(0,5); setC1(0,true)`, `setHW(1,10); setHC(1,true)`, `setW3(0,15); setC3(0,false)`, `setFW(1,20); setFC(1,true)`];
      for (let ri = 0; ri < 4; ri++) {
        for (let qi = 0; qi < 4; qi++) {
          E(`setPlace(${ri},${qi},0,${[1, 2, 3, 0][(qi + ri) % 4]})`);
          E(`setPlace(${ri},${qi},1,${[0, 3, 1, 2][(qi + ri) % 4]})`);
        }
        E(Q5[ri]);
      }
      // Each team's 16 answers cycle through its place list four times: Ada (10+7+4+0)=21 x4 = 84, Bo (0+4+10+7)=21 x4 = 84.
      // Ada wagers +5 -15 = -10 => 74; Bo wagers +10 +20 = +30 => 114.
      await surfacesAgree([74, 114], "rivals");
      assert.deepEqual(J(`buildRows().map(r => r.R1Q1Place + "/" + r.R1Q2Place)`), ["1/2", "0/3"]);
    });

    it("25. the built-in example game in every mode: all surfaces agree, and loading it twice changes nothing", async () => {
      const make = { regular: "s", theme: "toThemeSample(s)", tune: "toTuneSample(s)", rivals: "toRivalsSample(s)" };
      for (const mode of Object.keys(make)) {
        const load = () =>
          E(`(() => { const s = JSON.parse(SAMPLE_GAME_JSON); gameState = migrateState(${make[mode]}); renderAll(); })()`);
        load();
        const first = J(`gameState.teams.map((_, i) => grandTotal(i))`);
        assert.equal(first.length, 11, mode);
        assert.ok(first.every((n) => Number.isInteger(n)), `${mode}: integer totals`);
        await surfacesAgree(first, `example ${mode}`);
        load();
        assert.deepEqual(J(`gameState.teams.map((_, i) => grandTotal(i))`), first, `${mode}: reload is stable`);
      }
      // The Regular example's published totals (3 teams pinned so a rules change can't slip by).
      E(`gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); renderAll()`);
      assert.deepEqual(J(`[0, 1, 2].map(grandTotal)`), [143, 103, 91]);
    });
  });
});
