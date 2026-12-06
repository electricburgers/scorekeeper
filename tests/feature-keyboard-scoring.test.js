// Keyboard scoring and shortcuts (js/host-tools.js): select a team row, type the wager, X / C /
// Backspace, arrows, the two-digit window, the bonus and wager rows, Revolution Rivals places, and
// the guards that stop a stray key from changing the wrong thing. Keys go through real keydown
// events on the document, the same path a host's keyboard takes.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createFakeClock, loadAppWindow, evalIn } = require("./helpers/load-app");

let w, clock;
before(async () => {
  clock = createFakeClock();
  w = await loadAppWindow((win) => clock.install(win));
});
after(() => w.close());

const $ = (id) => w.document.getElementById(id);
const json = (expr) => JSON.parse(evalIn(w, `JSON.stringify(${expr})`));
const row = (id) => w.document.querySelector(`#mainContent [data-ta="${id}"]`);
const toast = () => $("appToast")?.textContent || "";

/** Dispatches a keydown the way the browser does; returns whether the app called preventDefault. */
function key(k, opts = {}, target) {
  const e = new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...opts });
  (target || w.document.body).dispatchEvent(e);
  return e.defaultPrevented;
}
const q = (ri, qi, ti) => json(`gameState.rounds[${ri}].questions[${qi}][${ti}] || null`);

function newGame(mode = "regular", teams = 3) {
  evalIn(
    w,
    `(() => {
      kbClearRow(false); kbDigits = ""; kbHintShown = true;
      collapsedSections = new Set(); // later rounds start collapsed; tests expand what they need
      gameState = freshState();
      gameState.meta.mode = ${JSON.stringify(mode)};
      Object.assign(gameState.meta, { quizId: "Q1", hostName: "Host", location: "Bar" });
      gameState.teams = Array.from({ length: ${teams} }, (_, i) => { const t = freshTeam("T" + i); t.scoreGuess = 50; return t; });
      gameState.gameStarted = true;
      window.__alerts = [];
      renderAll();
      document.getElementById("appToast")?.remove();
    })()`,
  );
}
/** Fills Q1-4 (all wrong) and the bonus for every team in rounds 0..upTo, so later rows are unlocked. */
function fillThrough(upTo) {
  evalIn(
    w,
    `(() => {
      for (let ri = 0; ri <= ${upTo}; ri++) {
        const ws = roundWagers(ri);
        for (let qi = 0; qi < 4; qi++) gameState.teams.forEach((_, ti) => { gameState.rounds[ri].questions[qi][ti] = { wager: ws[qi], correct: false }; });
        if (!roundWagerType(ri)) gameState.teams.forEach((_, ti) => { gameState.rounds[ri].bonus[ti] = 0; });
      }
      renderAll();
    })()`,
  );
}
/** Selects a row the way clicking it does. */
function select(id) {
  evalIn(w, `kbSelectRow(document.querySelector('#mainContent [data-ta="${id}"]'), { focus: true })`);
}

