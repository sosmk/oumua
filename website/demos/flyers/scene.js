import { TAU, clamp, fit, glow, rng, sky, stars, still } from "../art.js";
const r = rng(13), EDGE = Array.from({ length: 40 }, () => r());
export class Scene {
  constructor(c) { this.c = c; this.g = c.getContext("2d"); this.reset(); }
  reset() { this.t = 0; }
  draw(w, dt) {
    const g = this.g, size = fit(this.c, g); if (!size) return; const { W, H } = size; this.t += dt;
    const top = 64, m = (H - 100 - top) / 20, x0 = W * 0.27, X = (x) => x0 + x * m, Y = (y) => top + (20 - y) * m; sky(g, W, H, "#2A1A52"); stars(g, W, H, { dx: w.gone * 3, fade: 0.8 });
    for (const q of w.gates) { this.pillar(X(q.x), -10, Y(q.y + 2.3), m, 1); this.pillar(X(q.x), Y(q.y - 2.3), H + 10, m, -1); }
    const L = w.flyers.filter((f) => !f.down || X(f.x) > -40); for (const f of L) if (f.down) this.rock(X(f.x), Y(f.y), m * 0.56, f, true); for (const f of L) if (!f.down) this.rock(x0, Y(f.y), m * 0.56, f, false);
    if (w.brain) this.brain(w.brain, W - Math.min(230, W * 0.42) - 20, 78, Math.min(230, W * 0.42), W < 520 ? 84 : 120);
  }
  pillar(x, a, b, m, side) { const g = this.g, w = m * 0.85; if (x < -w * 2 || x > this.c.clientWidth + w * 2 || b <= a) return; const q = g.createLinearGradient(x - w, 0, x + w, 0); q.addColorStop(0, "#6B5A97"); q.addColorStop(0.4, "#4A3C70"); q.addColorStop(1, "#251B3E"); g.fillStyle = q; g.beginPath(); const n = Math.max(2, Math.ceil((b - a) / 26)); for (let i = 0; i <= n; i++) g.lineTo(x - w - EDGE[i % 40] * 5, a + ((b - a) * i) / n); for (let i = n; i >= 0; i--) g.lineTo(x + w + EDGE[(i + 17) % 40] * 5, a + ((b - a) * i) / n); g.closePath(); g.fill(); g.fillStyle = "#B892FF"; g.fillRect(x - w - 3, side > 0 ? b - 3 : a, w * 2 + 6, 3); }
  rock(x, y, s, f, down) {
    const g = this.g, a = down ? 0.7 : clamp(-f.v * 0.045, -0.5, 0.6); g.save(); g.translate(x, y); g.rotate(a); g.globalAlpha = down ? 0.35 : 0.9;
    if (!down) { const l = s * (1.5 + f.kick * 1.6); for (const [wd, ln, c] of [[0.62, 1, "#7950D8"], [0.36, 0.7, "#C9A9FF"]]) { g.fillStyle = c; g.beginPath(); g.moveTo(-s * 0.5, -s * wd); g.quadraticCurveTo(-s * 1.1, -s * wd * 0.6, -s * 0.6 - l * ln, 0); g.quadraticCurveTo(-s * 1.1, s * wd * 0.6, -s * 0.5, s * wd); g.fill(); } }
    g.fillStyle = "#3A3247"; g.strokeStyle = "#D4C0FF"; g.lineWidth = Math.max(1, s * 0.09); g.beginPath(); g.ellipse(0, 0, s, s * 0.72, 0, 0, TAU); g.fill(); g.stroke(); g.fillStyle = "#fff"; for (const k of [0.25, 0.62]) { g.beginPath(); if (down) g.rect(s * (k - 0.1), -s * 0.12, s * 0.22, s * 0.07); else g.ellipse(s * k, -s * 0.1, s * 0.11, s * 0.2, 0, 0, TAU); g.fill(); } g.restore();
  }
  /** The best brain so far. Purple lines say "flap", orange lines say "don't", and thicker ones matter more. */
  brain(b, x, y, w, h) {
    const g = this.g, IN = ["height", "climb", "distance", "gap"], A = IN.map((_, i) => [x + 58, y + (h * i) / 3]), M = Array.from({ length: 5 }, (_, i) => [x + 58 + (w - 58) * 0.52, y - 8 + ((h + 16) * i) / 4]), O = [x + w - 6, y + h / 2];
    g.fillStyle = "rgba(8,7,13,.72)"; g.beginPath(); g.roundRect(x - 14, y - 46, w + 26, h + 66, 12); g.fill();
    const line = (p, q, v) => { g.strokeStyle = v > 0 ? `rgba(184,146,255,${clamp(Math.abs(v), 0.12, 0.9)})` : `rgba(255,164,110,${clamp(Math.abs(v), 0.12, 0.9)})`; g.lineWidth = clamp(Math.abs(v) * 2, 0.5, 4); g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); };
    for (let i = 0; i < 5; i++) { const k = i * 6, out = b[k + 5]; for (let j = 0; j < 4; j++) line(A[j], M[i], b[k + 1 + j] * Math.sign(out)); line(M[i], O, Math.abs(out) * Math.sign(out) || 0); }
    g.fillStyle = "#F7F4FC"; for (const p of [...A, ...M, O]) { g.beginPath(); g.arc(p[0], p[1], 3.5, 0, TAU); g.fill(); } g.font = "500 13px Inter, sans-serif"; g.fillStyle = "#CFC6DE"; g.textAlign = "right"; IN.forEach((n, i) => g.fillText(n, A[i][0] - 9, A[i][1] + 4)); g.fillText("Best brain", x + w, y - 24); g.textAlign = "left";
  }
}
