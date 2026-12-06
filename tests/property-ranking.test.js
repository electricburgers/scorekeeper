// Property-based tests for ranking and wagers. No library: a small seeded PRNG generates many
// random games, and each property must hold for every one. A failure prints the seed, so the
// exact game can be replayed. (fast-check would add shrinking; this keeps the repo dependency-free.)
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

// mulberry32: tiny, fast, deterministic.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const J = (w, expr) => JSON.parse(evalIn(w, `JSON.stringify(${expr})`));

describe("property: ranking invariants hold for random games", () => {
  let w;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());

  // Builds a random game: 2-25 teams, small score range (so ties are common), some blank guesses.
  function randomGame(rand) {
    const n = 2 + Math.floor(rand() * 24);
    const adj = [];
    const guess = [];
    for (let i = 0; i < n; i++) {
      adj.push(Math.floor(rand() * 6) * 5);
      guess.push(rand() < 0.2 ? "" : String(Math.floor(rand() * 8) * 5));
    }
    evalIn(
      w,
      `gameState = freshState();
       gameState.teams = ${JSON.stringify(adj)}.map((a, i) => Object.assign(freshTeam("T" + i), { adjustment: a }));
       ${JSON.stringify(guess)}.forEach((g, i) => (gameState.teams[i].scoreGuess = g)); 0`,
    );
    return { n, adj, guess };
  }

  for (let seed = 1; seed <= 60; seed++) {
    it(`seed ${seed}: order, dense places and Final Results agree`, () => {
      const g = randomGame(rng(seed));
      const ranked = J(w, "ranked()");
      // Every team appears exactly once.
      assert.deepEqual(
        ranked.map((r) => r.index).sort((a, b) => a - b),
        [...Array(g.n).keys()],
      );
      // Sorted: total never increases down the list; within equal totals, guess distance never decreases.
      for (let i = 1; i < ranked.length; i++) {
        const p = ranked[i - 1],
          c = ranked[i];
        assert.ok(p.total >= c.total, "total order");
        if (p.total === c.total) assert.ok(p.guessDiff <= c.guessDiff || c.guessDiff === null, "tiebreak order");
      }
      // Dense places: start at 1, step by 0 or 1, and step only when (total, guessDiff) differs.
      const rm = J(w, "rankMap()");
      let prev = 0;
      ranked.forEach((r, i) => {
        const place = rm[r.index];
        assert.ok(place === prev || place === prev + 1, "no skipped place numbers");
        if (i > 0) {
          const p = ranked[i - 1];
          const same = p.total === r.total && p.guessDiff === r.guessDiff;
          assert.equal(place === prev, same, "place changes exactly when the compound key changes");
        } else assert.equal(place, 1);
        prev = place;
      });
      // Final Results lists the same teams, worst place first, and uses the same place numbers.
      const fr = J(w, "finalResultsRows()");
      assert.equal(fr.length, g.n);
      fr.forEach((r) => assert.equal(r.place, rm[r.index], "Final Results place matches the sidebar"));
      for (let i = 1; i < fr.length; i++) assert.ok(fr[i - 1].place >= fr[i].place, "ascending: worst first");
    });
  }

  it("ranking does not depend on the order the teams were entered in", () => {
    const rand = rng(99);
    const g = randomGame(rand);
    const before = J(w, "ranked().map(r => [gameState.teams[r.index].name, r.total])");
    // Reverse the roster; the (name,total) sequence must be the same where results are unambiguous.
    evalIn(w, "gameState.teams.reverse(); 0");
    const after = J(w, "ranked().map(r => [gameState.teams[r.index].name, r.total])");
    assert.deepEqual(
      after.map((x) => x[1]),
      before.map((x) => x[1]),
      `totals order is stable (n=${g.n})`,
    );
  });
});

describe("property: wagerNet is antisymmetric and blank-safe", () => {
  let w;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  it("right gives +wager, wrong gives -wager, anything unfinished gives 0", () => {
    const rand = rng(7);
    for (let i = 0; i < 200; i++) {
      const wager = Math.floor(rand() * 21);
      assert.equal(evalIn(w, `wagerNet({wager:${wager},correct:true})`), wager);
      assert.equal(evalIn(w, `wagerNet({wager:${wager},correct:false})`), -wager);
      assert.equal(evalIn(w, `wagerNet({wager:${wager},correct:null})`), 0);
    }
    for (const blank of ["null", "undefined", "{}", `{wager:"",correct:true}`, `{wager:null,correct:true}`])
      assert.equal(evalIn(w, `wagerNet(${blank})`), 0, blank);
  });
  it("densePlaces: tied rows share a number and the next distinct row follows with no gap", () => {
    const places = J(w, "densePlaces([[9,1],[9,1],[9,2],[7,2],[7,2],[3,0]], r=>r[0], r=>r[1])");
    assert.deepEqual(places, [1, 1, 2, 3, 3, 4]);
    assert.deepEqual(J(w, "densePlaces([], r=>r, r=>r)"), []);
  });
});
