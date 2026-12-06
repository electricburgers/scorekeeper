/* ==========================================================================
   js/score-actions.js — SCORE-CHANGING ACTIONS, VALIDATION, SETTERS

   The functions your clicks end up in: cycleW cycles a team's wager button, markAll does the
   whole table at once, adjPts is a manual +/- fix. canScore() keeps scoring locked until Event
   Details are filled in. setB / setHW / setFW ... record a bonus pick, a wager and its result.

   Split out of js/app.js, byte for byte: nothing in here was rewritten. Like every file in this
   app it is a classic <script> (no import/export), so everything below shares one global scope
   with the other files. Nothing here runs anything at load time except the few event listeners
   noted inline, which only register handlers. js/app.js, loaded after this, owns the startup.
   ========================================================================== */

// ============================================================================
// SECTION: SCORE-CHANGING ACTIONS: the functions your clicks end up in
// cycleW cycles a team's wager button (unscored -> correct -> incorrect -> cleared); markAll does the whole table at once; adjPts is a manual +/- fix.
// ============================================================================
function cycleW(ri, qi, ti, w) {
  if (!canScore()) return;
  if (questionLocked(ri, qi)) return showToast(questionLockedMessage(ri, qi));
  const q = gameState.rounds[ri].questions[qi];
  let a = q[ti] || {};
  if (a.noAnswer) a = {}; // scoring the team normally replaces No answer
  if (a.wager === w) {
    // same wager re-clicked: correct -> incorrect -> fully cleared (remove the slot entirely)
    if (a.correct === true) a.correct = false;
    else delete q[ti];
  } else {
    // blocked duplicate returns without ever creating an empty slot
    if (usedW(ti, ri).find((u) => u.wager === w && u.qi !== qi)) return;
    a.wager = w;
    a.correct = true;
    q[ti] = a;
  }
  // Say what just happened. The row updates visually, but focus never moves, so without this a
  // screen-reader user gets nothing back from the tap that just scored a team.
  const now = q[ti];
  announce(
    !now
      ? `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1} cleared`
      : `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1}, wager ${now.wager}, ${now.correct ? "correct, plus " + now.wager : "incorrect, 0"} points. Total ${grandTotal(ti)}`,
  );
  const wasBeer = beerRoundToasted.has(ri + "-" + qi);
  lastAction = { ri, qi, ti };
  gameState.gameStarted = true;
  autosave();
  // Check beer round BEFORE re-render so we can set beer flash context
  const nowBeer = isBeerRound(ri, qi);
  if (nowBeer && !wasBeer) {
    lastAction.beerRound = true;
  }
  renderAll();
  checkBeerRound(ri, qi);
  setTimeout(() => {
    lastAction = null;
  }, 900);
}
// Rivals Q1-4: set the survey place a team's answer landed on. Tapping the selected place again
// clears it (a place is a single choice, so there is no correct -> incorrect -> clear cycle).
function setPlace(ri, qi, ti, place) {
  if (!canScore()) return;
  if (questionLocked(ri, qi)) return showToast(questionLockedMessage(ri, qi));
  const q = gameState.rounds[ri].questions[qi];
  if (q[ti] && q[ti].place === place) delete q[ti];
  else q[ti] = { place };
  const now = q[ti];
  announce(
    !now
      ? `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1} cleared`
      : `${teamLabel(ti)}, round ${ri + 1} question ${qi + 1}, ${now.place ? "number " + now.place + ", plus " + RIVALS_PLACE_POINTS[now.place] : "not in the top 3, 0"} points. Total ${grandTotal(ti)}`,
  );
  lastAction = { ri, qi, ti };
  gameState.gameStarted = true;
  autosave();
  renderAll();
  setTimeout(() => {
    lastAction = null;
  }, 900);
}
function markAll(ri, qi, correct) {
  if (!canScore()) return;
  announce(
    `All wagered teams marked ${correct ? "correct" : "incorrect"} for round ${ri + 1} question ${qi + 1}`,
  );
  const wasBeer = beerRoundToasted.has(ri + "-" + qi);
  gameState.teams.forEach((_, ti) => {
    const a = gameState.rounds[ri].questions[qi][ti];
    if (a && a.wager !== undefined) a.correct = correct;
  });
  lastAction = null;
  gameState.gameStarted = true;
  autosave();
  renderAll();
  if (correct && !wasBeer) checkBeerRound(ri, qi);
}

