// Score-calculation audit. An independent oracle (written from the scoring rules, sharing no code
// with js/scoring.js) totals each team straight from the raw game state, and every place the app
// shows or exports a total is checked against it, in every game mode, over seeded random games.
// Why: the sidebar once summed the addends by hand and dropped the Q5 wager stores.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

// Small seeded PRNG so a failure is reproducible.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const MODES = ["regular", "theme", "tune", "rivals"];
const ROUNDS = { regular: 4, theme: 3, tune: 4, rivals: 4 };
const POINTS = { regular: [[1, 2, 3, 4], [1, 3, 5, 7], [2, 4, 6, 8], [3, 6, 9, 12]],
  theme: [[1, 2, 3, 4], [2, 4, 6, 8], [3, 6, 9, 12]] };
POINTS.tune = POINTS.regular;
// Which store closes each round (Q5), per mode, and its cap.
const Q5 = {
  regular: [null, ["halftime", 10], null, ["finalWager", 20]],
  theme: [["wager1", 5], ["halftime", 10], ["finalWager", 20]],
  tune: [["wager1", 5], ["halftime", 10], ["wager3", 15], ["finalWager", 20]],
  rivals: [["wager1", 5], ["halftime", 10], ["wager3", 15], ["finalWager", 20]],
};
const PLACE_PTS = { 0: 0, 1: 10, 2: 7, 3: 4 };

// Builds a random game and the expected per-team numbers, from the rules alone.
function buildGame(mode, seed, nTeams) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const state = { teams: [], rounds: [], wager1: {}, halftime: {}, wager3: {}, finalWager: {} };
  const expect = [];
  for (let ri = 0; ri < 4; ri++) state.rounds.push({ questions: [{}, {}, {}, {}], bonus: {} });
  for (let t = 0; t < nTeams; t++) {
    const team = {
      njcb: r() < 0.4,
      bonusItem: r() < 0.4,
      adjustment: r() < 0.3 ? Math.floor(r() * 7) - 3 : 0,
      scoreGuess: r() < 0.7 ? Math.floor(r() * 120) : "",
    };
    state.teams.push(team);
    const roundPts = [];
    const q5Pts = [];
    for (let ri = 0; ri < 4; ri++) {
      const active = ri < ROUNDS[mode];
      let sub = 0;
      for (let qi = 0; qi < 4; qi++) {
        // Theme Night's hidden Round 4 gets junk that must never count.
        if (mode === "rivals") {
          const place = pick([0, 1, 2, 3]);
          state.rounds[ri].questions[qi][t] = { place };
          if (active) sub += PLACE_PTS[place];
        } else {
          const wager = POINTS[mode][ri] ? POINTS[mode][ri][qi] : pick([1, 2, 3, 4]);
          const correct = r() < 0.6;
          state.rounds[ri].questions[qi][t] = { wager, correct };
          if (active && correct) sub += wager;
        }
      }
      let q5 = 0;
      if (active) {
        if (mode === "regular" && (ri === 0 || ri === 2)) {
          const b = Math.floor(r() * 5);
          state.rounds[ri].bonus[t] = b;
          sub += b * 5;
        } else {
          const [store, cap] = Q5[mode][ri];
          const wager = 1 + Math.floor(r() * cap);
          const correct = r() < 0.5;
          state[store][t] = { wager, correct };
          q5 = correct ? wager : -wager;
        }
      } else {
        // Leftover data in an unused round must not count.
        state.rounds[ri].bonus[t] = 4;
      }
      roundPts.push(sub);
      q5Pts.push(q5);
    }
    const extras = (team.njcb ? 3 : 0) + (team.bonusItem ? 5 : 0) + team.adjustment;
    const stripped = (team.njcb ? 3 : 0) + (team.bonusItem ? 5 : 0);
    const total = roundPts.reduce((a, b) => a + b, 0) + q5Pts.reduce((a, b) => a + b, 0) + extras;
    expect.push({ total, roundPts, q5Pts, extras, stripped, guess: team.scoreGuess });
  }
  return { state, expect };
}

