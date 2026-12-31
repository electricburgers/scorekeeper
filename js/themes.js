/* themes.js: the parts of the iOS 27 and Android looks that CSS can't do alone.
   Classic leaves <html> without a data-look attribute, so none of the theme CSS or motion here applies.
   applyLook() puts the saved look on the page; the rest turns real springs into CSS easing and animates what
   changed after each render. It never touches game data. */
"use strict";
(() => {
  const root = document.documentElement;
  
  const iosOn = () => root.dataset.look === "ios", droidOn = () => root.dataset.look === "android", on = () => iosOn() || droidOn();

  // Solve a spring (stiffness, damping ratio) once and hand it to CSS as a linear() curve.
  const spring = (k, z) => {
    const w = Math.sqrt(k), T = z < 1 ? 6.2 / (z * w) : 9 / w, pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = (T * i) / 40, d = w * Math.sqrt(Math.max(0, 1 - z * z));
      const x = z < 1 ? 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t)) : 1 - (1 + w * t) * Math.exp(-w * t);
      pts.push(i === 40 ? 1 : +x.toFixed(4));
    }
    return { easing: `linear(${pts})`, duration: Math.round(T * 1000) };
  };
  // iOS takes SwiftUI's duration and bounce; Android uses Material 3's published expressive motion values.
  const swift = (duration, bounce) => spring(((2 * Math.PI) / duration) ** 2, 1 - bounce);
  const SPRINGS = { ios: { FAST: swift(0.35, 0.42), MID: swift(0.46, 0.22) }, android: { FAST: spring(800, 0.6), MID: spring(380, 0.8) } };
  let { FAST, MID } = SPRINGS.ios;
  // The scalloped badge behind first place, and the running timer's wave.
  const cookie = Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * 2 * Math.PI, d = 46 + 4 * Math.cos(8 * t); return `${(50 + d * Math.sin(t)).toFixed(1)}% ${(50 - d * Math.cos(t)).toFixed(1)}%`; });
  root.style.setProperty("--cookie", `polygon(${cookie})`);
  root.style.setProperty("--wave", `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 10'%3E%3Cpath d='M-12 5C-8 9.5 -4 9.5 0 5S8 .5 12 5S20 9.5 24 5S32 .5 36 5' fill='none' stroke='%23000' stroke-width='3'/%3E%3C/svg%3E")`);
  const anim = (el, frames, s = MID, more) => el?.animate && on() && !prefersReducedMotion() && el.animate(frames, { ...s, ...more });

  // Called by applyPrefs() (js/settings.js) with the saved preferences.
  window.applyLook = (p) => {
    const look = SPRINGS[p.look] ? p.look : "classic";
    if (look === "classic") delete root.dataset.look;
    else {
      root.dataset.look = look;
      ({ FAST, MID } = SPRINGS[look]);
      for (const [k, v] of [["--sp-fast", FAST.easing], ["--sp-fast-d", FAST.duration + "ms"], ["--sp", MID.easing], ["--sp-d", MID.duration + "ms"]]) root.style.setProperty(k, v);
      root.style.setProperty("--g", p.glass);
      root.style.setProperty("--h", p.appHue);
      // The browser's bar matches --bg-primary, as sharedApplyTheme() does for Classic.
      const light = root.dataset.theme === "light";
      const bar = look === "ios" ? (light ? "#f2f2f7" : "#000000") : `oklch(${light ? ".965" : ".16"} .014 ${p.appHue})`;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar);
    }
    const mark = (sel, chosen) => document.querySelectorAll(sel).forEach((b) => {
      const yes = (b.dataset.lookChoice || b.dataset.hue) === String(chosen);
      b.classList.toggle("active", yes);
      b.setAttribute("aria-pressed", String(yes));
    });
    mark("#lookToggle button", look);
    mark("#hueRow button", p.appHue);
    document.getElementById("glassRow").hidden = look !== "ios";
    document.getElementById("hueRow").hidden = look !== "android";
    document.getElementById("glassRange").value = p.glass;
  };

  // Scores column: rows spring to their new places, changed totals roll, the sort thumb slides.
  const body = document.getElementById("sidebarBody");
  const read = () => {
    if (!on()) return null;
    const rows = new Map();
    body.querySelectorAll(".score-row").forEach((r) => rows.set(r.querySelector(".sr-name")?.textContent, { top: r.offsetTop, score: r.querySelector(".sr-score")?.textContent }));
    return { rows, thumb: body.querySelector(".sort-btn.active")?.offsetLeft };
  };
  let before = read();
  new MutationObserver(() => {
    const now = read();
    if (before && now) {
      body.querySelectorAll(".score-row").forEach((r, i) => {
        const key = r.querySelector(".sr-name")?.textContent, a = before.rows.get(key), b = now.rows.get(key);
        if (!a || !b) return;
        const d = a.top - b.top;
        if (d) {
          if (d > 0) r.style.zIndex = 1;
          anim(r, d > 0 ? [{ transform: `translateY(${d}px)` }, { transform: `translateY(${d / 2}px) scale(1.035)`, offset: 0.12 }, { transform: "none" }] : [{ transform: `translateY(${d}px)` }, { transform: "none" }], MID, { duration: MID.duration * 1.2, delay: droidOn() ? i * 16 : 0, fill: "backwards" });
        }
        if (a.score !== b.score) anim(r.querySelector(".sr-score"), [{ transform: "translateY(70%) scale(.7)", opacity: 0 }, { transform: "none", opacity: 1 }], FAST);
      });
      if (droidOn() && before.thumb !== now.thumb) anim(body.querySelector(".sort-btn.active"), [{ borderRadius: "10px", flexGrow: 1 }, { borderRadius: "22px", flexGrow: 1.25 }], FAST);
      if (iosOn() && before.thumb != null && now.thumb != null && before.thumb !== now.thumb) anim(body.querySelector(".sort-btn.active"), [{ transform: `translateX(${before.thumb - now.thumb}px)` }, { transform: `translateX(${(before.thumb - now.thumb) / 2}px) scale(1.2,.94)`, offset: 0.12 }, { transform: "none" }]);
    }
    before = now;
  }).observe(body, { childList: true });

  // Wager taps: correct pops, incorrect shakes, the points roll in.
  const group = (ri, qi, ti) => [...document.querySelectorAll(`[data-ta="${ri}-${qi}-${ti}"] .wager-btn`)];
  const before2 = (name, [ri, qi, ti]) => (name === "cycleW" && droidOn() ? group(ri, qi, ti).map((b) => { const s = getComputedStyle(b); return { flexGrow: s.flexGrow, borderRadius: s.borderRadius }; }) : null);
  const wrap = (name, after) => {
    const f = window[name];
    if (typeof f === "function") window[name] = function (...a) { const was = before2(name, a), r = f.apply(this, a); if (on()) requestAnimationFrame(() => after(...a, was)); return r; };
  };
  wrap("cycleW", (ri, qi, ti, w, was) => {
    const b = document.querySelector(`[onclick="cycleW(${ri},${qi},${ti},${w})"]`);
    if (!b) return;
    if (droidOn()) group(ri, qi, ti).forEach((x, i) => { const s = getComputedStyle(x), from = { ...was?.[i] }; if (x === b) from.flexGrow = 1.8; anim(x, [from, { flexGrow: s.flexGrow, borderRadius: s.borderRadius }], FAST); });
    else if (b.classList.contains("correct")) anim(b, [{ scale: 0.72 }, { scale: 1 }], FAST);
    if (iosOn() && b.classList.contains("incorrect")) anim(b, [0, -7, 6, -4, 2, 0].map((x) => ({ translate: x + "px" })), { duration: 380, easing: "ease-out" });
    anim(b.closest(".team-answer").querySelector(".ta-pts"), [{ transform: "translateY(70%) scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], FAST);
  });
  // Android: Team Report grows out of whatever was tapped.
  let tapped = null;
  document.addEventListener("click", (e) => { tapped = (droidOn() && e.target.closest?.(".score-row,.standings-row,tr,.team-answer,.sr-menu-btn")?.getBoundingClientRect()) || null; }, true);
  wrap("openAudit", () => {
    const m = document.getElementById("auditModal"), r = m.getBoundingClientRect();
    if (!droidOn()) return;
    const t = tapped || { top: innerHeight * 0.45, bottom: innerHeight * 0.55, left: r.left, right: r.right }, h = Math.min(r.height, innerHeight);
    const c = (v, max) => Math.min(Math.max(0, v), max);
    anim(m, [{ clipPath: `inset(${c(t.top - r.top, h - 60)}px ${c(r.right - t.right, r.width / 2 - 20)}px ${c(r.bottom - t.bottom, r.height - 60)}px ${c(t.left - r.left, r.width / 2 - 20)}px round 16px)` }, { clipPath: "inset(0px 0px 0px 0px round 28px)" }]);
  });
  // Opening a section or question unfolds from its header.
  document.addEventListener("click", (e) => {
    const h = e.target.closest?.(".section-header,.q-header-left");
    if (h && on()) requestAnimationFrame(() => anim(h.closest(".section,.question-block")?.querySelector(".section-body,.q-body"), [{ transform: "translateY(-14px)", opacity: 0 }, { transform: "none", opacity: 1 }]));
  });
})();
