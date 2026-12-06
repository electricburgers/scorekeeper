// Load-order guards for the app's classic <script> files. js/app.js was split into several files
// that all share one global scope; everything that runs at load time has to sit in a file loaded
// after the things it touches. Two ways that goes wrong, both caught here:
//   1. a section file registers load-time code that needs state declared later in js/app.js;
//   2. a promise callback (document.fonts.ready) fires between two <script> tags in a real browser.
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const espree = require("espree");
const { appFiles, ROOT } = require("./helpers/app-source");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

// The files that used to be sections of js/app.js. They load before it, so at load time they may only
// declare things and register event listeners (whose callbacks run later, once everything exists).
const SECTION_FILES = ["settings", "standings", "render", "question-render", "sidebar", "teams", "score-actions"].map((n) => `js/${n}.js`);

const isListener = (expr) => {
  // x.addEventListener(...), x?.addEventListener(...), or [..].forEach(t => x.addEventListener(t, ...))
  const src = JSON.stringify(expr, (k, v) => (k === "loc" || k === "range" || k === "start" || k === "end" ? undefined : v));
  return /addEventListener/.test(src) && !/"type":"(?:AwaitExpression|NewExpression)"/.test(src);
};

describe("load order", () => {
  it("index.html loads every section file before js/app.js", () => {
    const files = appFiles();
    const app = files.indexOf("js/app.js");
    assert.ok(app > 0);
    for (const f of SECTION_FILES) {
      assert.ok(files.includes(f), `${f} is not loaded by index.html`);
      assert.ok(files.indexOf(f) < app, `${f} must load before js/app.js`);
    }
    for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, f)), f + " missing");
  });

  for (const f of SECTION_FILES) {
    it(`${f} runs nothing at load time except registering event listeners`, () => {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      const bad = [];
      for (const n of espree.parse(src, { ecmaVersion: 2022, loc: true, sourceType: "script" }).body) {
        if (n.type === "FunctionDeclaration") continue;
        if (n.type === "VariableDeclaration") {
          // a top-level const/let may only have a literal-ish initializer: no calls into other files
          for (const d of n.declarations) {
            const init = JSON.stringify(d.init, (k, v) => (k === "loc" ? undefined : v)) || "";
            if (/"type":"(?:CallExpression|NewExpression|AwaitExpression)"/.test(init) && !/"type":"(?:ArrowFunctionExpression|FunctionExpression)"/.test(init))
              bad.push(`${f}:${n.loc.start.line} initializer calls something`);
          }
          continue;
        }
        if (n.type === "ExpressionStatement" && isListener(n.expression)) continue;
        bad.push(`${f}:${n.loc.start.line} ${n.type} ${src.split("\n")[n.loc.start.line - 1].trim().slice(0, 60)}`);
      }
      assert.deepEqual(bad, [], "load-time code in a file that loads before js/app.js:\n" + bad.join("\n"));
    });
  }

  it("a document.fonts.ready that resolves immediately cannot reach app state before js/app.js has run", async () => {
    const errors = [];
    // In a real browser fonts.ready is usually already resolved, so its callbacks run as soon as the
    // current script finishes, which can be between two <script> tags. jsdom has no document.fonts.
    const w = await loadAppWindow((win) => {
      Object.defineProperty(win.document, "fonts", {
        configurable: true,
        value: {
          ready: {
            then(cb) {
              Promise.resolve().then(() => {
                try {
                  cb();
                } catch (e) {
                  errors.push(e.message);
                }
              });
              return this;
            },
          },
        },
      });
    });
    try {
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(errors, []);
      assert.equal(typeof evalIn(w, "fitNameColumn"), "function");
    } finally {
      w.close();
    }
  });
});
