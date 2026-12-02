// 25 unit tests aimed squarely at score ACCURACY. Each builds the exact gameState it needs (no
// clicks, no rendering) and asserts on a return value, with hand-computed expected numbers, so a
// wrong total can't hide behind a second implementation of the same arithmetic.
// Complements unit-scoring.test.js (helpers) and score-calculations.test.js (random-game oracle):
// this file pins the edge cases — hostile/legacy data, tie-breaks, per-round rules, and the
// pieces the exports are built from.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

// evalIn returns objects from the jsdom realm; round-trip through JSON so deepEqual compares
// ordinary Node-realm values. (Infinity becomes null, so Infinity checks use E() directly.)
const J = (w, expr) => JSON.parse(evalIn(w, `JSON.stringify(${expr})`));

describe("unit: score accuracy", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  // Fresh game in `mode` with the named teams; no rendering involved.
  const game = (names = ["A", "B"], mode = "regular") =>
    E(`gameState = freshState(); gameState.meta.mode = "${mode}";
       gameState.teams = ${JSON.stringify(names)}.map(freshTeam); 0`);
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());

  // ---- per-answer and per-round points ----

  it("1. answerPoints: a Rivals place wins over a stray wager/correct on the same answer", () => {
    assert.equal(E(`answerPoints({ place: 2, wager: 9, correct: true })`), 7);
  });

  it("2. answerPoints: an out-of-range place scores 0, never NaN or undefined", () => {
    assert.deepEqual(J(w, `[{place:4},{place:-1},{place:NaN},{place:99}].map(answerPoints)`), [0, 0, 0, 0]);
  });

  it("3. roundSub Round 1: correct wagers + 5 per bonus part, wrong wagers add nothing", () => {
    game(["A"]);
    E(`const q = gameState.rounds[0].questions;
       q[0][0] = {wager:1,correct:true}; q[1][0] = {wager:2,correct:false};
       q[2][0] = {wager:3,correct:true}; q[3][0] = {wager:4,correct:false};
       gameState.rounds[0].bonus[0] = 2;`);
    assert.equal(E(`roundSub(0, 0)`), 1 + 3 + 10);
  });

  it("4. roundSub: a bonus part count of 0 is a real score of 0, a missing bonus is also 0", () => {
    game(["A", "B"]);
    E(`gameState.rounds[2].bonus[0] = 0;`);
    assert.deepEqual(J(w, `[roundSub(0,2), roundSub(1,2)]`), [0, 0]);
  });

  it("5. roundSub: bonus data in Rounds 2 and 4 (regular) or in any Q5-wager mode never counts", () => {
    game(["A"]);
    E(`gameState.rounds[1].bonus[0] = 4; gameState.rounds[3].bonus[0] = 4;`);
    assert.equal(E(`roundSub(0,1) + roundSub(0,3)`), 0);
    for (const m of ["theme", "tune", "rivals"]) {
      game(["A"], m);
      E(`gameState.rounds[0].bonus[0] = 4; gameState.rounds[2].bonus[0] = 4;`);
      assert.equal(E(`roundSub(0,0) + roundSub(0,2)`), 0, m);
    }
  });

  it("6. roundSub in Rivals scores places only: 10 + 7 + 4 + 0 = 21 for a round", () => {
    game(["A"], "rivals");
    E(`const q = gameState.rounds[2].questions;
       q[0][0] = {place:1}; q[1][0] = {place:2}; q[2][0] = {place:3}; q[3][0] = {place:0};`);
    assert.equal(E(`roundSub(0,2)`), 21);
  });

  // ---- wager stores ----

  it("7. wager points coerce numeric strings (a hand-edited save) instead of concatenating", () => {
    game(["A"]);
    E(`gameState.halftime[0] = {wager:"7",correct:true}; gameState.finalWager[0] = {wager:"20",correct:false};`);
    assert.equal(E(`htPts(0)`), 7);
    assert.equal(E(`fwPts(0)`), -20);
    assert.equal(E(`grandTotal(0)`), -13);
  });

  it("8. the Round 1 and Round 3 Q5 stores only count in the modes that own them", () => {
    game(["A"]);
    E(`gameState.wager1[0] = {wager:5,correct:true}; gameState.wager3[0] = {wager:15,correct:true};`);
    assert.equal(E(`grandTotal(0)`), 0, "regular ignores wager1/wager3");
    game(["A"], "theme");
    E(`gameState.wager1[0] = {wager:5,correct:true}; gameState.wager3[0] = {wager:15,correct:true};`);
    assert.equal(E(`grandTotal(0)`), 5, "theme counts wager1 only");
    game(["A"], "tune");
    E(`gameState.wager1[0] = {wager:5,correct:true}; gameState.wager3[0] = {wager:15,correct:false};`);
    assert.equal(E(`grandTotal(0)`), 5 - 15, "tune counts both");
  });

  it("9. a wager entered without a verdict (or the reverse) scores 0 in every wager store", () => {
    game(["A"], "tune");
    E(`gameState.wager1[0] = {wager:5}; gameState.halftime[0] = {correct:true};
       gameState.wager3[0] = {wager:15}; gameState.finalWager[0] = {correct:false};`);
    assert.equal(E(`grandTotal(0)`), 0);
  });

  it("10. Theme Night's Round 3 'final' wager is counted exactly once", () => {
    game(["A"], "theme");
    E(`gameState.finalWager[0] = {wager:20,correct:true};`);
    assert.equal(E(`grandTotal(0)`), 20);
    assert.equal(E(`preWagerTotal(0, "final")`), 0);
  });

  // ---- grand total composition ----

  it("11. grandTotal can go negative: wrong wagers and a negative adjustment are not floored at 0", () => {
    game(["A"]);
    E(`gameState.halftime[0] = {wager:10,correct:false}; gameState.finalWager[0] = {wager:20,correct:false};
       gameState.teams[0].adjustment = -3;`);
    assert.equal(E(`grandTotal(0)`), -33);
  });

  it("12. grandTotal of a team index that doesn't exist is 0, not NaN or a throw", () => {
    game(["A"]);
    assert.equal(E(`grandTotal(7)`), 0);
    assert.equal(E(`Number.isNaN(grandTotal(-1))`), false);
  });

  it("13. a blank wager box ('' or null) is 0 points and never NaN", () => {
    game(["A", "B"]);
    E(`gameState.halftime[0] = {wager:"",correct:true}; gameState.finalWager[1] = {wager:null,correct:true};`);
    assert.deepEqual(J(w, `[grandTotal(0), grandTotal(1)]`), [0, 0]);
  });

  it("14. a perfect Regular night with every extra: 146 + 5 (item) + 3 (NJCB) = 154", () => {
    game(["A"]);
    const waggers = [[1, 2, 3, 4], [1, 3, 5, 7], [2, 4, 6, 8], [3, 6, 9, 12]];
    waggers.forEach((ws, ri) => ws.forEach((v, qi) => E(`gameState.rounds[${ri}].questions[${qi}][0] = {wager:${v},correct:true};`)));
    E(`gameState.rounds[0].bonus[0] = 4; gameState.rounds[2].bonus[0] = 4;
       gameState.halftime[0] = {wager:10,correct:true}; gameState.finalWager[0] = {wager:20,correct:true};
       gameState.teams[0].bonusItem = true; gameState.teams[0].njcb = true;`);
    assert.equal(E(`grandTotal(0)`), 154);
  });

  // ---- guess difference and ranking ----

  it("15. guess Diff strips Bonus Item and NJCB but keeps a manual adjustment", () => {
    game(["A"]);
    E(`gameState.rounds[0].questions[0][0] = {wager:4,correct:true};
       gameState.teams[0].bonusItem = true; gameState.teams[0].njcb = true;
       gameState.teams[0].adjustment = 2; gameState.teams[0].scoreGuess = 4;`);
    // total = 4 + 5 + 3 + 2 = 14; stripped = 6; |6 - 4| = 2
    assert.equal(E(`teamScoreRows()[0].guessDiff`), 2);
    assert.equal(E(`finalResultsRows()[0].diff`), 2);
    assert.equal(E(`finalResultsRows()[0].diffSign`), -1, "guess 4 is under the adjusted 6");
  });

  it("16. a team with no guess has Infinity distance, but a guess of 0 is a real guess", () => {
    game(["A", "B"]);
    E(`gameState.teams[1].scoreGuess = 0;`);
    assert.equal(E(`teamScoreRows()[0].guessDiff === Infinity`), true);
    assert.equal(E(`teamScoreRows()[1].guessDiff`), 0);
    assert.equal(E(`finalResultsRows().find(r => r.index === 1).guess`), 0);
  });

  it("17. equal totals: the closer guess ranks higher, no-guess ranks below any guess", () => {
    game(["A", "B", "C"]);
    E(`for (const t of [0,1,2]) gameState.rounds[0].questions[0][t] = {wager:4,correct:true};
       gameState.teams[0].scoreGuess = 9; gameState.teams[1].scoreGuess = 5;`);
    assert.deepEqual(J(w, `ranked().map(r => r.index)`), [1, 0, 2]);
  });

  it("18. equal totals and equal guess distance share a place; the next team takes the very next number", () => {
    game(["A", "B", "C", "D"]);
    E(`for (const t of [0,1,2]) gameState.rounds[0].questions[0][t] = {wager:4,correct:true};
       gameState.teams[0].scoreGuess = 6; gameState.teams[1].scoreGuess = 2; // both 2 away from 4
       gameState.teams[2].scoreGuess = 4;`);
    assert.deepEqual(J(w, `rankMap()`), { 0: 2, 1: 2, 2: 1, 3: 3 });
  });

  it("19. finalResultsRows flags the tie and crowns exactly one 'closer' team per tied score", () => {
    game(["A", "B", "C"]);
    E(`for (const t of [0,1]) gameState.rounds[0].questions[0][t] = {wager:3,correct:true};
       gameState.teams[0].scoreGuess = 10; gameState.teams[1].scoreGuess = 4;`);
    const rows = J(w, `finalResultsRows()`);
    const by = (n) => rows.find((r) => r.name === n);
    assert.equal(by("A").tie, true);
    assert.equal(by("B").tie, true);
    assert.equal(by("C").tie, false);
    assert.equal(rows.filter((r) => r.tieWinner).length, 1);
    assert.equal(by("B").tieWinner, true);
  });

  it("20. finalResultsRows is worst-place-first, and places are dense and start at 1", () => {
    game(["A", "B", "C"]);
    E(`gameState.rounds[0].questions[0][0] = {wager:1,correct:true};
       gameState.rounds[0].questions[1][1] = {wager:2,correct:true};
       gameState.rounds[0].questions[2][2] = {wager:3,correct:true};`);
    const rows = J(w, `finalResultsRows()`);
    assert.deepEqual(rows.map((r) => r.name), ["A", "B", "C"]);
    assert.deepEqual(rows.map((r) => r.place), [3, 2, 1]);
  });

  // ---- memo, beer rounds, progress, migration, export building blocks ----

  it("21. withScoreMemo caches inside one pass only: the next read after it sees new data", () => {
    game(["A"]);
    const r = J(w, `(() => {
      gameState.rounds[0].questions[0][0] = {wager:4,correct:true};
      const during = withScoreMemo(() => {
        const first = grandTotal(0);
        gameState.rounds[0].questions[0][0].correct = false; // mutate mid-pass
        return [first, grandTotal(0)];
      });
      return { during, after: grandTotal(0) };
    })()`);
    assert.deepEqual(r.during, [4, 4]);
    assert.equal(r.after, 0, "memo must not outlive the render pass");
  });

  it("22. isBeerRound ignores paused teams, and is false when every team is paused", () => {
    game(["A", "B", "C"]);
    E(`gameState.rounds[0].questions[0][0] = {wager:1,correct:true};
       gameState.rounds[0].questions[0][1] = {wager:2,correct:true};
       gameState.teams[2].paused = true;`);
    assert.equal(E(`isBeerRound(0,0)`), true);
    E(`gameState.rounds[0].questions[0][1].correct = false;`);
    assert.equal(E(`isBeerRound(0,0)`), false);
    E(`gameState.teams.forEach(t => t.paused = true);`);
    assert.equal(E(`isBeerRound(0,0)`), false);
  });

  it("23. a paused team's points still count in its own total (pausing hides, it doesn't zero)", () => {
    game(["A", "B"]);
    E(`gameState.rounds[0].questions[0][0] = {wager:4,correct:true}; gameState.teams[0].paused = true;`);
    assert.equal(E(`grandTotal(0)`), 4);
    assert.equal(E(`finalResultsRows().find(r => r.index === 0).score`), 4);
  });

  it("24. migrateState never changes anyone's score, and migrating twice is a no-op", () => {
    const before_ = J(w, `(() => {
      gameState = freshState(); gameState.meta.mode = "tune";
      gameState.teams = [freshTeam("A"), freshTeam("B")];
      gameState.rounds[0].questions[0][0] = {wager:4,correct:true};
      gameState.rounds[1].questions[1][1] = {wager:3,correct:true};
      gameState.wager3[0] = {wager:15,correct:false};
      gameState.teams[1].adjustment = 2; gameState.teams[1].njcb = true;
      const raw = JSON.parse(JSON.stringify(gameState));
      const once = migrateState(JSON.parse(JSON.stringify(raw)));
      const twice = migrateState(JSON.parse(JSON.stringify(once)));
      const totals = (s) => { gameState = s; return [0, 1].map(grandTotal); };
      return { a: totals(raw), b: totals(once), c: totals(twice) };
    })()`);
    assert.deepEqual(before_.a, [-11, 8]);
    assert.deepEqual(before_.b, before_.a);
    assert.deepEqual(before_.c, before_.a);
  });

  it("25. buildRows: the CSV's parts add up to its own GrandTotal, and Rank matches the app", () => {
    game(["A", "B"]);
    E(`const q = gameState.rounds;
       q[0].questions[0][0] = {wager:4,correct:true}; q[0].bonus[0] = 3;
       q[1].questions[1][0] = {wager:3,correct:true}; gameState.halftime[0] = {wager:6,correct:false};
       q[2].questions[2][0] = {wager:6,correct:true}; q[2].bonus[0] = 1;
       q[3].questions[3][0] = {wager:12,correct:false}; gameState.finalWager[0] = {wager:20,correct:true};
       gameState.teams[0].bonusItem = true; gameState.teams[0].njcb = true; gameState.teams[0].adjustment = -1;
       q[0].questions[0][1] = {wager:1,correct:true};`);
    const rows = J(w, `buildRows()`);
    const r = rows[0];
    const parts = r.R1Subtotal + r.R2Subtotal + r.R3Subtotal + r.R4Subtotal + r.HalfTimePts + r.FinalWagerPts +
      r.BonusItem * 5 + r.NJCB * 3 + r.Adjustment;
    assert.equal(r.GrandTotal, parts);
    assert.equal(r.GrandTotal, 4 + 15 + 3 + 6 + 5 - 6 + 20 + 5 + 3 - 1);
    assert.deepEqual(rows.map((x) => x.Rank), [1, 2]);
    assert.equal(rows[1].GrandTotal, 1);
    // every column the export promises exists on every row
    const cols = J(w, `expCols()`);
    cols.forEach((c) => assert.ok(c in r, `missing column ${c}`));
  });
});
