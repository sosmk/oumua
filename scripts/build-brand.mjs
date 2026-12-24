#!/usr/bin/env node
// Generates the OUMUA brand library (assets/brand/*.svg) from one vector definition of the mascot
// "Oumua" — a hand-built SVG recreation of the supplied concept art (faceted interstellar rock,
// glowing eyes, small smile, purple flame tail). Run: node scripts/build-brand.mjs
// PNG/ICO exports are produced by scripts/export-brand-png.mjs (needs Playwright's Chromium).
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "assets", "brand");
export const C = { bg: "#08070D", bg2: "#100D19", surface: "#171224", primary: "#7950D8", accent: "#A77BFF", lavender: "#D4C0FF", text: "#F7F4FC", muted: "#A39BAF",
  rock: "#3A3148", rockLight: "#5B4E6E", rockDark: "#221C2D", outline: "#0B0910", eye: "#FBF8FF" };

// ---- Mascot parts, drawn horizontally (face left, tail right) around (0,0); the scene rotates it. ----
const BODY = "M-186,6 L-174,-30 L-142,-50 L-96,-60 L-40,-64 L20,-78 L80,-84 L132,-78 L168,-58 L186,-30 L182,0 L160,22 L118,40 L60,58 L0,68 L-60,74 L-122,74 L-162,60 L-182,38 Z";
const FACETS = [
  ["M-150,-36 L-110,-52 L-70,-48 L-96,-30 Z", "rockLight", 0.55],
  ["M-20,-60 L50,-70 L110,-66 L60,-48 L0,-44 Z", "rockLight", 0.6],
  ["M120,-58 L160,-44 L170,-18 L140,-26 Z", "rockLight", 0.45],
  ["M-30,-10 L30,-30 L70,-10 L20,14 Z", "rockDark", 0.55],
  ["M60,20 L120,-4 L160,6 L120,32 L70,46 Z", "rockDark", 0.6],
  ["M-120,44 L-60,30 L-10,46 L-60,64 L-110,64 Z", "rockDark", 0.5],
  ["M90,-40 L130,-30 L110,-12 Z", "rockDark", 0.5],
];
const CRATERS = [[40, -52, 14, 8], [-10, -40, 8, 5], [118, 10, 10, 6], [150, -32, 6, 4]];
// Flame: three tapered layers streaming right from the body, plus loose sparks.
const FLAMES = [
  ["M120,-70 C200,-110 300,-120 420,-150 C340,-100 380,-96 470,-104 C380,-60 420,-44 500,-36 C400,-8 330,10 250,20 C330,30 300,46 360,64 C260,66 190,60 140,40 Z", "primary", 0.85],
  ["M130,-56 C200,-86 280,-96 380,-116 C310,-78 340,-72 410,-74 C330,-44 360,-30 420,-22 C340,-2 280,8 220,14 C280,24 260,36 300,48 C220,48 170,42 140,30 Z", "accent", 0.9],
  ["M150,-40 C210,-60 260,-66 320,-78 C280,-54 300,-50 340,-48 C290,-28 300,-18 330,-10 C280,2 240,8 200,10 C230,18 220,24 240,32 C200,32 170,26 155,18 Z", "lavender", 0.95],
];
const SPARKS = [[300, -150, 7], [450, -60, 5], [380, 90, 6], [520, -10, 4]];
const ROCKS = [["M230,-150 l14,-6 l12,8 l-4,12 l-16,4 Z"], ["M300,80 l18,-8 l14,10 l-6,16 l-20,2 Z"], ["M200,110 l12,-4 l8,8 l-6,10 l-12,-2 Z"], ["M-40,120 l16,-6 l12,10 l-8,12 l-16,-2 Z"]];