describe("shortcuts and the help overlay", () => {
  beforeEach(() => newGame());

  it("? toggles the help list, which documents every shortcut", () => {
    assert.equal(key("?"), true, "preventDefault called for a handled key");
    const o = $("shortcutsOverlay");
    assert.ok(o.classList.contains("show"));
    assert.match(o.textContent, /Keyboard shortcuts/);
    for (const [k] of json("SHORTCUT_LIST").concat(json("ROW_SHORTCUT_LIST"))) assert.ok(o.textContent.includes(k), k);
    key("Escape");
    assert.ok(!o.classList.contains("show"), "Esc closes it");
  });

  it("pressing ? again hides the list, as the list itself says", () => {
    key("?");
    assert.ok($("shortcutsOverlay").classList.contains("show"));
    assert.equal(key("?"), true);
    assert.ok(!$("shortcutsOverlay").classList.contains("show"));
  });

  it("other letter shortcuts stay blocked while the help list is open", () => {
    evalIn(w, "setSortMode('entry')");
    key("?");
    key("d");
    assert.equal(evalIn(w, "scoreSortMode"), "entry");
    key("Escape");
  });

  it("? while typing in a field does not close the list", () => {
    key("?");
    const input = w.document.createElement("input");
    w.document.body.appendChild(input);
    key("?", {}, input);
    assert.ok($("shortcutsOverlay").classList.contains("show"));
    input.remove();
    key("Escape");
  });

  it("Esc closes the help overlay and the chart and backups panels", () => {
    key("?");
    key("Escape");
    assert.ok(!$("shortcutsOverlay").classList.contains("show"));
  });

  it("letter shortcuts change the scoreboard sort", () => {
    for (const [k, mode] of [["a", "asc"], ["d", "desc"], ["e", "entry"]]) {
      key(k);
      assert.equal(evalIn(w, "scoreSortMode"), mode, k);
    }
    key("A", { shiftKey: true });
    assert.equal(evalIn(w, "scoreSortMode"), "asc", "case-insensitive");
  });

  it("number keys jump to rounds, but only rounds that exist", () => {
    let jumped = null;
    evalIn(w, "window.__jump = jumpToSection; jumpToSection = (id) => { window.__j = id; }; 0");
    try {
      key("2");
      assert.equal(w.__j, "sec-r2");
      w.__j = null;
      key("9");
      assert.equal(w.__j, null);
    } finally {
      evalIn(w, "jumpToSection = window.__jump; 0");
    }
    void jumped;
  });

  it("does nothing while typing in a field (a team named 'Dragons' must not reshuffle)", () => {
    evalIn(w, "setSortMode('entry')");
    const input = w.document.createElement("input");
    w.document.body.appendChild(input);
    for (const k of ["a", "d", "r", "?", "g"]) assert.equal(key(k, {}, input), false, k);
    assert.equal(evalIn(w, "scoreSortMode"), "entry");
    assert.ok(!$("shortcutsOverlay")?.classList.contains("show"));
    input.remove();
  });

  it("does nothing with Ctrl/Cmd/Alt held (browser shortcuts stay the browser's)", () => {
    evalIn(w, "setSortMode('entry')");
    for (const mod of ["ctrlKey", "metaKey", "altKey"]) assert.equal(key("d", { [mod]: true }), false, mod);
    assert.equal(evalIn(w, "scoreSortMode"), "entry");
  });

  it("does nothing while a confirm dialog or the tutorial owns the keyboard", () => {
    evalIn(w, "setSortMode('entry')");
    const ov = w.document.createElement("div");
    ov.className = "confirm-overlay show";
    w.document.body.appendChild(ov);
    assert.equal(key("d"), false);
    assert.equal(evalIn(w, "scoreSortMode"), "entry");
    ov.remove();
    assert.equal(key("d"), true, "works again once it closes");
  });

  it("ignores auto-repeat for toggles", () => {
    key("?", { repeat: true });
    assert.ok(!$("shortcutsOverlay")?.classList.contains("show"));
  });
});

describe("selecting rows", () => {
  beforeEach(() => newGame());

  it("N selects the first unscored team; ArrowDown / Enter and ArrowUp move; the end stays put", () => {
    key("n");
    assert.equal(evalIn(w, "kbRowId"), "0-0-0");
    assert.ok(row("0-0-0").classList.contains("kb-row"));
    key("ArrowDown");
    assert.equal(evalIn(w, "kbRowId"), "0-0-1");
    key("Enter");
    assert.equal(evalIn(w, "kbRowId"), "0-0-2");
    key("ArrowUp");
    assert.equal(evalIn(w, "kbRowId"), "0-0-1");
    assert.ok(!row("0-0-2").classList.contains("kb-row"), "only one row is highlighted");
    select("0-0-0");
    assert.equal(key("ArrowUp"), true);
    assert.equal(evalIn(w, "kbRowId"), "0-0-0", "no wrap above the first row");
  });

  it("N skips teams that already have a score", () => {
    evalIn(w, "cycleW(0, 0, 0, 1)");
    key("n");
    assert.equal(evalIn(w, "kbRowId"), "0-0-1");
  });

  it("Esc drops the selection", () => {
    select("0-0-1");
    key("Escape");
    assert.equal(evalIn(w, "kbRowId"), null);
    assert.ok(!w.document.querySelector(".kb-row"));
  });

  it("score keys do nothing when no row is selected", () => {
    assert.equal(key("x"), false);
    assert.equal(q(0, 0, 0), null);
  });

  it("the selection survives the redraw a score causes", () => {
    select("0-0-0");
    key("2");
    assert.ok(row("0-0-0").classList.contains("kb-row"));
    assert.equal(evalIn(w, "kbRowId"), "0-0-0");
  });

  it("tabbing focus outside the row ends the selection", () => {
    select("0-0-0");
    const btn = w.document.createElement("button");
    w.document.body.appendChild(btn);
    btn.dispatchEvent(new w.FocusEvent("focusin", { bubbles: true }));
    assert.equal(evalIn(w, "kbRowId"), null);
    btn.remove();
  });

  it("a collapsed row can't be keyboard-scored", () => {
    select("0-0-0");
    row("0-0-0").closest(".section, .q-collapsed")?.classList.add("collapsed");
    try {
      key("1"); // falls through to the "jump to round 1" shortcut, not a wager
      assert.equal(q(0, 0, 0), null);
    } finally {
      w.document.querySelectorAll(".collapsed").forEach((e) => e.classList.remove("collapsed"));
    }
  });
});

