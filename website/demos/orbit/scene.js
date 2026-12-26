import { TAU, clamp, fit, glow, rng, stars, still } from "../art.js";
const R = 6371, r = rng(5), LAND = Array.from({ length: 13 }, () => ({ a: r() * TAU, d: Math.sqrt(r()) * 0.86, s: 0.12 + r() * 0.24, p: Array.from({ length: 9 }, () => 0.7 + r() * 0.5), q: 0.5 + r() * 0.5 }));
export class Scene {
  constructor(c) { this.c = c; this.g = c.getContext("2d"); this.reset(); }
  reset() { this.t = 0; }
  draw(w, dt) {
    const g = this.g, size = fit(this.c, g); if (!size) return; const { W, H } = size; this.t += dt;
    const cx = W / 2, cy = (H - 70) / 2 + 12, k = Math.min(W, H - 90) / 2 / (R + w.target + 900), pr = R * k, X = (x) => cx + x * k, Y = (y) => cy - y * k;
    g.fillStyle = "#08070D"; g.fillRect(0, 0, W, H); stars(g, W, H);
    glow(g, cx, cy, pr * 1.32, "121,80,216", 0.55);
    g.save(); g.beginPath(); g.arc(cx, cy, pr, 0, TAU); g.clip(); const sea = g.createRadialGradient(cx - pr * 0.45, cy - pr * 0.5, pr * 0.1, cx, cy, pr); sea.addColorStop(0, "#5B45A8"); sea.addColorStop(0.55, "#33256B"); sea.addColorStop(1, "#160F30"); g.fillStyle = sea; g.fillRect(cx - pr, cy - pr, pr * 2, pr * 2);
    const turn = still ? 0 : (w.ms / 86400000) * TAU * 3; g.fillStyle = "#6A52B0"; g.beginPath();
    for (const l of LAND) { const x = cx + Math.cos(l.a + turn) * l.d * pr, y = cy + Math.sin(l.a + turn) * l.d * pr; const at = (i) => { const a = ((i % 9) / 9) * TAU + turn, q = l.p[i % 9] * l.s * pr; return [x + Math.cos(a) * q, y + Math.sin(a) * q * l.q]; }, half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; g.moveTo(...half(at(0), at(1))); for (let i = 1; i <= 9; i++) g.quadraticCurveTo(...at(i), ...half(at(i), at(i + 1))); g.closePath(); }
    g.fill();
    const dark = g.createLinearGradient(cx - pr * 0.5, cy - pr * 0.5, cx + pr * 0.8, cy + pr * 0.8); dark.addColorStop(0, "rgba(8,7,13,0)"); dark.addColorStop(1, "rgba(8,7,13,.86)"); g.fillStyle = dark; g.fillRect(cx - pr, cy - pr, pr * 2, pr * 2); g.restore();
    g.strokeStyle = "rgba(212,192,255,.55)"; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, pr, 0, TAU); g.stroke();
    g.setLineDash([3, 8]); g.lineCap = "round"; g.strokeStyle = w.held > 0 ? "#4ADE9B" : "rgba(212,192,255,.6)"; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, (R + w.target) * k, 0, TAU); g.stroke(); g.setLineDash([]);
    const T = w.trail; g.lineWidth = 2.5; for (let i = 1; i < T.length; i++) { g.strokeStyle = `rgba(167,123,255,${(i / T.length) * 0.95})`; g.beginPath(); g.moveTo(X(T[i - 1][0]), Y(T[i - 1][1])); g.lineTo(X(T[i][0]), Y(T[i][1])); g.stroke(); }
    if (T.length) { g.beginPath(); g.moveTo(X(T.at(-1)[0]), Y(T.at(-1)[1])); g.lineTo(X(w.x), Y(w.y)); g.stroke(); }
    this.craft(X(w.x), Y(w.y), clamp(Math.min(W, H) * 0.058, 26, 44), w);
  }
  craft(x, y, s, w) {
    const g = this.g, n = w.now(), on = w.fuel > 0 && !w.result; glow(g, x, y, s * 1.7, "167,123,255", 0.4);
    g.save(); g.translate(x, y); g.rotate(-Math.atan2(n.ux, -n.uy)); // the front points along the orbit
    const jet = (dx, dy, p) => { if (Math.abs(p) < 0.03 || !on) return; const l = s * (0.3 + Math.min(1, Math.abs(p)) * 1.1) * (still ? 1 : 0.85 + Math.random() * 0.3), q = p > 0 ? -1 : 1, a = Math.atan2(dy * q, dx * q); g.save(); g.rotate(a); for (const [wd, ln, c] of [[0.16, 1, "#A77BFF"], [0.08, 0.6, "#FFFFFF"]]) { g.fillStyle = c; g.beginPath(); g.moveTo(s * 0.26, -s * wd); g.lineTo(s * 0.26 + l * ln, 0); g.lineTo(s * 0.26, s * wd); g.fill(); } g.restore(); };
    jet(1, 0, w.along); jet(0, -1, w.out);
    g.fillStyle = "#6B55B8"; for (const q of [-1, 1]) { g.fillRect(-s * 0.17, q * s * 0.3 + (q < 0 ? -s * 0.62 : 0), s * 0.34, s * 0.62); } g.strokeStyle = "rgba(8,7,13,.65)"; g.lineWidth = 1; for (const q of [-1, 1]) for (let i = 1; i < 4; i++) { const v = q * (s * 0.3 + (s * 0.62 * i) / 4); g.beginPath(); g.moveTo(-s * 0.17, v); g.lineTo(s * 0.17, v); g.stroke(); }
    g.fillStyle = "#F1EAFB"; g.beginPath(); g.roundRect(-s * 0.25, -s * 0.2, s * 0.5, s * 0.4, s * 0.08); g.fill(); g.fillStyle = "#1B1430"; g.beginPath(); g.arc(s * 0.08, 0, s * 0.12, 0, TAU); g.fill(); g.fillStyle = "#D4C0FF"; for (const q of [-1, 1]) { g.beginPath(); g.arc(s * 0.1, q * s * 0.045, s * 0.028, 0, TAU); g.fill(); } g.restore();
  }
}
