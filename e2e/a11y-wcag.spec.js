// WCAG 2.2 AA behaviour that axe cannot judge: reflow, text spacing, keyboard, focus, motion.
const { test, expect } = require("./helpers/fixtures");
const { startGame } = require("./helpers/game");

const sidewaysPx = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("1.4.10 reflow: no sideways scrolling at 320px wide", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await startGame(page);
  expect(await sidewaysPx(page)).toBeLessThanOrEqual(1);
});
test("1.4.4 resize text: the largest font setting adds no sideways scrolling", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) adjustFontSize(1);
  });
  expect(await sidewaysPx(page)).toBeLessThanOrEqual(1);
});
test("1.4.12 text spacing: user spacing overrides clip no button label", async ({ page }) => {
  await startGame(page);
  await page.addStyleTag({ content: "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}" });
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .filter((b) => b.offsetParent && getComputedStyle(b).overflow !== "visible" && (b.scrollWidth > b.clientWidth + 2 || b.scrollHeight > b.clientHeight + 2))
      .map((b) => b.textContent.trim() || b.className),
  );
  expect(clipped).toEqual([]);
});
test("2.4.7 focus visible: the first 25 Tab stops each show a focus indicator", async ({ page }) => {
  await startGame(page);
  const bad = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      const ok = el === document.body || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      return ok ? null : el.tagName + "." + el.className + " " + el.textContent.trim().slice(0, 20);
    });
    if (r) bad.push(r);
  }
  expect(bad).toEqual([]);
});
test("2.4.11 focus not obscured: 60 Tab stops are never fully hidden under sticky bars", async ({ page }) => {
  await startGame(page);
  const hidden = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    await page.waitForTimeout(80);
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      if (el === document.body) return null;
      const b = el.getBoundingClientRect();
      const pts = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
      const visible = pts.some(([x, y]) => {
        const hit = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y);
        return hit && (el === hit || el.contains(hit) || hit.contains(el) || (el.labels && [...el.labels].some((l) => l.contains(hit))));
      });
      return visible ? null : el.tagName + "." + el.className;
    });
    if (r) hidden.push(r);
  }
  expect(hidden).toEqual([]);
});
test("2.5.8 target size: visible buttons are at least 24px each way", async ({ page }) => {
  await startGame(page);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .filter((b) => b.offsetParent && getComputedStyle(b).visibility === "visible")
      .map((b) => [b.className || b.textContent.trim(), b.getBoundingClientRect()])
      .filter(([, r]) => r.width > 1 && (r.width < 23.5 || r.height < 23.5))
      .map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  expect([...new Set(small)]).toEqual([]);
});
test("2.1.1 keyboard: a wager can be scored with Enter alone", async ({ page }) => {
  await startGame(page);
  const btn = page.locator("#mainContent button.wager-btn:visible").first();
  await btn.focus();
  const before = await page.evaluate(() => JSON.stringify(gameState.rounds));
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => JSON.stringify(gameState.rounds))).not.toBe(before);
});
test("dialog: Tab stays inside the confirm dialog", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => void appConfirm("Sure?"));
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest("#confirmModal"))).toBe(true);
  }
});
test("dialog: Escape cancels and focus returns to the control that opened it", async ({ page }) => {
  await startGame(page);
  const opener = page.getByRole("button", { name: "Save", exact: true }).first();
  await opener.focus();
  await page.evaluate(() => {
    window.__answer = appConfirm("Sure?");
  });
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__answer)).toBe(false);
  await expect(opener).toBeFocused();
});
test("4.1.3 status messages: a toast is written to the polite live region", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => showToast("Saved the game"));
  const live = page.locator("#srAnnouncer");
  await expect(live).toHaveAttribute("aria-live", "polite");
  await expect(live).toContainText("Saved the game");
});
test("2.3.3 reduced motion: opening Settings runs no animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await startGame(page);
  await page.evaluate(() => toggleSettings());
  expect(await page.locator("#settingsPanel").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});
test("forced colors (Windows High Contrast): a chosen wager still looks different from an unchosen one", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await startGame(page);
  const buttons = page.locator("#mainContent button.wager-btn:visible");
  const look = (el) =>
    el.evaluate((b) => {
      const s = getComputedStyle(b);
      const a = getComputedStyle(b, "::after");
      return [s.backgroundColor, s.color, s.borderStyle, s.borderWidth, s.borderColor, s.outlineStyle, s.textDecorationLine, a.content, b.innerHTML].join("|");
    });
  const before = await look(buttons.first());
  await buttons.first().click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  expect(await look(buttons.first())).not.toBe(before);
});