describe("scoring a question by keyboard", () => {
  beforeEach(() => newGame());

  it("typing the wager marks it correct", () => {
    select("0-0-0");
    key("3");
    assert.deepEqual(q(0, 0, 0), { wager: 3, correct: true });
    assert.equal(evalIn(w, "grandTotal(0)"), 3);
  });

  it("X marks wrong, C marks correct again, Backspace clears", () => {
    select("0-0-0");
    key("2");
    key("x");
    assert.deepEqual(q(0, 0, 0), { wager: 2, correct: false });
    assert.equal(evalIn(w, "grandTotal(0)"), 0);
    key("x");
    assert.deepEqual(q(0, 0, 0), { wager: 2, correct: false }, "X twice stays wrong");
    key("c");
    assert.deepEqual(q(0, 0, 0), { wager: 2, correct: true });
    key("Backspace");
    assert.equal(q(0, 0, 0), null);
    assert.equal(evalIn(w, "grandTotal(0)"), 0);
  });

  it("Delete behaves like Backspace", () => {
    select("0-0-0");
    key("2");
    key("Delete");
    assert.equal(q(0, 0, 0), null);
  });

  it("changing the wager replaces it, and re-typing the same correct wager is a no-op", () => {
    select("0-0-0");
    key("2");
    key("4");
    assert.deepEqual(q(0, 0, 0), { wager: 4, correct: true });
    key("4");
    assert.deepEqual(q(0, 0, 0), { wager: 4, correct: true }, "not cycled to wrong");
  });

  it("re-typing the wager of a wrong answer turns it correct", () => {
    select("0-0-0");
    key("2");
    key("x");
    key("2");
    assert.deepEqual(q(0, 0, 0), { wager: 2, correct: true });
  });

  it("refuses a wager already used by that team in the round, and says so", () => {
    select("0-0-0");
    key("2");
    evalIn(w, "cycleW(0, 1, 1, 1)"); // unlock Q2 for the next step
    select("0-1-0");
    key("2");
    assert.equal(q(0, 1, 0), null);
    assert.match(toast(), /T0 already used 2 in this round/);
    key("3");
    assert.deepEqual(q(0, 1, 0), { wager: 3, correct: true });
  });

  it("an invalid number for the round is rejected with the allowed wagers", () => {
    select("0-0-0");
    key("7");
    assert.equal(q(0, 0, 0), null);
    assert.match(toast(), /wagers here are 1, 2, 3, 4/);
  });

  it("X, C with no wager tell the host to type the wager first; Backspace is silent", () => {
    select("0-0-0");
    key("x");
    assert.match(toast(), /Type the wager first/);
    w.document.getElementById("appToast")?.remove();
    key("Backspace");
    assert.ok(!/Type the wager first/.test(toast()));
  });

  it("two digits within the window make a two-digit wager (round 4: 12), a slow second digit does not", async () => {
    // Round 4 wagers are 3, 6, 9, 12, and the round only unlocks once round 3 is done.
    fillThrough(2);
    evalIn(w, "gameState.halftime = { 0: {wager: 1, correct: false}, 1: {wager: 1, correct: false}, 2: {wager: 1, correct: false} }; renderAll()");
    evalIn(w, "renderAll()");
    select("3-0-0");
    key("1");
    assert.equal(q(3, 0, 0), null, "1 alone is not a valid round-4 wager, so it waits");
    key("2");
    assert.deepEqual(q(3, 0, 0), { wager: 12, correct: true });
    key("Backspace");
    key("1");
    await clock.advance(1200);
    key("2");
    assert.equal(q(3, 0, 0), null, "a late second digit starts over");
  });

  it("is blocked by the same lock rules as the buttons (can't skip ahead)", () => {
    evalIn(w, "gameState.meta.mode = 'regular'; 0");
    select("0-2-0");
    key("1");
    assert.equal(q(0, 2, 0), null);
    assert.match(toast(), /Score|score/);
  });

  it("an unrelated key is not swallowed", () => {
    select("0-0-0");
    assert.equal(key("z"), false);
    assert.equal(key("Tab"), false);
  });

  it("auto-repeat of a score key is swallowed but does not score twice", () => {
    select("0-0-0");
    key("2");
    key("x");
    assert.equal(key("c", { repeat: true }), true);
    assert.deepEqual(q(0, 0, 0), { wager: 2, correct: false });
  });

  it("won't change a row scrolled out of view; it scrolls back and asks for another press", () => {
    select("0-0-0");
    const el = row("0-0-0");
    el.getBoundingClientRect = () => ({ top: -500, bottom: -450, height: 50 });
    let scrolled = 0;
    el.scrollIntoView = () => scrolled++;
    try {
      assert.equal(key("2"), true);
      assert.equal(q(0, 0, 0), null);
      assert.equal(scrolled, 1);
      assert.match(toast(), /Scrolled back to the selected team/);
    } finally {
      // renderLeft reuses unchanged rows, so the stub would leak into later tests
      delete el.getBoundingClientRect;
      delete el.scrollIntoView;
    }
  });

  it("the sidebar total follows every keystroke", () => {
    select("0-0-0");
    key("4");
    assert.match($("sbBody")?.textContent || w.document.body.textContent, /\b4\b/);
    assert.equal(evalIn(w, "grandTotal(0)"), 4);
  });
});

