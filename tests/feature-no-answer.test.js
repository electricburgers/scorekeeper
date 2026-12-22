// No Answer: tap a team's name on a question row for a menu with Team Report and No Answer.
// A team marked No Answer scores 0 with no wager, counts as a response for Unlock Next Question,
// and is replaced when the team is scored normally.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn, openRounds } = require("./helpers/load-app");

describe("No Answer", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  // jsdom objects come from another realm, so compare them as JSON.
  const same = (expr, obj, msg) => assert.equal(E(`JSON.stringify(${expr})`), JSON.stringify(obj), msg);
  const $ = (sel) => w.document.querySelector(sel);
  const menuButtons = () => Array.from(w.document.querySelectorAll(".ta-menu button")).map((b) => b.textContent);
  const escape = () => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  before(async () => {
    w = await loadAppWindow();
    openRounds(w);
  });
  after(() => w.close());
  // Four teams, so Unlock Next Question needs a single response. Team D (index 3) has Q4 scored in
  // every round, which opens each round's Bonus and wager for the other three teams.
  beforeEach(() =>
    E(`closeAudit(); taMenuKey = null; gameState = freshState(); gameState.gameStarted = true;
       gameState.teams = ["A","B","C","D"].map((n) => freshTeam("Team " + n));
       gameState.rounds.forEach((r) => (r.questions[3][3] = { wager: 1, correct: true })); renderAll();`),
  );

  it("Q1-4: scores 0, counts as a response, is replaced by a real score, and clears", () => {
    assert.equal(E("questionResponseCount(0, 0)"), 0);
    E("toggleNoAnswer(0, 0, 1)");
    same(`gameState.rounds[0].questions[0][1]`, { noAnswer: true });
    assert.equal(E("questionResponseCount(0, 0)"), 1);
    assert.equal(E("grandTotal(1)"), 0);
    assert.equal(E("isAnswered(gameState.rounds[0].questions[0][1])"), true);
    // Q2 is no longer locked behind Q1 just because one team sat Q1 out.
    assert.equal(E("questionLocked(0, 1)"), false);
    E("gameState.rounds[0].questions[0] = {}");
    assert.equal(E("questionLocked(0, 1)"), true);
    E("toggleNoAnswer(0, 0, 1)");
    // A wager replaces it.
    E("cycleW(0, 0, 1, 3)");
    same(`gameState.rounds[0].questions[0][1]`, { wager: 3, correct: true });
    assert.equal(E("grandTotal(1)"), 3);
    // No Answer replaces the score, and a second toggle clears the slot.
    E("toggleNoAnswer(0, 0, 1)");
    same(`gameState.rounds[0].questions[0][1]`, { noAnswer: true });
    assert.equal(E("grandTotal(1)"), 0);
    E("toggleNoAnswer(0, 0, 1)");
    assert.equal(E("gameState.rounds[0].questions[0][1]"), undefined);
  });

  it("Q1-4: the row swaps the wager buttons for a No Answer pill showing 0", () => {
    E("toggleNoAnswer(0, 0, 2)");
    const row = $('[data-ta="0-0-2"]');
    assert.ok(row.querySelector(".ta-noanswer"));
    assert.equal(row.querySelectorAll(".wager-btn").length, 0);
    assert.equal(row.querySelector(".ta-pts").textContent, "0");
  });

  it("Rivals: a place replaces No Answer", () => {
    E('gameState.meta.mode = "rivals"; renderAll(); toggleNoAnswer(0, 0, 0)');
    same(`gameState.rounds[0].questions[0][0]`, { noAnswer: true });
    E("setPlace(0, 0, 0, 2)");
    same(`gameState.rounds[0].questions[0][0]`, { place: 2 });
  });

  it("Bonus: stored as 0 plus a flag, removed by setB, and not counted as 4 incorrect", () => {
    E("toggleNoAnswerBonus(0, 2)");
    assert.equal(E("gameState.rounds[0].bonus[2]"), 0);
    assert.equal(E("gameState.rounds[0].bonusNone[2]"), true);
    assert.equal(E("grandTotal(2)"), 0);
    assert.equal(E("bonusNoAnswer(0, 2)"), true);
    assert.equal(E("bonusBreakdown(gameState.rounds[0].bonus, 4, gameState.rounds[0].bonusNone).done"), 0);
    assert.match($('[data-ta="bq-0-2"]').innerHTML, /ta-noanswer/);
    // Picking 0 for real keeps the 0 but drops the flag, so it is a real 0 (4 incorrect parts) again.
    E("setB(0, 2, 0)");
    assert.equal(E("gameState.rounds[0].bonus[2]"), 0);
    assert.equal(E("gameState.rounds[0].bonusNone[2]"), undefined);
    assert.equal(E("bonusBreakdown(gameState.rounds[0].bonus, 4, gameState.rounds[0].bonusNone).done"), 4);
    // A number replaces No Answer.
    E("toggleNoAnswerBonus(0, 2); setB(0, 2, 3)");
    assert.equal(E("gameState.rounds[0].bonus[2]"), 3);
    assert.equal(E("gameState.rounds[0].bonusNone[2]"), undefined);
    assert.equal(E("grandTotal(2)"), 15);
    // Clearing returns the row to unscored.
    E("toggleNoAnswerBonus(0, 2); toggleNoAnswerBonus(0, 2)");
    assert.equal(E("gameState.rounds[0].bonus[2]"), undefined);
    assert.equal(E("gameState.rounds[0].bonusNone[2]"), undefined);
  });

  it("Bonus: removing a team re-keys the flag", () => {
    E("toggleNoAnswerBonus(0, 2)");
    E("removeTeamAt(0)");
    assert.equal(E("bonusNoAnswer(0, 1)"), true);
    assert.equal(E("bonusNoAnswer(0, 2)"), false);
  });

  it("Bonus: a save without bonusNone loads as empty", () => {
    const s = JSON.parse(E("JSON.stringify(freshState())"));
    delete s.rounds[0].bonusNone;
    E(`gameState = migrateState(${JSON.stringify(s)}); renderAll();`);
    assert.equal(E("bonusNoAnswer(0, 0)"), false);
  });

  it("wager stores: scores 0, replaced by every setter, and counts for the next round's gate", () => {
    for (const [type, store, set] of [
      ["halftime", "halftime", "setHW"],
      ["final", "finalWager", "setFW"],
      ["wager1", "wager1", "setW1"],
      ["wager3", "wager3", "setW3"],
    ]) {
      E(`toggleNoAnswerSpecial("${type}", 0)`);
      same(`gameState.${store}[0]`, { noAnswer: true }, type);
      assert.equal(E("grandTotal(0)"), 0, type);
      assert.equal(E(`wagerDone(gameState.${store}[0])`), true, type);
      E(`${set}(0, 2)`);
      same(`gameState.${store}[0]`, { wager: 2 }, type);
      E(`toggleNoAnswerSpecial("${type}", 0); toggleNoAnswerSpecial("${type}", 0)`);
      assert.equal(E(`gameState.${store}[0]`), undefined, type);
    }
  });

  it("wager stores: round 2's Q1 gate counts a No Answer on the halftime wager", () => {
    // Regular mode: Round 1's Q5 is a Bonus, Round 2's is the halftime wager.
    assert.equal(E("prevRoundBonusCount(1)"), 0);
    E("toggleNoAnswerBonus(0, 0)");
    assert.equal(E("prevRoundBonusCount(1)"), 1);
    E("toggleNoAnswerSpecial('halftime', 0)");
    assert.equal(E("prevRoundBonusCount(2)"), 1);
  });

  it("respects the scoring locks", () => {
    E("gameState.rounds.forEach((r) => (r.questions[3] = {}))");
    // Q2 is locked until Q1 has a response, and the Bonus until Q4 has one.
    E("toggleNoAnswer(0, 1, 0)");
    assert.equal(E("gameState.rounds[0].questions[1][0]"), undefined);
    E("toggleNoAnswerBonus(0, 0)");
    assert.equal(E("gameState.rounds[0].bonus[0]"), undefined);
    E("toggleNoAnswerSpecial('halftime', 0)");
    assert.equal(E("gameState.halftime[0]"), undefined);
  });

  it("is blocked while Event Details are incomplete", () => {
    E("gameState.gameStarted = false; gameState.meta.quizId = ''");
    E("toggleNoAnswer(0, 0, 0)");
    assert.equal(E("gameState.rounds[0].questions[0][0]"), undefined);
  });

  it("the menu: opens under the row, one at a time, closes on a second tap and on Esc", async () => {
    // Closing slides the drawer up first and removes it when the slide ends (jsdom has no animationend, so a timer)
    w.__motion = true;
    const slid = () => new Promise((r) => setTimeout(r, 400));
    const name = (key) => $(`[data-tak="${key}"]`);
    name("q-0-0-1").click();
    assert.deepEqual(menuButtons(), ["Team Report", "No Answer"]);
    assert.equal(name("q-0-0-1").getAttribute("aria-expanded"), "true");
    assert.ok($('[data-ta="0-0-1"]').classList.contains("ta-menu-open"));
    assert.ok($('[data-ta="0-0-1"] .ta-menu'));
    name("q-0-0-2").click();
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 1);
    assert.ok($('[data-ta="0-0-2"] .ta-menu'));
    name("q-0-0-2").click();
    assert.ok($(".ta-menu.ta-menu-out"), "the open drawer slides up before it goes");
    await slid();
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 0);
    name("q-0-0-3").click();
    assert.ok($(".ta-menu.ta-menu-in"), "a freshly opened drawer slides down");
    escape();
    await slid();
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 0);
    assert.equal(w.document.activeElement, name("q-0-0-3"));
    assert.equal(name("q-0-0-3").getAttribute("aria-expanded"), "false");
  });

  it("the menu labels follow the team's state", () => {
    $('[data-tak="q-0-0-0"]').click();
    assert.equal(menuButtons()[1], "No Answer");
    $('[data-tak="q-0-0-0"]').click();
    E("cycleW(0, 0, 0, 1)");
    $('[data-tak="q-0-0-0"]').click();
    assert.equal(menuButtons()[1], "No Answer (replaces score)");
    w.document.querySelectorAll(".ta-menu button")[1].click();
    same(`gameState.rounds[0].questions[0][0]`, { noAnswer: true });
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 0);
    $('[data-tak="q-0-0-0"]').click();
    assert.equal(menuButtons()[1], "Clear No Answer");
  });

  it("the menu works on the Bonus and wager rows, and Team Report opens the report", () => {
    $('[data-tak="bq-0-1"]').click();
    assert.deepEqual(menuButtons(), ["Team Report", "No Answer"]);
    $('[data-tak="sw-halftime-1"]').click();
    assert.ok($('[data-ta="halftime-1"] .ta-menu'));
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 1);
    w.document.querySelectorAll(".ta-menu button")[0].click();
    assert.ok($("#auditOverlay").classList.contains("show"));
    assert.match($("#auditModal").textContent, /Team B/);
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 0);
  });

  it("Enter on the focused name opens the menu", () => {
    const n = $('[data-tak="q-0-0-0"]');
    n.focus();
    n.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    assert.equal(w.document.querySelectorAll(".ta-menu").length, 1);
  });

  it("Team Report shows No Answer for Q1-4, the Bonus and the wagers, and keeps the totals clean", () => {
    E("toggleNoAnswer(0, 0, 0); toggleNoAnswerBonus(0, 0); toggleNoAnswerSpecial('halftime', 0); toggleNoAnswerSpecial('final', 0)");
    E("openAudit(0)");
    const noans = w.document.querySelectorAll("#auditModal .aud-noans");
    assert.equal(noans.length, 4);
    noans.forEach((n) => assert.match(n.textContent, /No Answer/));
    // Nothing was really answered, so there are no overall stats; a real 3 of 4 Bonus is the only thing counted.
    assert.equal(E("auditOverallStats(0)"), "");
    E("setB(2, 0, 3)");
    assert.match(E("auditOverallStats(0)"), /3\/4 correct/);
  });

  it("exports read a No Answer as blank wager and result, with 0 points", () => {
    E("toggleNoAnswer(0, 0, 0); toggleNoAnswerBonus(0, 0)");
    const r = JSON.parse(E("JSON.stringify(buildRows()[0])"));
    assert.equal(r.R1Q1Wager, "");
    assert.equal(r.R1Q1Correct, "");
    assert.equal(r.R1Subtotal, 0);
    assert.equal(r.R1BonusPts, 0);
  });
});
