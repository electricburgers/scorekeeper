// Settings > Look: Classic (the default), iOS 27 or Android. The choice, the glass amount and the App
// color are saved, only matter to their own look, and Classic leaves no trace of either theme.
"use strict";
const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

const root = (w) => w.document.documentElement;
const hidden = (w, id) => w.document.getElementById(id).hidden;
const pick = (w, look) => w.document.querySelector(`[data-look-choice="${look}"]`).click();

describe("Settings > Look", () => {
  let w;
  afterEach(() => w && w.close());

  it("starts on Classic, with no theme on the page and neither theme's own row showing", async () => {
    w = await loadAppWindow();
    assert.equal(root(w).hasAttribute("data-look"), false);
    assert.equal(w.document.querySelector('[data-look-choice="classic"]').getAttribute("aria-pressed"), "true");
    assert.ok(hidden(w, "glassRow") && hidden(w, "hueRow"));
  });

  it("each look shows only its own row, saves, and Classic removes it again", async () => {
    w = await loadAppWindow();
    pick(w, "ios");
    assert.equal(root(w).dataset.look, "ios");
    assert.deepEqual([hidden(w, "glassRow"), hidden(w, "hueRow")], [false, true]);
    pick(w, "android");
    assert.equal(root(w).dataset.look, "android");
    assert.deepEqual([hidden(w, "glassRow"), hidden(w, "hueRow")], [true, false]);
    assert.equal(evalIn(w, "JSON.parse(localStorage.getItem(PREFS_KEY)).look"), "android");
    pick(w, "classic");
    assert.equal(root(w).hasAttribute("data-look"), false);
  });

  it("App color and glass are saved and applied", async () => {
    w = await loadAppWindow();
    pick(w, "android");
    w.document.querySelector('[data-hue="85"]').click();
    evalIn(w, "setGlass('80')");
    const p = evalIn(w, "loadPrefs()");
    assert.deepEqual([p.appHue, p.glass], [85, 80]);
    assert.equal(root(w).style.getPropertyValue("--h"), "85");
    assert.equal(w.document.querySelector('[data-hue="85"]').getAttribute("aria-pressed"), "true");
  });

  it("junk in a loaded settings file falls back to the defaults", async () => {
    w = await loadAppWindow();
    evalIn(w, `savePrefs({ theme: "dark", look: "windows", glass: "lots", appHue: "red;}" }); applyPrefs();`);
    assert.equal(root(w).hasAttribute("data-look"), false);
    const p = evalIn(w, "loadPrefs()");
    assert.deepEqual([p.glass, p.appHue], [58, 210]);
  });

  it("every theme rule is scoped to a look, so Classic can't be affected", () => {
    for (const f of ["theme-ios.css", "theme-android.css", "themes.css"]) {
      const css = fs.readFileSync(path.join(__dirname, "..", "css", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      let depth = 0, sel = "";
      const stack = [];
      for (const c of css) {
        if (c === "{") {
          const s = sel.trim();
          const outer = stack.every((x) => x.startsWith("@media"));
          if (outer && !s.startsWith("@")) assert.match(s, /^(html\[data-look|\.hue)/, `${f}: ${s}`);
          stack.push(s); sel = ""; depth++;
        } else if (c === "}") { stack.pop(); sel = ""; depth--; }
        else if (c === ";") sel = "";
        else sel += c;
      }
      assert.equal(depth, 0);
    }
  });
});
