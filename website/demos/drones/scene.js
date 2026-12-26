import { TAU, clamp, fit, sky, stars, still } from "../art.js";
export class Scene {
  constructor(c) { this.c = c; this.g = c.getContext("2d"); this.reset(); this.dots = new Map(); }
  reset() { this.t = 0; }
  /** A soft light in one color, drawn once and reused. */
  dot(hue) { const h = Math.round(hue / 6) * 6; let d = this.dots.get(h); if (!d) { d = document.createElement("canvas"); d.width = d.height = 96; const g = d.getContext("2d"), q = g.createRadialGradient(48, 48, 0, 48, 48, 48); q.addColorStop(0, "#fff"); q.addColorStop(0.1, `hsla(${h},100%,86%,1)`); q.addColorStop(0.24, `hsla(${h},95%,66%,.55)`); q.addColorStop(1, `hsla(${h},95%,55%,0)`); g.fillStyle = q; g.fillRect(0, 0, 96, 96); this.dots.set(h, d); } return d; }
  draw(w, dt) {
    const g = this.g, size = fit(this.c, g); if (!size) return; const { W, H } = size; this.t += dt;
    const a = still ? 0.4 : 0.4 + this.t * 0.07, c = Math.cos(a), s = Math.sin(a), far = 48, f = Math.min(W * 1.5, H * 1.22), hy = H * 0.52, P = (x, y, z) => { const q = x * c + z * s, d = far - (z * c - x * s); return [W / 2 + (q * f) / d, hy + ((13.5 - y) * f) / d, f / d]; };
    const ground = P(0, 0, 0)[1]; sky(g, W, H, "#241645"); stars(g, W, H, { below: ground - 60 });
    g.strokeStyle = "rgba(121,80,216,.2)"; g.lineWidth = 1; for (let i = -5; i <= 5; i++) { for (const [p, q] of [[[i * 5, 0, -25], [i * 5, 0, 25]], [[-25, 0, i * 5], [25, 0, i * 5]]]) { const A = P(...p), B = P(...q); g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke(); } }
    const L = w.drones.map((d) => ({ d, p: P(d.x, d.y, d.z), q: P(d.x, 0, d.z) })).sort((m, n) => m.p[2] - n.p[2]);
    g.globalCompositeOperation = "lighter";
    for (const { d, q } of L) if (d.glow > 0.05) { const r = q[2] * 1.1; g.globalAlpha = 0.16 * d.glow; g.save(); g.translate(q[0], q[1]); g.scale(1, 0.3); g.drawImage(this.dot(d.hue), -r, -r, r * 2, r * 2); g.restore(); }
    for (const { d, p } of L) { const r = p[2] * 1.15; if (d.glow > 0.03) { g.globalAlpha = d.glow; g.drawImage(this.dot(d.hue), p[0] - r, p[1] - r, r * 2, r * 2); } }
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    for (const { d, p } of L) { const r = Math.max(1.6, p[2] * 0.15); g.fillStyle = d.down ? "#5A4D78" : "#fff"; g.beginPath(); g.arc(p[0], p[1], r, 0, TAU); g.fill(); if (d.i === w.leader && !d.down) { g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 1.5; g.beginPath(); g.arc(p[0], p[1], p[2] * 0.62, 0, TAU); g.stroke(); g.fillStyle = "#fff"; g.font = "600 13px Inter, sans-serif"; g.fillText("Leader", p[0] + p[2] * 0.62 + 6, p[1] + 4); } }
  }
}
