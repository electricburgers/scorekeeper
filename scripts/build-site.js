// Builds the folder GitHub Pages publishes: only the files the site serves (no tests, docs or tooling),
// with comments stripped from the CSS, which is render-blocking and mostly comment by weight.
// The app itself still has no build step: the source folder runs as it is.
//   node scripts/build-site.js <output folder>
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE = [
  "index.html", "404.html", "manifest.json", "sw.js", "version.json", "CNAME", "LICENSE",
  "css", "js", "fonts", "icons", "assets", "faq",
];

// Removes /* */ comments, leaving any that sit inside a quoted string.
function stripCss(css) {
  return css
    .replace(/("(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')|\/\*[\s\S]*?\*\//g, (m, str) => str || " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{2,}/g, "\n");
}

function build(out) {
  fs.rmSync(out, { recursive: true, force: true });
  for (const item of SITE) fs.cpSync(path.join(ROOT, item), path.join(out, item), { recursive: true });
  for (const f of fs.readdirSync(out, { recursive: true })) {
    if (!f.endsWith(".css")) continue;
    const file = path.join(out, f);
    fs.writeFileSync(file, stripCss(fs.readFileSync(file, "utf8")));
  }
}

module.exports = { build, stripCss, SITE };

if (require.main === module) {
  const out = process.argv[2];
  if (!out || path.resolve(out) === ROOT) throw new Error("usage: node scripts/build-site.js <output folder>");
  build(path.resolve(out));
}
