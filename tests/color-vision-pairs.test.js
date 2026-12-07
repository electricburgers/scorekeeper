// Pairs that carry meaning, as a color-blind player sees them. Complements
// color-vision-red-green.test.js, which covers tokens and the pass/fail pair.
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { tokensFor, resolve, contrast } = require("./helpers/css-tokens");
const { parseColor, simulate, deltaE } = require("./helpers/cvd");

const THEMES = ["dark", "light"];
const get = (t, k) => resolve(t, t["--" + k]);
const seen = (hex, type) => simulate(parseColor(hex), type);
const apart = (t, a, b, type) => deltaE(seen(get(t, a), type), seen(get(t, b), type));
const check = (cb, types, a, b, floor) => {
  for (const theme of THEMES)
    for (const type of types) {
      const t = tokensFor(theme, cb);
      const d = apart(t, a, b, type);
      assert.ok(d >= floor, `${theme}/cb${cb}/${type} ${a} vs ${b}: dE ${d.toFixed(1)} < ${floor}`);
    }
};
const RG = ["protan", "deutan"];
const MODES = ["regular", "theme", "tune", "rivals"];
const modeAccentsApart = (cb, types) => {
  for (const theme of THEMES)
    for (const type of types) {
      const c = MODES.map((m) => get(tokensFor(theme, cb, m), "mode-accent"));
      c.forEach((a, i) =>
        c.slice(i + 1).forEach((b, j) => {
          const d = deltaE(seen(a, type), seen(b, type));
          assert.ok(d >= 12, `${theme}/${type} ${MODES[i]} ${a} vs ${MODES[i + 1 + j]} ${b}: dE ${d.toFixed(1)}`);
        }),
      );
    }
};

describe("color vision: meaningful pairs", () => {
  it("red-green mode: the two team-bonus chip colors stay apart", () => check(1, RG, "item-fill-checked", "njcb-fill-checked", 20));
  it("blue-yellow mode: the two team-bonus chip colors stay apart", () => check(2, ["tritan"], "item-fill-checked", "njcb-fill-checked", 20));
  it("red-green mode: the Color Vision dropdown swatches stay apart", () => check(1, RG, "cv-preview-rg-a", "cv-preview-rg-b", 30));
  it("blue-yellow mode: the Color Vision dropdown swatches stay apart", () => check(2, ["tritan"], "cv-preview-by-a", "cv-preview-by-b", 30));
  it("red-green mode: the four game-mode accents stay apart", () => modeAccentsApart(1, RG));
  it("blue-yellow mode: the four game-mode accents stay apart", () => modeAccentsApart(2, ["tritan"]));
  it("no color at all (achromatopsia): light pass/fail buttons differ in lightness", () => {
    const t = tokensFor("light", 0);
    const r = contrast(get(t, "btn-correct-bg"), get(t, "btn-incorrect-bg"));
    assert.ok(r >= 1.3, `${r.toFixed(2)}:1`);
  });
  it("red-green mode: pass and fail text each stay readable after simulation", () => {
    const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    for (const theme of THEMES)
      for (const type of RG) {
        const t = tokensFor(theme, 1);
        for (const k of ["badge-green-fg", "txt-red"]) {
          const r = contrast(hex(seen(get(t, k), type)), hex(seen(get(t, "bg-card"), type)));
          assert.ok(r >= 4.5, `${theme}/${type} ${k}: ${r.toFixed(2)}:1`);
        }
      }
  });
});
