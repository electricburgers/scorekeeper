// Loads the REAL app — the actual index.html, executing its own <script src> tags exactly as a
// browser would (same file, same order, same shared global scope) — into a jsdom window, so
// tests exercise the shipped code directly rather than a re-implemented copy that could drift
// from it (exactly the kind of drift this whole test setup exists to catch — see
// js/shared-ui.js's own top comment for the bug history behind that).
//
// A fake http://scorekeeper.test/ base URL + resources:"usable" is what makes jsdom fetch and
// run the real <script src> files off disk itself, in real <script>-tag semantics — this
// matters specifically because a top-level `const`/`let` in one classic script is visible to a
// later one via the shared global LEXICAL scope the same way it is in a real multi-<script>
// page, which a plain window.eval() per file does not reliably replicate (each eval call got
// its own top-level scope instead, and js/app.js's reference to js/shared-ui.js's
// SHARED_FONT_SIZES broke). Running the actual <script> elements sidesteps that outright by not
// trying to reproduce the semantics by hand.
//
// http:, not file: — a file:// origin is "opaque" in both real browsers and jsdom, which makes
// window.localStorage undefined outright (this app's own real, deliberate handling of exactly
// that case — see the "Cross-session storage is unavailable" console warning it prints — but
// not what the *theme migration* tests need: they simulate a real returning visitor's already-
// stored prefs, which requires a working Storage to simulate at all). LocalFileResourceLoader
// below serves the app's own real files for that fake http: origin without an actual server.
"use strict";
const fs = require("fs");
const path = require("path");
const { JSDOM, ResourceLoader, VirtualConsole } = require("jsdom");

const ROOT = path.join(__dirname, "..", "..");
const ORIGIN = "http://scorekeeper.test";

class LocalFileResourceLoader extends ResourceLoader {
  // Google Fonts (faq/css/fonts.css's @import) has no network access in a test run and isn't
  // needed for anything under test — resolving it to an empty response keeps jsdom from
  // logging a real fetch failure for every test run.
  fetch(url, options) {
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) {
      return Promise.resolve(Buffer.from(""));
    }
    if (url.startsWith(ORIGIN)) {
      const rel = decodeURIComponent(url.slice(ORIGIN.length + 1)).split("?")[0];
      return fs.promises.readFile(path.join(ROOT, rel));
    }
    return super.fetch(url, options);
  }
}

/** Stubs the audio stack and couple of Web APIs jsdom's own window doesn't implement — every
 * real call site for Audio/AudioContext is inside a function triggered by a user action
 * (starting a drumroll), never at load/parse time, so the stub only has to exist, not actually
 * do anything. Run via JSDOM's beforeParse hook (not after construction) so it's guaranteed to
 * be in place before any <script> — including the vendor libraries, which need TextEncoder at
 * parse time — actually runs; a post-construction call raced the async script-fetch queue and
 * missed it intermittently. */
