// Chart data and controls (js/host-tools.js), checked against a small game whose numbers are
// worked out by hand below, so a wrong total or rank shows up as a failed number, not just a
// chart that still draws. Complements tests/chart-types.test.js, which covers rendering of each
// kind on the sample game.
//
// The game (Regular mode, 4 teams). Round 1, wagers 1-4, bonus counts are x5 points... see score():
//   A: Q1 wager 4 right, Q2 wager 3 right, Q3 wager 2 wrong, Q4 wager 1 right  -> 4+3+0+1 = 8
//   B: Q1 wager 4 right, Q2 wager 3 wrong, Q3 wager 2 right, Q4 wager 1 right  -> 4+0+2+1 = 7
//   C: Q1 wager 4 wrong, Q2 wager 3 right, Q3 wager 2 right, Q4 wager 1 wrong  -> 0+3+2+0 = 5
//   D: (nobody answered)                                                       -> 0
// Round 2 (halftime round, wagers 1,3,5,7): A Q1 wager 7 wrong, B Q1 wager 7 right, C none.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

let w;
before(async () => {
  w = await loadAppWindow();
});
after(() => w.close());
const json = (expr) => JSON.parse(evalIn(w, `JSON.stringify(${expr})`));

const R = (wager, correct) => ({ wager, correct });
function game() {
  evalIn(
    w,
    `(() => {
      gameState = freshState();
      Object.assign(gameState.meta, { quizId: "ABC-1", location: "The Bar", date: "2025-02-03" });
      gameState.teams = ["A", "B", "C", "D"].map((n) => { const t = freshTeam(n); t.scoreGuess = 10; return t; });
      const q = gameState.rounds[0].questions;
      q[0][0] = ${JSON.stringify(R(4, true))};  q[0][1] = ${JSON.stringify(R(4, true))};  q[0][2] = ${JSON.stringify(R(4, false))};
      q[1][0] = ${JSON.stringify(R(3, true))};  q[1][1] = ${JSON.stringify(R(3, false))}; q[1][2] = ${JSON.stringify(R(3, true))};
      q[2][0] = ${JSON.stringify(R(2, false))}; q[2][1] = ${JSON.stringify(R(2, true))};  q[2][2] = ${JSON.stringify(R(2, true))};
      q[3][0] = ${JSON.stringify(R(1, true))};  q[3][1] = ${JSON.stringify(R(1, true))};  q[3][2] = ${JSON.stringify(R(1, false))};
      const r2 = gameState.rounds[1].questions;
      r2[0][0] = ${JSON.stringify(R(7, false))}; r2[0][1] = ${JSON.stringify(R(7, true))};
      gameState.gameStarted = true;
      chartSelection = null; chartKind = "progress"; diffCraftQ = true; chartLight = false;
      catchupAt = { by: "now", key: "" }; catchupCache = { key: "", rows: null };
      renderAll();
    })()`,
  );
}

