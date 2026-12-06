// Malformed-input tests: whatever a loaded file or an old save contains, migrateState must either
// return a usable game or throw cleanly. It must never hang, never pollute Object.prototype, and
// never leave a field the renderer would choke on.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("fuzz: migrateState on hostile or broken saves", () => {
  let w;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  const run = (json) => evalIn(w, `(() => { const s = migrateState(JSON.parse(${JSON.stringify(json)})); renderAll(); return JSON.stringify(s); })()`);

  const cases = {
    "empty object": "{}",
    "meta is a string": '{"meta":"oops"}',
    "meta fields are numbers and objects": '{"meta":{"location":5,"hostName":{"a":1},"prizes":"x","mode":["theme"]}}',
    "teams contain null-free junk objects": '{"teams":[{},{"name":42},{"name":null,"adjustment":"7"}]}',
    "rounds is an object": '{"rounds":{"0":{}}}',
    "rounds have no questions": '{"rounds":[{},{},{},{}]}',
    "wager stores are arrays": '{"halftime":[],"finalWager":[],"wager1":[],"wager3":[]}',
    "schemaVersion is a float": '{"schemaVersion":1.5}',
    "ext is an array": '{"ext":[1,2]}',
    "duplicate team ids": '{"teams":[{"id":"a","name":"A"},{"id":"a","name":"B"}]}',
    "craftPrizeWinner points at no team": '{"teams":[],"craftPrizeWinner":{"ti":9}}',
    "oversized strings": JSON.stringify({ meta: { location: "x".repeat(100000), staffNames: "y".repeat(100000) }, teams: [{ name: "z".repeat(100000), notes: "n".repeat(100000) }] }),
    "__proto__ keys": '{"__proto__":{"polluted":true},"meta":{"__proto__":{"polluted":true}},"teams":[{"__proto__":{"polluted":true}}]}',
    "constructor.prototype keys": '{"constructor":{"prototype":{"polluted":true}}}',
  };
  for (const [name, json] of Object.entries(cases)) {
    it(name, () => {
      const out = JSON.parse(run(json));
      assert.ok(Array.isArray(out.teams));
      assert.equal(out.rounds.length, 4);
      assert.ok(out.rounds.every((r) => Array.isArray(r.questions) && r.questions.length >= 4 && r.bonus));
      assert.equal(typeof out.meta.location, "string");
      assert.ok(out.meta.location.length <= 60, "location clamped to FIELD_MAX");
      assert.ok(out.teams.every((t) => typeof t.id === "string" && t.id));
      assert.equal(new Set(out.teams.map((t) => t.id)).size, out.teams.length, "team ids unique");
      assert.equal(evalIn(w, "({}).polluted"), undefined, "Object.prototype untouched");
      assert.equal(evalIn(w, "Object.prototype.polluted"), undefined);
    });
  }

  it("a very large roster migrates and renders without hanging", () => {
    const teams = Array.from({ length: 2000 }, (_, i) => ({ name: "T" + i }));
    const t0 = Date.now();
    evalIn(w, `migrateState(${JSON.stringify({ teams })}); 0`);
    assert.ok(Date.now() - t0 < 5000);
  });
});

describe("fuzz: file readers reject oversized and non-JSON files", () => {
  let w;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  const alerts = () => {
    evalIn(w, "window.__alerts = []; appAlert = (m) => window.__alerts.push(String(m)); 0");
  };
  it("readJsonFile refuses a file over the size cap without reading it", () => {
    alerts();
    evalIn(w, `readJsonFile({ size: MAX_IMPORT_BYTES + 1 }, "save", () => { window.__called = true; }); 0`);
    assert.equal(evalIn(w, "window.__called"), undefined);
    assert.match(evalIn(w, "window.__alerts[0]"), /too large/);
  });
  it("readJsonFile reports bad JSON and never calls the loader", async () => {
    alerts();
    evalIn(w, `readJsonFile(new File(["{nope"], "x.json"), "save", () => { window.__called = true; }); 0`);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(evalIn(w, "window.__called"), undefined);
    assert.match(evalIn(w, "window.__alerts[0]"), /Bad JSON/);
  });
  it("readJsonFile hands valid JSON to the loader", async () => {
    alerts();
    evalIn(w, `readJsonFile(new File(['{"a":1}'], "x.json"), "save", (d) => { window.__got = d.a; }); 0`);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(evalIn(w, "window.__got"), 1);
  });
  it("readFileText rejects an oversized file (team-name import path)", async () => {
    const rejected = await evalIn(w, `readFileText({ size: MAX_IMPORT_BYTES + 1 }).then(() => false, () => true)`);
    assert.equal(rejected, true);
  });
});
