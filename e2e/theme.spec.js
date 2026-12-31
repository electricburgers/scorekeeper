// Theme choice (Auto / Light / Dark), the browser bar's color, and text contrast as painted.
const { test, expect } = require("./helpers/fixtures");

const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);
const bar = (page) =>
  page.evaluate(() => {
    // Painted, so any color format compares; a see-through header shows the page behind it.
    const c = document.createElement("canvas").getContext("2d");
    const hex = (...layers) => {
      for (const l of layers) {
        c.fillStyle = l;
        c.fillRect(0, 0, 1, 1);
      }
      return "#" + [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, "0")).join("");
    };
    const bg = (s) => getComputedStyle(document.querySelector(s)).backgroundColor;
    return { meta: hex(document.querySelector('meta[name="theme-color"]').content), header: hex(bg("body"), bg(".header, .faq-header")) };
  });

for (const url of ["/index.html", "/faq/index.html"]) {
  test(`${url}: a first visit matches the device and follows it; the browser bar matches the header`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(url);
    expect(await theme(page)).toBe("light");
    let b = await bar(page);
    expect(b.meta).toBe(b.header);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => theme(page)).toBe("dark");
    b = await bar(page);
    expect(b.meta).toBe(b.header);
  });
}

test("Light and Dark override the device and survive a reload; Auto goes back to it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/index.html");
  await page.locator("#settingsToggleBtn").click();
  const pick = (name) => page.locator("#themeToggle").getByRole("button", { name }).click();
  await pick("Dark");
  expect(await theme(page)).toBe("dark");
  await page.reload();
  expect(await theme(page)).toBe("dark");
  await expect(page.locator("#themeToggle").getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  await pick("Auto");
  expect(await theme(page)).toBe("light");
});

// Colors fade in, for longer on a slow machine: let any fade start, then wait until none is running.
const settled = async (page) => {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof window.CSSTransition && a.playState === "running"));
};
// WCAG contrast of an element's text (or icon) against its painted background.
const contrast = (loc) =>
  loc.evaluate((el) => {
    const rgba = (c) => {
      const cx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
      cx.fillStyle = c;
      cx.fillRect(0, 0, 1, 1);
      return [...cx.getImageData(0, 0, 1, 1).data];
    };
    const layers = [];
    for (let e = el; e; e = e.parentElement) layers.unshift(rgba(getComputedStyle(e).backgroundColor));
    const bg = layers.reduce((b, l) => b.map((v, i) => v + ((l[i] - v) * l[3]) / 255), [255, 255, 255]);
    const lum = (c) => {
      const [r, g, b] = c.slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(rgba(getComputedStyle(el).color)), lum(bg)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });

for (const t of ["dark", "light"]) {
  test(`selected buttons stay readable under the pointer, ${t}`, async ({ page }, info) => {
    test.skip(/phone/.test(info.project.name), "no pointer to hover with");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/index.html");
    await page.evaluate((t) => {
      savePrefs({ ...loadPrefs(), theme: t, settingsOpen: true, advancedOpen: true });
      gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
      renderAll();
    }, t);
    const check = async (sel) => {
      const el = page.locator(sel).first();
      await el.hover();
      await settled(page);
      expect(await contrast(el), sel).toBeGreaterThanOrEqual(3);
    };
    for (const sel of ["#settingsToggleBtn", "#advToggleBtn", "#themeToggle .active"]) await check(sel);
    await page.locator("#settingsToggleBtn").click();
    await check(".sort-btn.active");
  });
}

// The axe scan skips color contrast in Light (see a11y-axe.spec.js), so the text a host reads all night is checked here.
test("Light: names, scores, points and settings text are at least 4.5:1", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/index.html");
  await page.evaluate(() => {
    savePrefs({ ...loadPrefs(), theme: "light", settingsOpen: true, advancedOpen: true });
    gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
    collapsedSections = new Set();
    renderAll();
    document.querySelectorAll(".settings-group").forEach((d) => (d.open = true));
  });
  await settled(page);
  for (const sel of [".ta-name", ".sr-name", ".sr-score", ".final-table td", ".field label", ".size-label", ".settings-desc", ".settings-group-label", ".settings-switch"]) {
    const all = await page.locator(sel).all();
    expect(all.length, sel).toBeGreaterThan(0);
    for (const el of all.slice(0, 12)) expect(await contrast(el), sel).toBeGreaterThanOrEqual(4.5);
  }
});