// ============================================================================
// SECTION: VALIDATION + canScore(): scoring stays locked until Event Details are filled in properly
// isQuizIdValid / isLocationValid / isHostNameValid feed the red 'required' labels.
// ============================================================================
// Accepts 1-5 letters, optional dash, 1-4 digits (e.g. "AB-123", "ABCDE1234").
function isQuizIdValid(v) {
  const s = (v || "").trim();
  return /^[A-Za-z]{1,5}-?\d{1,4}$/.test(s);
}
// Required-ness is just "something's in the field" — deliberately separate from isQuizIdValid
// so the format hint stays advisory-only and doesn't start blocking scoring on its own.
function isQuizIdEntered(v) {
  return !!(v || "").trim();
}
function isLocationValid(v) {
  return !!(v || "").trim();
}
function isHostNameValid(v) {
  return !!(v || "").trim();
}

// Guard: before the very first scoring action, a Quiz ID, Host Name, and Location must all be
// entered, and every team must have a guess. Quiz ID's format is still free-entry — it just
// has to be non-empty, not match any particular pattern. After the game has started once,
// this check is bypassed.
function canScore() {
  if (gameState.gameStarted) return true;
  // Each blocked case says why in a toast with a shrinking timer bar (not a modal), opens the
  // section where the host can fix it, and scrolls there.
  const block = (msg, secId, rerender) => {
    showToast(msg, 7000);
    const sec = document.getElementById(secId);
    if (sec) {
      if (sec.classList.contains("collapsed")) sec.classList.remove("collapsed");
      sec.scrollIntoView({ behavior: smoothBehavior(), block: "start" });
    }
    if (rerender) renderLeft();
    return false;
  };
  // Required means entered, not "matches the pattern" — Quiz ID's format hint stays purely
  // advisory (v16.41), so a value that just doesn't look typical still satisfies this gate.
  if (!isQuizIdEntered(gameState.meta.quizId))
    return block("Scoring is locked: enter a Quiz ID in Event Details first.", "sec-meta", true);
  if (isTheme() && !(gameState.meta.themeName || "").trim())
    return block("Scoring is locked: enter a Theme Name in Event Details first.", "sec-meta", true);
  if (!isHostNameValid(gameState.meta.hostName))
    return block("Scoring is locked: enter a Host Name in Event Details first.", "sec-meta", true);
  if (!isLocationValid(gameState.meta.location))
    return block("Scoring is locked: enter a Location in Event Details first.", "sec-meta", true);
  const missing = gameState.teams.reduce((acc, t, i) => {
    if (!t.paused && (t.scoreGuess === "" || t.scoreGuess == null))
      acc.push(t.name || "Team " + (i + 1));
    return acc;
  }, []);
  if (missing.length === 0) return true;
  return block(
    "Scoring is locked until every team has a score guess.\nMissing guess:\u00a0" + missing.join(", "),
    "sec-teams",
    false,
  );
}

