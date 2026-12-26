// Draws the rocket's world. World units are metres; the camera keeps the rocket and the pad in view and moves in as it comes down.
import { TAU, clamp, fit, mix, sky, stars, still } from "../art.js";
const HILLS = [[0.5, 90, "#171029"], [1, 46, "#110C1F"]];
export class Scene {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext("2d"); this.reset(); }
  reset() { this.trail = []; this.bits = []; this.dust ??= Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: 0.4 + Math.random() })); this.cam = null; this.t = 0; }
  view(w) { // metres across the height of the picture, and what it's centred on. The ground sits a quarter of the way up.
    const span = clamp(w.y * 1.85 + 70 + Math.abs(w.x) * 0.2 + w.set.pad * 1.5, 105, 3400);
    return { span, x: w.x * 0.5, y: span * 0.23 };
  }
  draw(w, dt) {
    const { c, g } = this, size = fit(c, g); if (!size) return;
    const { W, H } = size; this.t += dt;
    const v = this.view(w), k = this.cam ? 1 - Math.exp(-dt * 3) : 1, cam = (this.cam = this.cam ? { span: mix(this.cam.span, v.span, k), x: mix(this.cam.x, v.x, k), y: mix(this.cam.y, v.y, k) } : v);
    const m = H / cam.span, X = (x) => W * (W > 520 ? 0.6 : 0.56) + (x - cam.x) * m, Y = (y) => H / 2 - (y - cam.y) * m, gy = Y(0);
    // sky
    sky(g, W, H); if (w.set.air < 0.3) { g.fillStyle = `rgba(8,7,13,${0.75 - w.set.air * 2.5})`; g.fillRect(0, 0, W, H); } stars(g, W, H, { below: gy, dy: (cam.y * 0.02) % 20 });
    for (const [par, high, col] of HILLS) { g.fillStyle = col; g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= 60; i++) { const px = (i / 60) * W, u = px * 0.011 + cam.x * 0.004 * par + par * 9; g.lineTo(px, gy - high * (0.55 + 0.25 * Math.sin(u) + 0.2 * Math.sin(u * 2.3 + 1)) * clamp(1.4 - cam.span / 2400, 0.4, 1.2)); } g.lineTo(W, H); g.fill(); }
    g.fillStyle = "#0C0916"; g.fillRect(0, gy, W, H - gy + 1);
    // the sea, when the pad is a ship
    const px = w.padX(), ship = w.set.pad > 0;
    if (ship) { const sea = g.createLinearGradient(0, gy, 0, H); sea.addColorStop(0, "#2B2356"); sea.addColorStop(1, "#0C0916"); g.fillStyle = sea; g.fillRect(0, gy + 3, W, H); g.strokeStyle = "rgba(167,123,255,.3)"; g.lineWidth = 1.5; for (let j = 0; j < 5; j++) { const y = gy + 12 + j * j * 5 + j * 6; g.beginPath(); for (let x = -20; x <= W + 20; x += 10) { const q = y + Math.sin(x * 0.03 / (1 + j * 0.25) + this.t * (1.1 - j * 0.12) + j * 2) * (1.5 + j * 0.7); x < -10 ? g.moveTo(x, q) : g.lineTo(x, q); } g.stroke(); } }
    // wind you can see: faster and longer streaks for stronger wind, none without air
    const blow = w.wind(), air = w.set.air; if (air > 0 && Math.abs(blow) > 0.5) { g.strokeStyle = `rgba(212,192,255,${0.12 + Math.min(0.3, air * 0.22)})`; g.lineWidth = 1.4; g.beginPath(); for (const d of this.dust) { d.x += (blow * dt * d.s * 0.03); d.x -= Math.floor(d.x); const x = d.x * (W + 120) - 60, y = d.y * gy; g.moveTo(x, y); g.lineTo(x - blow * d.s * 1.9, y); } g.stroke(); }
    // pad
    const pw = Math.max(20 * m, 13), lit = clamp(1 - w.y / 260, 0, 1) * (w.power > 0.02 ? 1 : 0);
    g.fillStyle = "#5B4A86"; g.fillRect(X(px) - pw, gy - 1, pw * 2, Math.max(3, 1.6 * m)); g.fillStyle = "#D4C0FF"; g.fillRect(X(px) - pw, gy - 1, pw * 2, 2);
    if (ship) { g.fillStyle = "#3B2F63"; g.beginPath(); g.moveTo(X(px) - pw * 1.12, gy + 2); g.lineTo(X(px) + pw * 1.12, gy + 2); g.lineTo(X(px) + pw * 0.95, gy + Math.max(9, 6 * m)); g.lineTo(X(px) - pw * 0.95, gy + Math.max(9, 6 * m)); g.fill(); }
    for (const s of [-1, 1]) { const on = still || Math.sin(this.t * 5) > 0; g.fillStyle = on ? "#4ADE9B" : "#1E4D3B"; g.beginPath(); g.arc(X(px) + s * pw, gy - 3, 3, 0, TAU); g.fill(); }
    if (lit) { const L = g.createRadialGradient(X(w.x), gy, 0, X(w.x), gy, 60 * m + 40); L.addColorStop(0, `rgba(190,150,255,${0.55 * lit})`); L.addColorStop(1, "rgba(190,150,255,0)"); g.fillStyle = L; g.save(); g.scale(1, 0.25); g.translate(0, gy * 3); g.fillRect(0, gy - 4 * H, W, 8 * H); g.restore(); }
    // where it has been
    const last = this.trail.at(-1); if (dt && !w.result && (!last || Math.hypot(last[0] - w.x, last[1] - w.y) > 6)) this.trail.push([w.x, w.y]);
    if (this.trail.length > 1) { g.strokeStyle = "rgba(167,123,255,.38)"; g.lineWidth = 1.5; g.beginPath(); this.trail.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
    // smoke and sparks
    if (dt && w.engines < 3 && !w.result && Math.random() < 0.7) this.puff(w.x + 2, w.y, w.vx * 0.4 + w.wind() * 0.4, w.vy * 0.5, "120,105,150", 1.1);
    if (dt && w.y < 28 && w.power > 0.05 && !w.result) for (let i = 0; i < 3; i++) this.puff(w.x + (Math.random() - 0.5) * 6, 0, (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() ** 2 * 62), Math.random() * 7, "205,190,235", 1.2 + Math.random() * 0.5);
    if (w.result && !this.ended && dt) { this.ended = true; if (w.result < 0) for (let i = 0; i < 70; i++) { const a = Math.random() * Math.PI, s = 8 + Math.random() * 34; this.puff(w.x, 3, Math.cos(a) * s, Math.sin(a) * s, i % 3 ? "255,150,120" : "190,150,255", 1.9); } }
    if (!w.result) this.ended = false;
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) { b.x += b.vx * dt; b.y = Math.max(0.6, b.y + b.vy * dt); b.vx *= 1 - 1.4 * dt; b.vy -= (b.life > 1.7 ? 9 : 0) * dt; const q = b.age / b.life; const R = (3 + q * 13) * m + 2, bx = X(b.x), by = Y(b.y + q * 3), S = g.createRadialGradient(bx, by, 0, bx, by, R), al = (1 - q) * Math.min(1, b.age * 6) * (b.life > 1.7 ? 0.6 : 0.16); S.addColorStop(0, `rgba(${b.rgb},${al})`); S.addColorStop(1, `rgba(${b.rgb},0)`); g.fillStyle = S; g.beginPath(); g.arc(bx, by, R, 0, TAU); g.fill(); }
    if (!(w.result < 0)) this.rocket(X(w.x), Y(w.y), Math.max(26 * m, 58), w);
  }
  puff(x, y, vx, vy, rgb, life) { this.bits.push({ x, y, vx, vy, rgb, age: 0, life }); }
  rocket(x, y, h, w) { // (x, y) is where its feet are; h is its height on screen
    const g = this.g, r = h * 0.105, p = w.power, legs = clamp((190 - w.y) / 90, 0, 1);
    g.save(); g.translate(x, y); g.rotate(w.tilt); g.translate(0, -h * 0.1);
    if (p > 0.02) {
      const f = still ? 1 : 0.9 + Math.random() * 0.2, len = h * (0.28 + p * 0.95) * f, lean = -w.steer * r * 1.6;
      const glow = g.createRadialGradient(0, len * 0.3, 0, 0, len * 0.3, len); glow.addColorStop(0, "rgba(167,123,255,.55)"); glow.addColorStop(1, "rgba(167,123,255,0)"); g.fillStyle = glow; g.beginPath(); g.arc(0, len * 0.3, len, 0, TAU); g.fill();
      for (const k of w.engines > 2 ? [-1, 0, 1] : [-1, 0]) for (const [wd, ln, col] of [[1, 1, "#7950D8"], [0.7, 0.74, "#B892FF"], [0.4, 0.46, "#FFFFFF"]]) { const q = r * 0.42 * wd, o = k * r * 0.6, l = len * ln * (k ? 0.86 : 1); g.fillStyle = col; g.beginPath(); g.moveTo(o - q, 0); g.quadraticCurveTo(o - q * 1.1, l * 0.5, o + lean * ln, l); g.quadraticCurveTo(o + q * 1.1, l * 0.5, o + q, 0); g.fill(); }
    }
    g.strokeStyle = "#B9AED0"; g.lineWidth = Math.max(1.5, r * 0.22); g.lineCap = "round";
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.9, -h * 0.13); g.lineTo(s * mix(r * 1.05, r * 2.7, legs), mix(-h * 0.24, h * 0.1, legs)); g.stroke(); }
    const body = g.createLinearGradient(-r, 0, r, 0); body.addColorStop(0, "#FFFFFF"); body.addColorStop(0.45, "#E9E1F7"); body.addColorStop(1, "#8D7DB4"); g.fillStyle = body;
    g.beginPath(); g.moveTo(-r, 0); g.lineTo(-r, -h * 0.66); g.quadraticCurveTo(-r * 0.95, -h * 0.82, 0, -h * 0.9); g.quadraticCurveTo(r * 0.95, -h * 0.82, r, -h * 0.66); g.lineTo(r, 0); g.closePath(); g.fill();
    g.fillStyle = "#7950D8"; g.fillRect(-r, -h * 0.2, r * 2, h * 0.045); g.fillRect(-r, -h * 0.63, r * 2, h * 0.025);
    g.fillStyle = "#1B1430"; g.beginPath(); g.arc(-r * 0.1, -h * 0.52, r * 0.5, 0, TAU); g.fill(); // two eyes behind the window
    g.fillStyle = "#D4C0FF"; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(-r * 0.1 + s * r * 0.17, -h * 0.52, r * 0.085, r * 0.15, 0, 0, TAU); g.fill(); }
    if (w.engines < 3) { g.fillStyle = "#FF6B81"; g.beginPath(); g.arc(r * 0.6, -r * 0.18, r * 0.3, 0, TAU); g.fill(); }
    g.fillStyle = "#3A2E58"; g.beginPath(); g.moveTo(-r * 0.75, 0); g.lineTo(r * 0.75, 0); g.lineTo(r * 0.55, -r * 0.35); g.lineTo(-r * 0.55, -r * 0.35); g.fill();
    g.restore();
  }
}