/** Face expressions. */
function face(expr = "happy", glow = true) {
  const g = glow ? ' filter="url(#oumua-eyeglow)"' : "";
  const eyes = {
    happy: `<ellipse cx="-138" cy="0" rx="17" ry="31" fill="${C.eye}"${g}/><ellipse cx="-72" cy="-8" rx="17" ry="31" fill="${C.eye}"${g}/>`,
    sleepy: `<path d="M-152,0 q14,10 28,0 M-88,-8 q14,10 28,0" stroke="${C.eye}" stroke-width="7" stroke-linecap="round" fill="none"${g}/>`,
    surprised: `<ellipse cx="-138" cy="-6" rx="17" ry="30" fill="${C.eye}"${g}/><ellipse cx="-74" cy="-14" rx="17" ry="30" fill="${C.eye}"${g}/>`,
    focused: `<rect x="-153" y="-12" width="30" height="16" rx="8" fill="${C.eye}"${g}/><rect x="-89" y="-20" width="30" height="16" rx="8" fill="${C.eye}"${g}/>`,
  }[expr];
  const mouth = {
    happy: `<path d="M-116,28 q8,9 18,-2" stroke="${C.eye}" stroke-width="5" stroke-linecap="round" fill="none"/>`,
    sleepy: `<path d="M-114,22 q6,5 12,-1" stroke="${C.eye}" stroke-width="4" stroke-linecap="round" fill="none"/>`,
    surprised: `<ellipse cx="-106" cy="26" rx="6" ry="7" fill="${C.eye}"/>`,
    focused: `<path d="M-116,22 h14" stroke="${C.eye}" stroke-width="5" stroke-linecap="round"/>`,
  }[expr];
  return `<g class="oumua-face">${eyes}${mouth}</g>`;
}

const DEFS = `<defs>
  <filter id="oumua-glow" x="-50%" y="-80%" width="200%" height="260%"><feGaussianBlur stdDeviation="14"/></filter>
  <filter id="oumua-eyeglow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <linearGradient id="oumua-rock" x1="0" y1="-1" x2="0" y2="1"><stop offset="0" stop-color="${C.rockLight}"/><stop offset="0.55" stop-color="${C.rock}"/><stop offset="1" stop-color="${C.rockDark}"/></linearGradient>
</defs>`;

/** The full mascot group (horizontal). */
function mascotGroup({ expr = "happy", tail = true, glow = true, extras = true, mono = null } = {}) {
  if (mono) {
    // Monochrome: one ink colour; eyes and mouth are knocked out with a mask.
    return `<mask id="oumua-mono-mask"><rect x="-300" y="-300" width="1000" height="600" fill="#fff"/><g transform="translate(0,0)">${face(expr, false).replaceAll(C.eye, "#000")}</g></mask>
      <g fill="${mono}">${tail ? FLAMES.slice(0, 1).map(([d]) => `<path d="${d}" opacity="0.9"/>`).join("") : ""}<path d="${BODY}" mask="url(#oumua-mono-mask)"/></g>`;
  }
  const parts = [];
  if (glow) parts.push(`<path d="${BODY}" fill="${C.primary}" opacity="0.55" filter="url(#oumua-glow)"/>`);
  if (tail) {
    if (glow) parts.push(`<path d="${FLAMES[0][0]}" fill="${C.primary}" opacity="0.6" filter="url(#oumua-glow)"/>`);
    for (const [d, col, op] of FLAMES) parts.push(`<path class="oumua-flame" d="${d}" fill="${C[col]}" opacity="${op}"/>`);
    if (extras) {
      for (const [x, y, r] of SPARKS) parts.push(`<circle class="oumua-spark" cx="${x}" cy="${y}" r="${r}" fill="${C.accent}"/>`);
      for (const [d] of ROCKS) parts.push(`<path d="${d}" fill="${C.rock}" stroke="${C.accent}" stroke-width="2" stroke-linejoin="round"/>`);
    }
  }
  parts.push(`<path d="${BODY}" fill="none" stroke="${C.lavender}" stroke-width="16" stroke-linejoin="round" opacity="0.9"/>`);
  parts.push(`<path d="${BODY}" fill="url(#oumua-rock)" stroke="${C.outline}" stroke-width="7" stroke-linejoin="round"/>`);
  for (const [d, col, op] of FACETS) parts.push(`<path d="${d}" fill="${C[col]}" opacity="${op}" stroke-linejoin="round"/>`);
  for (const [x, y, rx, ry] of CRATERS) parts.push(`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${C.rockDark}" stroke="${C.rockLight}" stroke-width="2"/>`);
  // Darker face patch so the eyes read at small sizes.
  parts.push(`<ellipse cx="-106" cy="4" rx="62" ry="44" fill="${C.rockDark}" opacity="0.55"/>`);
  parts.push(face(expr, glow));
  return parts.join("\n    ");
}

