/* ==========================================================================
   js/dom-utils.js — SMALL DOM HELPERS used all over the app  (READ ME FIRST)

     - esc(s): escapes text for safe insertion into HTML strings. Anything a user typed (team
       names!) must go through esc() before it is placed in innerHTML, or it could inject HTML.
     - dl(blob, name): triggers a file download without ever replacing the app's tab.
     - toggleSection(id): collapse/expand a section while keeping the scroll position steady.
     - bindSheetDrag(): the swipe-up/swipe-down gesture for the mobile scores sheet.
     - tapWord(): "tap" for touch, "click" for a mouse or trackpad, for tooltips and the tutorial.
   ========================================================================== */
"use strict";

// Tooltips and the tutorial say "tap" or "click" to match what the host is using. The device's main
// pointer is the first guess; after that, whatever was used last wins, so a touchscreen laptop or
// an iPad with a trackpad follows the switch.
let touchInput = !!window.matchMedia?.("(pointer: coarse)").matches;
function tapWord() {
  return touchInput ? "tap" : "click";
}
function tapWordCap() {
  return touchInput ? "Tap" : "Click";
}
// Rewords tooltips already on screen. Whole phrases only, so a team name in a tooltip (Double Tap
// Brewing) is left alone. Nothing is re-rendered: that would drop the button being pressed.
const TAP_PHRASES =
  /(— |: )(?:click|tap)(?= (?:to|again) )|(\n)(?:Click|Tap)(?= for team options)|(Double-)(?:click|tap)(?= or press )/g;
function rewordTooltips() {
  document.querySelectorAll("[title]").forEach((el) => {
    const next = el.title.replace(TAP_PHRASES, (m, dash, line, dbl) =>
      line ? line + tapWordCap() : (dash || dbl) + tapWord(),
    );
    if (next !== el.title) el.title = next;
  });
}
function noteInputType(e) {
  if (!e.pointerType) return;
  const touch = e.pointerType !== "mouse"; // a stylus taps too
  if (touch === touchInput) return;
  touchInput = touch;
  rewordTooltips();
  document.dispatchEvent(new Event("inputtypechange"));
}
// pointerover comes before a mouse tooltip appears; pointerdown covers a press with no hover.
document.addEventListener("pointerover", noteInputType, true);
document.addEventListener("pointerdown", noteInputType, true);
// For the tooltips written into index.html.
rewordTooltips();

// Collapse/expand toggles below only flip a CSS class (no re-render), so the browser reflows
// in place — normally invisible. But if the collapse shrinks the page enough that the OLD
// scrollTop no longer fits, the browser silently clamps scrollTop to the new max, which reads
// as an odd jump to some unrelated spot rather than a smooth adjustment. Recording the toggled
// element's own viewport position before/after and correcting scrollTop by the same delta keeps
// it visually anchored either way — a real no-op in the common case, and a clean settle (instead
// of a random-feeling clamp) when the container did shrink out from under the old scroll offset.
function toggleClassPreserveScroll(scrollEl, anchorEl, mutate) {
  if (!scrollEl || !anchorEl) {
    mutate();
    return;
  }
  const before = anchorEl.getBoundingClientRect().top;
  mutate();
  const after = anchorEl.getBoundingClientRect().top;
  const delta = after - before;
  if (delta) scrollEl.scrollTop += delta;
}
// Toggles el's collapsed class `cls` and slides its body (a direct child matching bodySelector) shut or
// open. The class changes at once, so state, chevron and keyboard handling never wait on the animation;
// a closing body is just held visible until the slide ends. Instant with Reduce Motion, or where the
// browser has no element.animate().
const COLLAPSE_MS = 220;
function toggleCollapse(el, cls, bodySelector) {
  if (!el) return;
  const body = el.querySelector(":scope > " + bodySelector);
  // A second tap mid-slide: finish the first one off before measuring anything.
  if (body && body.endCollapse) body.endCollapse();
  // A body with a long roster (a 100-team night) is tens of thousands of nodes; animating its height re-lays
  // the whole page out every frame, which stutters on a tablet, so those toggle instantly.
  const big = !!body && body.childElementCount > 100;
  // 13-100 rows: animating height re-lays the page out every frame and stutters, so those use a wipe
  // (clip-path + opacity, both compositor-only) while the layout itself changes once, not per frame.
  const wipe = !!body && body.childElementCount > 12;
  const animate = !!body && !big && typeof body.animate === "function" && !prefersReducedMotion();
  const closing = !el.classList.contains(cls);
  const head = el.firstElementChild;
  const props = ["height", "paddingTop", "paddingBottom", "marginTop", "marginBottom"];
  const measure = () => {
    const cs = getComputedStyle(body);
    const box = { opacity: 1 };
    props.forEach((p) => (box[p] = cs[p]));
    box.height = body.getBoundingClientRect().height + "px";
    return { box, display: cs.display };
  };
  if (animate && wipe) {
    const display = getComputedStyle(body).display;
    toggleClassPreserveScroll(document.getElementById("mainContent"), el, () => {
      el.classList.toggle(cls);
      if (closing) body.style.display = display; // held visible until the wipe ends
    });
    const hid = { clipPath: "inset(0 0 100% 0)", opacity: 0 };
    const shown = { clipPath: "inset(0 0 0 0)", opacity: 1 };
    const anim = body.animate(closing ? [shown, hid] : [hid, shown], { duration: COLLAPSE_MS, easing: "ease", fill: "forwards" });
    body.endCollapse = () => {
      body.endCollapse = null;
      body.style.display = "";
      anim.cancel();
    };
    const done = body.endCollapse;
    anim.onfinish = () => {
      if (body.endCollapse === done) done();
    };
    return;
  }
  const open = animate && closing ? measure() : null;
  // A few headers change their bottom margin when collapsed; slide that along with the body.
  const headFrom = animate && head ? getComputedStyle(head).marginBottom : null;
  toggleClassPreserveScroll(document.getElementById("mainContent"), el, () => {
    el.classList.toggle(cls);
    if (open) body.style.display = open.display;
  });
  if (!animate) return;
  const full = (open || measure()).box;
  const shut = { opacity: 0 };
  props.forEach((p) => (shut[p] = "0px"));
  // "clip", not "hidden": hidden would move the sticky question headers while the slide runs.
  body.style.overflow = "clip";
  body.style.boxSizing = "border-box";
  body.style.minHeight = "0";
  const timing = { duration: COLLAPSE_MS, easing: "ease", fill: "forwards" };
  const running = [body.animate(closing ? [full, shut] : [shut, full], timing)];
  const headTo = head ? getComputedStyle(head).marginBottom : null;
  if (head && head !== body && headFrom !== headTo)
    running.push(head.animate([{ marginBottom: headFrom }, { marginBottom: headTo }], timing));
  body.endCollapse = () => {
    body.endCollapse = null;
    ["display", "overflow", "boxSizing", "minHeight"].forEach((p) => (body.style[p] = ""));
    running.forEach((a) => a.cancel());
  };
  const end = body.endCollapse;
  running[0].onfinish = () => {
    if (body.endCollapse === end) end();
  };
}
function toggleSection(id) {
  if (collapsedSections.has(id)) {
    buildSectionBody(id);
    collapsedSections.delete(id);
  } else collapsedSections.add(id);
  toggleCollapse(document.getElementById(id), "collapsed", ".section-body");
}
function dl(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  // The app's tab must never be replaced: a navigation reloads the page and loses in-memory state.
  // Browsers that honor `download` save the file and ignore the target. Any that don't (iOS Safari,
  // some in-app browsers) open the file in a new tab instead of over the running game.
  // v18.82 limited this to iOS because some Chrome setups show the PDF in a new tab rather than
  // only saving it; that is accepted now, since it still leaves the app's tab alone.
  a.target = "_blank";
  a.rel = "noopener";
  a.click();
}
// Escapes both quote kinds, so the result is safe inside a double- OR single-quoted attribute too.
function esc(s) {
  return s
    ? String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
    : "";
}

