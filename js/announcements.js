/* ==========================================================================
   js/announcements.js — the bell button: one place for every "new feature" announcement

   ANNOUNCEMENTS is newest first. To announce something, add an entry at the top (give it a
   unique id). The bell in the header shows a dot while any entry's id is missing from the
   "seen" list; opening the panel marks them all seen. A brand-new visitor (nothing stored yet)
   starts with everything seen, so only returning users get a dot. Keep entries user-facing,
   like the What's new list in Settings. Only declares functions and registers listeners, so it
   loads before js/app.js.
   ========================================================================== */
"use strict";

const ANNOUNCEMENTS_KEY = "trivRev6_announcements";
const ANNOUNCEMENTS_SCROLL_KEY = "trivRev6_announcements_scroll";
const ANNOUNCEMENTS = [
  {
    id: "sort-tips-2026-12-25",
    date: "Dec 25, 2026",
    title: "Tip: Find who's missing with Sort",
    items: [
      {
        name: "Unanswered",
        text: "Waiting on a few teams? Every question has a sort button that brings them to the top.",
        steps: [
          { text: "Tap the arrows button on a question (Unanswered on wider screens). Teams you haven't scored move to the top.", img: "faq/screenshots/announce-sort-unanswered", alt: "A question sorted so the two teams without a score are above the teams already scored" },
          { text: "A dot on the button means the list is out of date. Tap it again to refresh." },
          { text: "Once every team is scored, tap it again to go back to A-Z." },
        ],
      },
      {
        name: "No guess",
        text: "The Teams list has a similar button for final score guesses. Use it before the game to see who still owes you one.",
        steps: [
          { text: "In Teams, tap No guess. Teams without a final score guess move to the top.", img: "faq/screenshots/announce-sort-no-guess", alt: "The Teams list sorted so teams without a final score guess are at the top" },
          { text: "Type in the guesses. Teams stay put while you type. When a dot appears on the button, tap it to refresh the list." },
          { text: "With no dot showing, tap No guess again to put those teams last, and once more to turn the sort off." },
        ],
      },
    ],
  },
  {
    id: "prizes-charts-no-answer-2026-12-07",
    date: "Dec 7, 2026",
    title: "New: Prizes, No Answer, and Charts",
    items: [
      {
        name: "Prizes",
        text: "Type each place's prize and it shows up in Final Results. All of them are optional.",
        steps: [
          { text: "In Event Details, fill in the 1st, 2nd and 3rd place prizes. Add prize gives you more places.", img: "faq/screenshots/announce-prizes-fields", alt: "The 1st, 2nd and 3rd place prize fields with the Add prize button" },
          { text: "In Final Results, each prize appears under the team in that place. The Craft Prize winner shows CB Prize.", img: "faq/screenshots/announce-prizes-results", alt: "Final Results with a gift card under each of the top three teams and CB Prize under the 5th place team" },
        ],
      },
      {
        name: "No Answer",
        text: "A team didn't bring up an answer? Marking their question \"No Answer\" scores 0 and counts for unlocking the next question.",
        steps: [
          { text: "Tap a team's name on a question. A menu opens under it.", img: "faq/screenshots/na-flow-menu", alt: "A team's menu open under its name, with the Team Report and No Answer buttons" },
          { text: "Tap No Answer. The team shows No Answer with 0 points.", img: "faq/screenshots/na-flow-result", alt: "A team row marked No Answer with 0 points" },
          { text: "To undo it, tap the name again and choose Clear No Answer." },
        ],
      },
      {
        name: "Charts",
        text: "Open Settings (the gear), then Charts, or press G. It opens with the top 5 teams already picked, so you see each team's running score by round right away. Change the teams, then save the picture to share.",
        img: "faq/screenshots/announce-charts",
        alt: "The Charts window showing the top 5 teams' running scores by round, from the sample game",
      },
    ],
  },
];

