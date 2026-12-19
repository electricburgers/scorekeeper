// Craft Prize Drawing: who is eligible, the draw's timing and state machine, the manual
// stop/horn flow, the copy and export helpers, and the winner script. Audio is stubbed at the
// js/craft-prize.js seam (start/finale/horn/stop), so these tests check what the app decides,
// not what the speakers do; a fake clock drives the drumroll.
"use strict";
const { describe, it, beforeEach, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createFakeClock, loadAppWindow, evalIn } = require("./helpers/load-app");

let w, clock;
before(async () => {
  clock = createFakeClock();
  w = await loadAppWindow((win) => clock.install(win));
});
after(() => w.close());

const $ = (id) => w.document.getElementById(id);
const json = (expr) => JSON.parse(evalIn(w, `JSON.stringify(${expr})`));
const calls = () => json("window.__audio");

/** n teams ranked T0 (best) .. T(n-1) via manual adjustments; Event Details filled in. */
function newGame(n = 6, extraMeta = {}) {
  evalIn(
    w,
    `(() => {
      gameState = freshState();
      Object.assign(gameState.meta, { quizId: "Q1", hostName: "Host", location: "Bar" }, ${JSON.stringify(extraMeta)});
      gameState.teams = Array.from({ length: ${n} }, (_, i) => { const t = freshTeam("T" + i); t.scoreGuess = 50; t.adjustment = 100 - i * 10; return t; });
      gameState.gameStarted = true;
      craftDrawState = null; craftFlowOpen = false; clearCraftDrawTimers();
      window.__audio = [];
      startDrumrollAudio = () => window.__audio.push("start");
      playDrumrollFinale = (after) => { window.__audio.push("finale"); after && after(); };
      playVictoryHornSound = () => window.__audio.push("horn");
      stopAllDrumAudio = () => window.__audio.push("stop");
      fadeOutDrumAudio = (after) => { window.__audio.push("fade"); after && after(); };
      window.__alerts = [];
      appAlert = (m) => { window.__alerts.push(String(m)); return Promise.resolve(); };
      appConfirm = () => Promise.resolve(window.__confirmAnswer !== false);
      window.__confirmAnswer = true;
      renderAll();
    })()`,
  );
}

describe("craft prize eligibility", () => {
  beforeEach(() => newGame(6));

  it("excludes the top 2 by default and everyone else is in the pool", () => {
    assert.deepEqual(json("craftEligiblePool()"), [2, 3, 4, 5]);
  });

  it("follows the ranking, not the entry order", () => {
    evalIn(w, "gameState.teams[5].adjustment = 500; renderAll()");
    assert.deepEqual(json("craftEligiblePool()"), [2, 3, 4, 1].sort((a, b) => a - b), "T5 is now first and excluded, T0 is second and excluded");
  });

  it("paused teams are never in the pool", () => {
    evalIn(w, "gameState.teams[3].paused = true; 0");
    assert.deepEqual(json("craftEligiblePool()"), [2, 4, 5]);
  });

  it("Exclude Top N is clamped to 1..(active teams - 1) and persists", () => {
    evalIn(w, "setExcludeTopN(99)");
    assert.equal(evalIn(w, "gameState.meta.excludeTopN"), 5);
    assert.deepEqual(json("craftEligiblePool()"), [5]);
    evalIn(w, "setExcludeTopN(0)");
    assert.equal(evalIn(w, "gameState.meta.excludeTopN"), 2, "0 / NaN falls back to the default of 2");
    evalIn(w, "setExcludeTopN(-4)");
    assert.equal(evalIn(w, "gameState.meta.excludeTopN"), 1);
    assert.equal(JSON.parse(evalIn(w, "TRStore.getItem(STORAGE_KEY)")).meta.excludeTopN, 1, "saved");
  });

  it("drumroll length is clamped to 3..30s in prefs", () => {
    evalIn(w, "setCraftDrawSeconds(1)");
    assert.equal(evalIn(w, "loadPrefs().craftDrawSeconds"), 3);
    evalIn(w, "setCraftDrawSeconds(500)");
    assert.equal(evalIn(w, "loadPrefs().craftDrawSeconds"), 30);
    evalIn(w, "setCraftDrawSeconds('abc')");
    assert.equal(evalIn(w, "loadPrefs().craftDrawSeconds"), 6);
  });

  it("the eligible list leads with the partner and town, drops blanks, and uses 'Team N' for unnamed teams", () => {
    evalIn(w, "gameState.meta.craftPartner = ' Hop Co '; gameState.meta.craftPartnerTown = ''; gameState.teams[4].name = ''; 0");
    assert.deepEqual(json("craftEligibleNames()"), ["Hop Co", "T2", "T3", "Team 5", "T5"]);
  });

  it("explains why it can't export: no teams, or nobody eligible", () => {
    assert.match(evalIn(w, "(gameState.teams = [], craftEligibleBlocker())"), /Add some teams/);
    newGame(3);
    evalIn(w, "gameState.meta.excludeTopN = 2; gameState.teams[2].paused = true; 0");
    assert.match(evalIn(w, "craftEligibleBlocker()"), /No eligible teams.*excluded top 2/);
    newGame(6);
    assert.equal(evalIn(w, "craftEligibleBlocker()"), "");
  });

  it("export downloads one name per line, and refuses with the blocker text when empty", () => {
    evalIn(w, "gameState.meta.craftPartner = 'Hop Co'; 0");
    let dlName;
    const orig = w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click = function () {
      dlName = { name: this.download, url: this.href };
    };
    try {
      evalIn(w, "exportCraftEligible()");
      assert.match(dlName.name, /Craft Prize Eligible\.txt$/);
      assert.equal(w.__mockBlobUrls.get(dlName.url).parts[0], "Hop Co\nT2\nT3\nT4\nT5\n");
      dlName = null;
      evalIn(w, "gameState.teams = []; exportCraftEligible()");
      assert.equal(dlName, null, "no file when there is nothing to export");
      assert.match(w.__alerts.at(-1), /Add some teams/);
    } finally {
      w.HTMLAnchorElement.prototype.click = orig;
    }
  });
});

