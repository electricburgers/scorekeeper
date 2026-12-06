// Color-vision-deficiency helpers for tests: hue families, a Machado et al. (2009) simulation, and
// CIE76 delta-E. Pure functions, no DOM.
"use strict";

// Accepts #rgb, #rrggbb, rgb(...) and rgba(...). Returns [r, g, b, a] or null.
function parseColor(v) {
  v = String(v).trim();
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const x = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    return [0, 2, 4].map((k) => parseInt(x.slice(k, k + 2), 16)).concat(1);
  }
  m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null;
}

function hsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn,
    l = (mx + mn) / 2;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}

// "red" (hue < 15 or >= 345) / "green" (70-155) / null. Near-grays, near-blacks and near-whites have
// no hue worth classifying. Hue above 155 is bluish-green / teal, the Okabe-Ito color that stays
// distinct for red-green color blindness, so it is deliberately NOT counted as green.
function family(rgb) {
  const { h, s, l } = hsl(rgb);
  if (s < 0.25 || l < 0.04 || l > 0.96) return null;
  if (h < 15 || h >= 345) return "red";
  if (h >= 70 && h <= 155) return "green";
  return null;
}

// Machado, Oliveira & Fernandes 2009, severity 1.0, applied to linear RGB.
const MATRICES = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const toLin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const fromLin = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const clamp = (v) => Math.min(255, Math.max(0, v));

function simulate(rgb, type) {
  const lin = rgb.slice(0, 3).map(toLin);
  return MATRICES[type].map((row) => clamp(fromLin(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])));
}

function lab(rgb) {
  const [r, g, b] = rgb.slice(0, 3).map(toLin);
  const xyz = [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
  ].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116));
  return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])];
}
const deltaE = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

// Flatten a semi-transparent color onto an opaque background.
function over(fg, bg) {
  const a = fg[3];
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
}

module.exports = { parseColor, family, simulate, deltaE, over };
