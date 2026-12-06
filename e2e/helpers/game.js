// Shared setup for the real-browser specs: a game with event details and score guesses filled in,
// so scoring is unlocked and every test can drive the real controls straight away.
async function startGame(page, { mode = "regular", teams = ["Alpha", "Bravo", "Charlie"], started = true } = {}) {
  await page.goto("/index.html");
  await page.evaluate(
    ({ mode, teams, started }) => {
      gameState = freshState();
      gameState.meta.mode = mode;
      Object.assign(gameState.meta, { quizId: "AB-123", hostName: "Host", location: "The Pub" });
      gameState.teams = teams.map((n) => {
        const t = freshTeam(n);
        t.scoreGuess = 50;
        return t;
      });
      gameState.gameStarted = started;
      collapsedSections = new Set();
      kbHintShown = true; // keep the one-time keyboard hint toast out of the way
      renderAll();
    },
    { mode, teams, started },
  );
}
const row = (page, id) => page.locator(`#mainContent [data-ta="${id}"]`);
const answer = (page, ri, qi, ti) => page.evaluate(([a, b, c]) => gameState.rounds[a].questions[b][c] || null, [ri, qi, ti]);
module.exports = { startGame, row, answer };