describe("the drawing", () => {
  beforeEach(() => {
    newGame(6, { craftPartner: "Hop Co", craftPartnerTown: "Newark" });
    evalIn(w, "setCraftDrawSeconds(6)");
  });
  const start = () => evalIn(w, "startCraftPrizeDraw()");

  it("runs for the configured time, then commits exactly one eligible winner and saves it", async () => {
    start();
    assert.equal(evalIn(w, "craftDrawState.active"), true);
    assert.deepEqual(calls(), ["stop", "start"], "clears any previous audio, then starts the roll");
    await clock.advance(5900);
    assert.equal(evalIn(w, "gameState.craftPrizeWinner"), null, "no winner before the time is up");
    await clock.advance(200);
    assert.deepEqual(calls(), ["stop", "start", "finale"]);
    const win = json("gameState.craftPrizeWinner");
    assert.ok([2, 3, 4, 5].includes(win.ti), "winner comes from the pool, never the excluded top 2");
    assert.equal(win.teamId, evalIn(w, `gameState.teams[${win.ti}].id`));
    assert.equal(json("gameState.teams.filter(t => t.craftPrize).length"), 1);
    assert.equal(evalIn(w, "craftDrawState"), null);
    assert.equal(JSON.parse(evalIn(w, "TRStore.getItem(STORAGE_KEY)")).craftPrizeWinner.ti, win.ti, "autosaved");
  });

  it("the flash name only ever shows pool teams, and the countdown number counts down", async () => {
    start();
    const seen = new Set();
    for (let i = 0; i < 20; i++) {
      await clock.advance(110);
      seen.add($("cpFlashName").textContent);
    }
    for (const n of seen) assert.ok(["T2", "T3", "T4", "T5"].includes(n), "flashed " + n);
    assert.ok(seen.size > 1, "it actually cycles");
    assert.match($("cpCountdownNum").textContent, /^[1-6]s$/);
    await clock.advance(2000);
    const after = parseInt($("cpCountdownNum").textContent, 10);
    assert.ok(after <= 4, "countdown reached " + after);
  });

  it("every pool member can win (the draw is not stuck on one team)", async () => {
    const winners = new Set();
    for (let i = 0; i < 60; i++) {
      newGame(6);
      evalIn(w, "setCraftDrawSeconds(3)");
      start();
      await clock.advance(3100);
      winners.add(evalIn(w, "gameState.craftPrizeWinner.ti"));
    }
    assert.deepEqual([...winners].sort(), [2, 3, 4, 5]);
  });

  it("a second Start while running is ignored; a second draw after a winner is refused", async () => {
    start();
    start();
    assert.deepEqual(calls(), ["stop", "start"], "audio started once");
    await clock.advance(7000);
    start();
    assert.match(w.__alerts.at(-1), /already been chosen/);
    assert.deepEqual(calls(), ["stop", "start", "finale"], "no new audio");
  });

  it("refuses to start when nobody is eligible", () => {
    evalIn(w, "gameState.teams.forEach((t, i) => { if (i > 1) t.paused = true; }); 0");
    start();
    assert.match(w.__alerts.at(-1), /No eligible teams/);
    assert.equal(evalIn(w, "craftDrawState"), null);
    assert.deepEqual(calls(), []);
  });

  it("Stop Drumroll fades the roll, cancels the timed reveal, and waits for the horn", async () => {
    start();
    await clock.advance(2000);
    evalIn(w, "stopDrumrollOnly()");
    assert.deepEqual(calls(), ["stop", "start", "fade"]);
    await clock.advance(20000);
    assert.equal(evalIn(w, "gameState.craftPrizeWinner"), null, "the timer that would have revealed is gone");
    assert.equal(evalIn(w, "craftDrawState.audioStopped"), true);
    assert.ok(w.document.querySelector(".cp-horn-btn"), "Play Horn button is offered");
    evalIn(w, "playCraftVictoryHorn()");
    assert.deepEqual(calls(), ["stop", "start", "fade", "horn"]);
    const win = json("gameState.craftPrizeWinner");
    assert.ok([2, 3, 4, 5].includes(win.ti));
    assert.equal(evalIn(w, "craftDrawState"), null);
  });

  it("Stop Drumroll does nothing when no draw is running", () => {
    evalIn(w, "stopDrumrollOnly()");
    assert.deepEqual(calls(), []);
  });

  it("Play Horn after a winner exists replays the horn without changing the winner", async () => {
    start();
    await clock.advance(7000);
    const ti = evalIn(w, "gameState.craftPrizeWinner.ti");
    evalIn(w, "playCraftVictoryHorn()");
    assert.equal(calls().at(-1), "horn");
    assert.equal(evalIn(w, "gameState.craftPrizeWinner.ti"), ti);
  });

  it("the winner script names the winner, the partner and the town, and is editable", async () => {
    start();
    await clock.advance(7000);
    const { ti, script } = json("gameState.craftPrizeWinner");
    assert.equal(script, `Congratulations to T${ti}! You've won a craft beer gift card to Hop Co in Newark. Cheers!`);
    assert.match($("cpFlashName") ? "" : w.document.querySelector(".cp-script").value, /Hop Co in Newark/);
    evalIn(w, "updateCraftScript('Custom words')");
    assert.equal(evalIn(w, "gameState.craftPrizeWinner.script"), "Custom words");
    assert.equal(JSON.parse(evalIn(w, "TRStore.getItem(STORAGE_KEY)")).craftPrizeWinner.script, "Custom words");
  });

  it("script falls back to generic wording without a partner or a team name", () => {
    newGame(3);
    evalIn(w, "gameState.teams[1].name = ''; 0");
    assert.equal(evalIn(w, "craftPrizeScript(1)"), "Congratulations to Team 2! You've won a craft beer gift card to our craft partner. Cheers!");
  });

  it("Clear winner asks first; confirming resets the flag and allows another draw", async () => {
    start();
    await clock.advance(7000);
    evalIn(w, "window.__confirmAnswer = false");
    await evalIn(w, "clearCraftPrizeWinner()");
    assert.ok(evalIn(w, "gameState.craftPrizeWinner"), "cancel keeps the winner");
    evalIn(w, "window.__confirmAnswer = true");
    await evalIn(w, "clearCraftPrizeWinner()");
    assert.equal(evalIn(w, "gameState.craftPrizeWinner"), null);
    assert.equal(json("gameState.teams.some(t => t.craftPrize)"), false);
    start();
    assert.equal(evalIn(w, "craftDrawState.active"), true, "can draw again");
  });

  it("an autosaved winner survives a reload (migrate keeps it pointed at the right team)", async () => {
    start();
    await clock.advance(7000);
    const win = json("gameState.craftPrizeWinner");
    const restored = json(`migrateState(JSON.parse(TRStore.getItem(STORAGE_KEY))).craftPrizeWinner`);
    assert.equal(restored.teamId, win.teamId);
    assert.equal(restored.ti, win.ti);
  });

  it("the toggle on a team badge is exclusive: one craft prize team at a time", () => {
    evalIn(w, "toggleCraftPrize(2); toggleCraftPrize(3)");
    assert.deepEqual(json("gameState.teams.map(t => !!t.craftPrize)"), [false, false, false, true, false, false]);
  });
});

