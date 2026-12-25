// Minimal static file server for the e2e tests (the app is plain static files). Python's
// http.server drops connections when several browsers load the page at once, which silently
// breaks <script> loads and makes tests flaky; node's http server does not.
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

// E2E_BUILT=1 serves what scripts/build-site.js publishes instead of the source folder (CI does this).
let ROOT = path.resolve(__dirname, "..");
if (process.env.E2E_BUILT) {
  ROOT = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "scorekeeper-site-"));
  require("../scripts/build-site").build(ROOT);
  process.on("exit", () => fs.rmSync(ROOT, { recursive: true, force: true }));
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit());
}
const PORT = Number(process.env.PORT) || 4173;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".flac": "audio/flac",
  ".md": "text/plain; charset=utf-8",
};

http
  .createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.join(ROOT, rel);
    // Never serve anything outside the repo (../ in the URL).
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404).end("Not found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      res.end(buf);
    });
  })
  .listen(PORT, () => console.log("e2e server on " + PORT));
