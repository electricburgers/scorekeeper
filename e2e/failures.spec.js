// Things that go wrong outside the app: the host is told, and the game is untouched.
const { test, expect } = require("./helpers/fixtures");
const { startGame } = require("./helpers/game");

// The offline cache holds its own copy of the PDF library, so once it is ready the download below can no longer fail.
test.use({ serviceWorkers: "block" });

const dialog = (page) => page.locator(".confirm-overlay.show");

test("PDF: a failed library download says so, and a second try works", async ({ page }) => {
  await page.route("**/jspdf.min.js", (r) => r.abort());
  await startGame(page);
  await page.evaluate(() => void exportPDF());
  await expect(dialog(page)).toContainText(/PDF/);
  await dialog(page).getByRole("button").last().click();
  await page.unroute("**/jspdf.min.js");
  const [file] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => void exportPDF())]);
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
});

test("Load: a file the browser can't read says so and keeps the game", async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    FileReader.prototype.readAsText = function () {
      setTimeout(() => this.onerror?.(new ProgressEvent("error")));
    };
  });
  await page.setInputFiles("#fileLoadInput", { name: "game.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(dialog(page)).toContainText("read this file");
  expect(await page.evaluate(() => gameState.teams.length)).toBe(3);
});
