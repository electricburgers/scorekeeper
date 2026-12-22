// The published folder (scripts/build-site.js) must hold everything the service worker precaches,
// and stripping CSS comments must not touch strings.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { build, stripCss } = require("../scripts/build-site");

test("stripCss removes comments and keeps quoted text", () => {
  assert.equal(stripCss('a{content:"/* kept */"}/* gone */b{}'), 'a{content:"/* kept */"} b{}');
  assert.equal(stripCss("/* it's gone */\na{}"), "\na{}");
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