describe("chart data (hand-checked numbers)", () => {
  beforeEach(game);

  it("running score after each round: labels stop at the last scored round", () => {
    const d = json("progressionData()");
    assert.deepEqual(d.labels, ["R1", "R2"]);
    const by = Object.fromEntries(d.series.map((s) => [s.name, s.pts]));
    assert.deepEqual(by.A, [8, 8]);
    assert.deepEqual(by.B, [7, 14]);
    assert.deepEqual(by.C, [5, 5]);
    assert.deepEqual(by.D, [0, 0]);
  });

  it("the last plotted point is exactly each team's grand total (bonus item, NJCB and adjustment included)", () => {
    evalIn(w, "gameState.teams[2].bonusItem = true; gameState.teams[2].njcb = true; gameState.teams[3].adjustment = -2; renderAll()");
    const d = json("progressionData()");
    d.series.forEach((s, ti) => assert.equal(s.pts.at(-1), evalIn(w, `grandTotal(${ti})`), s.name));
    assert.equal(d.series[2].pts.at(-1), 5 + 5 + 3);
    assert.equal(d.series[3].pts.at(-1), -2);
  });

  it("points by round excludes bonus item, NJCB and adjustments", () => {
    evalIn(w, "gameState.teams[0].adjustment = 100; renderAll()");
    const by = Object.fromEntries(json("roundPointsData()").series.map((s) => [s.name, s.pts]));
    assert.deepEqual(by.A, [8, 0]);
    assert.deepEqual(by.B, [7, 7]);
  });

  it("rank after each round: ties share a place, and the next place is skipped", () => {
    const by = Object.fromEntries(json("rankData()").series.map((s) => [s.name, s.pts]));
    assert.deepEqual(by.A, [1, 2]);
    assert.deepEqual(by.B, [2, 1]);
    assert.deepEqual(by.C, [3, 3]);
    assert.deepEqual(by.D, [4, 4]);
    evalIn(w, "gameState.rounds[0].questions[0][3] = { wager: 4, correct: true }; gameState.rounds[0].questions[1][3] = { wager: 3, correct: true }; gameState.rounds[0].questions[2][3] = { wager: 2, correct: true }; gameState.rounds[0].questions[3][3] = { wager: 1, correct: true }; gameState.rounds[0].questions[1][0] = { wager: 3, correct: false }; renderAll()");
    // D = 10 after R1; A = 4+0+0+1 = 5; B = 7; C = 5 -> A and C tie for 3rd
    const r1 = Object.fromEntries(json("rankData()").series.map((s) => [s.name, s.pts[0]]));
    assert.deepEqual(r1, { A: 3, B: 2, C: 3, D: 1 });
  });

  it("gap to leader is 0 for the leader and never negative", () => {
    const by = Object.fromEntries(json("gapData()").series.map((s) => [s.name, s.pts]));
    assert.deepEqual(by.A, [0, 6]);
    assert.deepEqual(by.B, [1, 0]);
    assert.deepEqual(by.C, [3, 9]);
    assert.deepEqual(by.D, [8, 14]);
  });

  it("chartSeriesData picks the series for the current kind", () => {
    for (const [k, fn] of [["progress", "progressionData"], ["rounds", "roundPointsData"], ["rank", "rankData"], ["gap", "gapData"]]) {
      evalIn(w, `chartKind = ${JSON.stringify(k)}`);
      assert.deepEqual(json("chartSeriesData()"), json(`${fn}()`), k);
    }
  });

  it("no scored round means no labels, and the modal says to score a round", () => {
    evalIn(w, "gameState = freshState(); gameState.teams = [freshTeam('A')]; chartSelection = null; openProgressChart()");
    assert.deepEqual(json("progressionData().labels"), []);
    assert.match(w.document.getElementById("chartOverlay").textContent, /Score a round to see how the teams are doing/);
    assert.equal(w.document.getElementById("chartCanvas"), null);
    assert.equal(w.document.querySelector("#chartOverlay .ht-actions"), null, "no download buttons without data");
  });

  it("question difficulty: percent right per question, unscored questions left out", () => {
    const d = json("difficultyData()");
    const find = (round, label) => d.find((x) => x.round === round && x.label === label);
    assert.deepEqual([find(1, "Q1").right, find(1, "Q1").n, find(1, "Q1").pct], [2, 3, 67]);
    assert.deepEqual([find(1, "Q2").right, find(1, "Q2").n, find(1, "Q2").pct], [2, 3, 67]);
    assert.equal(find(1, "Q3").pct, 67);
    assert.equal(find(1, "Q4").pct, 67);
    assert.equal(find(2, "Q1").pct, 50);
    assert.equal(find(2, "Q2"), undefined, "nobody scored yet");
    assert.ok(d.every((x) => x.pct >= 0 && x.pct <= 100));
  });

  it("a paused team's answers don't count toward difficulty", () => {
    evalIn(w, "gameState.teams[2].paused = true; 0");
    assert.equal(json("difficultyData()").find((x) => x.round === 1 && x.label === 'Q1').n, 2);
  });

  it("round 4 Q4 is labelled Craft unless switched to trivia", () => {
    evalIn(w, "gameState.rounds[3].questions[3][0] = { wager: 12, correct: true }; chartSelection = chartDefaultSelection(); 0");
    assert.ok(json("difficultyData()").some((x) => x.round === 4 && x.label === "Craft"));
    evalIn(w, "chartKind = 'difficulty'; diffSetCraftQ(false)");
    const d = json("difficultyData()");
    assert.ok(d.some((x) => x.round === 4 && x.label === "Q4"));
    assert.ok(!d.some((x) => x.label === "Craft"));
  });

  it("Revolution Rivals places are left out of difficulty", () => {
    evalIn(w, "gameState.meta.mode = 'rivals'; gameState.rounds[0].questions[0] = { 0: { place: 1 }, 1: { place: 2 } }; 0");
    assert.ok(!json("difficultyData()").some((x) => x.round === 1 && x.label === "Q1" && x.n > 0));
  });
});

