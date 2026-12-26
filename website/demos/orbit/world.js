// A satellite going around a planet. Kilometres and seconds, with real orbital motion and an engine that's stronger than most real ones.
const MU = 398600, R = 6371, STEP = 1000;
export class World {
  static label = "Space weather"; static options = [["0.3", "Calm"], ["1", "Bumpy"], ["2.6", "Solar storm"]]; static start = "1"; static memory = 32 * 1024; static speed = 380;
  constructor({ option = "1" } = {}) {
    const r = R + 600; Object.assign(this, { ms: 0, x: r, y: 0, vx: 0, vy: Math.sqrt(MU / r), along: 0, out: 0, fuel: 100, held: 0, result: 0, target: 2400, rough: Number(option), messages: [], trail: [] });
    const read = { height: () => this.now().height, climb: () => this.now().climb, speed: () => this.now().speed, target: () => this.target, fuel: () => this.fuel, "planet radius": () => R, "planet pull": () => MU, holding: () => (this.result ? 1 : 0) };
    this.machines = [{ device: { read: (n) => read[n]?.(), write: (n, v) => { v = Math.max(-1, Math.min(1, v || 0)); if (n === "push along") this.along = v; else if (n === "push out") this.out = v; else return false; return true; },
      send: (n, t) => { if (n !== "radio") return false; this.messages.push({ time: this.ms / 60000, text: t }); return true; } } }];
  }
  now() { const r = Math.hypot(this.x, this.y), ux = this.x / r, uy = this.y / r; return { height: r - R, climb: this.vx * ux + this.vy * uy, speed: this.vy * ux - this.vx * uy, ux, uy, r }; }
  pass(ms) { const end = this.ms + ms; while (this.ms < end) { this.ms += STEP; if (!this.result) this.tick(1); } }
  tick(dt) {
    const s = this.now(), t = this.ms / 1000, on = this.fuel > 0 ? 1 : 0, push = 0.006 * on;
    this.fuel = Math.max(0, this.fuel - (Math.abs(this.along) + Math.abs(this.out)) * 0.36 * dt * on);
    const bump = 0.0000105 * this.rough, bx = bump * Math.sin(t / 410) + bump * 0.6 * Math.sin(t / 137 + 2), by = bump * Math.cos(t / 530 + 1);
    const g = -MU / (s.r * s.r), ax = g * s.ux + push * (this.out * s.ux - this.along * s.uy) + bx, ay = g * s.uy + push * (this.out * s.uy + this.along * s.ux) + by;
    this.vx += ax * dt; this.vy += ay * dt; this.x += this.vx * dt; this.y += this.vy * dt;
    if (this.ms % 20000 === 0) { this.trail.push([this.x, this.y]); if (this.trail.length > 420) this.trail.shift(); }
    const h = this.now().height; this.held = Math.abs(h - this.target) < 20 ? this.held + dt : 0;
    if (h < 0) this.result = -1; else if (this.held > 5400) this.result = 1; else if (t > 60000) this.result = -1;
  }
  outcome() { return this.result > 0 ? "Steady in its new orbit." : "It didn't make it to the new orbit."; }
  numbers() { const s = this.now(); return [["Height", `${s.height.toFixed(0)} km`], ["Speed", `${s.speed.toFixed(2)} km/s`], ["Fuel", `${this.fuel.toFixed(0)}%`]]; }
}
