// The drumroll clips are FLAC: each browser engine has to decode them, at full length, through the
// app's own loader. A clip it can't decode means a silent drumroll, with only a console warning.
const { test, expect } = require("./helpers/fixtures");

const SECONDS = { start: 2.034, loop: 2.352, end: 3.814, horn: 3.174 };

test("every drumroll clip decodes", async ({ page }) => {
  await page.goto("/index.html");
  const got = await page.evaluate(async () => {
    const buffers = await loadWebAudioBuffers();
    return buffers && Object.fromEntries(Object.entries(buffers).map(([k, b]) => [k, b.duration]));
  });
  expect(got, "clips failed to load").not.toBeNull();
  for (const [name, seconds] of Object.entries(SECONDS)) expect(got[name], name).toBeCloseTo(seconds, 2);
});
