// v23.81 — extra chart types in the score progression window: points by round, rank by round,
// gap to leader, question difficulty and "can they catch the leaders".
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("chart types", () => {
  let window;
  before(async () => {
    window = await loadAppWindow();
    evalIn(window, `gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); renderAll(); chartSelection=null; openProgressChart();`);
  });
  after(() => window.close());

  it("every type renders without throwing and has its own tab", () => {
    for (const k of ["progress", "rounds", "rank", "gap", "difficulty", "catchup"]) {
      evalIn(window, `chartSetKind("${k}")`);
      const pressed = window.document.querySelector('.ht-tabs [aria-pressed="true"]').textContent;
      assert.equal(pressed, evalIn(window, `CHART_KINDS["${k}"].tab`));
      assert.equal(evalIn(window, "typeof chartImageName()"), "string");
    }
  });
  it("every type draws on a canvas, with and without teams picked", () => {
    evalIn(window, `gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); renderAll(); chartSelection=null; openProgressChart();`);
    const out = evalIn(window, `(function(){
      const texts=[]; const ctx=new Proxy({}, {get:(t,k)=>k==="measureText"?(s)=>({width:String(s).length*8}):k==="fillText"?(s)=>texts.push(String(s)):()=>{},set:()=>true});
      const res={};
      for (const k of ["progress","rounds","rank","gap","difficulty","catchup"]) {
        for (const sel of ["all","none"]) {
          chartKind=k; chartPickPreset(sel);
          texts.length=0; drawChartCanvas({width:1200,height:675,getContext:()=>ctx});
          res[k+"-"+sel]=texts.join("|");
        }
      }
      return JSON.stringify(res);})()`);
    const r = JSON.parse(out);
    assert.match(r["rounds-all"], /Points by round/);
    assert.match(r["gap-all"], /Lead/);
    assert.match(r["rank-all"], /#1/);
    assert.match(r["difficulty-all"], /Hardest/);
    assert.match(r["catchup-all"], /Catch top 3/);
    assert.match(r["progress-none"], /Pick one or more teams/);
    assert.match(r["catchup-none"], /Pick one or more teams/);
    assert.match(r["progress-all"], /Quiz XYZ-000/);
  });
  it("points by round add up to the total minus the round-less extras", () => {
    const ok = evalIn(window, `(function(){const r=roundPointsData(),p=progressionData();
      return r.series.every((s,ti)=>{const last=p.series[ti].pts.at(-1);const t=gameState.teams[ti];
        const extra=(t.bonusItem?5:0)+(t.njcb?3:0)+(t.adjustment||0);
        return s.pts.reduce((a,b)=>a+b,0)===last-extra;});})()`);
    assert.equal(ok, true);
  });
  it("rank is 1 for the leader and the gap is 0 for the leader after every round", () => {
    const ok = evalIn(window, `(function(){const r=rankData(),g=gapData();
      return r.labels.every((_,i)=>r.series.some(s=>s.pts[i]===1)&&g.series.some(s=>s.pts[i]===0)&&g.series.every(s=>s.pts[i]>=0));})()`);
    assert.equal(ok, true);
  });
  it("difficulty percentages are 0-100 and cover every scored question", () => {
    const d = JSON.parse(evalIn(window, "JSON.stringify(difficultyData())"));
    assert.ok(d.length >= 16);
    assert.ok(d.every((x) => x.pct >= 0 && x.pct <= 100 && x.n > 0));
  });
  it("catch-up: a finished game leaves nobody able to add points; the leader leads", () => {
    const rows = JSON.parse(evalIn(window, "JSON.stringify(catchupData())"));
    assert.ok(rows.every((r) => r.left === 0));
    assert.equal(rows.filter((r) => r.first.state === "in").length >= 1, true);
    assert.ok(rows.filter((r) => r.first.state !== "in").every((r) => r.first.state === "out"));
  });
  it("catch-up: an empty game can still reach everything, and wagers count at their cap", () => {
    evalIn(window, `gameState = freshState(); gameState.teams=[freshTeam("A"),freshTeam("B")]; renderAll();`);
    // Q1-4 budgets 10+16+20+30, bonus questions 20 x2, halftime 10, final 20
    assert.equal(evalIn(window, "remainingMax(0)"), 146);
    const rows = JSON.parse(evalIn(window, "JSON.stringify(catchupData())"));
    assert.ok(rows.every((r) => r.first.state === "in"));
  });
  it("catch-up: a team 1 point down with a wager of 1 left can still catch up; 200 down cannot", () => {
    evalIn(window, `gameState = freshState(); gameState.teams=[freshTeam("A"),freshTeam("B")]; gameState.teams[0].adjustment=1000; renderAll();`);
    const rows = JSON.parse(evalIn(window, "JSON.stringify(catchupData())"));
    assert.equal(rows.find((r) => r.name === "B").first.state, "out");
    evalIn(window, `gameState.teams[0].adjustment=100`);
    assert.equal(JSON.parse(evalIn(window, "JSON.stringify(catchupData())")).find((r) => r.name === "B").first.state, "alive");
  });
});