describe("team selection and presets", () => {
  beforeEach(game);

  it("the default is the top 5 by rank", () => {
    assert.deepEqual(json("[...chartDefaultSelection()]"), [1, 0, 2, 3], "rank order: B, A, C, D");
    evalIn(w, "gameState.rounds = freshState().rounds; gameState.teams = Array.from({ length: 12 }, (_, i) => { const t = freshTeam('T' + i); t.adjustment = 100 - i; return t; }); renderAll()");
    assert.deepEqual(json("[...chartDefaultSelection()]"), [0, 1, 2, 3, 4]);
  });

  it("presets pick the right teams in rank order, and only the matching preset is highlighted", () => {
    // ranking: B(14) A(8) C(5) D(0)
    evalIn(w, "chartSelection = chartDefaultSelection(); chartPickPreset('top3')");
    assert.deepEqual(json("[...chartSelection]").sort(), [0, 1, 2]);
    assert.equal(evalIn(w, "chartPresetActive('top3')"), true);
    assert.equal(evalIn(w, "chartPresetActive('top5')"), false, "top5 would include D");
    evalIn(w, "chartPickPreset('all')");
    assert.equal(evalIn(w, "chartPresetActive('all')"), true);
    evalIn(w, "chartPickPreset('none')");
    assert.equal(evalIn(w, "chartSelection.size"), 0);
    assert.equal(evalIn(w, "chartPresetActive('none')"), true);
  });

  it("an unknown preset falls back to the top 5", () => {
    evalIn(w, "chartSelection = chartDefaultSelection(); chartPickPreset('bogus')");
    assert.equal(evalIn(w, "chartSelection.size"), 4, "only 4 teams exist");
  });

  it("the teams label describes the selection", () => {
    evalIn(w, "chartSelection = chartDefaultSelection()");
    assert.equal(evalIn(w, "chartTeamsLabel()"), "all teams");
    evalIn(w, "chartPickPreset('top3')");
    assert.equal(evalIn(w, "chartTeamsLabel()"), "top 3");
    evalIn(w, "chartSelection = new Set([3])");
    assert.equal(evalIn(w, "chartTeamsLabel()"), "1 team");
    evalIn(w, "chartSelection = new Set([0, 3])");
    assert.equal(evalIn(w, "chartTeamsLabel()"), "2 teams");
    evalIn(w, "chartSelection = new Set()");
    assert.equal(evalIn(w, "chartTeamsLabel()"), "0 teams");
  });

  it("opening the chart drops teams that were removed since last time", () => {
    evalIn(w, "chartSelection = new Set([0, 1, 2, 3]); gameState.teams.pop(); openProgressChart()");
    assert.deepEqual(json("[...chartSelection]").sort(), [0, 1, 2]);
  });

  it("the team checkboxes in the modal toggle the selection and keep focus", () => {
    evalIn(w, "chartSelection = null; openProgressChart(); chartSheet(true)");
    const box = w.document.getElementById("chartTeam3");
    assert.equal(box.checked, true);
    box.focus();
    box.checked = false;
    box.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.equal(evalIn(w, "chartSelection.has(3)"), false);
    assert.equal(w.document.getElementById("chartTeam3").checked, false);
    assert.equal(w.document.activeElement.id, "chartTeam3", "focus survives the redraw");
  });

  it("the chip list is ordered by rank and escapes team names", () => {
    evalIn(w, `gameState.teams[2].name = '<img src=x onerror="window.__p=1">'; chartSelection = null; openProgressChart()`);
    const chips = [...w.document.querySelectorAll("#chartOverlay .ht-chip")].map((c) => c.textContent);
    assert.deepEqual(chips.slice(0, 2), ["B", "A"]);
    assert.equal(w.document.querySelector("#chartOverlay .ht-chips img"), null);
    assert.equal(w.__p, undefined);
  });
});

