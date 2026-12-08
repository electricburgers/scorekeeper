// The same game open in two tabs of one browser (a host who opens the app twice, or a second
// window on the same laptop). Both tabs share one localStorage save.
const { test, expect } = require("./helpers/fixtures");
const { startGame } = require("./helpers/game");

const storedNames = (page) => page.evaluate(() => JSON.parse(localStorage.getItem(STORAGE_KEY)).teams.map((t) => t.name));
const addTeam = (page, name) =>
  page.evaluate((n) => {
    gameState.teams.push(freshTeam(n));
    autosave();
  }, name);

test("a second tab opens with the game the first tab saved, without errors", async ({ context }) => {
  const errors = [];
  const a = await context.newPage();
  a.on("pageerror", (e) => errors.push(e.message));
  await startGame(a);
  await addTeam(a, "FromA");
  const b = await context.newPage();
  b.on("pageerror", (e) => errors.push(e.message));
  await b.goto("/index.html");
  await expect(b.locator("#resumeBanner")).toHaveClass(/show/);
  expect(await storedNames(b)).toContain("FromA");
  expect(errors).toEqual([]);
});

test("the save never ends up corrupt when both tabs write", async ({ context }) => {
  const a = await context.newPage();
  await startGame(a);
  const b = await context.newPage();
  await b.goto("/index.html");
  await addTeam(b, "FromB");
  await addTeam(a, "FromA");
  const names = await storedNames(a);
  expect(names).toEqual(expect.arrayContaining(["Alpha", "FromA"]));
});

// KNOWN: nothing listens for the `storage` event, so tab A's next save overwrites what tab B saved
// and neither tab is told. Remove the mark when a tab warns or merges.
test("an edit saved in one tab is not silently overwritten by the other tab", async ({ context }) => {
  test.fail(true, "KNOWN: no storage-event handling, so the last tab to save wins silently");
  const a = await context.newPage();
  await startGame(a);
  await addTeam(a, "Seed");
  const b = await context.newPage();
  await b.goto("/index.html");
  await addTeam(b, "FromB");
  await addTeam(a, "FromA");
  const kept = (await storedNames(a)).includes("FromB");
  const toast = await a.evaluate(() => (document.getElementById("appToast") || {}).textContent || "");
  const warned = /another (tab|window)/i.test(toast);
  expect(kept || warned).toBe(true);
});