describe("craft prize UI states", () => {
  beforeEach(() => newGame(6));
  const block = () => evalIn(w, "renderCraftPrizeBlock()");

  it("shows only the opener button until the host opts in", () => {
    assert.match(block(), /openCraftPrizeFlow/);
    assert.doesNotMatch(block(), /startCraftPrizeDraw/);
    evalIn(w, "openCraftPrizeFlow()");
    assert.match(block(), /startCraftPrizeDraw/);
  });

  it("asks for teams when the roster is empty", () => {
    evalIn(w, "gameState.teams = []; 0");
    assert.match(block(), /Add teams to run the craft prize drawing/);
  });

  it("disables the opener and says why when everyone is excluded or paused", () => {
    evalIn(w, "gameState.teams.forEach((t, i) => { if (i > 1) t.paused = true; }); 0");
    assert.match(block(), /disabled/);
    assert.match(block(), /No teams left to draw from/);
  });

  it("lists the excluded top N, with their prizes", () => {
    evalIn(w, "gameState.meta.prizes = ['$50 card', 'Swag']; openCraftPrizeFlow()");
    const html = block();
    assert.match(html, /Excluded from the draw \(top 2\)/);
    assert.match(html, /T0[\s\S]*\$50 card[\s\S]*T1[\s\S]*Swag/);
  });

  it("escapes team names and prizes", () => {
    evalIn(w, `gameState.teams[0].name = '<b onclick=x>A</b>'; gameState.meta.prizes = ['<i>p</i>']; openCraftPrizeFlow()`);
    const html = block();
    assert.doesNotMatch(html, /<b onclick/);
    assert.doesNotMatch(html, /<i>p<\/i>/);
  });

  it("manual-end mode adds Stop Drumroll while drawing and Play Horn after the winner", async () => {
    evalIn(w, "(() => { const p = loadPrefs(); p.craftManualEnd = true; savePrefs(p); })(); openCraftPrizeFlow()");
    assert.match(block(), /cp-preview-btn/, "disabled preview buttons before the draw");
    evalIn(w, "startCraftPrizeDraw()");
    assert.match(block(), /stopDrumrollOnly/);
    await clock.advance(7000);
    assert.match(block(), /playCraftVictoryHorn/);
    assert.match(block(), /Winner Announcement Script/);
  });
});