describe("chart text: title, summary, alt text, file name", () => {
  beforeEach(() => {
    game();
    evalIn(w, "chartSelection = chartDefaultSelection(); openProgressChart()");
  });

  it("title: kind, team label, quiz id", () => {
    assert.equal(evalIn(w, "chartTitle()"), "Score progression · all teams · ABC-1");
    evalIn(w, "chartSetKind('difficulty')");
    assert.equal(evalIn(w, "chartTitle()"), "Question difficulty · ABC-1", "difficulty has no team list");
    evalIn(w, "gameState.meta.quizId = ''; 0");
    assert.equal(evalIn(w, "chartTitle()"), "Question difficulty");
  });

  it("alt text states each picked team's final number", () => {
    const alt = evalIn(w, "chartAltText(...(() => { const d = chartSeriesData(); return [d.series, d.labels]; })())");
    assert.match(alt, /^Line chart of running score after R1, R2\./);
    assert.match(alt, /A finishes at 8; B finishes at 14; C finishes at 5; D finishes at 0/);
  });

  it("alt text wording follows the kind", () => {
    const alt = (k) => {
      evalIn(w, `chartSetKind(${JSON.stringify(k)})`);
      return evalIn(w, "(() => { const d = chartSeriesData(); return chartAltText(d.series, d.labels); })()");
    };
    assert.match(alt("rounds"), /Bar chart of points earned in R1, R2\..*B earned 7/);
    assert.match(alt("rank"), /A ends in place 2/);
    assert.match(alt("gap"), /A ends 6 behind/);
    assert.match(alt("difficulty"), /Round 1 Q1 67%/);
    assert.match(alt("catchup"), /Can they catch the leaders\?.*B: first/);
  });

  it("alt text says so when no team is selected", () => {
    evalIn(w, "chartPickPreset('none')");
    assert.equal(evalIn(w, "(() => { const d = chartSeriesData(); return chartAltText(d.series, d.labels); })()"), "No teams selected");
  });

  it("the canvas carries the alt text as its accessible name", () => {
    assert.match(w.document.getElementById("chartCanvas").getAttribute("aria-label"), /^Line chart of running score/);
  });

  it("the summary row shows teams, theme, and the as-of point for catch-up", () => {
    assert.match(evalIn(w, "chartSummaryRow(false)"), /Teams: all teams[\s\S]*Theme: dark/);
    evalIn(w, "chartSetLight(true)");
    assert.match(evalIn(w, "chartSummaryRow(false)"), /Theme: light/);
    evalIn(w, "chartSetKind('catchup')");
    assert.match(evalIn(w, "chartSummaryRow(false)"), /As of: now/);
    assert.match(evalIn(w, "chartSummaryRow(true)"), /R4 Q4: Craft/);
  });

  it("the Options sheet has a Light/Dark radio, and the chart opens in the app's theme", () => {
    evalIn(w, "chartLightControl()");
    evalIn(w, "document.documentElement.setAttribute('data-theme','light'); openProgressChart()");
    assert.equal(evalIn(w, "chartLight"), true);
    assert.equal(w.document.querySelectorAll('input[name="chartTheme"]').length, 2);
    assert.equal(w.document.querySelector('input[name="chartTheme"]:checked').value, "light");
    evalIn(w, "document.documentElement.setAttribute('data-theme','dark'); openProgressChart()");
    assert.equal(evalIn(w, "chartLight"), false);
    assert.equal(w.document.querySelector('input[name="chartTheme"]:checked').value, "dark");
  });

  it("the image file name is date_venue_quiz_kind.png, accents folded, & spelled out", () => {
    assert.equal(evalIn(w, "chartImageName()"), "2025-02-03_the-bar_ABC-1_score-progression.png");
    evalIn(w, "gameState.meta.location = 'Café Zoë & Co.'; chartSetKind('gap')");
    assert.equal(evalIn(w, "chartImageName()"), "2025-02-03_cafe-zoe-and-co_ABC-1_gap-to-leader.png");
    evalIn(w, "gameState.meta.location = ''; gameState.meta.quizId = ''; 0");
    assert.equal(evalIn(w, "chartImageName()"), "2025-02-03_gap-to-leader.png");
  });

  it("the kind selector has every kind and switching it re-renders the title", () => {
    const sel = w.document.getElementById("chartKindSel");
    assert.deepEqual([...sel.options].map((o) => o.value), ["progress", "rounds", "correct", "gap", "catchup", "rank", "difficulty"]);
    sel.value = "rank";
    sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.match(w.document.querySelector("#chartOverlay h2").textContent, /Rank by round/);
    evalIn(w, "chartSetKind('nonsense')");
    assert.equal(evalIn(w, "chartKind"), "rank", "unknown kinds are ignored");
  });

  it("Close and Esc hide the chart; G opens it from the keyboard", () => {
    evalIn(w, "closeProgressChart()");
    assert.ok(!w.document.getElementById("chartOverlay").classList.contains("show"));
    w.document.body.dispatchEvent(new w.KeyboardEvent("keydown", { key: "g", bubbles: true }));
    assert.ok(w.document.getElementById("chartOverlay").classList.contains("show"));
    w.document.body.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.ok(!w.document.getElementById("chartOverlay").classList.contains("show"));
  });
});

