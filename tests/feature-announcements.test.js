// The bell button: dot for returning users with unseen announcements, none for brand-new visitors.
"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppWindow, evalIn } = require("./helpers/load-app");

describe("announcements bell", () => {
  it("sits between Load and Settings", async () => {
    const w = await loadAppWindow();
    try {
      const ids = [...w.document.querySelectorAll(".toolbar > button")].map((b) => b.id || b.textContent.trim());
      assert.deepEqual(ids.slice(-3), ["Load", "announcementsBtn", "settingsToggleBtn"]);
    } finally {
      w.close();
    }
  });

  it("returning user: dot shows, opening the panel lists the entry and clears the dot", async () => {
    const w = await loadAppWindow();
    try {
      const btn = w.document.getElementById("announcementsBtn");
      assert.ok(btn.classList.contains("has-unseen"), "dot should show");
      evalIn(w, "openAnnouncements()");
      assert.ok(w.document.getElementById("announcementsOverlay").classList.contains("show"));
      const text = w.document.getElementById("announcementsList").textContent;
      assert.match(text, /Prizes, No Answer, and Charts/);
      assert.match(text, /Dec 7, 2026/);
      assert.ok(!btn.classList.contains("has-unseen"), "dot should clear");
      evalIn(w, "closeAnnouncements()");
      assert.ok(!w.document.getElementById("announcementsOverlay").classList.contains("show"));
      assert.equal(w.localStorage.getItem("trivRev6_announcements").includes("prizes-charts-no-answer-2026-12-07"), true);
    } finally {
      w.close();
    }
  });

  it("every announcement screenshot exists in dark and light", async () => {
    const w = await loadAppWindow();
    try {
      const fs = require("fs"), path = require("path");
      const imgs = JSON.parse(evalIn(w, "JSON.stringify(ANNOUNCEMENTS.flatMap((a) => a.items || []).flatMap((i) => [i, ...(i.steps || [])]).map((x) => x.img).filter(Boolean))"));
      assert.ok(imgs.length >= 7);
      imgs.forEach((i) => ["", "-light"].forEach((t) => assert.ok(fs.existsSync(path.join(__dirname, "..", i + t + ".webp")), i + t)));
    } finally {
      w.close();
    }
  });

  it("a new announcement brings the dot back", async () => {
    const w = await loadAppWindow();
    try {
      evalIn(w, "openAnnouncements(); closeAnnouncements()");
      evalIn(w, "ANNOUNCEMENTS.unshift({id:'x', date:'Jan 1, 2027', title:'t', body:'b'}); refreshAnnouncementsDot()");
      assert.ok(w.document.getElementById("announcementsBtn").classList.contains("has-unseen"));
    } finally {
      w.close();
    }
  });

  it("Escape closes the panel", async () => {
    const w = await loadAppWindow();
    try {
      evalIn(w, "openAnnouncements()");
      w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
      assert.ok(!w.document.getElementById("announcementsOverlay").classList.contains("show"));
    } finally {
      w.close();
    }
  });

  it("the X in the header closes the panel", async () => {
    const w = await loadAppWindow();
    try {
      evalIn(w, "openAnnouncements()");
      w.document.querySelector(".announcements-head .audit-close").click();
      assert.ok(!w.document.getElementById("announcementsOverlay").classList.contains("show"));
    } finally {
      w.close();
    }
  });

  it("is precached for offline use", () => {
    assert.match(require("fs").readFileSync(require("path").join(__dirname, "..", "sw.js"), "utf8"), /js\/announcements\.js/);
  });
});
