// The iOS 27 and Android looks: layout faults that only show in a real browser.
const { test, expect } = require("./helpers/fixtures");
const { startGame, row } = require("./helpers/game");

const TEAMS = ["Parliamentary Procedure", "Quizzy McQuizface", "The Fifth of November", "Trivia Newton John", "Two Heads, One Trophy", "Powder Keg of Knowledge", "Remember Remember", "The Usual Suspecters", "Sherlock Homies", "Lanterns & Lore"];
const start = async (page, look) => {
  await startGame(page, { teams: TEAMS });
  await page.evaluate((l) => {
    TRStore.setItem("trivRev6_tutorialSeen", "1");
    document.getElementById("tutorialFirstRun")?.remove();
    setLook(l);
  }, look);
  await page.waitForTimeout(400); // a redraw puts the scroll position back a moment later
};
const overlap = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
// Scrolls until the middle of a question's list is on screen, so its header is pinned.
const pin = async (page, sel) => {
  await page.evaluate((s) => {
    const e = document.querySelector(s), c = document.getElementById("mainContent"), y = e.getBoundingClientRect().top + 150 - 60;
    if (window.innerWidth > 768) c.scrollTop += y;
    else window.scrollBy(0, y);
  }, sel);
  await expect(page.locator(`${sel} > .is-stuck`)).toHaveCount(1);
};

for (const look of ["ios", "android"]) {
  test(`${look}: a pinned question header sits below the title, and its round pill covers nothing`, async ({ page }) => {
    await start(page, look);
    for (const id of ["#bqblock-0", "#swblock-halftime"]) {
      await pin(page, id);
      const box = (s) => page.locator(`${id} > .is-stuck ${s}`).first().boundingBox();
      const pill = await box(".q-round-tag");
      for (const s of [".q-badge", ".q-sort-btn"]) expect(overlap(pill, await box(s)), `${id} ${s}`).toBe(false);
      const head = await page.locator(`${id} > .is-stuck`).boundingBox();
      const title = await page.locator(".logo-wrap").boundingBox();
      expect(head.y).toBeGreaterThanOrEqual(title.y + title.height - 4);
    }
  });

  test(`${look}: the phone's bottom bar never changes width, and keeps every button inside`, async ({ page }) => {
    test.skip(page.viewportSize().width > 768, "phone only");
    await start(page, look);
    const bar = page.locator("#mobileBottomDock");
    const width = async () => Math.round((await bar.boundingBox()).width);
    const rest = await width();
    await page.evaluate(() => { window.scrollTo(0, 900); toggleQTimer(); });
    await page.waitForTimeout(700);
    expect(await width()).toBe(rest);
    for (const size of [3, 8]) {
      await page.evaluate((n) => {
        const p = loadPrefs(); p.sizeIndex = n; savePrefs(p); applyPrefs();
        document.querySelectorAll(".qtimer-display").forEach((e) => { e.className = "qtimer-display qt-over qt-neg"; e.textContent = "\u221210:02"; });
      }, size);
      const b = await bar.boundingBox();
      expect(Math.round(b.width)).toBe(rest);
      const reset = await bar.locator(".qtimer-reset").boundingBox();
      expect(reset.x + reset.width).toBeLessThanOrEqual(b.x + b.width);
    }
  });

  test(`${look}: the pinned Teams header floats like the question headers, and keeps doing so after a redraw`, async ({ page }) => {
    await start(page, look);
    await pin(page, "#sec-teams");
    const head = page.locator("#sec-teams > .section-header");
    const card = await page.locator("#sec-teams").boundingBox();
    await expect.poll(async () => (await head.boundingBox()).x).toBeGreaterThan(card.x + 4);
    const kept = await page.evaluate(() => {
      gameState.teams[0].name = "Renamed";
      renderAll();
      return document.querySelector("#sec-teams > .section-header").classList.contains("is-stuck");
    });
    expect(kept).toBe(true);
  });

  test(`${look}: the phone's timer line runs below the buttons, not under them`, async ({ page }) => {
    test.skip(page.viewportSize().width > 768, "phone only");
    await start(page, look);
    await page.evaluate(() => toggleQTimer());
    await page.waitForTimeout(500);
    const line = await page.locator(".qtimer-mobile .qtimer-bar").boundingBox();
    for (const b of [".qtimer-toggle", ".qtimer-reset"]) {
      const r = await page.locator(`.qtimer-mobile ${b}`).boundingBox();
      expect(line.y, b).toBeGreaterThanOrEqual(r.y + r.height);
    }
    const dock = await page.locator("#mobileBottomDock").boundingBox();
    expect(line.y + line.height).toBeLessThanOrEqual(dock.y + dock.height);
  });

  test(`${look}: the buttons under a Final Results team hold their whole label`, async ({ page }) => {
    await start(page, look);
    await page.evaluate(() => {
      gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
      collapsedSections.delete("sec-final");
      renderAll();
    });
    await page.locator('#sec-final .final-table tr[onclick="toggleFrMenu(0)"]').first().click();
    const buttons = page.locator(".fr-menu .sr-menu-btn");
    await expect(buttons.first()).toBeVisible();
    const spills = await buttons.evaluateAll((els) => els.filter((e) => {
      const g = document.createRange();
      g.selectNodeContents(e);
      const t = g.getBoundingClientRect(), r = e.getBoundingClientRect();
      return t.left < r.left || t.right > r.right || t.top < r.top || t.bottom > r.bottom;
    }).length);
    expect(spills).toBe(0);
  });

  test(`${look}: scrolling the Team Report never shows rows through its header`, async ({ page }) => {
    await start(page, look);
    await page.evaluate(() => openAudit(0));
    const alpha = await page.locator(".audit-head").evaluate((e) => {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = getComputedStyle(e).backgroundColor;
      c.fillRect(0, 0, 1, 1);
      return c.getImageData(0, 0, 1, 1).data[3];
    });
    expect(alpha).toBeGreaterThan(240);
  });

  test(`${look}: scoring works and the look survives a reload`, async ({ page }) => {
    await start(page, look);
    await row(page, "0-0-0").locator(".wager-btn").first().click();
    expect(await page.evaluate(() => grandTotal(0))).toBe(1);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-look", look);
  });
}
