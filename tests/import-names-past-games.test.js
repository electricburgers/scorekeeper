// v23.38 — import team names from many past game files.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("v23.38 import names from past games", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
  });
  after(() => window.close());
  const names = () => evalIn(window, "JSON.stringify(loadTeamNameHistory().map(e=>e.n))");

  it("counts only scored teams, skips placeholders, dates by meta.date", () => {
    const r = evalIn(window, `JSON.stringify(namesFromSave({
      meta:{date:"2026-03-01"},
      teams:[{name:"Scored"},{name:"Silent"},{name:"Team 3"},{name:"Bonus Only"},{name:"Guess Only",scoreGuess:5}],
      rounds:[{questions:[{0:{wager:1,correct:true}},{},{},{}],bonus:{3:2}}],
      halftime:{}, finalWager:{}, wager1:{}, wager3:{}
    }))`);
    const out = JSON.parse(r);
    assert.deepEqual(out.map((e) => e.n), ["Scored", "Bonus Only"]);
    assert.equal(out[0].t, Date.parse("2026-03-01"));
  });
  it("undated files rank oldest and a file's teamNameHistory keeps its dates", () => {
    const out = JSON.parse(evalIn(window, `JSON.stringify(namesFromSave({
      teams:[{name:"Old"}], rounds:[{questions:[{0:1}],bonus:{}}], teamNameHistory:[{n:"Kept",t:777}]}))`));
    assert.equal(out[0].t, 1);
    assert.deepEqual(out[1], { n: "Kept", t: 777 });
  });
  it("imports many files in one go, reports bad ones, keeps newest date and existing spelling", async () => {
    evalIn(window, `TRStore.removeItem(TEAM_NAMES_KEY); mergeTeamNames(["The Quizzards"], 5000)`);
    const mk = (o) => new window.File([typeof o === "string" ? o : JSON.stringify(o)], "g.json");
    const game = (date, ...n) => ({ meta: { date }, teams: n.map((x) => ({ name: x })), rounds: [{ questions: [Object.fromEntries(n.map((_, i) => [i, 1])), {}, {}, {}], bonus: {} }] });
    window.__files = [mk(game("2026-01-01", "the quizzards", "Pub Heroes")), mk(game("2026-02-01", "Pub Heroes")), mk("not json")];
    const r = JSON.parse(await evalIn(window, `importNamesFromFiles(window.__files).then(JSON.stringify)`));
    assert.deepEqual(r, { added: 1, ok: 2, bad: 1 });
    assert.equal(names(), '["Pub Heroes","The Quizzards"]'); // newest game date first
    assert.equal(evalIn(window, "loadTeamNameHistory().find(e=>e.n==='Pub Heroes').t"), Date.parse("2026-02-01"));
    assert.equal(evalIn(window, "loadTeamNameHistory().some(e=>e.n==='the quizzards')"), false);
  });
  it("respects the 200 cap, keeping the most recent games", () => {
    evalIn(window, `TRStore.removeItem(TEAM_NAMES_KEY)`);
    evalIn(window, `importTeamEntries(Array.from({length:230},(_, i)=>({n:"T"+i,t:1000+i})))`);
    assert.equal(evalIn(window, "loadTeamNameHistory().length"), 200);
    assert.equal(evalIn(window, "loadTeamNameHistory()[0].n"), "T229");
  });
});
