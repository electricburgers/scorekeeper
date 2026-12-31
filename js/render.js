/* ==========================================================================
   js/render.js — THE RENDER PIPELINE + NAVIGATION HELPERS

   renderAll -> renderLeft (the main column) + renderSB (the sidebar). renderLeftBody is the heart
   of the page: it builds Event Details, Teams, the four rounds, bonus, halftime, final, craft
   prize and export sections as HTML strings. Also the jump-to-section / first-unanswered helpers
   and the mini progress bar.

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

// ============================================================================
// SECTION: THE RENDER PIPELINE: renderAll -> renderLeft (main column) + renderSB (sidebar)
// renderLeftBody() is one huge template that builds Event Details, Teams, Rounds 1-4, bonus, halftime, final, craft prize and export sections.
// ============================================================================
function renderAll() {
  // One memo scope across both panes, so the sidebar and the left column share each total.
  withScoreMemo(() => {
    renderLeft();
    renderSB();
  });
  applyPrefs();
  syncShuffleBtn();
  syncGameModeSelect();
  syncWakeLock();
}

// STUCK HEADERS: a question header is "stuck" while it sits pinned at its sticky offset with its
// block still running underneath it. The class drives the fading "Round N" tag (styles.css).
function updateStuckHeaders() {
  const heads = document.querySelectorAll("#mainContent :is(.q-header, .sw-header, #sec-teams > .section-header)");
  if (!heads.length) return;
  // Every header sticks at the same offset, so read the (slow) computed style once: from the last one,
  // a question's, because the Teams header comes first and animates its offset when it changes.
  // Sticky `top` is measured from the scroll pane's edge. On tablet/desktop #mainContent scrolls on its
  // own below the app header, so add the pane's viewport offset (on phones the page scrolls: offset 0).
  const mc = document.getElementById("mainContent");
  const paneTop = mc && getComputedStyle(mc).overflowY !== "visible" ? mc.getBoundingClientRect().top : 0;
  const top = (parseFloat(getComputedStyle(heads[heads.length - 1]).top) || 0) + paneTop;
  heads.forEach((hd) => {
    const r = hd.getBoundingClientRect();
    const stuck = Math.abs(r.top - top) < 1.5 && hd.parentElement.getBoundingClientRect().top < r.top - 3;
    if (stuck !== hd.classList.contains("is-stuck")) hd.classList.toggle("is-stuck", stuck);
  });
}
let stuckFrame = 0,
  stuckTimer = 0;
// Scrolling updates on the next frame. A redraw (many per scoring tap, and in tests hundreds) is
// debounced instead: reading the computed style and layout is the costly part.
function scheduleStuckUpdate(afterRender) {
  if (afterRender === true) {
    // Nothing can be stuck while the page is scrolled to the top.
    const mc = document.getElementById("mainContent");
    if (!(mc && mc.scrollTop > 0) && !window.scrollY) return;
    clearTimeout(stuckTimer);
    stuckTimer = setTimeout(updateStuckHeaders, 120);
    return;
  }
  if (stuckFrame) return;
  stuckFrame = requestAnimationFrame(() => {
    stuckFrame = 0;
    updateStuckHeaders();
  });
}
document.addEventListener("scroll", scheduleStuckUpdate, { capture: true, passive: true });
window.addEventListener("resize", scheduleStuckUpdate);

function renderLeft(keepId) {
  withScoreMemo(() => renderLeftBody(keepId));
  scheduleStuckUpdate(true);
  fitNameColumn();
  watchHeaderTitles();
  // Re-mark the keyboard-scoring row, which the redraw above replaced (js/host-tools.js loads later).
  if (typeof kbRestoreRow === "function") kbRestoreRow();
}
// Wide scoring rows put the score buttons right after the name column, so that column is as wide as
// the longest team name: names stay on one line and the buttons still line up. The width is
// measured from an off-screen copy of the names and read by css/styles.css as --name-col.
function fitNameColumn() {
  let probe = document.getElementById("nameProbe");
  if (!probe) {
    probe = document.createElement("div");
    probe.id = "nameProbe";
    probe.className = "name-probe";
    probe.setAttribute("aria-hidden", "true");
    document.body.appendChild(probe);
  }
  probe.innerHTML = gameState.teams
    .map((t, i) => `<div>${esc(t.name || "T" + (i + 1))}</div>`)
    .join("");
  const w = probe.offsetWidth;
  // Emptied again so page text searches never find a second, hidden copy of the team names.
  probe.textContent = "";
  const root = document.documentElement.style;
  // No width means no layout to measure (tests), so the stylesheet's own width applies.
  if (w) root.setProperty("--name-col", w + 1 + "px");
  else root.removeProperty("--name-col");
}
// A crowded question header narrows its title area to keep the percentages on one row, which moves
// the Sort button. Each block records its title's real width as --title-w so its rows end there too. The
// observer also fires when a collapsed section opens or the column is resized.
// The observer and the headers it already watches are kept on the function, not in a let: startup
// draws the page before a let declared down here would be set up.
// Only new headers are observed (a new one reports its size at once), and the width comes from the
// observer itself: measuring every header again after each tap forced a layout per header.
function watchHeaderTitles() {
  if (!window.ResizeObserver) return;
  watchHeaderTitles.observer ||= new ResizeObserver((entries) =>
    entries.forEach((e) => setTitleWidth(e.target, e.borderBoxSize?.[0]?.inlineSize)),
  );
  watchHeaderTitles.seen ||= new WeakSet();
  document.querySelectorAll("#mainContent :is(.q-header-left, .sw-header-left)").forEach((el) => {
    if (watchHeaderTitles.seen.has(el)) return;
    watchHeaderTitles.seen.add(el);
    watchHeaderTitles.observer.observe(el);
  });
}
function setTitleWidth(title, width) {
  const block = title.closest(".question-block, .special-section");
  const w = width ?? title.getBoundingClientRect().width;
  // Zero means hidden (a collapsed section), so the last real width is kept.
  if (!block || !w) return;
  block.style.setProperty("--title-w", w + "px");
  // The scores list above a Q5 wager has no header of its own, so it follows that wager's.
  if (block.id.startsWith("swblock-"))
    document.getElementById(block.id.replace("swblock-", "standings-"))?.style.setProperty("--title-w", w + "px");
}
// (The re-measure for when the web font finishes loading is registered at the bottom of js/app.js:
// its callback reads gameState, which app.js declares, and in a real browser fonts.ready can resolve
// between two <script> tags, i.e. before app.js has run.)
function renderLeftBody(keepId) {
  const m = document.getElementById("mainContent");
  if (!m) return;
  let sy = m.scrollTop;
  let wy = window.scrollY || document.documentElement.scrollTop || 0;
  // sy/wy alone assume nothing ABOVE the scroll position changed height between renders — but a
  // round badge's "N left" count changing width, a round or question flipping to its "Done"
  // state, sort re-ordering a question's rows, etc. all shift everything below them by a few px,
  // which is what "the view moves"/"jumps to somewhere random" whenever a score gets corrected —
  // sy/wy end up numerically right but pointing at different content than before. So instead we
  // anchor on whatever was just clicked (see lastClickAnchorSel above): note exactly where it
  // sits on screen now, and after the re-render put the scroll back so it sits in that same
  // place again. Consumed once, then cleared — so an unrelated later re-render (an onchange
  // handler elsewhere, say) never reuses a stale anchor from a click that has nothing to do
  // with it.
  //
  // NOT scrollIntoView({block:"nearest"}), which is what v18.45 used and what was still causing
  // the reported jump. Two separate problems with it, and they pull in opposite directions:
  //
  //   1. "nearest" asks the browser to bring the anchor *into view*, and a scroll container
  //      whose scroll-padding is `auto` (the default) explicitly permits the UA to place the
  //      target clear of obscuring position:sticky elements. This app stacks sticky bars at the
  //      top of the scroller — .header, and .mini-progress under it on mobile — so once the host
  //      is scrolled into a round (i.e. the entire time they're scoring), a row in that band
  //      counts as obscured and every tap on it snapped the view to push it clear. Measured on
  //      desktop: a hard snap by exactly .header's height, landing every start offset on the
  //      same final scrollTop. And whenever the anchor was outside the viewport for any reason,
  //      "nearest" yanked the whole view to it — up to 527px in testing.
  //   2. In the case it was actually added for it did nothing at all: if content above the
  //      anchor changes height, the anchor moves on screen but stays "in view", so "nearest" is
  //      satisfied and the shift goes uncorrected.
  //
  // Pinning the anchor to its own previous on-screen offset has neither problem — it's zero
  // movement by construction, and it never asks the browser where the element "should" go, so
  // sticky overlays, scroll-margin, content reflowing above it, and late-settling fonts are all
  // equally irrelevant.
  const anchorSel = lastClickAnchorSel;
  lastClickAnchorSel = null;
  // Where the anchor sits on screen right now, measured before anything is replaced. Viewport
  // coordinates (getBoundingClientRect) rather than offsetTop: they stay valid no matter which
  // ancestor actually ends up scrolling, which matters because the scroller differs by layout —
  // #mainContent scrolls on desktop, the window scrolls on mobile.
  const anchorBefore = anchorSel
    ? m.querySelector(anchorSel)?.getBoundingClientRect().top
    : undefined;
  const gs = checkGameStarted();
  let h = "";
  // h is cut into one string per top-level child of #mainContent (see the patch step at the end
  // of this function): each cut() closes a section. Only the sections whose markup actually
  // changed get re-parsed and swapped into the DOM.
  const parts = [];
  const cut = () => {
    if (h) parts.push(h);
    h = "";
  };

  // Only VISIBLE once scoring has actually begun — before that there's no "current round" to
  // report, and showing it during team setup would just be clutter above Event Details. Still
  // rendered (just visibility:hidden via .mp-pending) rather than omitted outright once teams
  // exist, though: omitting it entirely until the first score landed was making Event Details
  // and everything below it jump down the moment that first badge popped in. Reserving the same
  // real markup — not a guessed placeholder height — the whole time guarantees the space it
  // claims once visible is exactly the space already held for it.
  h += renderMiniProgress(gs);
  cut();

  // Quiz ID's format is free-entry — it never blocks scoring, just hinted: a soft warning
  // when it doesn't match the usual pattern, a green confirmation once it does. Being EMPTY
  // is a separate matter, though: like Location and Host Name, something has to be there
  // before scoring can start (checked in canScore()) — quizIdInvalid covers that, entirely
  // independent of quizIdWarn/quizIdGood, which only ever apply once something's typed.
  const quizIdEntered = !!(gameState.meta.quizId || "").trim();
  const quizIdGood = quizIdEntered && isQuizIdValid(gameState.meta.quizId);
  const quizIdWarn = quizIdEntered && !quizIdGood;
  const quizIdInvalid = !gs && !quizIdEntered;
  const locInvalid = !gs && !isLocationValid(gameState.meta.location);
  const hostInvalid = !gs && !isHostNameValid(gameState.meta.hostName);
  const themeInvalid = isTheme() && !gs && !(gameState.meta.themeName || "").trim();
  // Once scoring starts, Event Details normally locks (so it can't drift mid-game) — but a
  // typo can still happen, so the "Edit Locked Fields" setting lets the host reopen just these.
  const metaLocked = gs && !loadPrefs().unlockEventDetails;
  h += `<div class="section ${collapsedSections.has("sec-meta") ? "collapsed" : ""}" id="sec-meta"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-meta')"><span class="chevron">▼</span><h2>Event Details - ${gameModeName()}</h2></div><div class="section-body"><div class="meta-grid">
    <div class="field"><label>Date</label><div class="date-native-wrap"><input type="date" class="date-native" aria-label="Date" value="${esc(gameState.meta.date || "")}" ${metaLocked ? "disabled" : ""} onchange="setGameDateISO(this.value)"><span class="date-display-text${gameState.meta.date ? "" : " is-placeholder"}">${esc(isoToPretty(gameState.meta.date) || "Select date")}</span></div></div>
    <div class="field${quizIdInvalid ? " field-invalid" : quizIdWarn ? " field-warn" : quizIdGood ? " field-good" : ""}"><label>Quiz ID</label><input type="text" class="quiz-id-input" maxlength="24" aria-label="Quiz ID" value="${esc(gameState.meta.quizId)}" placeholder="AB-123" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.quizId=this.value;autosave();renderLeft();">${quizIdInvalid ? '<span class="guess-warn">&#9888; required</span>' : quizIdWarn ? '<span class="guess-warn">&#9888; unusual format — typically 1-5 letters + 1-4 numbers, e.g. AB-123</span>' : quizIdGood ? `<span class="guess-good">${CHECK_ICON_SVG} looks good</span>` : ""}</div>
    ${isTheme() ? `<div class="field full${themeInvalid ? " field-invalid" : ""}"><label>Theme Name</label><input type="text" maxlength="${FIELD_MAX.themeName}" aria-label="Theme Name" value="${esc(gameState.meta.themeName || "")}" placeholder="e.g., 80s Music, Simpsons, Star Wars" onchange="gameState.meta.themeName=this.value;autosave();renderLeft();">${themeInvalid ? '<span class="guess-warn">&#9888; required</span>' : ""}</div>` : ""}
    <div class="field${hostInvalid ? " field-invalid" : ""}"><label>Host Name</label><input type="text" maxlength="40" aria-label="Host Name" value="${esc(gameState.meta.hostName || "")}" placeholder="Who's hosting" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.hostName=this.value;autosave();renderLeft();">${hostInvalid ? '<span class="guess-warn">&#9888; required</span>' : ""}</div>
    <div class="field full${locInvalid ? " field-invalid" : ""}"><label>Location</label><input type="text" maxlength="60" aria-label="Location" list="locationList" autocomplete="off" value="${esc(gameState.meta.location)}" placeholder="Bar name — search or type your own" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.location=this.value;autosave();renderLeft();">${locInvalid ? '<span class="guess-warn">&#9888; required</span>' : ""}</div>
  </div>
    <h3 class="meta-sub"><span class="meta-pill">Craft Partner</span><span class="meta-rule"></span></h3><div class="meta-grid">
    <div class="field"><label>Partner Name</label><input type="text" maxlength="50" aria-label="Partner Name" list="craftPartnerList" autocomplete="off" value="${esc(gameState.meta.craftPartner)}" placeholder="Brewery — search or type your own" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.craftPartner=this.value;autosave();"></div>
    <div class="field"><label>Partner Town</label><input type="text" maxlength="40" aria-label="Partner Town" list="partnerTownList" autocomplete="off" value="${esc(gameState.meta.craftPartnerTown)}" placeholder="Town — search or type your own" ${metaLocked ? "disabled" : ""} onchange="gameState.meta.craftPartnerTown=this.value;autosave();"></div>
    </div>
    <h3 class="meta-sub"><span class="meta-pill">Game Extras</span><span class="meta-rule"></span></h3><div class="meta-grid">
    <div class="field full"><label>Bonus Item (+5)</label><input type="text" maxlength="60" aria-label="Bonus Item description" value="${esc(gameState.meta.bonusItem)}" placeholder="e.g., something red, deck of cards" onchange="gameState.meta.bonusItem=this.value;autosave();"></div>
    <div class="field full"><label>Restaurant Staff</label><textarea class="meta-textarea staff-names-input" maxlength="200" aria-label="Restaurant staff names" rows="2" placeholder="Server / bartender names to shout out" oninput="setStaffNames(this.value)">${esc(gameState.meta.staffNames || "")}</textarea></div>
    </div>
    <h3 class="meta-sub"><span class="meta-pill">Prizes</span><span class="meta-rule"></span><span class="opt-sub">(Displays in Final Results)</span></h3><div class="meta-grid">
    ${prizeFieldsHtml()}
    </div><p class="fr-note${metaLocked ? "" : " fr-note-pending"}"><svg class="icon-ui" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Once scoring starts, these lock so they can't drift mid-game: Date, Quiz ID, Host Name, Location, Partner Name and Partner Town.<br>Typo? <a href="#" onclick="event.preventDefault();toggleUnlockEventDetails();">Unlock to fix it</a>.</p></div></div>`;
  cut();

  // Flagged the whole game, not just before scoring starts — a guess left blank stops blocking
  // anything once scoring begins, but it still silently shows as "—" in Final Results, which
  // reads as a display bug rather than a data-entry gap if the host was never told.
  const missingGuessCount = gameState.teams.filter(
    (t) => !t.paused && (t.scoreGuess === "" || t.scoreGuess == null),
  ).length;
  // With every team guessed, the No guess button is greyed out, unless its sort is still on. It is never
  // switched off from here: that would re-sort the list while the host is typing.
  const anyNoGuess = gameState.teams.some((t) => t.scoreGuess === "" || t.scoreGuess == null);
  const teamResort = teamResortPending();
  const resortDot = teamResort
    ? `<span class="resort-dot" aria-hidden="true"></span>`
    : "";
  const teamSortBtns =
    gameState.teams.length > 1
      ? `<span class="team-sort-row" onclick="event.stopPropagation()"><button class="q-alpha-btn${teamAlphaSort ? " active" : ""}" data-state="${teamAlphaSort || "off"}" onclick="cycleTeamAlphaSort()" title="View teams by name: A-Z, then Z-A, then back to entry order. Entry numbers and order are kept.${teamResort ? ` The dot means teams are out of order: ${tapWord()} to re-sort.` : ""}" aria-label="Sort teams by name, currently ${teamAlphaSort === "az" ? "A to Z" : teamAlphaSort === "za" ? "Z to A" : "entry order"}">${alphaBtnInner(teamAlphaSort)}${teamAlphaSort ? resortDot : ""}</button><button class="q-alpha-btn team-guess-btn${teamGuessSort ? " active" : ""}"${anyNoGuess || teamGuessSort ? "" : " disabled"} onclick="toggleTeamGuessSort()" title="${anyNoGuess ? "" : "Every team has a score guess. "}Teams with no final score guess: first, then last, then back to entry order. Works with A-Z.${teamResort && !teamAlphaSort ? ` The dot means teams are out of order: ${tapWord()} to re-sort.` : ""}" aria-label="No guess: teams without a score guess, currently ${teamGuessSort === "first" ? "shown first" : teamGuessSort === "last" ? "shown last" : "off"}">${noGuessBtnInner(teamGuessSort)}${!teamAlphaSort && teamGuessSort ? resortDot : ""}</button></span>`
      : "";
  h += `<div class="section ${collapsedSections.has("sec-teams") ? "collapsed" : ""}" id="sec-teams"><div class="section-header" onclick="toggleSection('sec-teams')"><span class="section-toggle" role="button" tabindex="0"><span class="chevron">▼</span><h2>Teams (${gameState.teams.length})${missingGuessCount ? ` <span style="font-size:max(12px,.65rem);font-weight:700;color:var(--txt-orange);background:rgba(255,170,0,.12);border:1px solid var(--accent-orange);border-radius:4px;padding:1px 6px;vertical-align:middle">&#9888; ${missingGuessCount} missing guess${missingGuessCount > 1 ? "es" : ""}</span>` : ""}</h2></span>${teamSortBtns}</div><div class="section-body">`;
  const showAdj = !!loadPrefs().showAdjustments;
  // 146 = a perfect Regular night; the Theme Night script calls 95 a perfect score.
  const guessMax = guessLimit();
  teamEntryOrder().forEach((i) => {
    const t = gameState.teams[i];
    const adj = t.adjustment || 0,
      adjOpen = adjOpenTeams.has(i);
    h += `<div class="team-entry${showAdj ? " has-adj" : ""}${t.paused ? " is-paused" : ""}${!t.paused && (t.scoreGuess === "" || t.scoreGuess == null) ? " guess-missing-row" : ""}" data-ti="${i}">
      <div class="team-name-cell">
        <span class="team-number">Team ${i + 1}</span>
        <input type="text" maxlength="40" value="${esc(t.name)}" placeholder="Team name" aria-label="Team ${i + 1} name" list="teamNameList" autocomplete="off" onchange="setTeamName(${i},this.value)">
        <div class="team-checks">
          <label class="check-label njcb-check${t.njcb ? " is-checked" : ""}">
            <input type="checkbox" class="check-input" id="nj${i}" aria-label="CB +3" ${t.njcb ? "checked" : ""} onchange="gameState.teams[${i}].njcb=this.checked;this.closest('.check-label').classList.toggle('is-checked',this.checked);autosave();renderSB();"><span class="check-box" aria-hidden="true"></span><span class="chk-name">CB</span> <span class="chk-pts">+3</span>
          </label>
          <label class="check-label item-check${t.bonusItem ? " is-checked" : ""}">
            <input type="checkbox" class="check-input" id="bi${i}" aria-label="Bonus +5" ${t.bonusItem ? "checked" : ""} onchange="gameState.teams[${i}].bonusItem=this.checked;this.closest('.check-label').classList.toggle('is-checked',this.checked);autosave();renderSB();"><span class="check-box" aria-hidden="true"></span><span class="chk-name"><span class="lbl-full">Bonus</span><span class="lbl-short" aria-hidden="true">BON</span><span class="lbl-min" aria-hidden="true">B</span></span> <span class="chk-pts">+5</span>
          </label>
        </div>
      </div>
      <div class="team-guess-cell${!t.paused && (t.scoreGuess === "" || t.scoreGuess == null) ? " guess-missing" : ""}"><label>Guess?</label><input type="number" aria-label="Team ${i + 1} final score guess, 1 to ${guessMax}" min="1" max="${guessMax}" value="${t.scoreGuess !== "" ? t.scoreGuess : ""}" placeholder="1-${guessMax}" onchange="setGuess(${i},this)">${t.scoreGuess === "" || t.scoreGuess == null ? `<span class="guess-warn" role="img" aria-label="Score guess required" title="Score guess required">${ICON_ALERT}</span>` : ""}</div>
      ${
        showAdj
          ? `<div class="adj-wrap">
        <button class="adj-chip${adj !== 0 ? " adj-active" : ""}" onclick="toggleAdj(${i})" title="${adj !== 0 ? "Adj: " + (adj > 0 ? "+" : "") + adj + ` \u2014 ${tapWord()} to edit` : "Manual point adjustment"}">${adj !== 0 ? (adj > 0 ? "+" + adj : adj) : "\u00B1"}</button>
        ${adjOpen ? `<div class="adj-stepper"><button onclick="adjPts(${i},-1)" aria-label="Decrease point adjustment">\u2212</button><span class="adj-val${adj > 0 ? " pos" : adj < 0 ? " neg" : ""}">${adj > 0 ? "+" + adj : adj}</span><button onclick="adjPts(${i},1)" aria-label="Increase point adjustment">+</button></div>` : ""}
      </div>`
          : ""
      }
      <div class="remove-team"><button class="pause-team${t.paused ? " is-on" : ""}" aria-pressed="${t.paused ? "true" : "false"}" onclick="togglePause(${i})" title="${t.paused ? "Resume team" : "Pause team (keeps them in the report)"}" aria-label="${t.paused ? "Resume" : "Pause"} team ${i + 1}">${PAUSE_ICON_SVG}</button></div>
      <div class="remove-team remove-team-corner"><button onclick="removeTeam(${i})" title="Remove team" aria-label="Remove team ${i + 1}">${ICON_TRASH}</button></div>
    </div>`;
  });
  if (gameState.teams.length < MAX_TEAMS)
    h += `<button class="btn" id="addTeamBtn" onclick="addTeamAndFocus()"><span class="add-plus" aria-hidden="true">+</span> Add Team</button>`;
  else
    h += `<p class="fr-note">${MAX_TEAMS}-team max reached — remove a team to add another.</p>`;
  h += `</div></div>`;
  cut();

  for (let ri = 0; ri < roundCount(); ri++) {
    const rn = ri + 1,
      rp = roundProgress(ri),
      rComplete = rp.total > 0 && rp.done === rp.total;
    let rpBadge = "";
    if (rp.total > 0) {
      if (rComplete)
        rpBadge = `<span class="round-badge rb-done">${ICON_DONE} Done</span>`;
      else if (rp.done > 0)
        rpBadge =
          '<span class="round-badge rb-partial">' +
          (rp.total - rp.done) +
          " left</span>";
    }
    h += `<div class="section ${collapsedSections.has("sec-r" + rn) ? "collapsed" : ""} ${rComplete ? "round-complete" : ""}" id="sec-r${rn}"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-r${rn}')"><span class="chevron">▼</span><h2><span>${roundTitle(ri)}</span>${rpBadge}<span class="round-break"></span>${isRivals() ? "" : `<span class="round-label ${ROUND_COLORS[ri]} round-wager-label">Wagers: ${roundWagers(ri).join(", ")}</span>`}</h2></div><div class="section-body">`;
    // A folded round's rows are not built: with a big roster they are most of the page, and every
    // tap would redraw them unseen. toggleSection() builds them just before opening one.
    if (collapsedSections.has("sec-r" + rn) && buildFolded !== "sec-r" + rn) {
      h += `</div></div>`;
      cut();
      continue;
    }
    for (let qi = 0; qi < 4; qi++) h += renderWQ(ri, qi);
    const wt = roundWagerType(ri);
    if (wt === "wager1" || wt === "wager3")
      h += renderStandings(wt) + renderSpecialWager(wt);
    else if (wt === "halftime")
      h += renderStandings("halftime") + renderHT() + renderStaffThanks();
    else if (wt === "final") h += renderStandings("final") + renderFW();
    if (hasBonusQ(ri)) h += renderBQ(ri);
    if (ri < roundCount() - 1) h += renderBanter("round", "rbot-" + ri, {}); // outro after every round except the last
    h += `</div></div>`;
    cut();
  }

  h += `<div class="section ${collapsedSections.has("sec-final") ? "collapsed" : ""}" id="sec-final"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-final')"><span class="chevron">▼</span><h2>${ICON_FLAG} Final Results</h2></div><div class="section-body">${renderFinalResults()}</div></div>`;
  cut();

  h += `<div class="section ${collapsedSections.has("sec-craftprize") ? "collapsed" : ""}" id="sec-craftprize"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-craftprize')"><span class="chevron">\u25BC</span><h2>${ICON_BEER} Craft Prize Drawing</h2></div><div class="section-body">${renderCraftPrizeBlock()}</div></div>`;
  cut();

  h += `<div class="section ${collapsedSections.has("sec-export") ? "collapsed" : ""}" id="sec-export"><div class="section-header" role="button" tabindex="0" onclick="toggleSection('sec-export')"><span class="chevron">▼</span><h2>${ICON_PLANE} Game Confirmation</h2></div><div class="section-body">
    <div class="finish-card" id="finishChecklist">${finishChecklistHtml()}</div>
    <div class="export-prompt" id="exportPrompt"><p>Clear the Scoresheet and start a new game?</p><div class="export-prompt-btns"><button class="btn btn-accent" onclick="clearAfterExport();">Yes</button><button class="btn export-prompt-no" onclick="document.getElementById('exportPrompt').classList.remove('show');">No</button></div></div>
    <div style="margin-top:14px;text-align:center;"><button class="btn btn-danger" onclick="confirmClearSession()">${ICON_TRASH} Clear Session</button></div>
  </div></div>`;
  cut();
  h = parts.join("");

  // Skipping the write when nothing actually changed avoids a full reparse+repaint of the
  // entire left column on a render that turns out to be a no-op (e.g. two renderAll() calls
  // back to back from the same event, or a re-render triggered by something that doesn't
  // affect this section's markup). Compared against a cached copy of the last string actually
  // ASSIGNED (lastRenderedLeftHTML), not against m.innerHTML read back from the DOM — the
  // getter re-serializes the live tree, which is not guaranteed byte-identical to the template
  // string that produced it (attribute-order/quoting normalization, form controls' live
  // value/checked/selected state reflecting back differently than the HTML that set them,
  // etc.), so comparing against it would almost never actually match and this would never skip
  // anything. Harmless either way for the anchor/scroll-restore logic below: identical content
  // means the anchor's rect can't have moved, so pinAnchor() below measures a delta of ~0 and
  // writes nothing.
  if (h !== lastRenderedLeftHTML) {
    // A redraw swaps in fresh headers without .is-stuck, which re-arrives ~120ms later: until then the
    // pinned header is a different height (and animates between them), so the page below it moved up.
    // Carry the class over to the new header at the same position, before anything is measured.
    const headSel = ":is(.q-header, .sw-header, #sec-teams > .section-header)";
    const stuckIdx = [];
    m.querySelectorAll(headSel).forEach((hd, i) => hd.classList.contains("is-stuck") && stuckIdx.push(i));
    const headCount = m.querySelectorAll(headSel).length;
    patchPaneSections(m, parts, lastRenderedLeftParts, h, keepId);
    if (stuckIdx.length) {
      const heads = m.querySelectorAll(headSel);
      if (heads.length === headCount) stuckIdx.forEach((i) => heads[i].classList.add("is-stuck"));
    }
    lastRenderedLeftHTML = h;
    lastRenderedLeftParts = parts;
  }
  // Keeps --mini-progress-h in sync with .mini-progress's real rendered height, the same way
  // --header-h/--mobile-dock-h already are elsewhere — used by .section/.question-block/
  // .special-section's scroll-margin-top (styles.css) so jumpToSection/jumpToFirstUnanswered
  // never lands a target underneath this bar, which is sticky wherever it scrolls to. A plain
  // measurement here (not a ResizeObserver) is enough: .mini-progress is this function's own
  // markup, entirely replaced on every call, so this already re-measures it exactly when its
  // content (and so its height) can actually change.
  document.documentElement.style.setProperty(
    "--mini-progress-h",
    (m.querySelector(".mini-progress")?.offsetHeight || 0) + "px",
  );
  const anchorEl =
    anchorBefore === undefined ? null : m.querySelector(anchorSel);
  // Puts the anchor back at the exact on-screen offset it had before the re-render. Reading
  // getBoundingClientRect() here forces layout, so the comparison is against fully settled
  // post-render geometry rather than a stale guess. Whatever the difference is — content above
  // changing height, a badge rewrapping, rows re-sorting — it gets subtracted straight out of
  // the scroll position, so the anchor cannot visually move. Returns nothing and does nothing
  // when there's no anchor; callers fall back to the raw sy/wy restore below.
  const pinAnchor = () => {
    if (!anchorEl) return false;
    const delta = anchorEl.getBoundingClientRect().top - anchorBefore;
    // Sub-pixel noise is not worth a scroll write (and writing it back can itself round the
    // other way, which is how a "correction" turns into a slow drift over many taps).
    if (Math.abs(delta) < 0.5) return true;
    // Apply to whichever scroller can actually absorb it: #mainContent owns the scroll on
    // desktop, the window does on mobile. Taking the container's real applied movement (rather
    // than assuming it took the whole delta) means hitting its top/bottom clamp just passes the
    // remainder on to the window instead of silently dropping it.
    const prev = m.scrollTop;
    m.scrollTop = prev + delta;
    const rest = delta - (m.scrollTop - prev);
    if (Math.abs(rest) >= 0.5) window.scrollBy(0, rest);
    return true;
  };
  // Restore synchronously so the browser never paints a frame at the wrong offset. (Both
  // branches force layout while JS is still running, so no jump is ever visible.)
  if (!pinAnchor()) {
    m.scrollTop = sy;
    if (wy) window.scrollTo(0, wy);
  }
  // Re-assert after layout settles (fonts/container-queries) — same target, so no visible motion.
  // Batched with renderSB()'s own reassert (see scheduleScrollReassert) rather than each
  // scheduling its own requestAnimationFrame.
  scheduleScrollReassert(() => {
    if (!pinAnchor()) {
      m.scrollTop = sy;
      if (wy) window.scrollTo(0, wy);
    }
  });
}

// ============================================================================
// SECTION: NAVIGATION HELPERS: jump to a section or the first unanswered question, mini progress bar
// These power the keyboard shortcuts (N, 1-4, F) and the sticky progress bar.
// ============================================================================
// Which round the host is presumably actively working on: the first one that isn't fully
// scored yet. Based on scoring state, not scroll position — so it reads the same regardless
// of where in the page the host has scrolled to (e.g. up to check Teams, or ahead to Final
// Results), which is simpler and more useful than trying to detect "what's on screen".
function currentProgressSummary() {
  if (!gameState.teams.length) return null;
  for (let ri = 0; ri < roundCount(); ri++) {
    const rp = roundProgress(ri);
    if (rp.done < rp.total) return { ri, done: rp.done, total: rp.total };
  }
  // Complete: carry the game-wide total rather than the 0/0 this used to return, so the
  // finished bar can show the same scored/total figure the per-round bar was showing a
  // moment earlier instead of jumping to a sentence.
  let all = 0;
  for (let ri = 0; ri < roundCount(); ri++) all += roundProgress(ri).total;
  return { ri: null, done: all, total: all };
}
// Shared by jumpToSection/jumpToFirstUnanswered below: scrolls to whatever matches selector.
// It used to also ring the target with a .jump-pulse cyan box-shadow that beat twice over 4.4s.
// That is gone at the host's request, along with its CSS: the smooth scroll itself already
// shows where the jump landed — you watch it arrive — so the ring was restating something the
// motion had just said, and it kept going for seconds after the host had started reading the
// row it pointed at. requestAnimationFrame stays: the callers re-render first, so the element
// this looks up does not exist until after that render.
function scrollToJumpTarget(selector) {
  requestAnimationFrame(() => {
    const el = document.querySelector(selector);
    if (!el) return;
    el.scrollIntoView({ behavior: smoothBehavior(), block: "start" });
  });
}
// The one folded section renderLeft() should build anyway (see buildSectionBody).
var buildFolded = null;
// Draws a folded round's rows while it is still closed, so there is something to slide open.
function buildSectionBody(id) {
  const body = document.getElementById(id)?.querySelector(":scope > .section-body");
  if (!body || body.childElementCount) return;
  buildFolded = id;
  renderLeft();
  buildFolded = null;
}
function jumpToSection(id) {
  collapsedSections.delete(id);
  renderAll();
  scrollToJumpTarget("#" + id);
}
// One round's scorable items in the order they're drawn (Q1-4, then the Halftime/Final Wager on
// round 2/4 or the Bonus Question on round 1/3), each with how many active teams are scored.
function roundItems(ri) {
  const teams = gameState.teams.map((_, ti) => ti).filter((ti) => !isPaused(ti));
  const item = (name, target, folds, key, scored, long = name) => {
    const missing = teams.filter((ti) => !scored(ti));
    return { ri, name, long, target, folds, key, missing, done: teams.length - missing.length };
  };
  const items = [0, 1, 2, 3].map((qi) =>
    item("Q" + (qi + 1), "#qblock-" + ri + "-" + qi, collapsedQuestions, ri + "-" + qi, (ti) => isAnswered(gameState.rounds[ri].questions[qi][ti]))
  );
  const type = roundWagerType(ri);
  if (type) {
    const store = wagerStore(type);
    const long = (type === "final" ? "Final" : "Halftime") + " Wager";
    items.push(item("Wager", "#swblock-" + type, collapsedSpecialWagers, type, (ti) => wagerDone(store[ti]), long));
  }
  if (hasBonusQ(ri))
    items.push(item("Bonus", "#bqblock-" + ri, collapsedBonusQuestions, "b" + ri, (ti) => gameState.rounds[ri].bonus[ti] != null));
  return items;
}
// Expands the round and the item's own block, then lands on the TOP of that block (its "X left"
// badge included) rather than a team's row inside it — .question-block/.special-section's
// scroll-margin-top (styles.css) keeps the badge clear of the sticky header.
function jumpToItem(item) {
  item.folds.delete(item.key);
  collapsedSections.delete("sec-r" + (item.ri + 1));
  renderAll();
  scrollToJumpTarget(item.target);
}
// The N key: the first item in the current round that any team still needs a score on.
function jumpToFirstUnanswered() {
  const s = currentProgressSummary();
  if (!s || s.ri == null) return jumpToSection("sec-final");
  const item = roundItems(s.ri).find((i) => i.done < activeTeamCount());
  if (item) jumpToItem(item);
  else jumpToSection("sec-r" + (s.ri + 1));
}
// Where the mini progress bar goes, and so what it names. In order: the furthest item with any
// score, if teams are still missing from it (the one in progress); else the first item no team is
// scored on; else the latest item still missing a score. A team that joins late leaves earlier
// questions partly scored, and those must not pull the host back to Round 1.
function progressBarTarget() {
  const n = activeTeamCount();
  const all = Array.from({ length: roundCount() }, (_, ri) => roundItems(ri)).flat();
  const current = all.findLast((i) => i.done);
  if (current && current.done < n) return current;
  const open = all.filter((i) => i.done < n);
  return open.find((i) => !i.done) || open[open.length - 1];
}
function jumpFromProgressBar() {
  closeProgressMenu();
  const item = progressBarTarget();
  if (item) jumpToItem(item);
  else jumpToSection("sec-final");
}
// What the bar's drop-down offers: where a tap on the bar goes, then the first item nobody is
// scored on, then every item only some teams are scored on. Fewer than two means no drop-down.
function progressOptions() {
  const target = progressBarTarget();
  if (!target) return [];
  const all = Array.from({ length: roundCount() }, (_, ri) => roundItems(ri)).flat();
  const open = all.filter((i) => i.missing.length);
  const key = (i) => i.target;
  const blank = open.find((i) => !i.done);
  const list = [target, ...(blank ? [blank] : []), ...open.filter((i) => i.done)];
  const current = all.findLast((i) => i.done);
  return [...new Map(list.map((i) => [key(i), i])).values()].map((i) => ({
    ...i,
    tag: !i.done && blank && key(i) === key(blank) ? "Next" : current && key(i) === key(current) ? "In progress" : "",
  }));
}
function progressWhy(item) {
  if (!item.done) return "Nobody scored yet";
  const n = item.missing.length;
  if (n > 2) return `${item.done} of ${item.done + n} teams scored`;
  return `${n} team${n === 1 ? "" : "s"} missing: ${item.missing.map((ti) => esc(teamLabel(ti))).join(", ")}`;
}
// Filled when opened, so team names are only gathered when the host asks for them.
function toggleProgressMenu(btn) {
  const menu = btn.parentElement.querySelector(".mp-menu");
  if (!menu.hidden) return closeProgressMenu();
  menu.innerHTML = progressOptions()
    .map(
      (o, i) => `<button type="button" class="mp-item" onclick="jumpToProgressOption(${i})">
      <span><span class="mp-where">Round ${o.ri + 1} · ${o.long}</span><span class="mp-why">${progressWhy(o)}</span></span>
      <span class="mp-tag">${o.tag}</span></button>`,
    )
    .join("");
  menu.hidden = false;
  btn.setAttribute("aria-expanded", "true");
}
// Returns true if a drop-down was open. Also empties it: a redraw that leaves the bar's markup
// unchanged keeps the same elements, open drop-down included.
function closeProgressMenu() {
  const menu = document.querySelector(".mp-menu:not([hidden])");
  if (!menu) return false;
  menu.hidden = true;
  menu.innerHTML = "";
  menu.parentElement.querySelector(".mp-pick").setAttribute("aria-expanded", "false");
  return true;
}
function jumpToProgressOption(i) {
  const item = progressOptions()[i];
  closeProgressMenu();
  if (item) jumpToItem(item);
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".mini-progress")) closeProgressMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const pick = document.querySelector(".mp-pick[aria-expanded='true']");
  if (closeProgressMenu()) pick.focus();
});
// visible: false renders the exact same markup the real, scored-at-least-once state uses (never
// a guessed/simplified placeholder) but with the .mp-pending class, which visibility:hidden's
// the whole thing while still letting it claim its real layout height — see the call site in
// renderLeft() for why. visibility:hidden also drops it out of tab order/the accessibility tree
// on its own, so no extra aria-hidden/tabindex handling is needed for the pending state.
function renderMiniProgress(visible) {
  // Off by default (Settings > Advanced > Game Progress Bar). Rendering nothing also zeroes
  // --mini-progress-h, so the pinned sort rows slide up to sit right under the page header.
  if (!loadPrefs().showProgressBar) return "";
  const s = currentProgressSummary();
  if (!s) return "";
  const pendingCls = visible ? "" : " mp-pending";
  if (s.ri == null) {
    return `<div class="mini-progress mp-complete${pendingCls}" role="button" tabindex="0" onclick="jumpToSection('sec-final')">
      <span class="mp-label">${ICON_DONE} ${s.done}/${s.total} 100% - Jump to Final Results</span>
    </div>`;
  }
  const next = progressBarTarget(),
    ri = next ? next.ri : s.ri,
    rp = roundProgress(ri);
  const pct = rp.total ? Math.round((rp.done / rp.total) * 100) : 0;
  const label = `Round ${ri + 1}${next ? " · " + next.name : ""}`;
  const round =
    progressOptions().length > 1
      ? `<button type="button" class="mp-round mp-pick ${ROUND_COLORS[ri]}" aria-expanded="false" aria-label="${label}, choose where to jump" onclick="event.stopPropagation(); toggleProgressMenu(this)">${label} <span aria-hidden="true">▾</span></button>`
      : `<span class="mp-round ${ROUND_COLORS[ri]}">${label}</span>`;
  // A click anywhere on the bar jumps; .mp-go is the same thing for the keyboard.
  return `<div class="mini-progress${pendingCls}" onclick="jumpFromProgressBar()">
    ${round}
    <button type="button" class="mp-go" aria-label="Jump to ${label}, ${rp.done} of ${rp.total} scored">
      <span class="mp-count">${rp.done}/${rp.total} scored</span>
      <span class="mp-bar"><span class="mp-fill" style="width:${pct}%"></span></span>
      <span class="mp-pct">${pct}%</span>
    </button>
    <div class="mp-menu" hidden onclick="event.stopPropagation()"></div>
  </div>`;
}
// Per-question sort buttons (A-Z / Sort / Reset) sit in a sticky row at the top of the question
// body, so they stay reachable while scrolling a long team list.
// Inside the A-Z button: the drawn A-Z-with-arrow pictograph (arrow flips for Z-A), or in Emoji mode
// the arrow emoji plus the text, since there is no A-Z emoji. The aria-label names the state.
// No-guess sort button face: arrow on the left (down = teams missing a guess first, up = last), then a "?".
function noGuessBtnInner(state) {
  if (loadPrefs().iconStyle === "emoji")
    return `${state === "first" ? ICON_ARROW_DOWN : state === "last" ? ICON_ARROW_UP : ""}<span class="qa-text">No guess</span>`;
  const arrow =
    state === "first"
      ? '<path d="M5 5v13"/><path d="m2 15 3 3 3-3"/>'
      : state === "last"
        ? '<path d="M5 18V5"/><path d="m2 8 3-3 3 3"/>'
        : "";
  return `<svg class="icon-ui" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${arrow}<path d="M12 9a3.5 3.5 0 1 1 5.3 3c-.8.5-1.3 1-1.3 2"/><path d="M16 18h.01"/></svg><span class="btn-label">No guess</span>`;
}
function alphaBtnInner(state) {
  if (loadPrefs().iconStyle === "emoji")
    return `${state === "az" ? ICON_ARROW_DOWN : state === "za" ? ICON_ARROW_UP : ""}<span class="qa-text">${state === "za" ? "Z-A" : "A-Z"}</span>`;
  return `${state === "za" ? ICON_AZ_UP_PICT : ICON_AZ_DOWN_PICT}<span class="btn-label">${state === "za" ? "Z-A" : "A-Z"}</span>`;
}
function renderQStatsRow(s, unit = "") {
  if (!s.done) return "";
  return `<span class="q-stats-row">
    <span class="q-stat q-stat-correct">${CHECK_ICON_SVG} ${s.correct}/${s.done}${unit} (${s.correctPct}%)</span>
    <span class="q-stat q-stat-incorrect">${ICON_INCORRECT} ${s.incorrect}/${s.done}${unit} (${s.incorrectPct}%)</span>
  </span>`;
}