describe("niceTicks", () => {
  const ticks = (a, b, n) => json(`niceTicks(${a}, ${b}, ${n})`);
  it("covers the range with round steps", () => {
    assert.deepEqual(ticks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
    assert.deepEqual(ticks(0, 87, 4), [0, 50, 100]);
    assert.deepEqual(ticks(0, 14, 5), [0, 5, 10, 15]);
  });
  it("includes negative values", () => {
    const t = ticks(-12, 30, 5);
    assert.ok(t[0] <= -12 && t.at(-1) >= 30);
    assert.ok(t.includes(0));
  });
  it("a flat series still gives finite ticks that include the value", () => {
    for (const v of [0, 5]) {
      const t = ticks(v, v, 5);
      assert.ok(t.length >= 1 && t.every(Number.isFinite));
      assert.ok(t[0] <= v && t.at(-1) >= v);
    }
  });
  it("ticks are evenly spaced and ascending", () => {
    for (const [a, b] of [[0, 3], [0, 999], [-50, 50], [0, 0.5]]) {
      const t = ticks(a, b, 6);
      const step = t[1] - t[0];
      assert.ok(step > 0);
      for (let i = 2; i < t.length; i++) assert.ok(Math.abs(t[i] - t[i - 1] - step) < 1e-6, `[${a},${b}] ${t}`);
    }
  });
});

describe("catch the leaders, as of a point in the game", () => {
  beforeEach(game);

  it("steps run in play order and are flagged by whether anyone was scored", () => {
    const steps = json("catchupSteps()");
    assert.deepEqual(steps.slice(0, 5).map((s) => s.key), ["0:q0", "0:q1", "0:q2", "0:q3", "0:b"]);
    assert.equal(steps.find((s) => s.key === "0:q3").has, true);
    assert.equal(steps.find((s) => s.key === "0:b").has, false);
    assert.equal(steps.find((s) => s.key === "1:q1").has, false);
    assert.equal(steps.find((s) => s.key === "1:q0").has, true);
    assert.equal(steps.filter((s) => s.last).length, 4, "one closing step per round");
  });

  it("choices stop at the last scored step; 'round' keeps only closing steps", () => {
    const byQ = json("catchupChoices('question')");
    assert.equal(byQ.at(-1).key, "1:q0");
    assert.equal(byQ[0].label, "After R1 Q1");
    // Round 2 has been started, so round 1 counts as finished even though its bonus was never scored.
    assert.deepEqual(json("catchupChoices('round').map(c => [c.key, c.label])"), [["0:b", "After round 1"]]);
  });

  it("the pick falls back to live when the saved one no longer exists", () => {
    evalIn(w, "catchupAt = { by: 'question', key: '3:q3' }");
    assert.equal(evalIn(w, "catchupPick()"), null);
    evalIn(w, "catchupAt = { by: 'question', key: '0:q1' }");
    assert.equal(evalIn(w, "catchupPick().label"), "After R1 Q2");
  });

  it("catchupSetBy lands on the latest step, or back on 'now' when there is nothing to show", () => {
    evalIn(w, "chartSelection = chartDefaultSelection(); openProgressChart(); catchupSetBy('question')");
    assert.equal(evalIn(w, "catchupAt.key"), "1:q0");
    evalIn(w, "catchupSetBy('round')");
    assert.equal(evalIn(w, "catchupAt.key"), "0:b");
    evalIn(w, "gameState.rounds[1].questions = [{}, {}, {}, {}]; renderAll(); catchupSetBy('round')");
    assert.equal(evalIn(w, "catchupAt.by"), "now", "no finished round once only round 1 is partly scored");
  });

  it("gameAsOf blanks everything after the pick and drops round-less extras, leaving the live game alone", () => {
    evalIn(w, "gameState.teams[0].bonusItem = true; gameState.teams[1].adjustment = 9; 0");
    const live = evalIn(w, "JSON.stringify(gameState)");
    const copy = json("gameAsOf({ key: '0:q1' })");
    assert.deepEqual(Object.keys(copy.rounds[0].questions[1]).sort(), ["0", "1", "2"], "the picked question stays");
    assert.deepEqual(copy.rounds[0].questions[2], {});
    assert.deepEqual(copy.rounds[0].questions[3], {});
    assert.deepEqual(copy.rounds[1].questions[0], {});
    assert.equal(copy.teams[0].bonusItem, false);
    assert.equal(copy.teams[1].adjustment, 0);
    assert.equal(evalIn(w, "JSON.stringify(gameState)"), live);
  });

  it("totals as of an earlier question are what had been scored by then", () => {
    evalIn(w, "chartSelection = chartDefaultSelection(); openProgressChart(); catchupSetBy('question'); catchupSetKey('0:q1')");
    const rows = json("catchupData()");
    const total = (n) => rows.find((r) => r.name === n).total;
    assert.deepEqual([total("A"), total("B"), total("C")], [7, 4, 3]);
    assert.equal(evalIn(w, "grandTotal(0)"), 8, "the live game still has all its scores");
  });

  it("remainingMax: the most a team could still add, never negative", () => {
    // D has scored nothing: Q1-4 (4+3+2+1 / 1+3+5+7 / 2+4+6+8 / 3+6+9+12), two bonuses, halftime, final
    assert.equal(evalIn(w, "remainingMax(3)"), 10 + 16 + 20 + 30 + 20 + 20 + 10 + 20);
    for (let ti = 0; ti < 4; ti++) assert.ok(evalIn(w, `remainingMax(${ti})`) >= 0);
    // A has scored all of round 1's Q1-4: only the wager 1,3,5 slots left in R2... plus later rounds
    assert.ok(evalIn(w, "remainingMax(0)") < evalIn(w, "remainingMax(3)"));
  });

  it("catchupData is cached until the game changes", () => {
    const a = evalIn(w, "catchupData()");
    assert.equal(evalIn(w, "catchupData()"), a, "same object from the cache");
    evalIn(w, "gameState.teams[3].adjustment = 5; 0");
    assert.notEqual(evalIn(w, "catchupData()"), a);
  });

  it("odds are the same on every call for the same game (seeded, not random)", () => {
    const a = JSON.stringify(json("catchupData()"));
    evalIn(w, "catchupCache = { key: '', rows: null }");
    assert.equal(JSON.stringify(json("catchupData()")), a);
  });

  it("seededRandom: same seed same sequence, values in [0,1), different seeds differ", () => {
    const seq = (seed) => json(`(() => { const r = seededRandom(${seed}); return Array.from({ length: 5 }, r); })()`);
    assert.deepEqual(seq(7), seq(7));
    assert.notDeepEqual(seq(7), seq(8));
    for (const v of seq(123)) assert.ok(v >= 0 && v < 1);
  });

  it("paused teams are not in the catch-up table", () => {
    evalIn(w, "gameState.teams[3].paused = true; catchupCache = { key: '', rows: null }");
    assert.deepEqual(json("catchupData().map(r => r.name)").sort(), ["A", "B", "C"]);
  });
});

describe("saving, copying and sharing the image", () => {
  beforeEach(() => {
    game();
    evalIn(w, "chartSelection = chartDefaultSelection(); openProgressChart(); window.__alerts = []; appAlert = (m) => { window.__alerts.push(String(m)); return Promise.resolve(); }");
    // jsdom has no canvas; give new <canvas> elements a recording context and a toBlob.
    w.HTMLCanvasElement.prototype.getContext = function () {
      return new Proxy({}, { get: (_t, k) => (k === "measureText" ? (s) => ({ width: String(s).length * 8 }) : () => {}), set: () => true });
    };
    w.HTMLCanvasElement.prototype.toBlob = function (cb) {
      cb(new w.Blob(["png-bytes"], { type: "image/png" }));
    };
  });

  it("the image is drawn at 1200x675 on a fresh canvas, not the on-screen one", async () => {
    let size;
    const orig = w.HTMLCanvasElement.prototype.toBlob;
    w.HTMLCanvasElement.prototype.toBlob = function (cb) {
      size = [this.width, this.height, this.id];
      cb(new w.Blob(["x"], { type: "image/png" }));
    };
    const b = await evalIn(w, "chartImageBlob()");
    w.HTMLCanvasElement.prototype.toBlob = orig;
    assert.deepEqual(size, [1200, 675, ""]);
    assert.equal(b.type, "image/png");
  });

  it("Download saves the PNG under the chart's file name", async () => {
    let got;
    const orig = w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click = function () {
      got = { name: this.download, url: this.href };
    };
    try {
      await evalIn(w, "downloadChartImage()");
    } finally {
      w.HTMLAnchorElement.prototype.click = orig;
    }
    assert.equal(got.name, "2025-02-03_the-bar_ABC-1_score-progression.png");
    assert.equal(w.__mockBlobUrls.get(got.url).type, "image/png");
  });

  it("Download says so when the browser can't make an image", async () => {
    w.HTMLCanvasElement.prototype.toBlob = undefined;
    await evalIn(w, "downloadChartImage()");
    assert.match(w.__alerts.at(-1), /could not create the image/);
  });

  it("Copy writes a PNG ClipboardItem and flashes Copied; failure points to Download", async () => {
    let written;
    w.ClipboardItem = class {
      constructor(o) {
        this.o = o;
      }
    };
    Object.defineProperty(w.navigator, "clipboard", { value: { write: async (items) => (written = items) }, configurable: true });
    evalIn(w, "renderChartModal()");
    const btn = w.document.getElementById("chartCopyBtn");
    assert.equal(btn.hidden, false, "button shown when the browser supports it");
    await evalIn(w, "copyChartImage()");
    assert.ok(written[0].o["image/png"]);
    assert.match(btn.innerHTML, /Copied/);
    Object.defineProperty(w.navigator, "clipboard", { value: { write: async () => { throw new Error("denied"); } }, configurable: true });
    await evalIn(w, "copyChartImage()");
    assert.match(w.__alerts.at(-1), /use Download image instead/);
    delete w.navigator.clipboard;
  });

  it("Copy and Share are hidden where the browser can't do them", () => {
    delete w.ClipboardItem;
    evalIn(w, "renderChartModal()");
    assert.equal(w.document.getElementById("chartCopyBtn").hidden, true);
    assert.equal(w.document.getElementById("chartShareBtn").hidden, true);
  });

  it("Share hands the file to the share sheet, or downloads when files can't be shared", async () => {
    let shared, downloaded = 0;
    w.navigator.canShare = () => true;
    w.navigator.share = async (d) => (shared = d);
    await evalIn(w, "shareChartImage()");
    assert.equal(shared.files[0].name, "2025-02-03_the-bar_ABC-1_score-progression.png");
    assert.equal(shared.title, "Score progression");
    w.navigator.canShare = () => false;
    const orig = w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click = () => downloaded++;
    try {
      await evalIn(w, "shareChartImage()");
    } finally {
      w.HTMLAnchorElement.prototype.click = orig;
    }
    assert.equal(downloaded, 1);
    w.navigator.canShare = () => true;
    w.navigator.share = async () => { throw new Error("AbortError"); };
    await assert.doesNotReject(evalIn(w, "shareChartImage()"), "dismissing the share sheet is not an error");
    delete w.navigator.canShare;
    delete w.navigator.share;
  });
});

describe("score race panel", () => {
  it("raceStep picks a gridline step that gives about six lines", () => {
    assert.equal(evalIn(w, "raceStep(20)"), 5);
    assert.equal(evalIn(w, "raceStep(60)"), 10);
    assert.equal(evalIn(w, "raceStep(100)"), 20);
    assert.equal(evalIn(w, "raceStep(300)"), 50);
    assert.equal(evalIn(w, "raceStep(100000)"), 1000);
  });

  it("a team keeps its colour while it stays in the top five, and freed colours are reused", () => {
    evalIn(w, "raceSlots.clear()");
    assert.deepEqual(json("raceColourSlots(['a','b','c'])"), [0, 1, 2]);
    assert.deepEqual(json("raceColourSlots(['c','a','b'])"), [2, 0, 1], "order changed, colours followed the teams");
    assert.deepEqual(json("raceColourSlots(['c','a','d'])"), [2, 0, 1], "b left, d takes b's freed slot");
    assert.deepEqual(json("raceColourSlots(['d'])"), [1]);
  });

  it("raceSvg draws one group per team: top five in colour on top, the rest grey, ranks at the line ends", () => {
    const labels = ["R1", "R2"];
    const series = Array.from({ length: 7 }, (_, i) => ({ name: "T" + i, pts: [10 * (7 - i), 20 * (7 - i)] }));
    const order = [0, 1, 2, 3, 4, 5, 6];
    const svg = evalIn(w, `raceSvg(400, 200, ${JSON.stringify(labels)}, ${JSON.stringify(series)}, ${JSON.stringify(order)}, [0, 1, 2, 3, 4], true)`);
    assert.equal((svg.match(/<g data-race=/g) || []).length, 7);
    assert.equal((svg.match(/var\(--race-rest\)/g) || []).length, 2 * 1, "two grey teams, one visible line each");
    for (let k = 1; k <= 5; k++) assert.match(svg, new RegExp(`class="race-end"[^>]*>${k}<`));
    assert.match(svg, /R2 so far/, "an unfinished round is labelled");
    assert.ok(svg.indexOf('data-race="0"') > svg.indexOf('data-race="4"'), "leader drawn last, so on top");
    assert.match(svg, /<title>T0: R1 70, R2 140<\/title>/);
  });

  it("raceSvg handles a single round (one point per team) and negative scores", () => {
    const svg = evalIn(w, `raceSvg(300, 150, ["R1"], [{ name: "A", pts: [-15] }, { name: "B", pts: [20] }], [1, 0], [0, 1], false)`);
    assert.doesNotMatch(svg, /NaN|Infinity/);
    assert.match(svg, />-/, "a negative axis label is drawn");
  });

  it("team names in the race are escaped", () => {
    const svg = evalIn(w, `raceSvg(300, 150, ["R1"], [{ name: '<script>x</script>', pts: [5] }], [0], [0], false)`);
    assert.doesNotMatch(svg, /<script>/);
  });

  it("raceHighlight marks one team in both the chart and the legend, and none for null", () => {
    const panel = w.document.getElementById("racePanel");
    panel.innerHTML = '<g data-race="1"></g><button data-race="1"></button><g data-race="2"></g>';
    evalIn(w, "raceHighlight('1')");
    assert.equal(panel.querySelectorAll(".race-on").length, 2);
    evalIn(w, "raceHighlight(null)");
    assert.equal(panel.querySelectorAll(".race-on").length, 0);
    panel.innerHTML = "";
  });
});