let announcementsOpener = null;
// Where the panel should be while its screenshots are still loading (the panel is too short to
// scroll there until they arrive). null once the user has taken over.
let announcementsScrollTarget = null;
// Decided once, here, before js/app.js starts up and saves prefs for the first time: saved prefs
// already present means a returning visitor.
const announcementsReturning = TRStore.getItem(PREFS_KEY) !== null;
function readSeenAnnouncements() {
  try {
    const raw = TRStore.getItem(ANNOUNCEMENTS_KEY);
    const list = raw ? JSON.parse(raw) : null;
    return Array.isArray(list) ? list : null;
  } catch (e) {
    return null;
  }
}
function writeSeenAnnouncements(ids) {
  try {
    TRStore.setItem(ANNOUNCEMENTS_KEY, JSON.stringify(ids));
  } catch (e) {
    /* storage full or blocked: the dot just comes back next time */
  }
}
function hasUnseenAnnouncements() {
  const seen = readSeenAnnouncements();
  // Nothing stored yet: a returning visitor (saved prefs exist) has not seen any of them.
  if (seen === null) return announcementsReturning;
  return ANNOUNCEMENTS.some((a) => !seen.includes(a.id));
}
function refreshAnnouncementsDot() {
  const btn = document.getElementById("announcementsBtn");
  if (!btn) return;
  const unseen = hasUnseenAnnouncements();
  btn.classList.toggle("has-unseen", unseen);
  btn.setAttribute("aria-label", unseen ? "Announcements, new" : "Announcements");
}
// A screenshot comes as a dark and a light file; CSS shows the one that matches the theme.
function addShots(parent, base, alt) {
  ["dark", "light"].forEach((theme) => {
    const img = document.createElement("img");
    img.className = "announcement-shot announcement-shot-" + theme;
    img.src = base + (theme === "light" ? "-light" : "") + ".webp";
    img.alt = theme === "dark" ? alt || "" : "";
    img.loading = "lazy";
    parent.append(img);
  });
}
function releaseAnnouncementsScroll() {
  announcementsScrollTarget = null;
}
function announcementsPanel() {
  return document.querySelector("#announcementsOverlay .announcements-modal");
}
function applyAnnouncementsScroll() {
  const panel = announcementsPanel();
  if (panel && announcementsScrollTarget !== null) panel.scrollTop = announcementsScrollTarget;
}
function saveAnnouncementsScroll() {
  const overlay = document.getElementById("announcementsOverlay");
  if (!overlay || !overlay.classList.contains("show")) return;
  const top = announcementsScrollTarget ?? announcementsPanel().scrollTop;
  try {
    TRStore.setItem(ANNOUNCEMENTS_SCROLL_KEY, String(Math.round(top)));
  } catch (e) {
    /* storage full or blocked: the panel just opens at the top */
  }
}
function openAnnouncements() {
  const overlay = document.getElementById("announcementsOverlay");
  if (!overlay) return;
  const seen = readSeenAnnouncements() || [];
  const list = document.getElementById("announcementsList");
  // First time, or something new to read: start at the top. Otherwise go back to where they were.
  const hasNew = ANNOUNCEMENTS.some((a) => !seen.includes(a.id));
  announcementsScrollTarget = hasNew ? 0 : Number(TRStore.getItem(ANNOUNCEMENTS_SCROLL_KEY)) || 0;
  list.textContent = "";
  ANNOUNCEMENTS.forEach((a) => {
    const item = document.createElement("div");
    item.className = "announcement-item" + (seen.includes(a.id) ? "" : " is-new");
    const h = document.createElement("h3");
    h.textContent = a.title;
    const d = document.createElement("div");
    d.className = "announcement-date";
    d.textContent = a.date;
    item.append(h, d);
    [].concat(a.body || []).forEach((t) => {
      const p = document.createElement("p");
      p.textContent = t;
      item.append(p);
    });
    if (a.items) {
      const ol = document.createElement("ol");
      ol.className = "announcement-features";
      a.items.forEach((f) => {
        const li = document.createElement("li");
        const b = document.createElement("strong");
        b.textContent = f.name;
        li.append(b, " \u2014 " + f.text);
        if (f.img) addShots(li, f.img, f.alt);
        if (f.steps) {
          const steps = document.createElement("ol");
          steps.className = "announcement-steps";
          f.steps.forEach((st) => {
            const sl = document.createElement("li");
            sl.append(st.text);
            if (st.img) addShots(sl, st.img, st.alt);
            steps.append(sl);
          });
          li.append(steps);
        }
        ol.append(li);
      });
      item.append(ol);
    }
    list.append(item);
  });
  announcementsOpener = document.activeElement;
  overlay.classList.add("show");
  // preventScroll: the button is at the bottom, and focusing it would scroll the panel there.
  document.getElementById("announcementsClose").focus({ preventScroll: true });
  list.querySelectorAll("img").forEach((img) => img.addEventListener("load", applyAnnouncementsScroll));
  const panel = announcementsPanel();
  ["wheel", "touchstart", "pointerdown", "keydown"].forEach((type) =>
    panel.addEventListener(type, releaseAnnouncementsScroll, { passive: true }),
  );
  applyAnnouncementsScroll();
  writeSeenAnnouncements(ANNOUNCEMENTS.map((a) => a.id));
  refreshAnnouncementsDot();
}
function closeAnnouncements() {
  const overlay = document.getElementById("announcementsOverlay");
  if (!overlay || !overlay.classList.contains("show")) return;
  saveAnnouncementsScroll();
  overlay.classList.remove("show");
  if (announcementsOpener && announcementsOpener.focus) announcementsOpener.focus();
}
// A brand-new visitor starts with everything seen, so a later release shows a dot, not this one.
if (!announcementsReturning && readSeenAnnouncements() === null) writeSeenAnnouncements(ANNOUNCEMENTS.map((a) => a.id));
document.addEventListener("DOMContentLoaded", refreshAnnouncementsDot);
window.addEventListener("pagehide", saveAnnouncementsScroll);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAnnouncements();
});
