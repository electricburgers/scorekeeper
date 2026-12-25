// Regression guards for the v21.0 whole-app WCAG 2.1/2.2 AA pass (the contrast ratios themselves
// were measured in a real browser across Regular / Theme Night / Name That Tune x 6 theme+color
// vision combinations; these pin the fixes so they can't quietly regress).
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const css = read("css/styles.css");
const faqCss = read("faq/css/faq.css");

describe("WCAG AA fixes stay fixed", () => {
  it("pinch-zoom is not disabled (1.4.4 Resize Text)", () => {
    assert.doesNotMatch(read("index.html"), /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/);
  });
  it("a finished question is not faded with opacity (it dropped light-theme text under 4.5:1)", () => {
    assert.match(css, /\.question-block\.q-done\{[^}]*\}/);
    assert.doesNotMatch(css.match(/\.question-block\.q-done\{[^}]*\}/)[0], /opacity/);
  });
  it("placeholders, locked fields, paused rows and the empty-points dash stay legible", () => {
    assert.match(css, /input::placeholder,textarea::placeholder\{color:var\(--text-muted\);opacity:1\}/);
    assert.match(css, /input:disabled\{opacity:\.65/);
    assert.doesNotMatch(css.match(/\.pts-zero,\.bonus-pts\.pts-zero\{[^}]*\}/)[0], /opacity/);
  });
  it("the Finish checklist's no-Craft-Prize note uses the AA gold text token, not the bright fill gold", () => {
    assert.match(css, /\.finish-warn\{[^}]*color:var\(--badge-gold-fg\)/);
  });
  it("the round ribbon is inverse neutral colors, and every pinned header (Q1-Q5 and the R2/R4 wagers) makes the same room for it", () => {
    assert.match(css, /\.q-round-tag\{[^}]*background:var\(--text-primary\);color:var\(--bg-primary\)/);
    for (const header of ["\\.q-header", "\\.special-section \\.sw-header"]) {
      assert.match(css, new RegExp(`\\n${header}\\{padding-top:10px;padding-bottom:10px;`), header + " at rest");
      assert.match(css, new RegExp(`\\n${header}\\.is-stuck\\{padding-top:20px;padding-bottom:6px\\}`), header + " pinned");
    }
  });
  it("sort buttons use the AA text token, not the fill token", () => {
    assert.match(css, /\.q-sort-btn,\.q-alpha-btn\{background:transparent;color:var\(--txt-cyan\)/);
  });
  it("2.5.8 target size: 24px minimum rules exist for the short rows and selects", () => {
    assert.match(css, /\.q-header-left,\.standings-title-row,\.cv-select-btn\{min-height:24px\}/);
    assert.match(css, /\.ta-name-clickable,\.sr-name-clickable\{padding-block:5px;margin-block:-5px\}/);
    assert.match(css, /\.theme-select\{min-height:1\.75rem/);
  });
  it("selects show a focus ring for keyboard users", () => {
    assert.match(css, /\.theme-select:focus-visible\{outline:2px solid/);
  });
  it("FAQ: search box has an AA placeholder and a 3:1 border; separators are legible", () => {
    assert.match(faqCss, /\.faq-search::placeholder\s*\{[^}]*color:\s*var\(--text-muted\)/);
    assert.match(faqCss, /\.faq-search\s*\{[^}]*border:\s*1px solid var\(--border-control\)/);
    assert.match(faqCss, /\.faq-expand-sep\s*\{[^}]*color:\s*var\(--text-muted\)/);
  });
});

describe("Event Details section pills pass AA", () => {
  it("dark and light pill fill/text pairs stay at 4.5:1 or better", () => {
    const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    assert.match(css, /\[data-theme="dark"\]\{--meta-pill-bg:#2b4a8f;--meta-pill-fg:#fff\}/);
    assert.match(css, /\[data-theme="light"\]\{--meta-pill-bg:#cfe0fa;--meta-pill-fg:#0b2a5c\}/);
    assert.ok(ratio("#2b4a8f", "#ffffff") >= 4.5);
    assert.ok(ratio("#cfe0fa", "#0b2a5c") >= 4.5);
  });
});