function beforeParse(window) {
  // Mutation testing (npm run test:mutation): Stryker turns a mutant on through process.env, which this
  // jsdom window can't see, so hand it over. Without Stryker the variable is unset and this does nothing.
  if (process.env.__STRYKER_ACTIVE_MUTANT__) window.__stryker__ = { activeMutant: process.env.__STRYKER_ACTIVE_MUTANT__ };
  // Older tests were written when Unlock Next Question defaulted to 1 team, so they get that
  // pref seeded. A test of the real default (v23-36) clears it again.
  if (window.localStorage) window.localStorage.setItem("trivRev6_prefs", JSON.stringify({ lockMode: "one" }));
  // NOT `window.TextEncoder = TextEncoder` (the outer Node process's own class) — jsdom's
  // runScripts:"dangerously" runs every <script> in its own separate vm realm, with its own
  // Uint8Array constructor distinct from the outer process's. Assigning the outer TextEncoder
  // directly makes .encode() return a cross-realm Uint8Array; fflate.min.js (running inside the
  // window) checks `x instanceof Uint8Array` against ITS OWN realm's Uint8Array to tell a file's
  // bytes apart from a nested folder object, that check silently fails, and zipSync walks the
  // "array-like" byte-by-byte as if each index were a subdirectory — a 17-entry, 36KB XLSX
  // export came out as a 31MB, 29,148-entry zip full of paths like
  // "xl/worksheets/sheet1.xml/14203/" the first time this was actually exercised end to end (see
  // the "export smoke test" describe block in tests/js-behavior.test.js). Real browsers never
  // hit this — native TextEncoder is already same-realm — so wrapping it here, not touching
  // js/app.js, is the fix: these two classes just make sure encode()/decode() only ever hand
  // back or read this window's own Uint8Array.
  window.TextEncoder = class {
    encode(str) {
      return window.Uint8Array.from(Buffer.from(str, "utf-8"));
    }
  };
  window.TextDecoder = class {
    constructor(enc) {
      this._enc = enc || "utf-8";
    }
    decode(bytes) {
      return Buffer.from(bytes).toString(this._enc);
    }
  };
  window.Audio = class {
    constructor() {}
    play() {
      return Promise.resolve();
    }
    pause() {}
    addEventListener() {}
    removeEventListener() {}
  };
  window.AudioContext = window.webkitAudioContext = class {
    decodeAudioData(_buf, ok) {
      if (ok) ok({});
      return Promise.resolve({});
    }
  };
  // Reduced motion is on by default so the menu drawers open and close synchronously; a test that checks the
  // slide sets window.__motion = true first.
  window.matchMedia = (q) => ({
    matches: /prefers-reduced-motion/.test(q) && !window.__motion,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
  // Used to keep --layout-top/--header-h in sync with real element sizes as they change —
  // nothing under test resizes anything, so a no-op observer (never fires a callback) is
  // enough for the app's own setup code to run without throwing.
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // jsdom has no native fetch. checkForUpdate() (js/app.js) calls it unconditionally at load —
  // rejecting here exercises the exact same "offline, or the venue's own WiFi is down" path
  // that function already handles gracefully in a real browser (a silent no-op via its own
  // .catch()), rather than throwing and taking down every test that loads the real app.
  window.fetch = () => Promise.reject(new Error("fetch is not available in jsdom"));
  // jsdom's own Blob has no way to read bytes back out (no .arrayBuffer()/.text() — just .size/
  // .type), and URL.createObjectURL doesn't exist at all, so exportPDF()
  // throw outright without a stub. This one keeps the constructor's own parts array
  // reachable (blob.parts) instead of hiding it, specifically so a test can inspect the actual
  // bytes js/app.js built — e.g. the fade clip WAV header/envelope
  // produced — rather than only checking that the call didn't throw.
  window.Blob = class {
    constructor(parts, opts) {
      this.parts = parts || [];
      this.type = (opts && opts.type) || "";
    }
  };
  const mockBlobUrls = new Map();
  let mockBlobSeq = 0;
  window.URL.createObjectURL = (blob) => {
    const url = "blob:mock-" + mockBlobSeq++;
    mockBlobUrls.set(url, blob);
    return url;
  };
  window.URL.revokeObjectURL = (url) => mockBlobUrls.delete(url);
  // Exposed for tests only — real app code never reads this, it only ever holds a URL string.
  window.__mockBlobUrls = mockBlobUrls;
  // jsdom doesn't implement scrolling at all — canScore() (js/app.js) and the Tutorial's own
  // section-jump helpers both call this on a real user action, not at load time, so it only
  // needs to exist, not actually move anything.
  window.Element.prototype.scrollIntoView = () => {};
}

/** Waits for the window's own load event (jsdom fires this once every <script src> — run
 * synchronously in document order, same as a real page — has executed) before resolving.
 * Rejects on a real uncaught error inside one of those scripts, so a genuinely broken page
 * fails the test loudly instead of tests quietly asserting against a half-loaded window. */
function whenLoaded(window) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    window.addEventListener("error", (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(e.error || new Error(String(e.message || e)));
    });
    if (window.document.readyState === "complete") {
      settled = true;
      return resolve(window);
    }
    window.addEventListener("load", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(window);
    });
    // 20s, not 5s: when the full test suite runs multiple files in parallel (node --test's
    // default), several jsdom windows are all parsing/executing app.js (~2.5MB, mostly base64
    // audio) at once, and CPU contention alone can push a real 'load' past 5s even though the
    // page is perfectly healthy — a smoke test that resolves early using a stale, not-yet-loaded
    // window then fails with confusing "APP_VERSION is undefined"-style errors instead of a
    // clear timeout. If this genuinely fires, resolving with the still-loading window (rather
    // than rejecting) keeps a truly-hung page's failure readable in the assertion that follows.
    // Cleared on settle: left pending, it kept every test process alive an extra ~20s.
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(window); // safety net — not expected to fire on a healthy page
    }, 20000);
  });
}

