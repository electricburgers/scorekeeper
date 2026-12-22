// Standings controls: the Entry/Shuffle buttons and the collapse chevron on the halftime/final
// score tables, the prize fields that feed Final Results, and the helper that maps a wager type
// to its round. Hosts read the winners from these screens, so the controls must never change who
// is ranked where: they only reorder or hide rows, and a prize only adds a line to a row.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("Standings controls", () => {
  let w;
  const E = (expr) => evalIn(w, expr);
  const J = (expr) => JSON.parse(E(`JSON.stringify(${expr})`));
  const names = (sel) => [...w.document.querySelectorAll(sel)].map((e) => e.textContent.trim());
  const finalRows = () => J("finalResultsRows().map((r) => [r.index, r.place, r.score, r.tie || false])");
  const finalHtmlPlaces = () => names("#sec-final .final-table tbody tr .fr-place");
  const standingsNames = (type) =>
    [...w.document.querySelectorAll(`#standings-${type} .standings-name`)].map((e) =>
      e.textContent.replace(/Paused/, "").trim(),
    );

  before(async () => {
    w = await loadAppWindow();
  });
  after(() => w.close());
  beforeEach(() => {
    // The bundled sample game: a finished night with every team scored and guessed.
    E(`TRStore.removeItem(STORAGE_KEY);
       gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
       resetBoardUi(); ["sec-r1","sec-r2","sec-r3","sec-r4"].forEach((id) => collapsedSections.delete(id)); renderAll(); 0`);
  });

  describe("roundWagerTypeIndex", () => {
    it("Regular: halftime closes Round 2 and final closes Round 4; others are -1", () => {
      E(`gameState.meta.mode = "regular"`);
      assert.equal(E(`roundWagerTypeIndex("halftime")`), 1);
      assert.equal(E(`roundWagerTypeIndex("final")`), 3);
      assert.equal(E(`roundWagerTypeIndex("wager1")`), -1);
      assert.equal(E(`roundWagerTypeIndex("nonsense")`), -1);
    });
    it("Name That Tune: wager1/halftime/wager3/final close Rounds 1-4", () => {
      E(`gameState.meta.mode = "tune"`);
      assert.deepEqual(J(`["wager1", "halftime", "wager3", "final"].map(roundWagerTypeIndex)`), [0, 1, 2, 3]);
    });
    it("Theme Night has three rounds: wager1, halftime, final close Rounds 1-3", () => {
      E(`gameState.meta.mode = "theme"`);
      assert.deepEqual(J(`["wager1", "halftime", "final", "wager3"].map(roundWagerTypeIndex)`), [0, 1, 2, -1]);
    });
    it("titles the standings table with the round in Q5-wager modes", () => {
      E(`gameState.meta.mode = "tune"; renderAll()`);
      assert.match(E(`renderStandings("wager1")`), /Before Round 1 Wager/);
      assert.match(E(`renderStandings("wager3")`), /Before Round 3 Wager/);
      E(`gameState.meta.mode = "regular"; renderAll()`);
      assert.match(E(`renderStandings("halftime")`), /Before Halftime Wager/);
      assert.match(E(`renderStandings("final")`), /Before Final Wager/);
    });
  });

  describe("setStandingsSort", () => {
    it("starts on Entry and lists every team in entry order", () => {
      assert.equal(E(`standingsSortMode.halftime`), "entry");
      assert.deepEqual(standingsNames("halftime"), J(`gameState.teams.map((t) => t.name)`));
    });
    it("Shuffle reorders the rows but keeps every team and its score", () => {
      const scoresBefore = J(`gameState.teams.map((t, i) => [t.name, preWagerTotal(i, "halftime")])`);
      E(`setStandingsSort("halftime", "random")`);
      assert.equal(E(`standingsSortMode.halftime`), "random");
      const order = J(`standingsRandomOrder.halftime`);
      assert.deepEqual([...order].sort((a, b) => a - b), J(`gameState.teams.map((_, i) => i)`), "a permutation of every team");
      const shown = standingsNames("halftime");
      assert.deepEqual(shown, order.map((ti) => scoresBefore[ti][0]));
      // Each displayed score still belongs to the team beside it.
      const pts = names("#standings-halftime .standings-pts");
      assert.deepEqual(pts, order.map((ti) => String(scoresBefore[ti][1])));
    });
    it("Entry puts the rows back in entry order", () => {
      E(`setStandingsSort("halftime", "random"); setStandingsSort("halftime", "entry")`);
      assert.equal(E(`standingsSortMode.halftime`), "entry");
      assert.deepEqual(standingsNames("halftime"), J(`gameState.teams.map((t) => t.name)`));
    });
    it("marks only the chosen button active", () => {
      E(`setStandingsSort("halftime", "random")`);
      const active = [...w.document.querySelectorAll("#standings-sortbtns-halftime .standings-sort-btn")].map((b) =>
        b.classList.contains("active"),
      );
      assert.deepEqual(active, [false, true]);
    });
    it("halftime and final keep separate sort modes", () => {
      E(`setStandingsSort("halftime", "random")`);
      assert.equal(E(`standingsSortMode.final`), "entry");
      assert.equal(E(`standingsRandomOrder.final`), null);
    });
    it("a shuffle never changes the game: final places, scores and saved data are identical", () => {
      const placesBefore = finalRows();
      const htmlBefore = finalHtmlPlaces();
      const savedBefore = E(`JSON.stringify(gameState)`);
      for (let i = 0; i < 5; i++) E(`setStandingsSort("halftime", "random"); setStandingsSort("final", "random")`);
      assert.deepEqual(finalRows(), placesBefore);
      assert.deepEqual(finalHtmlPlaces(), htmlBefore);
      assert.equal(E(`JSON.stringify(gameState)`), savedBefore, "sorting is display-only");
    });
    it("a random order from before a team was added is ignored rather than showing a partial list", () => {
      E(`setStandingsSort("halftime", "random"); gameState.teams.push(freshTeam("Newcomer")); renderLeft()`);
      const shown = standingsNames("halftime");
      assert.equal(shown.length, E(`gameState.teams.length`));
      assert.ok(shown.includes("Newcomer"));
    });
    it("is not saved: a reload (fresh app state from storage) is back on Entry", async () => {
      E(`setStandingsSort("halftime", "random"); autosave()`);
      const saved = E(`TRStore.getItem(STORAGE_KEY)`);
      assert.ok(saved && !/standingsSortMode|standingsRandomOrder/.test(saved), "sort choice is not in the save");
      const w2 = await loadAppWindow((win) => win.localStorage.setItem("trivRev6_session", saved));
      try {
        assert.equal(evalIn(w2, `standingsSortMode.halftime`), "entry");
        // ...and the game itself is restored exactly.
        assert.equal(evalIn(w2, `loadSaved().teams.length`), E(`gameState.teams.length`));
      } finally {
        w2.close();
      }
    });
  });

  describe("toggleStandingsCollapse", () => {
    const block = (t) => w.document.getElementById("standings-" + t);
    it("collapses and re-expands, tracking state and updating the label for assistive tech", () => {
      assert.equal(E(`collapsedStandings.has("halftime")`), false);
      E(`toggleStandingsCollapse("halftime")`);
      assert.equal(E(`collapsedStandings.has("halftime")`), true);
      assert.ok(block("halftime").classList.contains("collapsed"));
      const row = block("halftime").querySelector(".standings-title-row");
      assert.match(row.getAttribute("aria-label"), /^Expand /);
      assert.match(row.title, /^Expand /);
      E(`toggleStandingsCollapse("halftime")`);
      assert.equal(E(`collapsedStandings.has("halftime")`), false);
      assert.ok(!block("halftime").classList.contains("collapsed"));
      assert.match(block("halftime").querySelector(".standings-title-row").getAttribute("aria-label"), /^Collapse /);
    });
    it("a collapsed table stays collapsed through a re-render, and only that table", () => {
      E(`toggleStandingsCollapse("halftime"); renderLeft()`);
      assert.ok(block("halftime").classList.contains("collapsed"));
      assert.ok(!block("final").classList.contains("collapsed"));
    });
    it("does not touch scores or ranking", () => {
      const before = [finalRows(), E(`JSON.stringify(gameState)`)];
      E(`toggleStandingsCollapse("final"); toggleStandingsCollapse("final"); toggleStandingsCollapse("halftime")`);
      assert.deepEqual([finalRows(), E(`JSON.stringify(gameState)`)], before);
    });
    it("a type with no table on screen only records the state and does not throw", () => {
      E(`toggleStandingsCollapse("nope")`);
      assert.equal(E(`collapsedStandings.has("nope")`), true);
    });
    it("starting a new board resets collapsed tables", () => {
      E(`toggleStandingsCollapse("halftime"); resetBoardUi()`);
      assert.equal(E(`collapsedStandings.size`), 0);
    });
  });

  describe("setPrize / refreshFinalResults", () => {
    const prizeInputs = () => [...w.document.querySelectorAll("#sec-meta .prize-row input")].map((i) => i.value);
    beforeEach(() => E(`gameState.meta.prizes = []; renderAll()`));

    it("setPrize stores, trims and caps the text, and saves it", () => {
      E(`setPrize(0, "  $25 gift card  ")`);
      assert.equal(E(`gameState.meta.prizes[0]`), "$25 gift card");
      assert.equal(JSON.parse(E(`TRStore.getItem(STORAGE_KEY)`)).meta.prizes[0], "$25 gift card");
      E(`setPrize(1, "x".repeat(FIELD_MAX.prize + 50))`);
      assert.equal(E(`gameState.meta.prizes[1].length`), E(`FIELD_MAX.prize`));
    });
    it("setting a later place pads the earlier ones with blanks", () => {
      E(`setPrize(2, "Third")`);
      assert.deepEqual(J(`gameState.meta.prizes`), ["", "", "Third"]);
    });
    it("a prize appears on exactly that place's row in Final Results, with the right row-for-row text", () => {
      E(`setPrize(0, "Gold prize"); setPrize(1, "Silver prize")`);
      const rows = [...w.document.querySelectorAll("#sec-final .final-table tbody tr")];
      const places = rows.map((r) => r.querySelector(".fr-place").textContent);
      rows.forEach((r, i) => {
        const prize = r.querySelector(".fr-prize");
        if (places[i] === "1st") assert.equal(prize?.textContent, "Gold prize");
        else if (places[i] === "2nd") assert.equal(prize?.textContent, "Silver prize");
        else assert.equal(prize, null, "no prize for " + places[i]);
      });
    });
    it("setting or clearing a prize never changes who is ranked where", () => {
      const before = finalRows();
      const htmlBefore = finalHtmlPlaces();
      const teamsBefore = names("#sec-final .final-table .ta-name-clickable");
      E(`setPrize(0, "A"); setPrize(1, "B"); setPrize(2, "C"); setPrize(0, "")`);
      assert.deepEqual(finalRows(), before);
      assert.deepEqual(finalHtmlPlaces(), htmlBefore);
      assert.deepEqual(names("#sec-final .final-table .ta-name-clickable"), teamsBefore);
    });
    it("the prize also shows on the right team when two teams swap places after a score change", () => {
      E(`setPrize(0, "Winner's prize")`);
      const top = () => J(`finalResultsRows().find((r) => r.place === 1).index`);
      const first = top();
      E(`gameState.teams[${first}].adjustment = -1000; renderAll()`);
      assert.notEqual(top(), first, "someone else now leads");
      const row = [...w.document.querySelectorAll("#sec-final .final-table tbody tr")].find(
        (r) => r.querySelector(".fr-place").textContent === "1st",
      );
      assert.equal(row.querySelector(".fr-prize").textContent, "Winner's prize");
    });
    it("refreshFinalResults redraws only the Final Results body, leaving a focused prize field alone", () => {
      const input = w.document.querySelector("#sec-meta .prize-row input");
      input.focus();
      E(`gameState.meta.prizes = ["Late prize"]; refreshFinalResults()`);
      assert.equal(w.document.activeElement, input, "typing a prize does not cost the field its focus");
      assert.match(w.document.querySelector("#sec-final .section-body").textContent, /Late prize/);
    });
    it("refreshFinalResults with no Final Results section is a no-op", () => {
      const sec = w.document.getElementById("sec-final");
      const parent = sec.parentNode;
      sec.remove();
      E(`refreshFinalResults()`);
      parent.appendChild(sec);
    });
    it("onchange on a prize field calls setPrize with its place", () => {
      const inputs = [...w.document.querySelectorAll("#sec-meta .prize-row input")];
      inputs[1].value = "Typed prize";
      inputs[1].dispatchEvent(new w.Event("change"));
      assert.equal(E(`gameState.meta.prizes[1]`), "Typed prize");
    });
    it("addPrize / removePrize keep 3 fixed places, cap at MAX_PRIZES, and don't disturb ranking", () => {
      const before = finalRows();
      E(`addPrize()`);
      assert.equal(prizeInputs().length, 4);
      E(`setPrize(3, "Fourth")`);
      E(`removePrize(1)`); // the first three are permanent
      assert.equal(prizeInputs().length, 4);
      E(`removePrize(3)`);
      assert.equal(prizeInputs().length, 3);
      for (let i = 0; i < 100; i++) E(`addPrize()`);
      assert.equal(E(`gameState.meta.prizes.length`), E(`MAX_PRIZES`));
      assert.deepEqual(finalRows(), before);
    });
    it("prizes survive a reload from the saved copy", async () => {
      E(`setPrize(0, "Saved one"); setPrize(1, "Saved two")`);
      const saved = E(`TRStore.getItem(STORAGE_KEY)`);
      const w2 = await loadAppWindow((win) => win.localStorage.setItem("trivRev6_session", saved));
      try {
        assert.deepEqual(JSON.parse(evalIn(w2, `JSON.stringify(loadSaved().meta.prizes)`)), ["Saved one", "Saved two"]);
      } finally {
        w2.close();
      }
    });
  });
});
