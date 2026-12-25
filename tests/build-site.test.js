// The published folder (scripts/build-site.js) must hold everything the service worker precaches,
// and stripping comments must not touch strings or break a script.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { build, stripCss, stripJs } = require("../scripts/build-site");

test("stripCss removes comments and keeps quoted text", () => {
  assert.equal(stripCss('a{content:"/* kept */"}/* gone */b{}'), 'a{content:"/* kept */"} b{}');
  assert.equal(stripCss("/* it's gone */\na{}"), "\na{}");
});

test("stripJs removes comments, keeps lookalikes and keeps every line where it was", () => {
  assert.equal(stripJs('const u = "http://x"; // gone\n/* gone\n too */ const r = /\\/*a/, t = `// ${1 /* gone */}`;'), 'const u = "http://x";\n\n const r = /\\/*a/, t = `// ${1 }`;');
  assert.equal(stripJs("return/**/1".replace("return", "a = 1 +")), "a = 1 + 1");
});

test("every published script still parses, lines up with its source, and is smaller; vendor files are untouched", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "site-"));
  try {
    build(out);
    const src = path.join(__dirname, "..");
    for (const dir of ["js", "faq/js"])
      for (const f of fs.readdirSync(path.join(src, dir)).filter((n) => n.endsWith(".js"))) {
        const [a, b] = [src, out].map((r) => fs.readFileSync(path.join(r, dir, f), "utf8"));
        new vm.Script(b, { filename: f });
        assert.equal(b.split("\n").length, a.split("\n").length, f);
        assert.ok(b.length < a.length, f);
      }
    const v = "js/vendor/jspdf.min.js";
    assert.ok(fs.readFileSync(path.join(out, v)).equals(fs.readFileSync(path.join(src, v))));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("the published folder has every precached file and no tests", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "site-"));
  try {
    build(out);
    const sw = fs.readFileSync(path.join(out, "sw.js"), "utf8");
    const list = sw.match(/const SHELL_FILES=\[([\s\S]*?)\];/)[1];
    for (const [, f] of list.matchAll(/'\.\/([^']+)'/g)) assert.ok(fs.existsSync(path.join(out, f)), f);
    assert.ok(!fs.existsSync(path.join(out, "tests")));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
