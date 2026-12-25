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

// Tab A has "Seed", then tab B saves over it. B resumed A's game, as a host's second window would.
async function conflict(context) {
  const a = await context.newPage();
  await startGame(a);
  await addTeam(a, "Seed");
  const b = await context.newPage();
  await b.goto("/index.html");
  await b.getByRole("button", { name: "Resume" }).click();
  await addTeam(b, "FromB");
  await expect(a.locator("#otherTabBanner")).toBeVisible();
  return { a, b };
}
const names = (page) => page.evaluate(() => gameState.teams.map((t) => t.name));

test("a change in one tab warns the other; Use the other one takes that copy and settles both tabs", async ({ context }) => {
  const { a, b } = await conflict(context);
  await expect(a.locator("#otherTabText")).toContainText("another tab");
  await expect(b.locator("#otherTabBanner")).toBeHidden();
  await a.getByRole("button", { name: "Use the other one" }).click();
  await expect(a.locator("#otherTabBanner")).toBeHidden();
  expect(await names(a)).toContain("FromB");
  await addTeam(a, "Later");
  await expect(b.locator("#otherTabBanner")).toBeVisible();
});

test("Keep this one saves this tab's copy and warns the other tab", async ({ context }) => {
  const { a, b } = await conflict(context);
  await a.getByRole("button", { name: "Keep this one" }).click();
  await expect(a.locator("#otherTabBanner")).toBeHidden();
  expect(await storedNames(a)).not.toContain("FromB");
  await expect(b.locator("#otherTabBanner")).toBeVisible();
});

test("carrying on without answering backs up the other tab's scores before writing over them", async ({ context }) => {
  const { a, b } = await conflict(context);
  await b.evaluate(() => {
    for (const t of [0, 1]) cycleW(0, 0, t, 3);
  });
  // Storage reaches the other tab a few ms late; until then A would back up B's copy from before the scores.
  await a.waitForFunction(() => window.scoredTeamCount(JSON.parse(localStorage.getItem(STORAGE_KEY))) === 2);
  await addTeam(a, "FromA");
  const kept = await a.evaluate(() => loadBackups().filter((x) => x.why === "tab").map((x) => JSON.parse(x.state).teams.map((t) => t.name)));
  expect(kept[0]).toContain("FromB");
  expect(await storedNames(a)).toContain("FromA");
});

test("a second tab with no game of its own is never warned", async ({ context }) => {
  const a = await context.newPage();
  await startGame(a);
  const b = await context.newPage();
  await b.goto("/index.html");
  await addTeam(a, "FromA");
  await b.waitForTimeout(300);
  await expect(b.locator("#otherTabBanner")).toBeHidden();
});