// ============================================================================
// SECTION: BONUS / WAGER SETTERS: record a team's bonus pick, wager amount and whether it was correct
// setHW/setHC = halftime wager/correct, setW1/setC1 and setW3/setC3 = Q5 wagers, setFW/setFC = final wager/correct.
// ============================================================================
function setB(ri, ti, v) {
  if (!canScore()) return;
  if (bonusLocked(ri)) return showToast(bonusLockedMessage(ri));
  const none = bonusNoAnswer(ri, ti);
  if (gameState.rounds[ri].bonusNone) delete gameState.rounds[ri].bonusNone[ti];
  // Tapping 0 on a No answer Bonus scores a real 0 (it is not "the same value again", so it must not clear)
  const cur = none ? undefined : gameState.rounds[ri].bonus[ti];
  if (cur === v) {
    delete gameState.rounds[ri].bonus[ti];
    announce(`${teamLabel(ti)}, round ${ri + 1} bonus cleared`);
  } else {
    gameState.rounds[ri].bonus[ti] = v;
    announce(
      `${teamLabel(ti)}, round ${ri + 1} bonus, ${v} of 4 correct, plus ${v * 5} points`,
    );
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function clearB(ri, ti) {
  delete gameState.rounds[ri].bonus[ti];
  if (gameState.rounds[ri].bonusNone) delete gameState.rounds[ri].bonusNone[ti];
  autosave();
  renderAll();
}
function specialLocked(type) {
  const ri = roundWagerTypeIndex(type);
  return ri >= 0 && bonusLocked(ri, type);
}
function setHW(ti, v) {
  if (!canScore()) return;
  if (specialLocked("halftime")) return showToast(bonusLockedMessage(roundWagerTypeIndex("halftime")));
  if (!gameState.halftime[ti]) gameState.halftime[ti] = {};
  delete gameState.halftime[ti].noAnswer;
  if (("" + v).trim() === "") {
    delete gameState.halftime[ti].wager;
  } else {
    gameState.halftime[ti].wager = Math.max(1, Math.min(10, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setHC(ti, v) {
  if (!canScore()) return;
  if (specialLocked("halftime")) return showToast(bonusLockedMessage(roundWagerTypeIndex("halftime")));
  const d = gameState.halftime[ti];
  if (!d || d.wager == null || d.wager === "") return;
  /* need a wager first */ const c = d.correct;
  if (c === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
// Theme Night's Round 1 Q5 wager (cap 5) — same shape as setHW/setHC, own store.
function setW1(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager1")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager1")));
  if (!gameState.wager1[ti]) gameState.wager1[ti] = {};
  delete gameState.wager1[ti].noAnswer;
  if (("" + v).trim() === "") {
    delete gameState.wager1[ti].wager;
  } else {
    gameState.wager1[ti].wager = Math.max(1, Math.min(5, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setC1(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager1")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager1")));
  const d = gameState.wager1[ti];
  if (!d || d.wager == null || d.wager === "") return;
  if (d.correct === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
// Name That Tune's Round 3 Q5 wager (cap 15) - same shape again, own store.
function setW3(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager3")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager3")));
  if (!gameState.wager3[ti]) gameState.wager3[ti] = {};
  delete gameState.wager3[ti].noAnswer;
  if (("" + v).trim() === "") {
    delete gameState.wager3[ti].wager;
  } else {
    gameState.wager3[ti].wager = Math.max(1, Math.min(15, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setC3(ti, v) {
  if (!canScore()) return;
  if (specialLocked("wager3")) return showToast(bonusLockedMessage(roundWagerTypeIndex("wager3")));
  const d = gameState.wager3[ti];
  if (!d || d.wager == null || d.wager === "") return;
  if (d.correct === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setFW(ti, v) {
  if (!canScore()) return;
  if (specialLocked("final")) return showToast(bonusLockedMessage(roundWagerTypeIndex("final")));
  if (!gameState.finalWager[ti]) gameState.finalWager[ti] = {};
  delete gameState.finalWager[ti].noAnswer;
  if (("" + v).trim() === "") {
    delete gameState.finalWager[ti].wager;
  } else {
    gameState.finalWager[ti].wager = Math.max(1, Math.min(20, +v || 1));
  }
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function setFC(ti, v) {
  if (!canScore()) return;
  if (specialLocked("final")) return showToast(bonusLockedMessage(roundWagerTypeIndex("final")));
  const d = gameState.finalWager[ti];
  if (!d || d.wager == null || d.wager === "") return;
  /* need a wager first */ const c = d.correct;
  if (c === v) delete d.correct;
  else d.correct = v;
  gameState.gameStarted = true;
  autosave();
  renderAll();
}

// ============================================================================
// SECTION: NO ANSWER: a team that sat a question out scores 0 with no wager
// Opened from the menu under a team's name (see "NO ANSWER MENU" in js/question-render.js). Tapping
// it again clears it; scoring the team normally replaces it. Same guards and toasts as the setters above.
// ============================================================================
function finishNoAnswer(ti, label, now) {
  taMenuKey = null;
  announce(`${teamLabel(ti)}, ${label} ${now ? "marked no answer, 0 points" : "no answer cleared"}. Total ${grandTotal(ti)}`);
  gameState.gameStarted = true;
  autosave();
  renderAll();
}
function toggleNoAnswer(ri, qi, ti) {
  if (!canScore()) return;
  if (questionLocked(ri, qi)) return showToast(questionLockedMessage(ri, qi));
  const q = gameState.rounds[ri].questions[qi];
  const now = !(q[ti] && q[ti].noAnswer);
  if (now) q[ti] = { noAnswer: true };
  else delete q[ti];
  finishNoAnswer(ti, `round ${ri + 1} question ${qi + 1}`, now);
}
function toggleNoAnswerBonus(ri, ti) {
  if (!canScore()) return;
  if (bonusLocked(ri)) return showToast(bonusLockedMessage(ri));
  const r = gameState.rounds[ri];
  if (!r.bonusNone) r.bonusNone = {};
  const now = !bonusNoAnswer(ri, ti);
  if (now) {
    r.bonus[ti] = 0;
    r.bonusNone[ti] = true;
  } else {
    delete r.bonus[ti];
    delete r.bonusNone[ti];
  }
  finishNoAnswer(ti, `round ${ri + 1} bonus`, now);
}
function toggleNoAnswerSpecial(type, ti) {
  if (!canScore()) return;
  if (specialLocked(type)) return showToast(bonusLockedMessage(roundWagerTypeIndex(type)));
  const store = wagerStore(type);
  const now = !(store[ti] && store[ti].noAnswer);
  if (now) store[ti] = { noAnswer: true };
  else delete store[ti];
  finishNoAnswer(ti, "wager question", now);
}
document.addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    document.getElementById("confirmOverlay").classList.contains("show")
  )
    confirmDialogRespond(false);
});

