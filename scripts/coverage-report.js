// Merges the V8 coverage that `npm run test:coverage` wrote to coverage/raw/ and prints, per file,
// how much of it ran during the browser tests. Byte-based, so it is an approximation of line coverage.
const fs = require("fs");
const path = require("path");
const RAW = path.join(__dirname, "..", "coverage", "raw");
const masks = new Map(); // url -> Uint8Array of "ran at least once"
for (const f of fs.readdirSync(RAW)) {
  for (const { url, length, functions } of JSON.parse(fs.readFileSync(path.join(RAW, f), "utf8"))) {
    const m = masks.get(url) || new Uint8Array(length);
    const mine = new Uint8Array(length);
    // Ranges are outer-first, so inner ranges (e.g. an untaken branch, count 0) override their parent.
    for (const fn of functions) for (const r of fn.ranges) mine.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(r.endOffset, length));
    for (let i = 0; i < length; i++) m[i] |= mine[i];
    masks.set(url, m);
  }
}
const rows = [...masks].map(([url, m]) => ({ file: new URL(url).pathname.slice(1), pct: (100 * m.reduce((a, b) => a + b, 0)) / m.length, size: m.length }));
rows.sort((a, b) => a.pct - b.pct);
for (const r of rows) console.log(r.pct.toFixed(1).padStart(6) + "%  " + r.file);
