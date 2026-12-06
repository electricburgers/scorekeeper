// Settings > Color Vision, checked against what a color-blind player actually sees.
//   1 (red-green): everywhere the default theme is red or green, in Dark and Light, the color
//     must change to something that is neither - tokens AND colors hard-coded in a rule.
//   2 (blue-yellow): must NOT touch red/green (tritanopes see those fine) but must separate the
//     gold/cyan pair under a tritanopia simulation.
// Simulation = Machado et al. 2009 (see tests/helpers/cvd.js).
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { CSS, tokensFor, resolve } = require("./helpers/css-tokens");
const { parseColor, family, simulate, deltaE, over } = require("./helpers/cvd");

const THEMES = ["dark", "light"];
const MODES = [undefined, "regular", "theme", "tune", "rivals"];
const val = (t, k) => resolve(t, t[k]);

// Tokens that hold red/green on purpose in every mode: none today. Add [token, reason] here only
// for a static preview of another mode's colors.
const TOKEN_ALLOW = new Set();

function colorTokens(t) {
  return Object.keys(t).filter((k) => parseColor(val(t, k)));
}

describe("red-green mode (cb 1): every red/green default token changes", () => {
  THEMES.forEach((theme) =>
    MODES.forEach((mode) =>
      it(`${theme}${mode ? " / " + mode + " game mode" : ""}`, () => {
        const base = tokensFor(theme, 0, mode);
        const cb1 = tokensFor(theme, 1, mode);
        const bad = [];
        let seen = 0;
        for (const k of colorTokens(base)) {
          const fam = family(parseColor(val(base, k)));
          if (!fam || TOKEN_ALLOW.has(k)) continue;
          seen++;
          const after = parseColor(val(cb1, k));
          if (!after || family(after)) bad.push(`${k}: ${val(base, k)} (${fam}) -> ${val(cb1, k)}`);
        }
        assert.ok(seen > 0 || mode, "found red/green tokens to check");
        assert.deepEqual(bad, [], "still red/green in color vision 1");
      }),
    ),
  );
});

describe("blue-yellow mode (cb 2): red and green are left alone", () => {
  THEMES.forEach((theme) =>
    it(theme, () => {
      const base = tokensFor(theme, 0);
      const cb2 = tokensFor(theme, 2);
      const bad = [];
      for (const k of colorTokens(base)) {
        const fam = family(parseColor(val(base, k)));
        if (!fam) continue;
        const after = parseColor(val(cb2, k));
        if (!after || family(after) !== fam) bad.push(`${k}: ${val(base, k)} (${fam}) -> ${val(cb2, k)}`);
      }
      assert.deepEqual(bad, [], "red/green tokens that cb 2 pushed out of their family");
    }),
  );
});

