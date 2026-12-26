import { TAU } from "../art.js";
/** What each gene is, in the program's order. */
export const GENES = [["swims", "Walks", "Swims"], ["hunts", "Eats plants", "Hunts"], ["heat", "Likes cold", "Likes heat"], ["size", "Small", "Big"], ["speed", "Slow", "Fast"], ["fur", "Bare", "Furry"], ["spikes", "Smooth", "Spiky"], ["eyes", "Small eyes", "Big eyes"], ["neck", "Short neck", "Long neck"], ["clever", "Simple", "Clever"]];
/** The energy a body needs, the same sum the program does. */
export const upkeep = ([, , , size, speed, fur, spikes, eyes, neck, clever]) => 0.007 + size * 0.008 + fur * 0.001 + spikes * 0.004 + eyes * eyes * 0.004 + neck * 0.003 + clever * clever * 0.005 + speed * 0.004;
/** Draws a creature facing right, from nothing but its genes. `s` is about half its width, and `t` moves its legs and tail. */
export function drawBody(g, genes, hue, s, t = 0, id = 0) {
  const [swims, hunts, , , speed, fur, spikes, eyes, neck, clever] = genes, wave = Math.sin(t / (150 - speed * 70) + id * 1.7), ink = `hsl(${hue} 88% 66%)`, deep = `hsl(${hue} 62% 44%)`, dark = `hsl(${hue} 60% 13%)`, pale = `hsl(${hue} 80% 86%)`, L = s * (1.05 + speed * 0.45), B = s * (0.92 - speed * 0.22), line = Math.max(0.7, s * 0.09);
  g.lineJoin = g.lineCap = "round"; const both = () => { g.fill(); g.lineWidth = line; g.strokeStyle = dark; g.stroke(); };
  if (swims < 0.62) { // legs, longer on faster ones
    const long = B + s * (0.4 + speed * 0.65) * (1 - swims * 0.7), pairs = hunts > 0.5 || speed > 0.55 ? [0.5, -0.55] : [0.6, 0, -0.6];
    for (const w of [s * 0.3, s * 0.17]) { g.lineWidth = w; g.strokeStyle = w > s * 0.2 ? dark : deep; g.beginPath(); pairs.forEach((x, i) => { for (const side of [1, -1]) { const k = wave * (i % 2 ? -1 : 1) * side * s * 0.3; g.moveTo(L * x, side * B * 0.5); g.lineTo(L * x + k * 0.5 - s * 0.08, side * (B + long) * 0.52); g.lineTo(L * x + k + s * 0.14, side * long); } }); g.stroke(); }
  }
  g.fillStyle = deep;
  if (swims > 0.3) { const z = s * (0.35 + swims * 0.75), y = wave * s * 0.35; g.beginPath(); g.moveTo(-L * 0.75, -s * 0.16); g.quadraticCurveTo(-L - z * 0.4, y * 0.5, -L - z, -z * 0.75 + y); g.quadraticCurveTo(-L - z * 0.55, y, -L - z, z * 0.75 + y); g.quadraticCurveTo(-L - z * 0.4, y * 0.5, -L * 0.75, s * 0.16); both(); } else { g.beginPath(); g.moveTo(-L * 0.7, -s * 0.14); g.quadraticCurveTo(-L * 1.2, wave * s * 0.3, -L * 1.55, wave * s * 0.5); g.quadraticCurveTo(-L * 1.2, wave * s * 0.3 + s * 0.12, -L * 0.7, s * 0.14); both(); }
  if (swims > 0.5) for (const side of [1, -1]) { g.beginPath(); g.moveTo(L * 0.35, side * B * 0.6); g.quadraticCurveTo(L * 0.1, side * (B + s * 0.75 * swims), -L * 0.35, side * (B + s * (0.5 + wave * 0.12) * swims)); g.quadraticCurveTo(-L * 0.1, side * B * 0.7, -L * 0.2, side * B * 0.55); both(); }
  const hx = L * 0.8 + neck * s * 1.9, hy = neck * wave * s * 0.14, r = s * (0.44 + clever * 0.24); g.lineWidth = s * 0.62 + line * 2; g.strokeStyle = dark; g.beginPath(); g.moveTo(L * 0.3, 0); g.lineTo(hx, hy); g.stroke(); g.lineWidth = s * 0.62; g.strokeStyle = ink; g.stroke();
  if (spikes > 0.12) { g.fillStyle = pale; g.beginPath(); for (let i = 0; i < 6; i++) for (const side of [1, -1]) { const a = 0.5 + i * 0.42, x = Math.cos(a) * L, y = Math.sin(a) * B * side, k = 1 + (spikes * s * 0.85) / Math.hypot(x, y); g.moveTo(x + s * 0.13, y * 0.92); g.lineTo(x * k - s * 0.12, y * k); g.lineTo(x - s * 0.13, y * 0.92); } both(); }
  g.fillStyle = ink; g.beginPath(); g.ellipse(0, 0, L, B, 0, 0, TAU); both();
  g.fillStyle = deep; g.globalAlpha *= 0.55; g.beginPath(); if (hunts > 0.5) for (const x of [-0.55, -0.12, 0.3]) { const h = B * Math.sqrt(1 - x * x) * 0.86; g.roundRect(L * x - s * 0.09, -h, s * 0.18, h * 2, s * 0.09); } else for (const [x, y] of [[-0.5, 0.35], [-0.35, -0.42], [0.05, 0.1], [0.2, -0.5], [0.3, 0.48]]) { g.moveTo(L * x + s * 0.13, B * y); g.arc(L * x, B * y, s * 0.13, 0, TAU); } g.fill(); g.globalAlpha /= 0.55;
  if (fur > 0.15) { g.strokeStyle = pale; g.lineWidth = Math.max(0.6, s * 0.075); g.beginPath(); const n = 26; for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.12, x = Math.cos(a) * L * 0.95, y = Math.sin(a) * B * 0.95, k = 1 + fur * 0.38; g.moveTo(x, y); g.lineTo(x * k - s * 0.16 * fur, y * k); if (fur > 0.4) { g.moveTo(x * 0.6, y * 0.6); g.lineTo(x * 0.6 - s * 0.25 * fur, y * 0.68); } } g.stroke(); }
  g.fillStyle = ink; g.beginPath(); if (hunts > 0.5) { g.moveTo(hx + r * 2.1, hy - r * 0.12); g.quadraticCurveTo(hx + r * 0.7, hy - r * 1.15, hx - r * 0.7, hy - r * 0.8); g.quadraticCurveTo(hx - r * 1.1, hy, hx - r * 0.7, hy + r * 0.8); g.quadraticCurveTo(hx + r * 0.7, hy + r * 1.15, hx + r * 2.1, hy + r * 0.12); g.closePath(); } else g.ellipse(hx, hy, r * 1.12, r, 0, 0, TAU); both();
  if (hunts > 0.5) { g.fillStyle = "#fff"; g.beginPath(); for (const side of [1, -1]) for (const k of [1.05, 1.5]) { g.moveTo(hx + r * k, hy + side * r * (1.02 - k * 0.42)); g.lineTo(hx + r * (k + 0.16), hy + side * r * (1.3 - k * 0.42)); g.lineTo(hx + r * (k + 0.28), hy + side * r * (0.9 - k * 0.42)); } g.fill(); }
  const e = s * (0.1 + eyes * 0.19); for (const side of [1, -1]) { g.fillStyle = "#fff"; g.beginPath(); g.arc(hx + r * 0.3, hy + side * r * 0.62, e, 0, TAU); both(); g.fillStyle = dark; g.beginPath(); g.arc(hx + r * 0.3 + e * 0.3, hy + side * r * 0.62, e * 0.55, 0, TAU); g.fill(); }
}
/** Fits a creature into a small canvas, however long its neck is. */
export function portrait(canvas, genes, hue, t = 0, room = 0.86) {
  const d = Math.min(devicePixelRatio || 1, 2), W = canvas.clientWidth, H = canvas.clientHeight; if (!W || !H) return; if (canvas.width !== Math.round(W * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
  const g = canvas.getContext("2d"), long = 1.05 + genes[4] * 0.45, left = long + (genes[0] > 0.3 ? 0.35 + genes[0] * 0.75 : long * 0.55), right = long * 0.8 + genes[8] * 1.9 + (0.44 + genes[9] * 0.24) * (genes[1] > 0.5 ? 2.1 : 1.1), s = Math.min((W * room) / (left + right), (H * room) / 3.9);
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); g.save(); g.translate(W / 2 - ((right - left) / 2) * s, H / 2); drawBody(g, genes, hue, s, t); g.restore();
}
