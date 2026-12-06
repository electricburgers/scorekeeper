// The app's own JS, read the way the browser loads it: every js/*.js <script src> in index.html,
// in page order (js/app.js used to be one file; it is now several, split by section, and tests that
// read source text should not care which file a given function landed in).
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");

/** Paths like "js/render.js", in the order index.html loads them. Vendor libs are excluded. */
function appFiles() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  return [...html.matchAll(/<script src="(js\/[^"]+\.js)"/g)].map((m) => m[1]).filter((f) => !f.startsWith("js/vendor/"));
}
/** All app files joined in load order. Offsets in it follow load order, which TDZ checks rely on. */
function readAppSource() {
  return appFiles().map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
}
module.exports = { appFiles, readAppSource, ROOT };