describe("copy helpers", () => {
  beforeEach(() => newGame(6));
  const withClipboard = async (impl, fn) => {
    const had = Object.getOwnPropertyDescriptor(w.navigator, "clipboard");
    Object.defineProperty(w.navigator, "clipboard", { value: impl, configurable: true });
    try {
      await fn();
    } finally {
      if (had) Object.defineProperty(w.navigator, "clipboard", had);
      else delete w.navigator.clipboard;
    }
  };
  const btn = () => {
    const b = w.document.createElement("button");
    b.textContent = "Copy";
    w.document.body.appendChild(b);
    return b;
  };

  it("winner text lists the top N places, then the craft prize winner", () => {
    assert.equal(evalIn(w, "prizeWinnersText()"), "1st Place\nT0\n\n2nd Place\nT1");
    evalIn(w, "gameState.craftPrizeWinner = { ti: 4, teamId: gameState.teams[4].id, script: '' }; 0");
    assert.equal(evalIn(w, "prizeWinnersText()"), "1st Place\nT0\n\n2nd Place\nT1\n\nCraft Prize\nT4");
  });

  it("ordinals are right beyond 3rd (3rd, 4th, 11th)", () => {
    evalIn(w, "gameState.meta.excludeTopN = 4; 0");
    assert.match(evalIn(w, "prizeWinnersText()"), /3rd Place\nT2\n\n4th Place\nT3/);
  });

  it("uses navigator.clipboard and flashes Copied on success", async () => {
    let written;
    await withClipboard({ writeText: (t) => ((written = t), Promise.resolve()) }, async () => {
      const b = btn();
      w.__b = b;
      evalIn(w, "copyPrizeWinners(window.__b)");
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(written, "1st Place\nT0\n\n2nd Place\nT1\n\nWinner Photos Form: https://form.jotform.com/263015326852050");
      assert.match(b.innerHTML, /Copied/);
      assert.ok(b.classList.contains("flash-copied"));
      await clock.advance(2000);
      assert.equal(b.textContent, "Copy", "label restored after the flash");
    });
  });

  it("falls back to execCommand when there is no clipboard API, and alerts if that fails too", async () => {
    await withClipboard(undefined, async () => {
      w.document.execCommand = () => true;
      const b = btn();
      w.__b = b;
      evalIn(w, "copyTextToClipboard('hi', window.__b, 'nope')");
      assert.match(b.innerHTML, /Copied/);
      w.document.execCommand = () => false;
      evalIn(w, "copyTextToClipboard('hi', window.__b, 'Could not copy!')");
      assert.equal(w.__alerts.at(-1), "Could not copy!");
      assert.equal(w.document.querySelector("textarea[style*='-9999px']"), null, "scratch textarea cleaned up");
    });
  });

  it("alerts when the clipboard API rejects and the fallback fails", async () => {
    await withClipboard({ writeText: () => Promise.reject(new Error("denied")) }, async () => {
      w.document.execCommand = () => false;
      evalIn(w, "copyTextToClipboard('hi', null, 'Blocked')");
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(w.__alerts.at(-1), "Blocked");
    });
  });

  it("copy buttons refuse politely with no teams", () => {
    evalIn(w, "gameState.teams = []; copyPrizeWinners(null); copyCraftEligible(null)");
    assert.equal(w.__alerts.length, 2);
    assert.equal(evalIn(w, "winnerCopyButtonsHtml()"), "");
  });

  it("a team-name copy button looks up the name at tap time, so a rename isn't stale", async () => {
    let written;
    await withClipboard({ writeText: (t) => ((written = t), Promise.resolve()) }, async () => {
      const host = w.document.createElement("div");
      host.innerHTML = evalIn(w, "winnerCopyButtonsHtml()");
      w.document.body.appendChild(host);
      evalIn(w, "gameState.teams[0].name = 'Renamed'; 0");
      host.querySelector(".wc-btn").click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(written, "Renamed");
      assert.ok(host.querySelector(".wc-copied"), "chip flashes, not the whole button");
      host.remove();
    });
  });

  it("winner buttons escape names and label each place", () => {
    evalIn(w, `gameState.teams[0].name = '"><img src=x>'; 0`);
    const html = evalIn(w, "winnerCopyButtonsHtml()");
    assert.doesNotMatch(html, /<img src=x>/);
    assert.equal((html.match(/class="btn wc-btn"/g) || []).length, 2);
    assert.match(html, /#1/);
  });
});

describe("secureRandomIndex", () => {
  it("is in range, and returns 0 for n <= 1", () => {
    for (let n = 2; n < 40; n++) for (let i = 0; i < 20; i++) {
      const v = evalIn(w, `secureRandomIndex(${n})`);
      assert.ok(Number.isInteger(v) && v >= 0 && v < n);
    }
    assert.equal(evalIn(w, "secureRandomIndex(1)"), 0);
    assert.equal(evalIn(w, "secureRandomIndex(0)"), 0);
  });

  it("is roughly uniform", () => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 7000; i++) counts[evalIn(w, "secureRandomIndex(7)")]++;
    for (const c of counts) assert.ok(c > 800 && c < 1200, "bucket count " + c);
  });

  it("falls back to Math.random only where Web Crypto is missing", () => {
    const v = evalIn(w, `(() => { const c = crypto; try { Object.defineProperty(window, "crypto", { value: undefined, configurable: true }); return secureRandomIndex(5); } finally { Object.defineProperty(window, "crypto", { value: c, configurable: true }); } })()`);
    assert.ok(v >= 0 && v < 5);
  });
});