const svg = (w, h, body, { title = "Oumua, the OUMUA mascot", bg = null, style = "" } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${title}">
  <title>${title}</title>
  ${DEFS}${style ? `\n  <style>${style}</style>` : ""}
  ${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ""}
  ${body}
</svg>
`;
/** Places a group so its local point (cx,cy) lands at (x,y) after scale+rotation. */
const fit = (x, y, s, rot, inner, cx = 165, cy = -20) => { const a = rot * Math.PI / 180; const px = s * (cx * Math.cos(a) - cy * Math.sin(a)), py = s * (cx * Math.sin(a) + cy * Math.cos(a)); return place(+(x - px).toFixed(1), +(y - py).toFixed(1), s, rot, inner); };
const place = (x, y, s, rot, inner) => `<g transform="translate(${x},${y}) rotate(${rot}) scale(${s})">\n    ${inner}\n  </g>`;

// ---- Simplified app-icon mark: chunkier body, two eyes, short tail; legible at 16px. ----
const ICON_BODY = "M-150,6 C-154,-26 -132,-48 -100,-56 L20,-74 C80,-80 130,-70 150,-40 C166,-14 156,20 120,36 L20,62 C-40,74 -100,74 -130,56 C-146,46 -150,28 -150,6 Z";
function iconMark({ ink = null, light = false, glow = true } = {}) {
  if (ink) {
    return `<mask id="oumua-icon-mask"><rect x="-300" y="-300" width="600" height="600" fill="#fff"/><ellipse cx="-92" cy="-2" rx="17" ry="30" fill="#000"/><ellipse cx="-24" cy="-12" rx="17" ry="30" fill="#000"/></mask>
    <path d="M100,-66 L190,-108 L168,-82 L280,-132 L232,-84 L310,-92 L236,-50 L296,-30 L204,-12 L244,8 L130,30 Z" fill="${ink}" opacity="0.85"/>
    <path d="${ICON_BODY}" fill="${ink}" mask="url(#oumua-icon-mask)"/>`;
  }
  return `${glow ? `<path d="${ICON_BODY}" fill="${C.primary}" opacity="0.6" filter="url(#oumua-glow)"/>` : ""}
    <path d="M100,-66 L190,-108 L168,-82 L280,-132 L232,-84 L310,-92 L236,-50 L296,-30 L204,-12 L244,8 L130,30 Z" fill="${C.primary}"/>
    <path d="M116,-52 L196,-88 L180,-66 L250,-96 L216,-60 L266,-56 L210,-32 L240,-18 L180,-4 L128,16 Z" fill="${C.accent}"/>
    <path d="${ICON_BODY}" fill="${C.lavender}" stroke="${C.lavender}" stroke-width="14" stroke-linejoin="round"/>
    <path d="${ICON_BODY}" fill="${light ? "#4A3E5C" : "url(#oumua-rock)"}" stroke="${C.outline}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M-10,-58 L70,-68 L120,-56 L60,-40 Z" fill="${C.rockLight}" opacity="0.6"/>
    <path d="M40,10 L110,-8 L130,10 L60,40 Z" fill="${C.rockDark}" opacity="0.6"/>
    <ellipse cx="-92" cy="-2" rx="17" ry="30" fill="${C.eye}"${glow ? ' filter="url(#oumua-eyeglow)"' : ""}/>
    <ellipse cx="-24" cy="-12" rx="17" ry="30" fill="${C.eye}"${glow ? ' filter="url(#oumua-eyeglow)"' : ""}/>
    <path d="M-70,28 q8,9 18,-2" stroke="${C.eye}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
}
const iconSvg = (opts, bg, rx = 112, title = "OUMUA app icon") => svg(512, 512, `${bg ? `<rect width="512" height="512" rx="${rx}" fill="${bg}"/>` : ""}
  ${bg && !opts.ink ? `<radialGradient id="oumua-halo" cx="0.42" cy="0.55" r="0.6"><stop offset="0" stop-color="${C.primary}" stop-opacity="0.35"/><stop offset="1" stop-color="${C.primary}" stop-opacity="0"/></radialGradient><rect width="512" height="512" rx="${rx}" fill="url(#oumua-halo)"/>` : ""}
  ${fit(256, 262, 0.92, -24, iconMark(opts), 80, -30)}`, { title });

// ---- Favicon: no filters, thick shapes, readable at 16×16. ----
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32"><title>OUMUA</title>
  <rect width="32" height="32" rx="7" fill="${C.bg2}"/>
  <path d="M20 9 L30 3 L28 10 L31 14 L22 17 Z" fill="${C.accent}"/>
  <g transform="rotate(-24 15 17)"><path d="M4 17 C4 12 8 10 12 9.5 L21 9 C25 9 27 12 27 15.5 C27 19 25 21 21 22 L12 23.5 C7 24 4 21.5 4 17 Z" fill="#4A3E5C" stroke="${C.lavender}" stroke-width="1.5"/>
  <rect x="8.2" y="13" width="3" height="6" rx="1.5" fill="${C.eye}"/><rect x="13.6" y="12.4" width="3" height="6" rx="1.5" fill="${C.eye}"/></g>
