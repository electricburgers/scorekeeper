// Same theme/prefs bootstrap the main app runs before paint, so this page opens already
// matching whatever theme/text size the host has set — not a flash of the
// wrong theme, and not a page that's stuck in one look regardless of what Settings says.
// Loaded as a plain blocking <script src> (no defer/async) so it still runs before first
// paint, same timing as when this lived inline in <head>. FONT_SIZES/DEFAULT_SI come from
// js/shared-ui.js (loaded just before this file — see faq/index.html's <head>), the same array
// js/app.js and faq/js/faq.js both use, rather than a third copy of the same 14 numbers.
(function () {
  var PREFS_KEY = "trivRev6_prefs";
  var FONT_SIZES = SHARED_FONT_SIZES,
    DEFAULT_SI = SHARED_DEFAULT_SIZE_INDEX;
  var theme,
    sizeIndex = DEFAULT_SI;
  try {
    var raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      var p = JSON.parse(raw);
      theme = p.theme;
      if (p.sizeIndex != null) sizeIndex = p.sizeIndex;
    }
  } catch (e) {}
  sharedApplyTheme(theme); // js/shared-ui.js: Auto, Light or Dark, as saved by the app
  var si = Math.max(0, Math.min(FONT_SIZES.length - 1, sizeIndex));
  document.documentElement.style.fontSize = FONT_SIZES[si] + "px";
})();
