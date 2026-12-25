// Each FAQ screenshot's width/height must match the file, or the page jumps as the image loads.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const FAQ = path.join(__dirname, "..", "faq");

function webpSize(file) {
  const b = fs.readFileSync(file);
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  throw new Error("not a WebP image: " + file);
}

test("every FAQ screenshot's width and height match its file, in both themes", () => {
  const html = fs.readFileSync(path.join(FAQ, "index.html"), "utf8");
  const wrong = [];
  let checked = 0;
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
    const src = tag.match(/\ssrc="(screenshots\/[^"]+\.webp)"/)?.[1];
    if (!src) continue;
    const attr = ["width", "height"].map((n) => Number(tag.match(new RegExp(`\\s${n}="(\\d+)"`))?.[1]));
    for (const f of [src, src.replace(".webp", "-light.webp")]) {
      const file = path.join(FAQ, f);
      if (f !== src && !fs.existsSync(file)) continue; // some shots have one version for both themes
      checked++;
      const real = webpSize(file);
      if (String(attr) !== String(real)) wrong.push(`${f}: page says ${attr.join("x")}, file is ${real.join("x")}`);
    }
  }
  assert.ok(checked > 40, `only ${checked} images checked`);
  assert.deepEqual(wrong, []);
});