</svg>
`;

// ---- Wordmark: geometric stroked letters (paths, no font dependency). Separate from the mascot. ----
function wordmarkPaths(color) {
  const sw = 14, h = 72, y0 = 14, y1 = y0 + h;
  const L = [];
  let x = 10;
  L.push(`<circle cx="${x + 36}" cy="${y0 + 36}" r="36"/>`); x += 72 + 26;                                         // O
  const U = (x) => `<path d="M${x},${y0} V${y1 - 30} a30,30 0 0 0 60,0 V${y0}"/>`;
  L.push(U(x)); x += 60 + 26;                                                                                    // U
  L.push(`<path d="M${x},${y1} V${y0} L${x + 34},${y0 + 46} L${x + 68},${y0} V${y1}"/>`); x += 68 + 26;          // M
  L.push(U(x)); x += 60 + 26;                                                                                    // U
  L.push(`<path d="M${x},${y1} L${x + 34},${y0} L${x + 68},${y1} M${x + 14},${y1 - 22} H${x + 54}"/>`); x += 68 + 10; // A
  return { w: x, h: y1 + y0, g: `<g fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${L.join("")}</g>` };
}
const wordmarkSvg = (color, title = "OUMUA") => { const m = wordmarkPaths(color); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.w} ${m.h}" width="${m.w}" height="${m.h}" role="img" aria-label="${title}"><title>${title}</title>${m.g}</svg>\n`; };

// ---- Scenes ----
const STARS = (w, h, n, seed = 7, avoid = null) => { let s = seed; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280); return Array.from({ length: n }, () => [r(), r(), r(), r()]).filter(([a, b]) => !avoid || !(a * w > avoid[0] && a * w < avoid[2] && b * h > avoid[1] && b * h < avoid[3])).map(([a, b, c, d]) => [a, b, c, d]).map(([a, b, c, d]) => `<circle cx="${(a * w).toFixed(1)}" cy="${(b * h).toFixed(1)}" r="${(0.6 + c * 1.6).toFixed(1)}" fill="${C.lavender}" opacity="${(0.25 + d * 0.6).toFixed(2)}"/>`).join(""); };
const _unusedStars = (w, h, n, seed = 7) => { let s = seed; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280); return Array.from({ length: n }, () => `<circle cx="${(r() * w).toFixed(1)}" cy="${(r() * h).toFixed(1)}" r="${(0.6 + r() * 1.6).toFixed(1)}" fill="${C.lavender}" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`).join(""); };

const ANIM = `.bob{animation:bob 2.4s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
  .oumua-flame{animation:flick 0.9s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:left center}
  .oumua-flame:nth-of-type(2){animation-delay:-.3s}.oumua-spark{animation:spark 1.6s linear infinite}
  @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
  @keyframes flick{from{transform:scaleX(.92)}to{transform:scaleX(1.06)}}
  @keyframes spark{0%{opacity:0}30%{opacity:1}100%{opacity:0;transform:translateX(40px)}}
  @media (prefers-reduced-motion:reduce){.bob,.oumua-flame,.oumua-spark{animation:none}}`;

