import { TAU, clamp, fit, glow, rng, still } from "../art.js";
export class Scene {
  constructor(c) { this.c = c; this.g = c.getContext("2d"); this.reset(); }
  reset() { this.t = 0; this.shown = null; this.rocks = null; }
  draw(w, dt) {
    const g = this.g, size = fit(this.c, g); if (!size) return; const { W, H } = size; this.t += dt;
    const m = Math.min(W / (w.w + 1.4), (H - 146) / (w.h + 0.4)), ox = (W - w.w * m) / 2, oy = 56 + (H - 146 - w.h * m) / 2, X = (x) => ox + x * m, Y = (y) => oy + y * m;
    if (!this.shown || this.shown.length !== w.seen.length) this.shown = new Float32Array(w.seen.length);
    if (!this.rocks || this.of !== w.rocks) { this.of = w.rocks; const r = rng(91); this.rocks = Array.from(w.rocks, () => ({ p: Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU + r() * 0.35, q = 0.4 + r() * 0.13; return [Math.cos(a) * q, Math.sin(a) * q]; }), l: 44 + r() * 14, h: 262 + r() * 18 })); this.dust = Array.from(w.rocks, () => r()); }
    g.fillStyle = "#08070D"; g.fillRect(0, 0, W, H);
    g.save(); g.beginPath(); g.roundRect(X(0), Y(0), w.w * m, w.h * m, 10); g.clip(); g.fillStyle = "#0E0A18"; g.fillRect(X(0), Y(0), w.w * m, w.h * m);
    g.fillStyle = "#1B1430"; for (let y = 0; y < w.h; y++) for (let x = 0; x < w.w; x++) if (!w.seen[y * w.w + x]) { g.beginPath(); g.arc(X(x + 0.5), Y(y + 0.5), 1, 0, TAU); g.fill(); } // nothing known here yet
    for (let i = 0; i < w.seen.length; i++) if (w.seen[i]) { const v = (this.shown[i] = still ? 1 : Math.min(1, this.shown[i] + dt * 3.5)), x = i % w.w, y = Math.floor(i / w.w); g.globalAlpha = v; g.fillStyle = `hsl(${264 + this.dust[i] * 8} 30% ${17 + this.dust[i] * 2.6}%)`; g.fillRect(X(x) - 0.4, Y(y) - 0.4, m + 0.8, m + 0.8); }
    for (let i = 0; i < w.seen.length; i++) if (w.seen[i] && w.rocks[i]) { const k = this.rocks[i], x = X((i % w.w) + 0.5), y = Y(Math.floor(i / w.w) + 0.5), v = this.shown[i]; g.globalAlpha = v; g.fillStyle = "rgba(6,4,12,.5)"; g.beginPath(); k.p.forEach(([a, b], j) => g[j ? "lineTo" : "moveTo"](x + (a + 0.1) * m, y + (b + 0.14) * m)); g.fill(); g.fillStyle = `hsl(${k.h} 24% ${k.l}%)`; g.beginPath(); k.p.forEach(([a, b], j) => g[j ? "lineTo" : "moveTo"](x + a * m * (0.6 + v * 0.4), y + b * m * (0.6 + v * 0.4))); g.fill(); g.fillStyle = "rgba(255,255,255,.17)"; g.beginPath(); k.p.forEach(([a, b], j) => g[j ? "lineTo" : "moveTo"](x + (a * 0.6 - 0.07) * m, y + (b * 0.6 - 0.09) * m)); g.fill(); }
    g.globalAlpha = 1; g.lineCap = g.lineJoin = "round";
    if (w.trail.length > 1) { g.strokeStyle = "rgba(212,192,255,.32)"; g.lineWidth = m * 0.42; g.beginPath(); w.trail.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](X(x), Y(y))); g.stroke(); }
    if (w.plan.length && !w.result) { g.strokeStyle = "#A77BFF"; g.lineWidth = Math.max(2, m * 0.13); g.setLineDash([m * 0.28, m * 0.3]); g.lineDashOffset = still ? 0 : -this.t * m * 1.4; g.beginPath(); g.moveTo(X(w.x), Y(w.y)); for (const [x, y] of w.plan) g.lineTo(X(x), Y(y)); g.stroke(); g.setLineDash([]); }
    const gx = X(w.goal.x), gy = Y(w.goal.y), beat = still ? 0.5 : (this.t * 0.7) % 1; g.strokeStyle = `rgba(74,222,155,${1 - beat})`; g.lineWidth = 2; g.beginPath(); g.arc(gx, gy, m * (0.3 + beat * 1.3), 0, TAU); g.stroke(); glow(g, gx, gy, m * 1.6, "74,222,155", 0.45); g.fillStyle = "#4ADE9B"; g.beginPath(); g.arc(gx, gy, m * 0.24, 0, TAU); g.fill();
    if (!w.result) { const sweep = still ? 1 : (this.t * 1.1) % 1; g.strokeStyle = `rgba(167,123,255,${0.35 * (1 - sweep)})`; g.lineWidth = 1.5; g.beginPath(); g.arc(X(w.x), Y(w.y), m * 5.2 * sweep, 0, TAU); g.stroke(); }
    glow(g, X(w.x), Y(w.y), m * 2.6, "167,123,255", 0.3); g.restore(); this.rover(X(w.x), Y(w.y), m * 0.95, w);
  }
  rover(x, y, s, w) {
    const g = this.g; g.save(); g.translate(x, y); g.rotate(w.angle); g.fillStyle = "#1A1328";
    for (const a of [-0.3, 0, 0.3]) for (const b of [-1, 1]) { g.beginPath(); g.roundRect((a - 0.11) * s, (b * 0.33 - 0.07) * s, 0.22 * s, 0.14 * s, 0.05 * s); g.fill(); }
    g.fillStyle = "#F1EAFB"; g.beginPath(); g.roundRect(-0.36 * s, -0.25 * s, 0.72 * s, 0.5 * s, 0.12 * s); g.fill(); g.fillStyle = "#7950D8"; g.beginPath(); g.roundRect(-0.28 * s, -0.18 * s, 0.32 * s, 0.36 * s, 0.05 * s); g.fill();
    g.fillStyle = "#1B1430"; g.beginPath(); g.arc(0.2 * s, 0, 0.12 * s, 0, TAU); g.fill(); g.fillStyle = "#D4C0FF"; for (const b of [-1, 1]) { g.beginPath(); g.arc(0.23 * s, b * 0.045 * s, 0.03 * s, 0, TAU); g.fill(); } g.restore();
  }
}
