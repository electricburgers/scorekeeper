// Tooltips and the tutorial say "tap" for touch and "click" for a mouse or trackpad.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("tap or click wording", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
  });
  after(() => window.close());

  const use = (pointerType) => {
    const e = new window.Event("pointerdown", { bubbles: true });
    e.pointerType = pointerType;
    window.document.body.dispatchEvent(e);
  };
  const titleOf = (id) => window.document.getElementById(id).title;

  it("follows the pointer in use and rewords tooltips on screen", () => {
    window.document.body.insertAdjacentHTML(
      "beforeend",
      `<i id="t1" title="Double Tap Brewing — click to view team report"></i>
       <i id="t2" title="R1:4&#10;Click to set or clear the Craft Beer prize winner"></i>
       <i id="t3" title="Double-click or press Enter to reset."></i>`,
    );
    use("touch");
    assert.equal(evalIn(window, "tapWord()"), "tap");
    assert.equal(titleOf("t1"), "Double Tap Brewing — tap to view team report");
    assert.equal(titleOf("t2"), "R1:4\nTap to set or clear the Craft Beer prize winner");
    assert.equal(titleOf("t3"), "Double-tap or press Enter to reset.");
    use("mouse");
    assert.equal(evalIn(window, "tapWordCap()"), "Click");
    assert.equal(titleOf("t1"), "Double Tap Brewing — click to view team report");
    assert.equal(titleOf("t2"), "R1:4\nClick to set or clear the Craft Beer prize winner");
    assert.equal(titleOf("t3"), "Double-click or press Enter to reset.");
  });

  it("counts a stylus as touch", () => {
    use("pen");
    assert.equal(evalIn(window, "tapWord()"), "tap");
    use("mouse");
  });
});
