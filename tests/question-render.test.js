// js/question-render.js: renderWQ, renderBQ, renderSpecialWager (renderHT, renderFW), and the
// Sort helpers (unansweredTeams, sortMoveCount, applyQuestionSort), in all four game modes.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn, openRounds } = require("./helpers/load-app");

const MODES = ["regular", "theme", "tune", "rivals"];
// Teams are entered Charlie (0), alpha (1), Bravo (2), so the A-Z order is alpha, Bravo, Charlie.
const setup = (mode) =>
  `questionSortPending = {}; taMenuKey = null; collapsedQuestions.clear();
   gameState = freshState(); gameState.gameStarted = true; gameState.meta.mode = "${mode}";
   gameState.teams = ["Charlie", "alpha", "Bravo"].map(freshTeam); renderAll();`;

describe("question rendering", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  // Renders one block's HTML into a detached element so it can be queried.
  const parse = (expr) => {
    const d = w.document.createElement("div");
    d.innerHTML = E(expr);
    return d;
  };
  const names = (el) => [...el.querySelectorAll(".ta-name")].map((n) => n.textContent.trim());
  before(async () => {
    w = await loadAppWindow();
    openRounds(w);
  });
  after(() => w.close());

  for (const mode of MODES) {
    describe(mode, () => {
      beforeEach(() => E(setup(mode)));

      it("renderWQ: one A-Z row per team, with this mode's buttons", () => {
        const el = parse("renderWQ(0, 0)");
        assert.ok(el.querySelector("#qblock-0-0.question-block"));
        assert.deepEqual(names(el), ["alpha", "Bravo", "Charlie"]);
        assert.equal(el.querySelectorAll(".team-answer").length, 3);
        assert.match(el.querySelector(".q-round-tag").textContent, /^Round 1/);
        assert.match(el.querySelector(".q-badge").textContent, /3 left/);
        const row = el.querySelector(".team-answer");
        if (mode === "rivals") {
          assert.deepEqual([...row.querySelectorAll(".place-btn")].map((b) => b.firstChild.textContent), ["#1", "#2", "#3", "Other"]);
          assert.equal(row.querySelectorAll(".wager-btn:not(.place-btn)").length, 0);
        } else {
          const want = JSON.parse(E("JSON.stringify(roundWagers(0))"));
          assert.deepEqual([...row.querySelectorAll(".wager-btn")].map((b) => +b.textContent), want);
          assert.equal(row.querySelectorAll(".place-btn").length, 0);
        }
        assert.equal(row.querySelector(".ta-pts").textContent, "—");
      });

      it("renderWQ: shows an answer's points, its badge and the Done state", () => {
        if (mode === "rivals") {
          E(`gameState.rounds[0].questions[0][0] = { place: 2 }; gameState.rounds[0].questions[0][1] = { place: 0 };
             gameState.rounds[0].questions[0][2] = { place: 1 };`);
        } else {
          E(`gameState.rounds[0].questions[0][0] = { wager: 3, correct: true };
             gameState.rounds[0].questions[0][1] = { wager: 2, correct: false };
             gameState.rounds[0].questions[0][2] = { wager: 4, correct: true };`);
        }
        const el = parse("renderWQ(0, 0)");
        assert.match(el.querySelector(".q-badge").textContent, /Done/);
        assert.ok(el.querySelector(".question-block").classList.contains("q-done"));
        const pts = (n) => el.querySelector(`[data-ta="0-0-${n}"] .ta-pts`).textContent;
        if (mode === "rivals") {
          assert.deepEqual([pts(0), pts(1), pts(2)], ["+7", "0", "+10"]);
          assert.equal(el.querySelectorAll(".place-btn.selected").length, 3);
          assert.ok(el.querySelector('[data-ta="0-0-1"] .place-btn.selected .bg-incorrect'));
          assert.ok(el.querySelector('[data-ta="0-0-2"] .place-btn.selected .bg-correct'));
        } else {
          assert.deepEqual([pts(0), pts(1), pts(2)], ["+3", "0", "+4"]);
          assert.ok(el.querySelector('[data-ta="0-0-0"] .wager-btn.correct .bg-correct'));
          assert.ok(el.querySelector('[data-ta="0-0-1"] .wager-btn.incorrect .bg-incorrect'));
        }
      });

      it("renderWQ: skips paused teams, shows No Answer, and opens a name menu", () => {
        E(`gameState.teams[2].paused = true; gameState.rounds[0].questions[0][1] = { noAnswer: true };
           taMenuKey = "q-0-0-0";`);
        const el = parse("renderWQ(0, 0)");
        assert.deepEqual(names(el), ["alpha", "Charlie"]);
        const no = el.querySelector('[data-ta="0-0-1"]');
        assert.ok(no.querySelector(".ta-noanswer"));
        assert.equal(no.querySelectorAll(".wager-btn").length, 0);
        assert.equal(no.querySelector(".ta-pts").textContent, "0");
        const open = el.querySelector('[data-ta="0-0-0"]');
        assert.ok(open.classList.contains("ta-menu-open"));
        assert.deepEqual([...open.querySelectorAll(".sr-menu button")].map((b) => b.textContent), ["Team Report", "No Answer"]);
      });

      it("renderWQ: a beer round, and a locked question", () => {
        E(`gameState.teams.forEach((t, ti) => (gameState.rounds[0].questions[0][ti] = ${mode === "rivals" ? "{ place: 1 }" : "{ wager: 1, correct: true }"}));`);
        const beer = parse("renderWQ(0, 0)");
        if (mode === "rivals") {
          // Place answers carry no wager, so Revolution Rivals has no Beer Round on Q1-4.
          assert.equal(beer.querySelector(".beer-round"), null);
          assert.match(beer.querySelector(".q-badge").textContent, /Done/);
        } else {
          assert.ok(beer.querySelector(".question-block.beer-round"));
          assert.match(beer.querySelector(".q-badge").textContent, /Beer Round/);
        }
        const locked = parse("renderWQ(0, 2)");
        assert.ok(locked.querySelector(".question-block.q-locked"));
        assert.match(locked.querySelector(".q-locked-badge").textContent, /Score Q2 first/);
        assert.equal(locked.querySelector(".q-locked-badge").getAttribute("title"), E("questionLockedMessage(0, 2)"));
      });

      it("renderWQ, renderBQ and renderSpecialWager: collapse state, and the Crowd-Wisdom tally only when that setting is on", () => {
        const answer =
          mode === "rivals"
            ? "{ place: 1 }"
            : "{ wager: 1, correct: true }";
        E(`gameState.rounds[0].questions[0][0] = ${answer}; gameState.finalWager[0] = { wager: 2, correct: true };
           collapsedQuestions.add('0-0');`);
        assert.ok(parse("renderWQ(0, 0)").querySelector(".question-block.q-collapsed"));
        const stats = () => [parse("renderWQ(0, 0)"), parse('renderSpecialWager("final")')].map((el) => el.querySelectorAll(".q-stats-row").length);
        E("savePrefs({ ...loadPrefs(), qResultToggle: false })");
        assert.deepEqual(stats(), [0, 0]);
        E("savePrefs({ ...loadPrefs(), qResultToggle: true })");
        // Revolution Rivals has no correct/incorrect tally on Q1-4; its Q5 wager still does.
        assert.deepEqual(stats(), [mode === "rivals" ? 0 : 1, 1]);
        E("savePrefs({ ...loadPrefs(), qResultToggle: false })");
      });

      it("renderBQ: five choices per team in Regular, and no bonus in the Q5-wager modes", () => {
        if (mode !== "regular") {
          assert.equal(E("hasBonusQ(0)"), false);
          assert.equal(w.document.querySelectorAll("#bqblock-0").length, 0);
          return;
        }
        E(`gameState.rounds[0].bonus[0] = 3; gameState.rounds[0].bonus[1] = 0; gameState.rounds[0].bonus[2] = 4;
           gameState.rounds[0].questions[3][0] = { wager: 1, correct: true };`);
        const el = parse("renderBQ(0)");
        assert.ok(el.querySelector("#bqblock-0"));
        assert.deepEqual(names(el), ["alpha", "Bravo", "Charlie"]);
        const row = (ti) => el.querySelector(`[data-ta="bq-0-${ti}"]`);
        assert.equal(row(0).querySelectorAll(".bonus-choice-btn").length, 5);
        assert.equal(row(0).querySelector(".bonus-pts").textContent, "+15");
        assert.ok(row(0).querySelector(".bonus-choice-btn.correct"));
        assert.equal(row(1).querySelector(".bonus-pts").textContent, "0");
        assert.ok(row(1).querySelector(".bonus-choice-btn.incorrect"));
        assert.equal(row(2).querySelector(".bonus-pts").textContent, "+20");
        assert.equal(el.querySelector(".beer-round"), null, "only all 4s is a Beer Round");
        E("gameState.rounds[0].bonus = { 0: 4, 1: 4, 2: 4 }");
        assert.match(parse("renderBQ(0)").querySelector(".q-beer").textContent, /Beer Round/);
      });

      it("renderBQ: No Answer, a locked bonus, and paused teams (Regular)", () => {
        if (mode !== "regular") return;
        const locked = parse("renderBQ(0)");
        assert.ok(locked.querySelector(".question-block.q-locked"));
        assert.match(locked.querySelector(".q-locked-badge").textContent, /Score Q4 first/);
        E(`gameState.rounds[0].bonus[0] = 0; gameState.rounds[0].bonusNone = { 0: true };
           gameState.teams[2].paused = true; taMenuKey = "bq-0-1";`);
        const el = parse("renderBQ(0)");
        assert.deepEqual(names(el), ["alpha", "Charlie"]);
        assert.ok(el.querySelector('[data-ta="bq-0-0"] .ta-noanswer'));
        assert.equal(el.querySelectorAll('[data-ta="bq-0-0"] .bonus-choice-btn').length, 0);
        assert.ok(el.querySelector('[data-ta="bq-0-1"].ta-menu-open .sr-menu'));
      });

      it("renderSpecialWager: every wager block this mode has, with its caps and setters", () => {
        const types = JSON.parse(E("JSON.stringify([0,1,2,3].map(roundWagerType).filter(Boolean))"));
        assert.ok(types.length >= 2);
        for (const type of types) {
          const el = parse(`renderSpecialWager("${type}")`);
          const max = E(`wagerMax("${type}")`);
          assert.ok(el.querySelector(`#swblock-${type}.special-section`), type);
          assert.equal(el.classList.length, 0);
          assert.deepEqual(names(el), ["alpha", "Bravo", "Charlie"]);
          const opts = [...el.querySelector(".sw-select").options].map((o) => o.value);
          assert.deepEqual(opts, ["", ...Array.from({ length: max }, (_, i) => String(i + 1))]);
          assert.match(el.querySelector(".sw-title-sub").textContent, mode === "rivals" ? new RegExp(`WAGER ON #1 \\(1-${max}\\)`) : new RegExp(`BONUS WAGER \\(1-${max}\\)`));
          assert.equal(el.querySelectorAll(".result-btn").length, 6);
          assert.equal(el.querySelector(".special-section").classList.contains("final-wager"), type === "final");
        }
      });

      it("renderSpecialWager: points, No Answer, paused teams, collapse, and the menu", () => {
        const type = "final";
        E(`gameState.finalWager[0] = { wager: 5, correct: true }; gameState.finalWager[1] = { wager: 7, correct: false };
           gameState.finalWager[2] = { noAnswer: true }; collapsedSpecialWagers.clear(); collapsedSpecialWagers.add("final");`);
        let el = parse(`renderSpecialWager("${type}")`);
        const pts = (ti) => el.querySelector(`[data-ta="final-${ti}"] .ta-pts`);
        assert.equal(pts(0).textContent, "+5");
        assert.ok(pts(0).classList.contains("pts-pos"));
        assert.equal(pts(1).textContent, "-7");
        assert.ok(pts(1).classList.contains("pts-neg"));
        assert.equal(pts(2).textContent, "0");
        assert.ok(el.querySelector('[data-ta="final-2"] .ta-noanswer'));
        assert.equal(el.querySelectorAll('[data-ta="final-2"] .sw-select, [data-ta="final-2"] .result-btn').length, 0);
        assert.ok(el.querySelector(".special-section.sw-collapsed"));
        assert.ok(el.querySelector('[data-ta="final-0"] .result-btn.correct-sel .bg-correct'));
        assert.ok(el.querySelector('[data-ta="final-1"] .result-btn.incorrect-sel .bg-incorrect'));
        assert.equal(el.querySelector('[data-ta="final-0"] .sw-select').value, "5");
        E(`collapsedSpecialWagers.clear(); gameState.teams[2].paused = true; taMenuKey = "sw-final-0";`);
        el = parse(`renderSpecialWager("${type}")`);
        assert.deepEqual(names(el), ["alpha", "Charlie"]);
        assert.ok(el.querySelector('[data-ta="final-0"].ta-menu-open .sr-menu'));
        assert.equal(el.querySelector(".sw-collapsed"), null);
      });

      it("renderHT and renderFW are the halftime and final blocks", () => {
        assert.equal(E('renderHT() === renderSpecialWager("halftime")'), true);
        assert.equal(E('renderFW() === renderSpecialWager("final")'), true);
        assert.ok(parse("renderHT()").querySelector("#swblock-halftime"));
        assert.ok(parse("renderFW()").querySelector("#swblock-final"));
      });
    });
  }

  it("a Beer Round on a wager block shows the badge in the Q5-wager modes only (Rivals has none)", () => {
    for (const [mode, expectBeer] of [["theme", true], ["tune", true], ["regular", true], ["rivals", false]]) {
      E(setup(mode));
      E(`gameState.halftime = { 0: { wager: 1, correct: true }, 1: { wager: 1, correct: true }, 2: { wager: 1, correct: true } };`);
      const el = parse('renderSpecialWager("halftime")');
      assert.equal(!!el.querySelector(".special-section.beer-round"), expectBeer, mode);
    }
  });

  describe("Sort", () => {
    beforeEach(() => E(setup("regular")));
    const ans = (ti) => `gameState.rounds[0].questions[0][${ti}] = { wager: 1, correct: true };`;
    const order = () => [...w.document.querySelectorAll("#qblock-0-0 .ta-name")].map((n) => n.textContent.trim());

    it("unansweredTeams lists the teams the answered test rejects", () => {
      E(ans(1));
      assert.deepEqual([...E("unansweredTeams((ti) => qAnswered(0, 0, ti))")].sort(), [0, 2]);
      assert.equal(E("unansweredTeams(() => true).size"), 0);
      assert.equal(E("unansweredTeams(() => false).size"), 3);
    });

    it("sortMoveCount is 0 on a fresh list and counts rows a Sort would move", () => {
      assert.equal(E("sortMoveCount('0-0', (ti) => qAnswered(0, 0, ti))"), 0);
      E(ans(1)); // alpha answered: Sort would put Bravo and Charlie above it
      assert.equal(E("sortMoveCount('0-0', (ti) => qAnswered(0, 0, ti))"), 3);
      E("applyQuestionSort('0-0', (ti) => qAnswered(0, 0, ti))");
      assert.equal(E("sortMoveCount('0-0', (ti) => qAnswered(0, 0, ti))"), 0);
    });

    it("sortMoveCount ignores paused teams", () => {
      E(`${ans(2)} gameState.teams[1].paused = true;`);
      // Shown: Bravo (answered) and Charlie. A Sort lifts Charlie over Bravo: two rows move.
      assert.equal(E("sortMoveCount('0-0', (ti) => qAnswered(0, 0, ti))"), 2);
    });

    it("applyQuestionSort stores the unanswered set and redraws", () => {
      E(ans(1));
      assert.deepEqual(order(), ["alpha", "Bravo", "Charlie"]);
      E("applyQuestionSort('0-0', (ti) => qAnswered(0, 0, ti))");
      assert.deepEqual(order(), ["Bravo", "Charlie", "alpha"]);
      assert.deepEqual([...E("questionSortPending['0-0']")].sort(), [0, 2]);
    });

    it("scoring a row, re-rendering and typing never move a row; only the dot appears", () => {
      E("applyQuestionSort('0-0', (ti) => qAnswered(0, 0, ti))"); // all unanswered on top, still A-Z
      const before = order();
      E("cycleW(0, 0, 2, 1)"); // score Bravo
      assert.deepEqual(order(), before);
      const input = w.document.querySelector("#sec-meta input");
      input.focus();
      input.value = "typing";
      E("renderAll(); renderAll()");
      assert.deepEqual(order(), before, "rows hold still");
      const btn = w.document.querySelector("#qblock-0-0 .q-sort-btn");
      assert.ok(btn.classList.contains("can-resort"));
      assert.ok(btn.querySelector(".resort-dot"));
      btn.click();
      assert.deepEqual(order(), ["alpha", "Charlie", "Bravo"]);
      assert.equal(w.document.querySelector("#qblock-0-0 .q-sort-btn .resort-dot"), null);
    });

    it("the bonus and wager Sort buttons use their own keys and answered tests", () => {
      E(`gameState.rounds[0].questions[3][0] = { wager: 1, correct: true }; gameState.rounds[0].bonus[1] = 2;
         gameState.finalWager[2] = { wager: 3, correct: true };`);
      E("sortBonusQuestion(0)");
      assert.deepEqual([...E("questionSortPending.b0")].sort(), [0, 2]);
      E("sortSpecialWager('final')");
      assert.deepEqual([...E("questionSortPending['sw-final']")].sort(), [0, 1]);
      const bq = [...w.document.querySelectorAll("#bqblock-0 .ta-name")].map((n) => n.textContent.trim());
      assert.deepEqual(bq, ["Bravo", "Charlie", "alpha"]);
      const fw = [...w.document.querySelectorAll("#swblock-final .ta-name")].map((n) => n.textContent.trim());
      assert.deepEqual(fw, ["alpha", "Charlie", "Bravo"]);
    });

    it("the Sort button reads 'back to A-Z' once every team is scored, and counts teams in its label", () => {
      E(`${ans(0)} ${ans(1)} ${ans(2)} questionSortPending['0-0'] = new Set([2]); renderAll();`);
      const btn = w.document.querySelector("#qblock-0-0 .q-sort-btn");
      assert.match(btn.title, /back to A-Z/);
      assert.match(btn.getAttribute("aria-label"), /would move/);
    });
  });
});
