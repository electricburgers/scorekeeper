// FAQ page behavior not covered by the search tests in js-behavior.test.js: the version stamp,
// theme and text-size prefs, the settings panel, the "/" shortcut, expand/collapse, match
// highlighting and the screenshot lightbox.
"use strict";
const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadFaqWindow, evalIn } = require("./helpers/load-app");

let w;
beforeEach(async () => {
  w = await loadFaqWindow();
});
afterEach(() => w.close());

const $ = (id) => w.document.getElementById(id);
const prefs = () => JSON.parse(w.localStorage.getItem("trivRev6_prefs") || "{}");
const key = (k, init = {}) => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));

describe("FAQ version stamp", () => {
  it("writes FAQ_VERSION and its date into both labels", () => {
    const expected = evalIn(w, "`FAQ ${FAQ_VERSION} (${FAQ_VERSION_DATE})`");
    assert.match(expected, /^FAQ v\d+\.\d+ \(.+\)$/);
    for (const id of ["faqVersionLabel", "faqSettingsVersionLabel"]) assert.equal($(id).textContent, expected);
  });
  it("shows today's date in the footer", () => {
    assert.match($("faqToday").textContent, /\d{4}/);
  });
});

describe("FAQ theme and text size", () => {
  it("Auto, Light and Dark each apply, save and mark their button", () => {
    const pressed = () => [...$("faqThemeToggle").querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent);
    assert.equal(w.document.documentElement.getAttribute("data-theme"), "dark");
    assert.deepEqual(pressed(), ["Auto"]);
    for (const [label, theme] of [["Light", "light"], ["Dark", "dark"]]) {
      [...$("faqThemeToggle").querySelectorAll("button")].find((b) => b.textContent === label).click();
      assert.equal(w.document.documentElement.getAttribute("data-theme"), theme);
      assert.equal(prefs().theme, theme);
      assert.deepEqual(pressed(), [label]);
    }
  });
  it("an unknown theme falls back to dark", () => {
    w.faqSetTheme("neon");
    assert.equal(w.document.documentElement.getAttribute("data-theme"), "dark");
  });
  it("text size steps up and down, clamps at both ends and resets", () => {
    const sizes = evalIn(w, "FAQ_FONT_SIZES");
    const def = evalIn(w, "FAQ_DEFAULT_SI");
    const px = () => w.document.documentElement.style.fontSize;
    w.faqAdjustFontSize(1);
    assert.equal(px(), sizes[def + 1] + "px");
    assert.equal($("faqSizeResetBtn").textContent, sizes[def + 1] + "px");
    w.faqAdjustFontSize(0);
    assert.equal(px(), sizes[def] + "px");
    assert.equal($("faqSizeResetBtn").textContent, "A");
    w.faqAdjustFontSize(-100);
    assert.equal(px(), sizes[0] + "px");
    w.faqAdjustFontSize(100);
    assert.equal(px(), sizes[sizes.length - 1] + "px");
  });
  it("corrupt saved prefs are ignored", () => {
    w.localStorage.setItem("trivRev6_prefs", "{not json");
    assert.equal(evalIn(w, "JSON.stringify(faqLoadPrefs())"), "{}");
  });
});

describe("FAQ settings panel", () => {
  const open = () => $("faqSettingsPanel").classList.contains("settings-visible");
  it("opens and closes from the gear button and keeps aria-expanded in step", () => {
    w.faqToggleSettings();
    assert.equal(open(), true);
    assert.equal($("faqSettingsToggleBtn").getAttribute("aria-expanded"), "true");
    w.faqToggleSettings();
    assert.equal(open(), false);
    assert.equal($("faqSettingsToggleBtn").getAttribute("aria-expanded"), "false");
  });
  it("closes on Escape and on a click outside, but not on a click inside", () => {
    w.faqToggleSettings();
    $("faqSettingsPanel").click();
    assert.equal(open(), true);
    key("Escape");
    assert.equal(open(), false);
    w.faqToggleSettings();
    w.document.body.click();
    assert.equal(open(), false);
  });
});

describe("FAQ '/' shortcut", () => {
  it("focuses the search box", () => {
    key("/");
    assert.equal(w.document.activeElement, $("faqSearch"));
  });
  it("is left alone while typing in a field, or with a modifier held", () => {
    $("faqSearch").focus();
    const ev = new w.KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    $("faqSearch").dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, false);
    $("faqSearch").blur();
    const meta = new w.KeyboardEvent("keydown", { key: "/", metaKey: true, bubbles: true, cancelable: true });
    w.document.body.dispatchEvent(meta);
    assert.equal(meta.defaultPrevented, false);
    assert.notEqual(w.document.activeElement, $("faqSearch"));
  });
});

describe("FAQ expand, collapse and highlighting", () => {
  const items = () => [...w.document.querySelectorAll(".faq-item")];
  it("Expand all opens every item and Collapse all closes them", () => {
    assert.ok(items().length > 10);
    w.faqExpandAll();
    assert.ok(items().every((d) => d.open));
    w.faqCollapseAll();
    assert.ok(items().every((d) => !d.open));
  });
  it("a search wraps matches in mark.faq-hl and clearing the search removes them intact", () => {
    const before = items().map((d) => d.textContent);
    w.faqFilter("wager");
    const marks = [...w.document.querySelectorAll("mark.faq-hl")];
    assert.ok(marks.length > 0);
    assert.ok(marks.every((m) => m.textContent.toLowerCase() === "wager"));
    w.faqFilter("");
    assert.equal(w.document.querySelectorAll("mark.faq-hl").length, 0);
    assert.deepEqual(items().map((d) => d.textContent), before, "text is unchanged after un-highlighting");
  });
  it("regex characters in a query are matched literally", () => {
    assert.doesNotThrow(() => w.faqFilter("(.*["));
    assert.equal(w.document.querySelectorAll("mark.faq-hl").length, 0);
    assert.equal($("faqNoResults").classList.contains("show"), true);
  });
});

describe("FAQ screenshot lightbox", () => {
  const shot = () => {
    const wrap = w.document.createElement("div");
    wrap.className = "faq-shot";
    wrap.innerHTML = '<img src="screenshots/x.webp" alt="A shot">';
    w.document.body.appendChild(wrap);
    return wrap.querySelector("img");
  };
  it("clicking a .faq-shot image opens it, and Escape closes it", () => {
    const img = shot();
    img.click();
    assert.equal($("faqLightbox").classList.contains("show"), true);
    assert.equal($("faqLightboxImg").alt, "A shot");
    assert.ok($("faqLightboxImg").src.endsWith("screenshots/x.webp"));
    key("Escape");
    assert.equal($("faqLightbox").classList.contains("show"), false);
  });
  it("a failed image is replaced by its caption once, and can't open the lightbox", () => {
    const img = shot();
    const wrap = img.closest(".faq-shot");
    w.faqShotFallback(img, "Coming soon");
    assert.equal(wrap.textContent, "Coming soon");
    assert.ok(wrap.classList.contains("faq-shot-missing"));
    wrap.click();
    assert.equal($("faqLightbox").classList.contains("show"), false);
  });
});
