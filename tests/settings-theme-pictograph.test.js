// The Settings Theme row shows a sun/moon beside its Auto / Light / Dark buttons.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Theme row pictograph", () => {
  let window;
  before(async () => { window = await loadAppWindow(); });
  after(() => { try { window.close(); } catch { /* ignore */ } });

  it("pictograph style: icon beside the buttons, which hold text only", () => {
    const d = window.document;
    evalIn(window, 'setIconStyle("pictograph"); applyPrefs();');
    assert.ok(d.querySelector("#themeIcon svg"));
    assert.deepEqual([...d.querySelectorAll("#themeToggle button")].map((b) => b.textContent), ["Auto", "Light", "Dark"]);
  });
  it("icon follows the theme (moon in dark, sun in light)", () => {
    const d = window.document;
    evalIn(window, 'setTheme("light")');
    assert.ok(d.querySelector("#themeIcon svg.icon-sun"));
    evalIn(window, 'setTheme("dark")');
    assert.ok(d.querySelector("#themeIcon svg.icon-moon"));
  });
  it("emoji style: the icon beside the buttons is the emoji", () => {
    const d = window.document;
    evalIn(window, 'setIconStyle("emoji")');
    assert.match(d.getElementById("themeIcon").textContent, /[🌙☀]/u);
    evalIn(window, 'setIconStyle("pictograph")');
  });
});
