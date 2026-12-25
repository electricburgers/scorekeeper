// The bell panel's header stays put while the list scrolls, so its X is always in reach.
const { test, expect } = require("./helpers/fixtures");

test("the announcements header and X stay at the top while scrolling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/index.html");
  await page.evaluate(() => openAnnouncements());
  const panel = page.locator(".announcements-modal");
  const scrolled = await panel.evaluate((el) => {
    releaseAnnouncementsScroll();
    el.scrollTop = 400;
    return el.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(100);
  const gap = await panel.evaluate((el) => el.querySelector(".announcements-head").getBoundingClientRect().top - el.getBoundingClientRect().top);
  expect(gap).toBeLessThanOrEqual(2);
  await page.locator(".announcements-head .audit-close").click();
  await expect(page.locator("#announcementsOverlay")).not.toHaveClass(/show/);
});
