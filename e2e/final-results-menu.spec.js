// Final Results row menu in a real browser: what jsdom can't check (scroll position, painted colors,
// layout). The menu is added and removed in place so the page must not jump when it opens or closes.
const { test, expect } = require("./helpers/fixtures");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/index.html");
  await page.evaluate(() => {
    gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
    renderAll();
    const sec = document.getElementById("sec-final");
    if (sec.classList.contains("collapsed")) sec.querySelector(".section-header").click();
  });
});

const row = (page, i) => page.locator(`#sec-final .final-table tr[onclick="toggleFrMenu(${i})"]`).first();
const bg = (loc) => loc.evaluate((el) => getComputedStyle(el).backgroundColor);

test("opening and closing the menu does not move the page", async ({ page }) => {
  const r = row(page, 0);
  await r.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 40));
  const before = await page.evaluate(() => window.scrollY);
  const top = (await r.boundingBox()).y;
  await r.click();
  await expect(page.locator("#sec-final .fr-menu")).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  expect((await r.boundingBox()).y).toBe(top);
  await r.click();
  await expect(page.locator("#sec-final .fr-menu")).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  expect((await r.boundingBox()).y).toBe(top);
});

test("the menu row is painted the same color as the row that was tapped", async ({ page }) => {
  const count = await page.locator("#sec-final .final-table tr[onclick]").count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < Math.min(count, 4); i++) {
    const r = row(page, i);
    await r.scrollIntoViewIfNeeded();
    await r.click();
    const menuRow = page.locator("#sec-final .fr-menu-tr");
    await expect(menuRow).toHaveCount(1);
    expect(await bg(menuRow), `row ${i}`).toBe(await bg(r));
    await r.click();
    await expect(menuRow).toHaveCount(0);
  }
});

test("the menu stays inside the table and its buttons are tappable", async ({ page }) => {
  const r = row(page, 1);
  await r.scrollIntoViewIfNeeded();
  await r.click();
  const table = await page.locator("#sec-final .final-table").boundingBox();
  for (const b of await page.locator("#sec-final .fr-menu button").all()) {
    const box = await b.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(table.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(table.x + table.width + 1);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test("the menu slides in when motion is allowed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const r = row(page, 0);
  await r.scrollIntoViewIfNeeded();
  await r.click();
  await expect(page.locator("#sec-final .fr-menu")).toBeVisible();
  await r.click();
  await expect(page.locator("#sec-final .fr-menu")).toHaveCount(0, { timeout: 1000 });
});