const files = {
  "mascot.svg": svg(1200, 800, fit(600, 400, 1.3, -22, mascotGroup())),
  "mascot-on-dark.svg": svg(1200, 800, fit(600, 400, 1.3, -22, mascotGroup()), { bg: C.bg }),
  "mascot-light.svg": svg(1200, 800, fit(600, 400, 1.3, -22, mascotGroup({ glow: false })), { bg: C.text, title: "Oumua mascot on a light background" }),
  "mascot-mono-dark.svg": svg(1200, 800, fit(600, 400, 1.3, -22, mascotGroup({ mono: C.bg })), { title: "Oumua mascot, monochrome dark ink" }),
  "mascot-mono-light.svg": svg(1200, 800, fit(600, 400, 1.3, -22, mascotGroup({ mono: C.text })), { title: "Oumua mascot, monochrome light ink" }),
  "mascot-no-tail.svg": svg(440, 260, fit(220, 130, 1, -22, mascotGroup({ tail: false }), 0, 0), { title: "Oumua mascot without tail" }),
  "icon.svg": iconSvg({}, C.bg2),
  "icon-dark.svg": iconSvg({}, C.bg),
  "icon-light.svg": iconSvg({ light: true, glow: false }, C.text, 112, "OUMUA app icon, light"),
  "icon-mono-dark.svg": iconSvg({ ink: C.bg }, null, 112, "OUMUA icon, monochrome dark"),
  "icon-mono-light.svg": iconSvg({ ink: C.text }, null, 112, "OUMUA icon, monochrome light"),
  "icon-maskable.svg": svg(512, 512, `<rect width="512" height="512" fill="${C.bg2}"/>${fit(256, 262, 0.7, -24, iconMark({}), 80, -30)}`, { title: "OUMUA maskable icon" }),
  "favicon.svg": FAVICON,
  "wordmark.svg": wordmarkSvg(C.text),
  "wordmark-dark.svg": wordmarkSvg(C.bg),
  "wordmark-primary.svg": wordmarkSvg(C.accent),
  "lockup-horizontal.svg": (() => { const m = wordmarkPaths(C.text); return svg(860, 200, `${fit(150, 100, 0.4, -22, mascotGroup({ extras: false }), 120, -20)}<g transform="translate(300,52) scale(1)">${m.g}</g>`, { title: "OUMUA" }); })(),
  "social-avatar.svg": svg(400, 400, `<circle cx="200" cy="200" r="200" fill="${C.bg2}"/>${fit(200, 200, 0.5, -24, mascotGroup({ extras: false }), 120, -20)}`, { title: "OUMUA profile image" }),
  "social-banner.svg": svg(1500, 500, `${STARS(1500, 500, 90, 7, [100, 170, 800, 380])}${fit(1110, 260, 0.9, -18, mascotGroup())}<g transform="translate(120,190) scale(1.05)">${wordmarkPaths(C.text).g}</g><text x="124" y="350" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="34">A programming language with AI built in</text>`, { bg: C.bg, title: "OUMUA banner" }),
  "og-image.svg": svg(1200, 630, `${STARS(1200, 630, 70, 3, [80, 210, 640, 400])}${fit(880, 320, 0.8, -20, mascotGroup())}<g transform="translate(90,230) scale(0.9)">${wordmarkPaths(C.text).g}</g><text x="94" y="380" fill="${C.lavender}" font-family="Inter, system-ui, sans-serif" font-size="36">Language · Studio · Cloud</text>`, { bg: C.bg, title: "OUMUA" }),
  "illustration-hero.svg": svg(1200, 800, `${STARS(1200, 800, 120, 11)}<ellipse cx="600" cy="420" rx="520" ry="150" fill="none" stroke="${C.primary}" stroke-opacity="0.35" stroke-width="2" transform="rotate(-12 600 420)"/>${fit(600, 400, 1.2, -22, mascotGroup())}`, { title: "Oumua flying through space" }),
  "illustration-loading.svg": svg(480, 320, `<g class="bob">${fit(240, 160, 0.56, -18, mascotGroup())}</g>`, { title: "Loading", style: ANIM }),
  "illustration-empty.svg": svg(480, 320, `${STARS(480, 320, 24, 5)}${fit(240, 160, 0.8, -8, mascotGroup({ expr: "sleepy", tail: false }), 0, 0)}`, { title: "Nothing here yet" }),
  "illustration-error.svg": svg(480, 320, `${fit(240, 160, 0.52, -30, mascotGroup({ expr: "surprised" }))}`, { title: "Something went wrong" }),
  "illustration-success.svg": svg(480, 320, `${fit(240, 170, 0.52, -24, mascotGroup())}<g fill="${C.lavender}"><path d="M380 70 l6 16 l16 6 l-16 6 l-6 16 l-6 -16 l-16 -6 l16 -6 z"/><path d="M90 60 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4 z"/></g>`, { title: "Success" }),
  "illustration-focus.svg": svg(480, 320, `${fit(240, 160, 0.54, -20, mascotGroup({ expr: "focused" }))}`, { title: "Working on it" }),
};

fs.mkdirSync(OUT, { recursive: true });
for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(OUT, name), content);
// Web copies used by the site and Studio.
const WEB = path.join(ROOT, "web", "design-system", "brand");
fs.mkdirSync(WEB, { recursive: true });
for (const name of Object.keys(files)) fs.copyFileSync(path.join(OUT, name), path.join(WEB, name));
fs.writeFileSync(path.join(ROOT, "web", "design-system", "favicon.svg"), FAVICON);
fs.writeFileSync(path.join(ROOT, "web", "design-system", "symbol.svg"), files["icon.svg"]);
fs.writeFileSync(path.join(ROOT, "web", "design-system", "app-icon.svg"), files["icon.svg"]);
fs.writeFileSync(path.join(ROOT, "web", "design-system", "wordmark.svg"), files["wordmark.svg"]);
console.log(`wrote ${Object.keys(files).length} brand assets to assets/brand and web/design-system/brand`);
