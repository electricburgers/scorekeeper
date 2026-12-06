// v23.76 — WCAG 2.1 AA regression for the colors added in v23.66-v23.75: Event Details section
// pills, the "(Displays in Final Results)" note and rule line, the +3/+5 point pills, and the
// pinned round ribbon, in every Theme x Color Vision combination. Resolved from css/styles.css.
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { CSS, tokensFor, resolve, contrast, COMBOS } = require("./helpers/css-tokens");

const tok = (t, name) => resolve(t, t["--" + name.replace(/^--/, "")]);

// Round ribbon --rt-bg / --rt-fg per round, applying the same overrides the stylesheet declares.
function ribbon(theme, cb, n) {
  let bg, fg;
  const apply = (sel, re) => {
    const m = CSS.match(new RegExp(sel.replace(/[.[\]"=()]/g, "\\$&") + "[^{]*\\{([^}]*)\\}"));
    if (!m) return;
    const b = m[1].match(/--rt-bg:(#[0-9a-f]{3,6})/i), f = m[1].match(/--rt-fg:(#[0-9a-f]{3,6})/i);
    if (b) bg = b[1];
    if (f) fg = f[1];
  };
  apply(`.rt-${n},:is(.q-header,.sw-header):has(.rt-${n})`);
  if (theme === "dark" && cb === 2) apply(`[data-theme="dark"][data-cb="2"] .rt-${n},`);
  if (theme === "light") apply(`[data-theme="light"] .rt-${n},`);
  if (theme === "light" && cb === 2) apply(`[data-theme="light"][data-cb="2"] .rt-${n},`);
  return { bg, fg };
}

describe("v23.74 Event Details section pills, note and rule meet WCAG 2.1 AA", () => {
  COMBOS.forEach(({ theme, cb, name }) => {
    it(name, () => {
      const t = tokensFor(theme, cb);
      const card = tok(t, "bg-card");
      const pill = contrast(tok(t, "meta-pill-fg"), tok(t, "meta-pill-bg"));
      assert.ok(pill >= 4.5, `pill text ${pill.toFixed(2)}:1`);
      const note = contrast(tok(t, "text-secondary"), card);
      assert.ok(note >= 4.5, `(Displays in Final Results) note ${note.toFixed(2)}:1`);
      const rule = contrast(tok(t, "border-control"), card);
      assert.ok(rule >= 3, `rule line ${rule.toFixed(2)}:1`);
    });
  });
});

describe("v23.68 +3/+5 point pills on checked team checkboxes meet WCAG 2.1 AA", () => {
  COMBOS.forEach(({ theme, cb, name }) => {
    it(name, () => {
      const t = tokensFor(theme, cb);
      // Checked: the pill is filled with --check-icon-color and its text is the check's fill color.
      for (const fill of ["njcb-fill-checked", "item-fill-checked"]) {
        const c = contrast(tok(t, fill), tok(t, "check-icon-color"));
        assert.ok(c >= 4.5, `${fill} on pill ${c.toFixed(2)}:1`);
      }
      // Unchecked: the pill is outlined in the label's own text color on the card.
      const u = contrast(tok(t, "text-secondary"), tok(t, "bg-card"));
      assert.ok(u >= 4.5, `unchecked pill ${u.toFixed(2)}:1`);
    });
  });
});

describe("v23.75 pinned round ribbon meets WCAG 2.1 AA", () => {
  COMBOS.forEach(({ theme, cb, name }) => {
    it(name, () => {
      const t = tokensFor(theme, cb);
      const header = tok(t, "bg-input");
      [1, 2, 3, 4].forEach((n) => {
        const { bg, fg } = ribbon(theme, cb, n);
        assert.ok(bg && fg, `round ${n} has --rt-bg and --rt-fg`);
        const text = contrast(fg, bg);
        assert.ok(text >= 4.5, `round ${n} label ${text.toFixed(2)}:1`);
        const line = contrast(bg, header);
        assert.ok(line >= 3, `round ${n} underline vs header ${line.toFixed(2)}:1`);
      });
    });
  });
});