describe("score calculations: every consumer agrees with an independent oracle", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    window.HTMLElement.prototype.scrollIntoView = () => {};
  });
  after(() => window.close());
  const run = (js) => evalIn(window, js);

  function load(mode, seed, n) {
    const { state, expect } = buildGame(mode, seed, n);
    window.__g = state;
    run(`
      gameState = freshState();
      gameState.meta.mode = ${JSON.stringify(mode)};
      gameState.teams = __g.teams.map((t, i) => Object.assign(freshTeam("T" + (i + 1)), t));
      gameState.rounds = __g.rounds;
      gameState.wager1 = __g.wager1; gameState.halftime = __g.halftime;
      gameState.wager3 = __g.wager3; gameState.finalWager = __g.finalWager;
      gameState.gameStarted = true;
      renderAll();
    `);
    return expect;
  }

  for (const mode of MODES) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      it(`${mode} (seed ${seed}): grandTotal, sidebar, final results, audit and CSV agree`, () => {
        const expect = load(mode, seed * 7919 + mode.length, 5);
        const rows = run(`finalResultsRows()`);
        const csv = run(`buildRows()`);
        const rowsByIndex = {};
        rows.forEach((r) => (rowsByIndex[r.index] = r));
        expect.forEach((e, ti) => {
          const where = `${mode} seed ${seed} team ${ti}`;
          assert.equal(run(`grandTotal(${ti})`), e.total, `grandTotal ${where}`);
          const shown = window.document.querySelector(`#sidebarBody .score-row[data-ti="${ti}"] .sr-score`);
          assert.equal(+shown.textContent, e.total, `sidebar ${where}`);
          assert.equal(rowsByIndex[ti].score, e.total, `final results ${where}`);
          assert.equal(csv[ti].GrandTotal, e.total, `CSV GrandTotal ${where}`);
          // Per-round subtotals in the export.
          e.roundPts.slice(0, ROUNDS[mode]).forEach((p, ri) =>
            assert.equal(run(`roundSub(${ti}, ${ri})`), p, `roundSub R${ri + 1} ${where}`));
          // Guess difference strips CB and Bonus Item, keeps a manual adjustment.
          if (e.guess !== "") {
            assert.equal(rowsByIndex[ti].diff, Math.abs(e.total - e.stripped - e.guess), `diff ${where}`);
          } else assert.equal(rowsByIndex[ti].diff, null, `diff ${where}`);
          // Team Report: Grand Total line, and no "running figure differs" warning.
          run(`openAudit(${ti})`);
          const modal = window.document.getElementById("auditModal");
          assert.equal(+modal.querySelector(".aud-total .val").textContent, e.total, `audit total ${where}`);
          assert.equal(modal.querySelector(".aud-note")?.textContent.includes("differ") || false, false, `audit running total ${where}`);
          run(`closeAudit()`);
        });
      });

      it(`${mode} (seed ${seed}): ranking orders by total, then by closest guess`, () => {
        const expect = load(mode, seed * 104729 + mode.length, 6);
        const order = run(`ranked().map(r => r.index)`);
        const diff = (e) => (e.guess === "" ? Infinity : Math.abs(e.total - e.stripped - e.guess));
        const want = expect
          .map((e, i) => ({ i, e }))
          .sort((a, b) => b.e.total - a.e.total || diff(a.e) - diff(b.e) || a.i - b.i)
          .map((x) => x.i);
        assert.deepEqual(order, want);
      });

      it(`${mode} (seed ${seed}): score progression ends on the grand total`, () => {
        const expect = load(mode, seed * 31 + mode.length, 4);
        const prog = run(`progressionData()`);
        assert.equal(prog.labels.length, ROUNDS[mode]);
        prog.series.forEach((s) => {
          assert.equal(s.pts[s.pts.length - 1], expect[s.index].total, `${mode} team ${s.index}`);
          // Each step is that round's Q1-4 + bonus plus its Q5 wager (extras ride on the last point).
          let run_ = 0;
          s.pts.forEach((p, ri) => {
            run_ += expect[s.index].roundPts[ri] + expect[s.index].q5Pts[ri];
            const extras = ri === s.pts.length - 1 ? expect[s.index].extras : 0;
            assert.equal(p, run_ + extras, `${mode} team ${s.index} R${ri + 1}`);
          });
        });
      });
    }
  }

  for (const mode of MODES) {
    it(`${mode}: PDF export totals, standings order and CB column match the app`, () => {
      for (const seed of [11, 12, 13, 14]) {
        const expect = load(mode, seed * 97 + mode.length, 6);
        const { rec, standings } = run(`pdfScoreRecords()`);
        expect.forEach((e, ti) => {
          const where = `${mode} seed ${seed} team ${ti}`;
          assert.equal(rec[ti].tAF, e.total, `PDF total ${where}`);
          // PDF Diff strips CB + Bonus Item but keeps a manual adjustment, like the app's Diff.
          assert.equal(rec[ti].tAH, e.total - e.stripped - (e.guess === "" ? 0 : e.guess), `PDF diff ${where}`);
          // Round 1 band: extras + R1 questions + R1 bonus/wager = running total after Round 1.
          assert.equal(rec[ti].tK, e.extras + e.roundPts[0] + e.q5Pts[0], `PDF after R1 ${where}`);
        });
        assert.deepEqual(Array.from(standings, (s) => s.num - 1), Array.from(run(`ranked().map(r => r.index)`)), `PDF standings order ${mode} seed ${seed}`);
      }
    });
  }

  it("PDF totals include a manual adjustment and break ties by closest guess", () => {
    run(`gameState = freshState(); gameState.meta.mode = "regular";
      gameState.teams = ["A", "B", "C"].map(freshTeam);
      gameState.teams[0].adjustment = 4;  // A: 4 points from the adjustment alone
      gameState.teams[1].scoreGuess = 4;  // B: 0 points, guess off by 4
      gameState.teams[2].scoreGuess = 0;  // C: 0 points, exact guess, so C ranks above B`);
    const { rec, standings } = run(`pdfScoreRecords()`);
    assert.equal(rec[0].tAF, 4);
    assert.deepEqual(Array.from(standings, (s) => s.name), ["A", "C", "B"]);
  });

  it("preWagerTotal is the score going into each wager, before that wager counts", () => {
    for (const mode of MODES) {
      const expect = load(mode, 4242, 3);
      const types = { regular: ["halftime", "final"], theme: ["wager1", "halftime", "final"],
        tune: ["wager1", "halftime", "wager3", "final"], rivals: ["wager1", "halftime", "wager3", "final"] }[mode];
      const roundOf = { regular: { halftime: 1, final: 3 }, theme: { wager1: 0, halftime: 1, final: 2 },
        tune: { wager1: 0, halftime: 1, wager3: 2, final: 3 }, rivals: { wager1: 0, halftime: 1, wager3: 2, final: 3 } }[mode];
      expect.forEach((e, ti) => {
        types.forEach((type) => {
          const ri = roundOf[type];
          let want = e.extras;
          for (let k = 0; k <= ri; k++) want += e.roundPts[k];
          for (let k = 0; k < ri; k++) want += e.q5Pts[k];
          assert.equal(run(`preWagerTotal(${ti}, ${JSON.stringify(type)})`), want, `${mode} ${type} team ${ti}`);
        });
      });
    }
  });

  it("a full-marks night hits each mode's published perfect score (plus extras)", () => {
    const perfect = { regular: 146, theme: 95, tune: 126, rivals: 210 };
    for (const mode of MODES) {
      run(`gameState = freshState(); gameState.meta.mode = ${JSON.stringify(mode)}; gameState.teams = [freshTeam("A")];`);
      for (let ri = 0; ri < ROUNDS[mode]; ri++) {
        for (let qi = 0; qi < 4; qi++) {
          run(mode === "rivals"
            ? `gameState.rounds[${ri}].questions[${qi}][0] = { place: 1 };`
            : `gameState.rounds[${ri}].questions[${qi}][0] = { wager: ${POINTS[mode][ri][qi]}, correct: true };`);
        }
        if (mode === "regular" && (ri === 0 || ri === 2)) run(`gameState.rounds[${ri}].bonus[0] = 4;`);
        else if (Q5[mode][ri]) {
          const [store, cap] = Q5[mode][ri];
          run(`gameState.${store}[0] = { wager: ${cap}, correct: true };`);
        }
      }
      assert.equal(run(`grandTotal(0)`), perfect[mode], mode);
      assert.equal(run(`GUESS_LIMITS.${mode}`), perfect[mode], `${mode} guess limit`);
    }
  });

  it("a wager with no verdict, or a verdict with no wager, scores zero", () => {
    run(`gameState = freshState(); gameState.meta.mode = "theme"; gameState.teams = [freshTeam("A")];
      gameState.wager1[0] = { wager: 5 }; gameState.halftime[0] = { correct: true };`);
    assert.equal(run(`grandTotal(0)`), 0);
  });
});
