// Builds the folder GitHub Pages publishes: only the files the site serves (no tests, docs or tooling),
// with comments stripped from the CSS and JS, which are about half comment by weight.
// The app itself still has no build step: the source folder runs as it is.
//   node scripts/build-site.js <output folder>
"use strict";
const fs = require("fs");
const path = require("path");
const acorn = require("acorn");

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

// Removes comments from JS. A real parser finds them, so text that only looks like a comment (a URL in a
// string, a regex, a template) is safe. Line breaks stay, so an error's line number still matches the source.
function stripJs(js) {
  let out = "";
  let at = 0;
  const onComment = (block, text, start, end) => {
    out += js.slice(at, start).replace(/[ \t]+$/, "") + (block ? text.replace(/[^\n]+/g, "") || " " : "");
    at = end;
  };
  acorn.parse(js, { ecmaVersion: "latest", onComment });
  return out + js.slice(at);
}

function build(out) {
  fs.rmSync(out, { recursive: true, force: true });
  for (const item of SITE) fs.cpSync(path.join(ROOT, item), path.join(out, item), { recursive: true });
  for (const f of fs.readdirSync(out, { recursive: true })) {
    const strip = f.endsWith(".css") ? stripCss : f.endsWith(".js") && !/[\\/]vendor[\\/]/.test(f) ? stripJs : null;
    if (!strip) continue;
    const file = path.join(out, f);
    fs.writeFileSync(file, strip(fs.readFileSync(file, "utf8")));
  }
}

module.exports = { build, stripCss, stripJs, SITE };

if (require.main === module) {
  const out = process.argv[2];
  if (!out || path.resolve(out) === ROOT) throw new Error("usage: node scripts/build-site.js <output folder>");
  build(path.resolve(out));
}
