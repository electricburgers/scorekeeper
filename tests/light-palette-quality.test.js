// "Passes AA but looks bad" guard for Light mode. Taste can't be tested; these pin the measurable
// habits behind it, in OKLCh: one surface hue, gentle elevation steps, accents that stay colorful
// instead of turning muddy, and the same hue identity as Dark.
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { tokensFor, resolve, contrast } = require("./helpers/css-tokens");
const { parseColor, deltaE } = require("./helpers/cvd");

function oklch(hex) {
  const [r, g, b] = parseColor(hex).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const light = tokensFor("light", 0);
const dark = tokensFor("dark", 0);
const L = (k) => resolve(light, light["--" + k]);
const SURFACES = ["bg-card", "bg-card-alt", "bg-input", "bg-hover"];
const ACCENTS = ["accent-cyan", "accent-magenta", "accent-gold", "accent-green", "accent-red", "accent-orange"];

describe("light palette quality", () => {
  it("tinted surfaces share one hue, so the page doesn't look patched together", () => {
    const hues = ["bg-primary", ...SURFACES.slice(1)].map((k) => oklch(L(k)).h);
    for (const h of hues) assert.ok(hueGap(h, hues[0]) <= 12, `surface hues ${hues.map(Math.round)}`);
  });
  it("elevation reads in order: card is lightest, then alt, input, hover", () => {
    const ls = SURFACES.map((k) => oklch(L(k)).L);
    assert.deepEqual(ls, [...ls].sort((a, b) => b - a));
  });
  it("each surface step is visible but gentle", () => {
    const ls = SURFACES.map((k) => oklch(L(k)).L);
    for (let i = 1; i < ls.length; i++) {
      const step = ls[i - 1] - ls[i];
      assert.ok(step >= 0.015 && step <= 0.07, `${SURFACES[i]} step ${step.toFixed(3)}`);
    }
  });
  it("surfaces are tinted, not saturated", () => {
    for (const k of ["bg-primary", ...SURFACES]) assert.ok(oklch(L(k)).C <= 0.05, `${k} chroma ${oklch(L(k)).C.toFixed(3)}`);
  });
  it("accents stay colorful (no olive, brown-grey or slate from over-darkening)", () => {
    for (const k of ACCENTS) assert.ok(oklch(L(k)).C >= 0.09, `${k} ${L(k)} chroma ${oklch(L(k)).C.toFixed(3)}`);
  });
  it("each accent keeps the hue it has in Dark, so a theme switch doesn't change meaning", () => {
    for (const k of ACCENTS) {
      const gap = hueGap(oklch(L(k)).h, oklch(resolve(dark, dark["--" + k])).h);
      assert.ok(gap <= 40, `${k} hue moved ${gap.toFixed(0)} degrees`);
    }
  });
  it("the six accents are all tellable apart", () => {
    ACCENTS.forEach((a, i) =>
      ACCENTS.slice(i + 1).forEach((b) => {
        const d = deltaE(parseColor(L(a)), parseColor(L(b)));
        assert.ok(d >= 20, `${a} ${L(a)} vs ${b} ${L(b)}: dE ${d.toFixed(1)}`);
      }),
    );
  });
  it("control borders are visible without turning the page into a wireframe", () => {
    const r = contrast(L("border-control"), L("bg-card"));
    assert.ok(r >= 3 && r <= 7, `${r.toFixed(2)}:1`);
  });
});
