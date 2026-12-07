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
const ANNOUNCEMENTS = [
  {
    id: "charts-no-answer-2026-12-07",
    date: "Dec 7, 2026",
    title: "New: Charts and No answer",
    body: [
      "Charts: open Settings (the gear), then Charts, or press G. Pick teams to see each team's running score by round, and save the picture to share.",
      "No answer: nobody got a question, or you skipped it? Tap a team's name, then No answer. It scores 0 and unlocks the next question. Tap the name again and choose Clear to undo it.",
    ],
  },
];

let announcementsOpener = null;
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
  btn.setAttribute("aria-label", unseen ? "What's new, new announcements" : "What's new");
}
function openAnnouncements() {
  const overlay = document.getElementById("announcementsOverlay");
  if (!overlay) return;
  const seen = readSeenAnnouncements() || [];
  const list = document.getElementById("announcementsList");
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
    [].concat(a.body).forEach((t) => {
      const p = document.createElement("p");
      p.textContent = t;
      item.append(p);
    });
    list.append(item);
  });
  announcementsOpener = document.activeElement;
  overlay.classList.add("show");
  document.getElementById("announcementsClose").focus();
  writeSeenAnnouncements(ANNOUNCEMENTS.map((a) => a.id));
  refreshAnnouncementsDot();
}
function closeAnnouncements() {
  const overlay = document.getElementById("announcementsOverlay");
  if (!overlay || !overlay.classList.contains("show")) return;
  overlay.classList.remove("show");
  if (announcementsOpener && announcementsOpener.focus) announcementsOpener.focus();
}
// A brand-new visitor starts with everything seen, so a later release shows a dot, not this one.
if (!announcementsReturning && readSeenAnnouncements() === null) writeSeenAnnouncements(ANNOUNCEMENTS.map((a) => a.id));
document.addEventListener("DOMContentLoaded", refreshAnnouncementsDot);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAnnouncements();
});
