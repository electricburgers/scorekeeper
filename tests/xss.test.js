// XSS regression: put an attack string in every free-text field, render every screen that shows
// them, and check that no attacker-made element or handler exists and no script ran.
"use strict";
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

const PAYLOADS = [
  `<img src=x onerror="window.__pwned=1">`,
  `"><svg onload="window.__pwned=1">`,
  `' onmouseover='window.__pwned=1' x='`,
  `</script><script>window.__pwned=1</script>`,
  `<a href="javascript:window.__pwned=1">x</a>`,
];

describe("xss: host-entered text never becomes markup", () => {
  let w;
  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());

  for (const payload of PAYLOADS) {
    it(`payload ${JSON.stringify(payload).slice(0, 40)} stays inert across screens`, () => {
      const p = JSON.stringify(payload);
      evalIn(
        w,
        `(() => {
          window.__pwned = undefined;
          gameState = freshState();
          const p = ${p};
          ["location","hostName","craftPartner","craftPartnerTown","bonusItem","staffNames","themeName","quizId"]
            .forEach((k) => (gameState.meta[k] = p));
          gameState.meta.prizes = [p, p];
          gameState.teams = [freshTeam(p), freshTeam(p + "2")];
          gameState.teams.forEach((t) => { t.scoreGuess = "10"; t.notes = p; });
          gameState.craftPrizeWinner = { ti: 0 };
          renderAll();
          document.getElementById("finalResults") && 0;
          const holder = document.createElement("div");
          holder.id = "__xss_holder";
          holder.innerHTML = buildAudit(0) + renderFinalResults();
          document.body.appendChild(holder);
        })(); 0`,
      );
      const doc = w.document;
      assert.equal(doc.querySelectorAll("img[src='x'], svg[onload], script:not([src])[data-x]").length, 0);
      // No element anywhere got an attacker's event handler attribute.
      const bad = [...doc.querySelectorAll("*")].filter((el) =>
        [...el.attributes].some((a) => /^on/.test(a.name) && /__pwned/.test(a.value)),
      );
      assert.equal(bad.length, 0, "no injected on* attributes");
      assert.equal(doc.querySelectorAll("a[href^='javascript:']").length, 0);
      assert.equal(evalIn(w, "window.__pwned"), undefined, "no payload ran");
      doc.getElementById("__xss_holder")?.remove();
    });
  }

  it("number fields from a loaded file never become markup", () => {
    const leaked = evalIn(
      w,
      `(() => {
        const p = '"><img src=x data-pwn>';
        const s = JSON.parse(SAMPLE_GAME_JSON);
        s.teams[0].scoreGuess = s.teams[0].adjustment = p;
        s.rounds.forEach((r) => {
          r.questions.forEach((q) => Object.values(q).forEach((a) => (a.wager = a.place = p)));
          Object.keys(r.bonus).forEach((k) => (r.bonus[k] = p));
        });
        [s.halftime, s.finalWager].forEach((o) => Object.values(o).forEach((a) => (a.wager = p)));
        savePrefs({ ...loadPrefs(), showAdjustments: true });
        gameState = migrateState(s);
        renderAll();
        return document.querySelectorAll("[data-pwn]").length;
      })()`,
    );
    assert.equal(leaked, 0);
  });

  it("the date and Exclude Top from a loaded file never become markup", () => {
    const leaked = evalIn(
      w,
      `(() => {
        const p = '"><img src=x data-pwn>';
        const s = JSON.parse(SAMPLE_GAME_JSON);
        s.meta.date = s.meta.excludeTopN = p;
        s.craftPrizeWinner = { ti: 0 };
        gameState = migrateState(s);
        renderAll();
        openAudit(0);
        return document.querySelectorAll("[data-pwn]").length;
      })()`,
    );
    assert.equal(leaked, 0);
  });

  it("esc() output is inert in double- and single-quoted attributes", () => {
    for (const payload of PAYLOADS) {
      const html = evalIn(w, `'<i a="' + esc(${JSON.stringify(payload)}) + '" b=\\'' + esc(${JSON.stringify(payload)}) + '\\'></i>'`);
      const d = w.document.createElement("div");
      d.innerHTML = html;
      assert.equal(d.children.length, 1);
      assert.deepEqual([...d.firstChild.attributes].map((a) => a.name).sort(), ["a", "b"]);
    }
  });
});
