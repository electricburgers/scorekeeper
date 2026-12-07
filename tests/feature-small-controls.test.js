// Small controls: date and staff names, adjustment and Q5 wager toggles, the character limit note,
// the drumroll test buttons, closing the resume banner, sidebar resizing, the sheet swipe and the
// FAQ icon style toggle.
"use strict";
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createFakeClock, loadAppWindow, loadFaqWindow, evalIn } = require("./helpers/load-app");

describe("Small controls", () => {
  let w, E, $;
  const clock = createFakeClock();
  const fire = (el, type, init) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  const type = (el, value) => {
    el.value = value;
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
  };

  before(async () => {
    w = await loadAppWindow((win) => clock.install(win));
    E = (expr) => evalIn(w, expr);
    $ = (sel) => w.document.querySelector(sel);
  });
  after(() => w.close());
  beforeEach(async () => {
    await clock.advance(5000);
    E(`gameState = freshState(); gameState.teams = [freshTeam("Ann"), freshTeam("Ben")];
       adjOpenTeams = new Set(); collapsedSections = new Set(); renderAll();`);
  });

  it("picking a date stores it; clearing the picker keeps the old date", () => {
    E(`setGameDateISO("2026-03-04")`);
    assert.equal(E("gameState.meta.date"), "2026-03-04");
    assert.equal($("input.date-native").value, "2026-03-04");
    E(`setGameDateISO("")`);
    assert.equal(E("gameState.meta.date"), "2026-03-04");
  });

  it("typing staff names fills the other staff box too", () => {
    const boxes = w.document.querySelectorAll(".staff-names-input");
    assert.equal(boxes.length, 2);
    boxes[0].focus();
    type(boxes[0], "Sam and Lee");
    assert.equal(E("gameState.meta.staffNames"), "Sam and Lee");
    assert.equal(boxes[1].value, "Sam and Lee");
  });

  it("the adjustment toggle opens and closes one team's panel", () => {
    E("toggleAdj(1)");
    assert.equal(E("adjOpenTeams.has(1) && !adjOpenTeams.has(0)"), true);
    E("toggleAdj(1)");
    assert.equal(E("adjOpenTeams.size"), 0);
  });

  it("a Q5 wager header collapses and reopens its block", () => {
    const block = () => $("#swblock-halftime");
    const was = block().classList.contains("sw-collapsed");
    E(`toggleSpecialWager("halftime")`);
    assert.equal(block().classList.contains("sw-collapsed"), !was);
    E(`toggleSpecialWager("halftime")`);
    assert.equal(block().classList.contains("sw-collapsed"), was);
  });

  it("the limit note shows at the limit and goes away on its own, on delete and on leaving", async () => {
    const box = $(".staff-names-input");
    type(box, "x".repeat(200));
    assert.match($(".limit-note").textContent, /200 characters max/);
    assert.ok(box.classList.contains("at-limit"));
    await clock.advance(3200);
    assert.equal($(".limit-note"), null);
    type(box, "x".repeat(200));
    type(box, "x");
    assert.equal($(".limit-note"), null);
    type(box, "x".repeat(200));
    box.dispatchEvent(new w.FocusEvent("focusout", { bubbles: true }));
    assert.equal($(".limit-note"), null);
    assert.ok(!box.classList.contains("at-limit"));
  });

  it("each drumroll test button calls its own sound", () => {
    E(`var __calls = []; var __real = [startDrumrollAudio, fadeOutDrumAudio, playVictoryHornSound, getWebAudioContext];
       startDrumrollAudio = () => __calls.push("start"); fadeOutDrumAudio = () => __calls.push("fade");
       playVictoryHornSound = () => __calls.push("horn"); getWebAudioContext = () => (__calls.push("end"), null);`);
    try {
      for (const a of ["start", "fade", "end", "horn"]) E(`testAudioClip("${a}")`);
      assert.equal(E("__calls.join()"), "start,fade,end,horn");
    } finally {
      E("[startDrumrollAudio, fadeOutDrumAudio, playVictoryHornSound, getWebAudioContext] = __real");
    }
  });

  it("closing the resume banner hides it and leaves the saved game alone", () => {
    E(`autosave()`);
    const saved = E("JSON.stringify(loadSaved())");
    E(`gameState = freshState()`);
    $("#resumeBanner").classList.add("show");
    $(".resume-banner-close").click();
    assert.ok(!$("#resumeBanner").classList.contains("show"));
    assert.equal(E("JSON.stringify(loadSaved())"), saved);
  });

  describe("sidebar width", () => {
    let handle, side;
    const key = (k, shiftKey) => handle.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true }));
    const stored = () => E(`TRStore.getItem("trivRev6_sideW")`);
    before(() => {
      handle = $("#dragHandle");
      side = $("#sidebar");
      w.innerWidth = 1200;
      // jsdom has no layout: the sidebar is as wide as its inline style, or 300.
      Object.defineProperty(side, "offsetWidth", { get: () => parseFloat(side.style.width) || 300 });
    });
    beforeEach(() => key("Enter"));

    it("arrow keys, Home, End and Enter resize within limits", () => {
      key("ArrowLeft");
      assert.equal(side.style.width, "320px");
      key("ArrowRight", true);
      assert.equal(side.style.width, "240px");
      key("Home");
      assert.equal(side.style.width, "720px");
      key("End");
      assert.equal(side.style.width, "200px");
      assert.equal(String(stored()), "200");
      key("Enter");
      assert.equal(side.style.width, "");
      assert.equal(stored(), null);
    });

    it("dragging left widens and saves; a plain click does not pin a width", () => {
      fire(handle, "mousedown", { clientX: 900 });
      fire(w.document, "mousemove", { clientX: 900, buttons: 1 });
      fire(w.document, "mouseup");
      assert.equal(side.style.width, "");
      fire(handle, "mousedown", { clientX: 900 });
      fire(w.document, "mousemove", { clientX: 850, buttons: 1 });
      fire(w.document, "mouseup");
      assert.equal(side.style.width, "350px");
      assert.equal(String(stored()), "350");
      fire(w.document, "mousemove", { clientX: 700, buttons: 1 });
      assert.equal(side.style.width, "350px");
    });

    it("double-click returns to the automatic width", () => {
      key("ArrowLeft");
      fire(handle, "dblclick");
      assert.equal(side.style.width, "");
    });
  });

  it("swiping the peek strip up opens the sheet and swiping the handle down closes it", async () => {
    const swipe = async (el, from, to) => {
      fire(el, "mousedown", { clientY: from });
      fire(w.document, "mousemove", { clientY: to, buttons: 1 });
      fire(w.document, "mouseup");
      await clock.advance(500);
    };
    const open = () => $("#sidebar").classList.contains("open");
    await swipe($("#mobileScoresPeek"), 500, 495);
    assert.equal(open(), false, "too short to count");
    await swipe($("#mobileScoresPeek"), 500, 450);
    assert.equal(open(), true);
    await swipe($("#sheetGrabHandle"), 100, 160);
    assert.equal(open(), false);
  });
});

describe("FAQ icon style toggle", () => {
  it("switches to emoji and back, updating the label", async () => {
    const w = await loadFaqWindow();
    const label = () => w.document.getElementById("faqIconStyleLabel").textContent;
    const start = label();
    w.faqToggleIconStyle();
    assert.notEqual(label(), start);
    w.faqToggleIconStyle();
    assert.equal(label(), start);
    w.close();
  });
});
