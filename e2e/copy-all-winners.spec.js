// Copy all winners must not flash, resize or move when tapped, in either theme and either icon style.
// Both labels live in the button at all times (like the per-team Copy chip), so a tap is only a
// crossfade. Frames are sampled while the "Copied" state fades in and back out.
const { test, expect } = require("./helpers/fixtures");

const THEMES = ["dark", "light"];
const ICON_STYLES = ["pictograph", "emoji"];

for (const theme of THEMES) {
  for (const iconStyle of ICON_STYLES) {
    test(`Copy all winners only crossfades: ${theme} theme, ${iconStyle} icons`, async ({ page }) => {
      page.on("pageerror", (e) => {
        throw e;
      });
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.resolve() }, configurable: true });
      });
      await page.goto("/index.html");
      await page.evaluate(
        ([t, s]) => {
          const p = loadPrefs();
          p.theme = t;
          p.iconStyle = s;
          savePrefs(p);
          applyPrefs(p);
          gameState = migrateState(JSON.parse(SAMPLE_GAME_JSON));
          collapsedSections.delete("sec-export");
          renderAll();
        },
        [theme, iconStyle],
      );
      const btn = page.locator(".finish-body .cohost-copy");
      await btn.scrollIntoViewIfNeeded();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

      const sample = () =>
        btn.evaluate((b) => {
          const r = b.getBoundingClientRect();
          const op = (sel) => +getComputedStyle(b.querySelector(sel)).opacity;
          return {
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
            idle: op(".wc-copy-idle"),
            done: op(".wc-copy-done"),
            btnOpacity: +getComputedStyle(b).opacity,
            transform: getComputedStyle(b).transform,
            animations: b.getAnimations({ subtree: true }).filter((a) => a.animationName !== undefined).length,
            nodes: b.querySelectorAll(".wc-copy-idle,.wc-copy-done").length,
          };
        });

      const before = await sample();
      expect(before.idle).toBe(1);
      expect(before.done).toBe(0);

      const frames = [];
      await btn.click();
      const end = Date.now() + 2600;
      while (Date.now() < end) {
        frames.push(await sample());
        await page.waitForTimeout(16);
      }
      frames.push(await sample());

      for (const f of frames) {
        // Never moves, never resizes, never fades or scales the button itself, never plays a keyframe animation.
        expect(f.x).toBeCloseTo(before.x, 1);
        expect(f.y).toBeCloseTo(before.y, 1);
        expect(f.w).toBeCloseTo(before.w, 1);
        expect(f.h).toBeCloseTo(before.h, 1);
        expect(f.btnOpacity).toBe(1);
        expect(f.transform).toBe("none");
        expect(f.animations).toBe(0);
        expect(f.nodes).toBe(2);
        // The two labels trade places: together they never leave the button blank (no dip below ~half).
        expect(f.idle + f.done).toBeGreaterThan(0.5);
      }
      // It did show Copied, and it came back.
      expect(Math.max(...frames.map((f) => f.done))).toBe(1);
      const last = frames.at(-1);
      expect(last.idle).toBe(1);
      expect(last.done).toBe(0);
    });
  }
}