/** Manual clock for tests that would otherwise sleep in real time. Replaces the window's own
 * setTimeout/setInterval/clear*, performance.now and Date.now; time only moves when the test
 * calls clock.advance(ms), which fires due timers in order (awaiting a microtask turn between
 * them so promise continuations run). Install it with loadAppWindow(fakeClockInstaller(clock)). */
function createFakeClock() {
  let now = 0;
  let seq = 1;
  const timers = new Map();
  const clock = {
    now: () => now,
    install(window) {
      const add = (fn, ms, repeat) => {
        const id = seq++;
        timers.set(id, { fn, at: now + Math.max(0, ms || 0), ms: Math.max(1, ms || 0), repeat });
        return id;
      };
      window.setTimeout = (fn, ms) => add(fn, ms, false);
      window.setInterval = (fn, ms) => add(fn, ms, true);
      window.clearTimeout = window.clearInterval = (id) => timers.delete(id);
      const realDate = window.Date;
      window.performance.now = () => now;
      window.Date.now = () => realDate.UTC(2026, 0, 1) + now;
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let nextId = null;
        for (const [id, t] of timers) if (t.at <= end && (nextId === null || t.at < timers.get(nextId).at)) nextId = id;
        if (nextId === null) break;
        const t = timers.get(nextId);
        now = Math.max(now, t.at);
        if (t.repeat) t.at += t.ms;
        else timers.delete(nextId);
        t.fn();
        await Promise.resolve();
        await new Promise((r) => require("timers").setImmediate(r));
      }
      now = end;
    },
  };
  return clock;
}

function open(htmlPath, url, extraBeforeParse) {
  const dom = new JSDOM(fs.readFileSync(htmlPath, "utf8"), {
    url,
    runScripts: "dangerously",
    resources: new LocalFileResourceLoader(),
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on("jsdomError", () => {}), // CSS-parse noise only
    beforeParse(window) {
      beforeParse(window);
      if (extraBeforeParse) extraBeforeParse(window);
    },
  });
  return whenLoaded(dom.window);
}

// extraBeforeParse(window) runs before any page script, e.g. to stub browser APIs.
function loadAppWindow(extraBeforeParse) {
  return open(path.join(ROOT, "index.html"), ORIGIN + "/index.html", extraBeforeParse);
}
// urlSuffix lets a test load the FAQ with a real query string/hash already on the URL (e.g.
// "?q=wager" or "#q-some-id") — needed to exercise faqApplyQueryParam()/faqOpenLinkedItem()'s
// real load-time behavior, since jsdom's window.location.search is not reassignable after the
// fact (see the "FAQ search" describe block in tests/js-behavior.test.js for why).
function loadFaqWindow(urlSuffix) {
  return open(
    path.join(ROOT, "faq", "index.html"),
    ORIGIN + "/faq/index.html" + (urlSuffix || ""),
  );
}

// Real classic <script> semantics (verified against both jsdom and an actual browser): a
// top-level `function` declaration becomes a `window` property, so `window.someFunction(...)`
// works directly — but a top-level `const`/`let` (APP_VERSION, gameState, FONT_SIZES, and most
// of this codebase's other state) creates a binding in the shared global LEXICAL scope instead,
// which is visible to every other <script> tag on the page but is NOT a `window` property. The
// only way to read or set one of those from outside the page's own scripts, same as from a real
// browser's devtools console, is evaluating an expression back in that same window.
function evalIn(window, expr) {
  return window.eval(expr);
}

// Rounds start folded and a folded round has no rows. Tests that read or click rows open them first.
function openRounds(window) {
  window.eval('["sec-r1", "sec-r2", "sec-r3", "sec-r4"].forEach((id) => collapsedSections.delete(id))');
}

module.exports = { createFakeClock, loadAppWindow, loadFaqWindow, evalIn, openRounds, ROOT };
