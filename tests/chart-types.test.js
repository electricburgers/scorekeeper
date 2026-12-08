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
    for (const k of ["progress", "rounds", "correct", "rank", "gap", "difficulty", "catchup"]) {
      evalIn(window, `chartSetKind("${k}")`);
      const pressed = window.document.querySelector("#chartKindSel option:checked").textContent;
      assert.equal(pressed, evalIn(window, `CHART_KINDS["${k}"].tab`));
      assert.equal(evalIn(window, "typeof chartImageName()"), "string");
      assert.match(evalIn(window, "chartImageName()"), /^2024-02-29_the-fawkes-and-firkin_XYZ-000_.+\.png$/);
    }
  });
  it("questions correct counts right answers per round", () => {
    const ok = evalIn(window, `(function(){
      const d = correctData();
      return d.series.every((s, ti) => s.pts.every((v, ri) => {
        let n = 0;
        for (let qi = 0; qi < 4; qi++) { const a = gameState.rounds[ri].questions[qi][ti]; if (a && a.correct === true && a.place === undefined) n++; }
        const wt = roundWagerType(ri); const w = wt ? wagerStore(wt)[ti] : null;
        if (w && w.correct === true && w.place === undefined) n++;
        return v === n && v >= 0 && v <= 5;
      })) && d.series.some((s) => s.pts.some((v) => v > 0));
    })()`);
    assert.equal(ok, true);
  });

  it("every type draws on a canvas, with and without teams picked", () => {
    evalIn(window, `gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON)); renderAll(); chartSelection=null; openProgressChart();`);
    const out = evalIn(window, `(function(){
      const texts=[]; const ctx=new Proxy({}, {get:(t,k)=>k==="measureText"?(s)=>({width:String(s).length*8}):k==="fillText"?(s)=>texts.push(String(s)):()=>{},set:()=>true});
      const res={};
      for (const k of ["progress","rounds","correct","rank","gap","difficulty","catchup"]) {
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
    assert.match(r["progress-all"], / · XYZ-000/);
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
  it("catch-up odds: stable between calls, between 0 and 1, and a bigger deficit means lower odds", () => {
    evalIn(window, `gameState = freshState(); gameState.teams=[freshTeam("A"),freshTeam("B"),freshTeam("C")];
      gameState.teams[0].adjustment=30; gameState.teams[1].adjustment=20; gameState.teams[2].adjustment=0; renderAll();`);
    const a = evalIn(window, "JSON.stringify(catchupData())");
    assert.equal(evalIn(window, "JSON.stringify(catchupData())"), a);
    const rows = JSON.parse(a);
    const by = (n) => rows.find((r) => r.name === n);
    assert.ok(rows.every((r) => r.first.prob >= 0 && r.first.prob <= 1 && r.third.prob >= 0 && r.third.prob <= 1));
    assert.ok(by("A").first.prob > by("B").first.prob && by("B").first.prob >= by("C").first.prob);
    assert.ok(by("A").first.prob > 0.5);
    // Three teams: all of them are always in the top 3.
    assert.ok(rows.every((r) => r.third.prob === 1));
  });
  it("catch-up odds: teams on equal footing get about equal odds, and one team's strong record raises its own", () => {
    evalIn(window, `gameState = freshState(); gameState.teams=[freshTeam("A"),freshTeam("B")]; renderAll();`);
    const even = JSON.parse(evalIn(window, "JSON.stringify(catchupData())"));
    assert.ok(Math.abs(even[0].first.prob - even[1].first.prob) < 0.12);
    evalIn(window, `for (let q=0;q<3;q++){ gameState.rounds[0].questions[q][0]={wager:[1,2,3][q],correct:true}; gameState.rounds[0].questions[q][1]={wager:[1,2,3][q],correct:false}; } renderAll();`);
    const rows = JSON.parse(evalIn(window, "JSON.stringify(catchupData())"));
    const a = rows.find((r) => r.name === "A"), b = rows.find((r) => r.name === "B");
    assert.ok(a.first.prob > b.first.prob);
    assert.match(b.first.text, /^\d+%, needs \d+$/);
  });
  it("catch-up: clinched means certain and the text says so", () => {
    evalIn(window, `gameState = freshState(); gameState.teams=[freshTeam("A"),freshTeam("B")]; gameState.teams[0].adjustment=1000; renderAll();`);
    const a = JSON.parse(evalIn(window, "JSON.stringify(catchupData())")).find((r) => r.name === "A");
    assert.equal(a.first.text, "Clinched");
    assert.equal(a.first.prob, 1);
  });
});