// ---- colors written straight into a rule, not through a token -----------------------------------
function parseBlocks(css, inKeyframes = false, out = []) {
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const sel = css.slice(i, open).trim();
    let depth = 1,
      j = open + 1;
    while (j < css.length && depth) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    if (sel.startsWith("@")) {
      if (!/^@(media|container|supports|layer)/.test(sel)) {
        /* @keyframes, @font-face, ...: not selector rules */
      } else parseBlocks(body, inKeyframes, out);
    } else out.push({ sel, body });
    i = j;
  }
  return out;
}
const RULES = parseBlocks(CSS);
const THEME_RE = /\[data-theme="(dark|light)"\]/;
const strip = (s) => s.replace(/\[data-(?:theme|cb)="[^"]*"\]/g, "").replace(/\s+/g, " ").trim();
const parts = (sel) => sel.split(/,(?![^(]*\))/).map((s) => s.trim());

// Rules made only of :root / theme / cb / game-mode qualifiers are tokens, covered above.
const isTokenRule = (sel) => parts(sel).every((p) => /^(?::root|\[data-(?:theme|cb|mode)="[^"]*"\])+$/.test(p));

// selectors (theme-less and per-theme) that have a red-green-mode override somewhere
const cb1 = { any: new Set(), dark: new Set(), light: new Set() };
RULES.forEach(({ sel }) =>
  parts(sel).forEach((p) => {
    if (!/\[data-cb="1"\]/.test(p)) return;
    const th = (p.match(THEME_RE) || [])[1];
    const key = strip(p);
    cb1.any.add(key);
    if (th) cb1[th].add(key);
    else (cb1.dark.add(key), cb1.light.add(key));
  }),
);

// Static previews that show another mode's colors on purpose go here, as [selector, reason].
const HARDCODE_ALLOW = [];

describe("red-green mode (cb 1): colors hard-coded in rules have an override", () => {
  const hits = [];
  RULES.forEach(({ sel, body }) => {
    if (isTokenRule(sel) || /\[data-cb="[12]"\]/.test(sel)) return;
    const colors = [...body.matchAll(/#[0-9a-f]{3,6}\b|rgba?\([^)]*\)/gi)].map((m) => m[0]);
    const reds = colors.filter((c) => {
      const p = parseColor(c);
      return p && p[3] > 0.15 && family(p);
    });
    if (!reds.length) return;
    parts(sel).forEach((p) => {
      if (HARDCODE_ALLOW.some(([s]) => p.includes(s))) return;
      const th = (p.match(THEME_RE) || [])[1];
      const ok = (th ? cb1[th] : cb1.any).has(strip(p));
      if (!ok) hits.push(`${p}  ->  ${[...new Set(reds)].join(", ")}`);
    });
  });
  it("every selector with a literal red/green color has a [data-cb=\"1\"] twin", () => {
    assert.deepEqual(hits, []);
  });
});

// ---- what a color-blind player sees --------------------------------------------------------------
const sim = (hex, type, bg) => {
  const c = parseColor(hex);
  return simulate(c[3] < 1 ? over(c, bg) : c, type);
};
// [pass token, fail token, minimum simulated delta-E in cb 1, must beat the default's delta-E].
// Accent/text colors must clearly improve. The wash backgrounds (button tints) are subtle by design
// and Light's default pair already differs a lot in lightness, so they only need a floor.
const PAIRS = [
  ["--accent-green", "--accent-red", 40, true],
  ["--pts-pos-fg", "--pts-neg-fg", 20, true],
  ["--badge-green-fg", "--txt-red", 30, true],
  ["--pts-pos-bg", "--pts-neg-bg", 25, true],
  ["--btn-correct-bg", "--btn-incorrect-bg", 20, false],
];

describe("red-green mode under protanopia and deuteranopia simulation", () => {
  THEMES.forEach((theme) =>
    ["protan", "deutan"].forEach((type) =>
      it(`${theme} / ${type}: pass vs fail is clearer than the default and clears a floor`, () => {
        const t0 = tokensFor(theme, 0);
        const t1 = tokensFor(theme, 1);
        const bg0 = parseColor(val(t0, "--bg-card")),
          bg1 = parseColor(val(t1, "--bg-card"));
        for (const [pass, fail, floor, mustImprove] of PAIRS) {
          // Light draws both chips' text in white; the chip fill carries the difference.
          if (val(t1, pass) === val(t1, fail)) continue;
          const before = deltaE(sim(val(t0, pass), type, bg0), sim(val(t0, fail), type, bg0));
          const after = deltaE(sim(val(t1, pass), type, bg1), sim(val(t1, fail), type, bg1));
          assert.ok(after >= floor, `${pass}/${fail}: simulated dE ${after.toFixed(1)} < ${floor}`);
          assert.ok(!mustImprove || after > before, `${pass}/${fail}: mode 1 (${after.toFixed(1)}) is no clearer than default (${before.toFixed(1)})`);
        }
      }),
    ),
  );
});

describe("blue-yellow mode under tritanopia simulation", () => {
  THEMES.forEach((theme) => {
    it(`${theme}: gold vs cyan is clearer than the default and clears a floor`, () => {
      const t0 = tokensFor(theme, 0);
      const t2 = tokensFor(theme, 2);
      const bg0 = parseColor(val(t0, "--bg-card")),
        bg2 = parseColor(val(t2, "--bg-card"));
      const before = deltaE(sim(val(t0, "--accent-gold"), "tritan", bg0), sim(val(t0, "--accent-cyan"), "tritan", bg0));
      const after = deltaE(sim(val(t2, "--accent-gold"), "tritan", bg2), sim(val(t2, "--accent-cyan"), "tritan", bg2));
      assert.ok(after >= 25, `simulated dE ${after.toFixed(1)} < 25`);
      assert.ok(after > before, `mode 2 (${after.toFixed(1)}) is no clearer than default (${before.toFixed(1)})`);
    });
    it(`${theme}: green vs red is still told apart under tritanopia`, () => {
      const t2 = tokensFor(theme, 2);
      const bg = parseColor(val(t2, "--bg-card"));
      const d = deltaE(sim(val(t2, "--accent-green"), "tritan", bg), sim(val(t2, "--accent-red"), "tritan", bg));
      assert.ok(d >= 30, `simulated dE ${d.toFixed(1)} < 30`);
    });
  });
});

describe("the simulation itself", () => {
  it("default red and green collapse together for a deuteranope, which is why mode 1 exists", () => {
    const g = simulate([0x44, 0xff, 0x44], "deutan"),
      r = simulate([0xff, 0x44, 0x44], "deutan");
    const swapped = deltaE(simulate([0x33, 0x99, 0xff], "deutan"), simulate([0xff, 0x88, 0x00], "deutan"));
    assert.ok(swapped > deltaE(g, r));
  });
  it("leaves white and black alone", () => {
    for (const type of ["protan", "deutan", "tritan"]) {
      assert.ok(simulate([255, 255, 255], type).every((v) => Math.abs(v - 255) < 2), type);
      assert.ok(simulate([0, 0, 0], type).every((v) => v < 1), type);
    }
  });
});