/* Re-render replaces whole subtrees via innerHTML on almost every tap. Browsers only
   recompute which element is "under the pointer" (and thus its :hover state / cursor) on an
   actual mousemove event — they don't re-run hit-testing just because the DOM changed. So if
   the mouse is sitting still when a click swaps in a brand-new element at that same spot, it
   can keep showing the default arrow until the mouse physically moves again. Tracking the last
   real pointer position and replaying a synthetic mousemove after each render forces the
   browser to re-evaluate hover/cursor immediately against the new DOM. */
let __lastPointerXY = null;
function refreshPointerHover() {
  if (!__lastPointerXY) return;
  const [x, y] = __lastPointerXY;
  const el = document.elementFromPoint(x, y);
  if (el)
    el.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      }),
    );
}

// BOTTOM SHEET DRAG — swipe the peek strip up to open the sheet, or swipe the open sheet's own
// grab handle down to close it, in addition to plain tapping either one. A small movement
// threshold tells a real swipe apart from a tap, and firing the toggle the instant that
// threshold is crossed (rather than waiting for release) makes it feel like a direct-manipulation
// drag instead of a delayed gesture recognizer.
let suppressNextSheetClick = false;
function bindSheetDrag(el, directionUp, onTrigger) {
  if (!el) return;
  let dragging = false,
    triggered = false,
    startY = 0;
  function onDown(e) {
    dragging = true;
    triggered = false;
    startY = e.touches ? e.touches[0].clientY : e.clientY;
  }
  function onMove(e) {
    if (!dragging || triggered) return;
    let y;
    if (e.touches) {
      if (!e.touches[0]) return; // touch already lifted
      y = e.touches[0].clientY;
    } else {
      if (typeof e.buttons !== "undefined" && e.buttons === 0) {
        onUp();
        return;
      }
      y = e.clientY;
    }
    const deltaY = y - startY;
    const crossed = directionUp ? deltaY < -10 : deltaY > 10;
    if (!crossed) return;
    triggered = true;
    dragging = false;
    // Fire the toggle FIRST, while the suppress flag is still false — onTrigger() calls
    // toggleSidebar() directly, and that function's own suppress-check would otherwise see the
    // flag we're about to set and swallow this very call, making the drag a no-op. Only AFTER
    // the real toggle has happened do we arm the flag, so the browser's own trailing 'click'
    // event (fired on release for elements with an onclick, like the peek strip) gets swallowed
    // instead of re-toggling right back.
    onTrigger();
    suppressNextSheetClick = true;
    // Safety net: some browsers suppress the synthetic click after a touch drag entirely
    // (rather than firing one for toggleSidebar to consume) — self-clear so a stuck flag
    // can't eat one unrelated future tap.
    setTimeout(() => {
      suppressNextSheetClick = false;
    }, 400);
  }
  function onUp() {
    dragging = false;
  }
  el.addEventListener("mousedown", onDown);
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
  el.addEventListener("touchstart", onDown, { passive: true });
  document.addEventListener("touchmove", onMove, { passive: true });
  document.addEventListener("touchend", onUp);
  document.addEventListener("touchcancel", onUp);
}