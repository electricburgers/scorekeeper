// Each Settings toggle flips one saved preference. Tapping the real button must (1) flip the
// button's own label, (2) apply the effect to the page right away, (3) write the preference, and
// (4) come back the same after a reload — the host sets these up once and expects them to stick.
// A reload is simulated by opening a fresh app window whose localStorage already holds the
// preferences the first window saved.
"use strict";
const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

const root = (w) => w.document.documentElement;
const text = (w, id) => w.document.getElementById(id).textContent;
const hasClass = (w, id, c) => w.document.getElementById(id).classList.contains(c);

// One row per toggle: its switch, the pref it writes, the default, and the
// page-level effect (returns whether the feature currently looks ON; null when there is none).
const TOGGLES = [
  { name: "Timer Widget", id: "timerVisibleToggle", pref: "showTimer", def: true,
    effect: (w) => root(w).getAttribute("data-timer-hidden") !== "1" },
  { name: "Timer Stepper Buttons", id: "timerSteppersToggle", pref: "showTimerSteppers", def: false,
    effect: (w) => root(w).getAttribute("data-timer-steppers") === "1" },
  { name: "Timer Pulse", id: "timerPulseToggle", pref: "timerPulse", def: true,
    effect: (w) => root(w).getAttribute("data-timer-no-pulse") !== "1" },
  { name: "Question result buttons", id: "qResultToggleBtn", pref: "qResultToggle", def: false,
    effect: null },
  { name: "Keep screen awake", id: "keepAwakeBtn", pref: "keepAwake", def: true,
    effect: null },
  { name: "Progress bar", id: "progressBarToggle", pref: "showProgressBar", def: undefined,
    effect: null },
  { name: "Adjustments", id: "adjToggle", pref: "showAdjustments", def: false,
    effect: null },
  { name: "Edit Locked Fields", id: "unlockEventDetailsToggle", pref: "unlockEventDetails", def: false,
    effect: null },
  { name: "Sound Test Buttons", id: "craftSoundTestToggle", pref: "craftSoundTest", def: false,
    effect: null },
  { name: "Manual Drumroll Control", id: "craftManualEndToggle", pref: "craftManualEnd", def: false,
    effect: (w) => w.document.getElementById("drumCrossfadeRow").style.display === "" },
];

describe("Settings toggles persist", () => {
  const open = [];
  const win = async (extra) => {
    const w = await loadAppWindow(extra);
    open.push(w);
    return w;
  };
  afterEach(() => open.splice(0).forEach((w) => w.close()));
  const reloadFrom = async (w) => {
    const key = evalIn(w, "PREFS_KEY");
    const saved = w.localStorage.getItem(key);
    return win((nw) => nw.localStorage.setItem(key, saved));
  };
  const prefOf = (w, pref) => JSON.parse(w.localStorage.getItem(evalIn(w, "PREFS_KEY")) || "{}")[pref];
  const tap = (w, id) => w.document.getElementById(id).click();

  for (const t of TOGGLES) {
    it(`${t.name}: tapping flips label, effect and saved pref, and the choice survives a reload`, async () => {
      const w = await win();
      const startOn = !!evalIn(w, `loadPrefs().${t.pref}`);
      if (t.def !== undefined) assert.equal(startOn, t.def, "default");
      const [onLabel, offLabel] = ["On", "Off"];
      const checked = (x) => x.document.getElementById(t.id).getAttribute("aria-checked");
      assert.equal(w.document.getElementById(t.id).getAttribute("role"), "switch");
      assert.equal(checked(w), String(startOn));
      assert.equal(text(w, t.id), startOn ? onLabel : offLabel, "label matches the default");
      assert.equal(hasClass(w, t.id, "active"), startOn);

      tap(w, t.id);
      assert.equal(text(w, t.id), startOn ? offLabel : onLabel, "label flipped");
      assert.equal(hasClass(w, t.id, "active"), !startOn);
      assert.equal(checked(w), String(!startOn), "screen readers hear the new state");
      assert.equal(prefOf(w, t.pref), !startOn, "pref written to storage");
      if (t.effect) assert.equal(t.effect(w), !startOn, "page effect follows the new setting");

      const w2 = await reloadFrom(w);
      assert.equal(evalIn(w2, `!!loadPrefs().${t.pref}`), !startOn, "pref still set after reload");
      assert.equal(text(w2, t.id), startOn ? offLabel : onLabel, "label after reload");
      if (t.effect) assert.equal(t.effect(w2), !startOn, "page effect after reload");

      tap(w2, t.id);
      assert.equal(prefOf(w2, t.pref), startOn, "and it flips back");
      if (t.effect) assert.equal(t.effect(w2), startOn);
    });
  }

  it("the Settings panel itself reopens in the state it was left in", async () => {
    const w = await win();
    const panel = (x) => x.document.getElementById("settingsPanel").classList.contains("settings-visible");
    assert.equal(panel(w), false);
    tap(w, "settingsToggleBtn");
    assert.equal(panel(w), true);
    assert.equal((await reloadFrom(w)) && panel(open[open.length - 1]), true, "still open after reload");
    const w2 = open[open.length - 1];
    evalIn(w2, "closeSettingsPanel()");
    assert.equal(panel(w2), false);
    assert.equal(panel(await reloadFrom(w2)), false, "closed stays closed");
  });

  it("Advanced Settings reopens in the state it was left in", async () => {
    const w = await win();
    const adv = (x) => x.document.getElementById("advancedGroup").classList.contains("open");
    assert.equal(adv(w), false);
    evalIn(w, "toggleAdvancedSettings()");
    assert.equal(adv(w), true);
    assert.equal(prefOf(w, "advancedOpen"), true);
    assert.equal(adv(await reloadFrom(w)), true);
  });

  it("toggles are independent: flipping one leaves every other saved preference alone", async () => {
    const w = await win();
    const snap = () => JSON.parse(w.localStorage.getItem(evalIn(w, "PREFS_KEY")));
    tap(w, "timerPulseToggle");
    const before = snap();
    tap(w, "keepAwakeBtn");
    const after = snap();
    const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    assert.deepEqual(changed, ["keepAwake"]);
  });

  it("hiding the Timer Widget hides its two child rows, and showing it brings them back", async () => {
    const w = await win();
    const row = (id) => w.document.getElementById(id).style.display;
    assert.equal(row("timerSteppersRow"), "");
    tap(w, "timerVisibleToggle");
    assert.equal(row("timerSteppersRow"), "none");
    assert.equal(row("timerPulseRow"), "none");
    tap(w, "timerVisibleToggle");
    assert.equal(row("timerSteppersRow"), "");
    assert.equal(row("timerPulseRow"), "");
  });
});