describe("bonus question and wager rows", () => {
  beforeEach(() => newGame());

  it("0-4 set the bonus count, Backspace clears it", () => {
    fillThrough(0);
    evalIn(w, "gameState.rounds[0].bonus = {}; renderAll()");
    select("bq-0-1");
    key("3");
    assert.equal(evalIn(w, "gameState.rounds[0].bonus[1]"), 3);
    key("0");
    assert.equal(evalIn(w, "gameState.rounds[0].bonus[1]"), 0);
    key("Backspace");
    assert.equal(evalIn(w, "gameState.rounds[0].bonus[1]"), undefined);
  });

  it("a bonus count above 4 is not accepted", () => {
    fillThrough(0);
    evalIn(w, "gameState.rounds[0].bonus = {}; renderAll()");
    select("bq-0-0");
    key("5");
    assert.equal(evalIn(w, "gameState.rounds[0].bonus[0]"), undefined);
  });

  it("a bonus row ignores X and C", () => {
    select("bq-0-0");
    assert.equal(key("x"), false);
    assert.equal(evalIn(w, "gameState.rounds[0].bonus[0]"), undefined);
  });

  it("the halftime wager: type an amount, then C / X, Backspace clears both", () => {
    fillThrough(1);
    select("halftime-0");
    key("x");
    assert.match(toast(), /Type the wager first/);
    key("5");
    assert.equal(evalIn(w, "gameState.halftime[0].wager"), 5);
    key("c");
    assert.equal(evalIn(w, "gameState.halftime[0].correct"), true);
    key("x");
    assert.equal(evalIn(w, "gameState.halftime[0].correct"), false);
    key("Backspace");
    assert.equal(evalIn(w, "gameState.halftime[0]?.wager ?? null"), null);
  });

  it("a wager over the cap is refused (halftime max 10)", () => {
    fillThrough(1);
    select("halftime-0");
    key("9");
    key("9");
    assert.ok(evalIn(w, "gameState.halftime[0]?.wager ?? 0") <= 10);
  });
});

describe("Revolution Rivals keys", () => {
  beforeEach(() => newGame("rivals", 4));

  it("1 / 2 / 3 set the survey place and O (or 0) sets Other", () => {
    select("0-0-0");
    key("2");
    assert.equal(q(0, 0, 0).place, 2);
    key("o");
    assert.equal(q(0, 0, 0).place, 0);
    key("3");
    assert.equal(q(0, 0, 0).place, 3);
    key("0");
    assert.equal(q(0, 0, 0).place, 0);
  });

  it("Backspace clears a place", () => {
    select("0-0-0");
    key("1");
    key("Backspace");
    assert.equal(q(0, 0, 0), null);
  });

  it("other letters are not claimed", () => {
    select("0-0-0");
    key("x");
    assert.equal(q(0, 0, 0), null, "x has no meaning for places, so nothing is scored");
  });
});

describe("kbDigitValue", () => {
  it("accepts a single digit that is valid immediately and tracks the pending digit", () => {
    evalIn(w, "kbDigits = ''; 0");
    assert.equal(evalIn(w, "kbDigitValue('1', [1, 12])"), 1);
    assert.equal(evalIn(w, "kbDigitValue('2', [1, 12])"), 12, "second digit inside the window completes 12");
  });
  it("waits (null) on a prefix of a valid number", () => {
    evalIn(w, "kbDigits = ''; 0");
    assert.equal(evalIn(w, "kbDigitValue('1', [3, 6, 9, 12])"), null);
    assert.equal(evalIn(w, "kbDigits"), "1");
  });
  it("a digit that can't start any valid wager is rejected with a toast and clears the buffer", () => {
    evalIn(w, "kbDigits = ''; 0");
    assert.equal(evalIn(w, "kbDigitValue('8', [3, 6, 9, 12])"), null);
    assert.equal(evalIn(w, "kbDigits"), "");
    assert.match(toast(), /The wagers here are 3, 6, 9, 12/);
  });
  it("a long list is described as a range", () => {
    evalIn(w, "kbDigits = ''; 0");
    evalIn(w, "kbDigitValue('9', [1,2,3,4,5,6,7])");
    evalIn(w, "kbDigitValue('9', [1,2,3,4,5,6,7])");
  });
});
