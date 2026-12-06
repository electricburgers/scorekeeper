/* ==========================================================================
   js/sidebar.js — THE SIDEBAR SCOREBOARD

   The live standings column (a swipe-up sheet on phones): renderSB, buildScores and the row
   click / context-menu handlers.

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

// ============================================================================
// SECTION: SIDEBAR SCOREBOARD: the live standings column (a swipe-up sheet on phones)
// renderSB() -> renderSBBody() -> buildScores() builds the ranked list with medals and tooltips.
// ============================================================================
function toggleSidebar() {
  // A just-finished swipe on the peek strip or the sheet's grab handle (see the drag IIFE near
  // the bottom of this file) fires a click on release — swallow that one so the drag doesn't
  // also re-toggle right back.
  if (suppressNextSheetClick) {
    suppressNextSheetClick = false;
    return;
  }
  const sb = document.getElementById("sidebar");
  const open = sb.classList.toggle("open");
  document.getElementById("sidebarBackdrop")?.classList.toggle("show", open);
  // Lock the page behind the open sheet (see html.sheet-open in styles.css) so a swipe never
  // scrolls the background while the scores sit still.
  document.documentElement.classList.toggle("sheet-open", open);
  if (!open) closeSbMenu();
  const peek = document.getElementById("mobileScoresPeek");
  if (peek) {
    peek.setAttribute("aria-expanded", String(open));
    peek.setAttribute("aria-label", open ? "Close scores" : "Open scores");
    peek.classList.toggle("msp-hidden", open);
  }
}

function renderSB() {
  withScoreMemo(() => {
    renderSBBody();
    // The score race panel follows every score change (js/host-tools.js loads later).
    if (typeof renderScoreRace === "function") renderScoreRace();
  });
}
function renderSBBody() {
  const body = document.getElementById("sidebarBody");
  if (!body) return;
  // .scores-list — not sidebarBody — is the element that actually scrolls (see its own CSS
  // comment in styles.css): sidebarBody is a flex column sized to exactly fit its children
  // (sort-controls + sort-mode-label + scores-list), so its own scrollTop is always 0 and a
  // write to it is a no-op. buildScores() below rebuilds .scores-list from scratch on every
  // render — a brand-new element via innerHTML — which silently resets ITS scrollTop to 0
  // unless something restores it on THAT element specifically. Nothing did: every tap on Entry/
  // Shuffle/Asc/Desc (and, at enough teams to actually overflow the list, every craft-prize tap
  // too) was snapping the scores list back to its very top, which read as "the view moves" —
  // sidebarBody's own scrollTop, the thing this used to read/write, never moved at all.
  const oldList = body.querySelector(".scores-list");
  const sy = oldList ? oldList.scrollTop : 0;
  // Anchor on whatever score-row was just tapped (see lastSBClickAnchorSel / the shared click
  // listener above), the same technique renderLeft's pinAnchor uses and for the same reason —
  // see the comment on renderSB above.
  const anchorSel = lastSBClickAnchorSel;
  lastSBClickAnchorSel = null;
  const anchorBefore = anchorSel
    ? body.querySelector(anchorSel)?.getBoundingClientRect().top
    : undefined;
  const newBody = `<div class="sort-controls">
    <button class="sort-btn ${scoreSortMode === "entry" ? "active" : ""}" onclick="setSortMode('entry')">Entry</button>
    <button class="sort-btn ${scoreSortMode === "random" ? "active" : ""}" onclick="setSortMode('random')" title="Shuffle" aria-label="Shuffle">${ICON_SHUFFLE}<span class="sr-only">Shuffle</span></button>
    <button class="sort-btn ${scoreSortMode === "asc" ? "active" : ""}" onclick="setSortMode('asc')">${ICON_ARROW_UP} Asc</button>
    <button class="sort-btn ${scoreSortMode === "desc" ? "active" : ""}" onclick="setSortMode('desc')">${ICON_ARROW_DOWN} Desc</button>
  </div><div class="sort-mode-label">${sortModeLabel()}</div>${buildScores()}`;
  // Same no-op-write skip as renderLeft() above — compared against the cached string actually
  // assigned last time, not body.innerHTML read back from the DOM. See renderLeft()'s comment
  // for why the DOM's own serialization isn't a reliable equality check here.
  if (newBody !== lastRenderedSBHTML) {
    body.innerHTML = newBody;
    lastRenderedSBHTML = newBody;
  }
  const list = body.querySelector(".scores-list");
  const anchorEl =
    anchorBefore === undefined ? null : body.querySelector(anchorSel);
  // Puts the anchor back at the exact on-screen offset it had before the re-render — see
  // renderLeft's pinAnchor for the full reasoning. Returns false (never moving anything) when
  // there's no anchor or no list, so callers fall back to the raw sy restore below.
  const pinAnchor = () => {
    if (!anchorEl || !list) return false;
    const delta = anchorEl.getBoundingClientRect().top - anchorBefore;
    // list is a brand-new element (buildScores() rebuilt it via innerHTML above), not the same
    // node sy was read from — its scrollTop starts at 0, so this has to be sy+delta, not the
    // += renderLeft's pinAnchor uses on #mainContent, which (unlike .scores-list) persists
    // across the render and so already carries sy into this line on its own.
    if (Math.abs(delta) < 0.5) {
      list.scrollTop = sy;
      return true;
    }
    list.scrollTop = sy + delta;
    return true;
  };
  if (!pinAnchor() && list) list.scrollTop = sy;
  // Batched with renderLeft()'s own reassert — see scheduleScrollReassert's comment.
  scheduleScrollReassert(() => {
    if (!pinAnchor() && list) list.scrollTop = sy;
  });
}

function buildScores() {
  if (!gameState.teams.length)
    return '<div class="scores-list" style="color:var(--text-muted);padding:12px;">Add teams to begin.</div>';
  const rm = rankMap();
  const order = getDisplayOrder();
  let h = '<div class="scores-list">';
  order.forEach((ti) => {
    const t = gameState.teams[ti],
      rank = rm[ti],
      rc = rank <= 3 ? "sr-rank-" + rank : "";
    // r1..r4/ht/fw/bi/nj/adj are exactly the addends grandTotal(ti) itself would sum — computed
    // once here and reused for both the total and the tooltip's own breakdown, rather than
    // calling grandTotal(ti) (which re-sums roundSub() across all 4 rounds internally) AND
    // separately calling roundSub() another 4 times just for the tooltip, on every team, on
    // every sidebar render.
    const r1 = roundSub(ti, 0),
      r2 = roundSub(ti, 1),
      r3 = roundSub(ti, 2),
      r4 = roundSub(ti, 3);
    const ht = htPts(ti),
      fw = fwPts(ti),
      bi = t.bonusItem ? 5 : 0,
      nj = t.njcb ? 3 : 0,
      adj = t.adjustment || 0;
    const w1 = w1Pts(ti),
      w3 = w3Pts(ti);
    // grandTotal() is the single source of truth (it also adds the Q5 wager stores w1/w3 that
    // Theme Night, Tune and Rivals use), so the sidebar can never drift from Final Results/ranking.
    const tot = grandTotal(ti);
    const sg = (n) => (n >= 0 ? "+" : "") + n;
    const tip = ["R1:" + r1];
    if (hasQ5Wagers()) tip.push("W1:" + sg(w1));
    tip.push("HT:" + sg(ht), "R2:" + r2, "R3:" + r3);
    if (isTune() || isRivals()) tip.push("W3:" + sg(w3));
    tip.push("FW:" + sg(fw), "R4:" + r4);
    if (bi) tip.push("Item:+5");
    if (nj) tip.push("NJCB:+3");
    if (adj) tip.push("Adj:" + (adj > 0 ? "+" : "") + adj);
    const cb = t.craftPrize ? " cb-prize" : "";
    const cbTag = t.craftPrize
      ? ` <span class="cb-tag">${ICON_BEER} CB Prize</span>`
      : "";
    const menuOpen = sbMenuTeamId === t.id;
    h += `<div class="score-row${cb}${rc ? " " + rc : ""}${menuOpen ? " sr-menu-open" : ""}" data-ti="${ti}" title="${tip.join(" | ")}" onclick="onScoreRowClick(event,${ti})" oncontextmenu="onScoreRowContextMenu(event,${ti})"><span class="sr-rank ${rc}">${rank}</span><span class="sr-name sr-name-clickable" role="button" tabindex="0" aria-expanded="${menuOpen}" title="${tip.join(" | ")}&#10;${tapWordCap()} for team options">${esc(t.name || "Team " + (ti + 1))}${cbTag}</span><span class="sr-score">${tot}</span>${menuOpen ? sbMenuHtml(ti) : ""}</div>`;
  });
  return h + "</div>";
}

// The row menu: opens under a team's row on a tap, click or right-click.
function sbMenuHtml(ti) {
  const drawing = !!(craftDrawState && craftDrawState.active);
  const name = esc(gameState.teams[ti].name || "Team " + (ti + 1));
  const anim = sbMenuAnimate ? " ta-menu-in" : "";
  sbMenuAnimate = false;
  return `<div class="sr-menu sb-menu${anim}" role="group" aria-label="Options for ${name}" title="">
    <button type="button" class="btn sr-menu-btn" onclick="openAuditFromSbMenu(${ti})">Team Report</button>
    <button type="button" class="btn sr-menu-btn sr-menu-craft" onclick="chooseCraftWinnerFromSbMenu(${ti})"${drawing ? " disabled" : ""}>${gameState.teams[ti].craftPrize ? "Clear Craft Prize winner" : "Set as Craft Prize winner"}</button>
    ${drawing ? '<p class="sr-menu-note">Wait for the drumroll to finish.</p>' : ""}
  </div>`;
}
// Redraws the list, then puts keyboard focus back on the row the redraw replaced.
// Drawer motion like the question-row menu (see taMenuSet in js/question-render.js): slides down on open,
// up before it is removed on close. Skipped with reduced motion, and where matchMedia is missing.
let sbMenuAnimate = false;
function setSbMenu(ti, open) {
  const t = gameState.teams[ti];
  if (!t) return;
  const slide = typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.querySelector("#sidebarBody .sb-menu");
  if (!open && el && slide) {
    if (el.classList.contains("ta-menu-out")) return;
    el.style.setProperty("--ta-h", el.offsetHeight + "px"); // collapse from the real height so there is no dead time, then a snap
    el.classList.add("ta-menu-out");
    let done = false;
    const finish = () => { if (!done) { done = true; applySbMenu(ti, t, false); } };
    el.addEventListener("animationend", finish, { once: true });
    setTimeout(finish, 200);
    return;
  }
  sbMenuAnimate = open && slide && sbMenuTeamId !== t.id;
  applySbMenu(ti, t, open);
}
function applySbMenu(ti, t, open) {
  const body = document.getElementById("sidebarBody");
  const hadFocus = !!body && body.contains(document.activeElement);
  sbMenuTeamId = open ? t.id : null;
  renderSB();
  if (hadFocus) body.querySelector(`.score-row[data-ti="${ti}"] .sr-name`)?.focus({ preventScroll: true });
  // A menu opened on the bottom row would be below the fold. After renderSB's own scroll restore.
  if (open) setTimeout(revealSbMenu, 60);
}
function revealSbMenu() {
  const list = document.querySelector("#sidebarBody .scores-list");
  const row = list?.querySelector(".sr-menu-open");
  if (!row) return;
  const below = row.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
  if (below > 0) list.scrollTop += below;
}
function closeSbMenu() {
  if (sbMenuTeamId === null) return false;
  const ti = gameState.teams.findIndex((t) => t.id === sbMenuTeamId);
  if (ti < 0) sbMenuTeamId = null;
  else setSbMenu(ti, false);
  return true;
}
function onScoreRowClick(e, ti) {
  if (e.target.closest(".sr-menu")) return; // the menu's own buttons and the space around them
  setSbMenu(ti, sbMenuTeamId !== gameState.teams[ti]?.id);
}
// Right-click or two-finger click (and a long press on Android) opens the same menu.
function onScoreRowContextMenu(e, ti) {
  e.preventDefault();
  if (sbMenuTeamId !== gameState.teams[ti]?.id) setSbMenu(ti, true);
}
function openAuditFromSbMenu(ti) {
  closeSbMenu();
  openAudit(ti);
}
// Setting a winner by hand asks first when it would replace one, or pick a team the draw would skip.
async function chooseCraftWinnerFromSbMenu(ti) {
  const t = gameState.teams[ti];
  if (!t || craftDrawState?.active) return;
  closeSbMenu();
  if (!t.craftPrize) {
    const name = t.name || "Team " + (ti + 1);
    const current = gameState.teams.find((x) => x.craftPrize);
    const notes = [];
    if (t.paused) notes.push(`${name} is paused.`);
    else if (!craftEligiblePool().includes(ti))
      notes.push(`${name} is in a top place that the drawing leaves out.`);
    if (current)
      notes.push(`Replace ${current.name || "Team " + (gameState.teams.indexOf(current) + 1)} with ${name} as the Craft Prize winner?`);
    else if (notes.length) notes.push("Set them as the Craft Prize winner anyway?");
    if (notes.length && !(await appConfirm(notes.join("\n\n"), { okLabel: current ? "Replace" : "Set winner" }))) return;
  }
  // The roster or a drumroll may have changed while the question was up.
  const at = gameState.teams.indexOf(t);
  if (at < 0 || craftDrawState?.active) return;
  toggleCraftPrize(at);
}
// A press anywhere else closes the menu.
document.addEventListener("click", (e) => {
  if (!e.target.closest(".score-row")) closeSbMenu();
});


