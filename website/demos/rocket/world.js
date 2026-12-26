// The rocket the program flies, and the weather it flies in. A made-up rocket in metres, tonnes and seconds, not a model of a real one.
// core/examples/rocket.c has the same rocket in C, and a test checks that both land in exactly the same place.
const DT = 0.01, CALM = { wind: 0, gusts: 0, gravity: 9.8, air: 1, pad: 0, offset: 260, fuel: 100 };
const PRESETS = {
  calm: {}, windy: { wind: 14, gusts: 4 }, storm: { wind: -26, gusts: 11, offset: -300 }, moon: { gravity: 1.6, air: 0 }, mars: { gravity: 3.7, air: 0.1, wind: 25, gusts: 9 },
  sea: { wind: 9, gusts: 4, pad: 8 }, heavy: { gravity: 11, air: 1.5, wind: 10, gusts: 3 }, all: { wind: 24, gusts: 10, pad: 7, offset: 380, fuel: 80 },
};
const sign = (v) => (v < 0 ? -1 : 1);
export class World {
  static label = "Conditions"; static options = [["windy", "Windy"], ["calm", "Calm"], ["storm", "Storm"], ["sea", "Ship at sea"], ["moon", "Moon"], ["mars", "Mars"], ["heavy", "Heavy planet"], ["all", "All at once"], ["random", "Surprise me"]]; static memory = 32 * 1024;
  static controls = [
    { id: "wind", label: "Wind", min: -30, max: 30, step: 1, show: (v) => (v ? `${Math.abs(v)} m/s ${v > 0 ? "to the right" : "to the left"}` : "none") },
    { id: "gusts", label: "Gusts", min: 0, max: 15, step: 1, show: (v) => (v ? `up to ${v} m/s` : "none") },
    { id: "gravity", label: "Gravity", min: 1.6, max: 12, step: 0.1, show: (v) => `${v.toFixed(1)} m/s²` },
    { id: "air", label: "Air", min: 0, max: 1.5, step: 0.1, show: (v) => (v ? `${Math.round(v * 100)}% of Earth's` : "none") },
    { id: "pad", label: "Pad moves", min: 0, max: 8, step: 1, show: (v) => (v ? `${v} m each way` : "no") },
    { id: "offset", label: "Off course", min: -400, max: 400, step: 10, before: true, show: (v) => `${Math.abs(v)} m` },
    { id: "fuel", label: "Fuel", min: 60, max: 100, step: 5, before: true, show: (v) => `${v}%` },
  ];
  static action = { label: "Cut an engine", run: (w) => w.cut() };
  /** The conditions behind a choice in the menu. */
  static conditions(option, random = Math.random) {
    if (option !== "random") return { ...CALM, ...PRESETS[option] };
    const r = (a, b, s = 1) => Math.round((a + random() * (b - a)) / s) * s, gravity = Math.round(r(1.6, 11, 0.1) * 10) / 10; // the pad only moves where there's enough gravity to follow it
    return { wind: r(-26, 26), gusts: r(0, 11), gravity, air: Math.round(r(0, 1.5, 0.1) * 10) / 10, pad: random() < 0.5 || gravity < 4 ? 0 : r(1, 7), offset: r(-380, 380, 10), fuel: r(80, 100, 5) };
  }
  constructor({ option = "windy", conditions = World.conditions(option) } = {}) {
    const c = (this.set = { ...conditions });
    Object.assign(this, { ms: 0, x: c.offset, y: 1500, vx: -12, vy: -90, tilt: 0.12, spin: 0, fuel: c.fuel, engine: 0, steer: 0, power: 0, engines: 3, felt: 0, result: 0, messages: [] });
    const deg = 57.29577951308232, read = {
      altitude: () => this.y, speed: () => this.vy, offset: () => this.x - this.padX(), drift: () => this.vx, tilt: () => this.tilt * deg, spin: () => this.spin * deg,
      gravity: () => this.set.gravity, air: () => this.set.air, "wind speed": () => Math.abs(this.wind()), "wind direction": () => sign(this.wind()), "pad speed": () => this.padSpeed(),
      weight: () => this.mass(), fuel: () => this.fuel, engines: () => this.engines, "engine power": () => this.power, "felt push": () => this.felt, landed: () => this.result };
    this.machines = [{ device: {
      read: (name) => read[name]?.(),
      write: (name, v) => { if (name === "engine") this.engine = v > 0 ? (v < 1 ? v : 1) : 0; else if (name === "steer") this.steer = v > -1 ? (v < 1 ? v : 1) : -1; else return false; return true; },
      send: (name, text) => { if (name !== "radio") return false; this.messages.push({ time: this.time, text }); return true; },
    } }];
  }
  get time() { return this.ms / 1000; }
  mass() { return 26 + this.fuel * 0.16; }
  padX() { return this.set.pad * Math.sin(this.time * 0.35); }
  padSpeed() { return this.set.pad * 0.35 * Math.cos(this.time * 0.35); }
  /** Wind where the rocket is right now, in metres a second. Positive blows to the right. It's weaker near the ground. */
  wind() { const t = this.time, low = this.y < 400 ? 0.35 + (this.y / 400) * 0.65 : 1; return (this.set.wind + this.set.gusts * (0.6 * Math.sin(t * 0.7) + 0.4 * Math.sin(t * 1.9 + 1))) * low; }
  /** One of the three engines stops for good. */
  cut() { if (this.engines === 3 && !this.result) { this.engines = 2; this.messages.push({ time: this.time, text: "An engine just failed", bad: true }); } }
  tick() {
    if (this.result) return;
    this.ms += 10;
    const m = this.mass(), side = this.vx - this.wind(), want = this.fuel > 0 ? this.engine : 0;
    this.power += (want - this.power) * 0.06; // engines take a moment to answer
    const share = this.engines / 3, push = (this.power * share * 1000) / m; this.fuel -= this.power * share * 5.2 * DT; if (this.fuel < 0) this.fuel = 0;
    const dragX = (-0.115 * this.set.air * side * Math.abs(side)) / m, dragY = (-0.0155 * this.set.air * this.vy * Math.abs(this.vy)) / m;
    this.spin += (this.steer * (0.3 + this.power * share) * 1.6 - this.spin * 0.5 - this.set.air * side * Math.abs(side) * 0.00012) * DT;
    this.tilt += this.spin * DT; this.felt = push + dragX * Math.sin(this.tilt) + dragY * Math.cos(this.tilt);
    this.vx += (push * Math.sin(this.tilt) + dragX) * DT; this.vy += (push * Math.cos(this.tilt) - this.set.gravity + dragY) * DT;
    this.x += this.vx * DT; this.y += this.vy * DT;
    if (this.y <= 0) {
      this.y = 0; this.power = 0;
      this.result = this.vy > -4 && Math.abs(this.vx - this.padSpeed()) < 2 && Math.abs(this.tilt) < 0.12 && Math.abs(this.x - this.padX()) < 20 ? 1 : -1;
    } else if (this.ms > 240000) this.result = -1;
  }
  numbers() { return [["Height", `${Math.round(this.y)} m`], ["Falling", `${this.result ? 0 : Math.max(0, Math.round(-this.vy))} m/s`], ["Fuel", `${Math.round(this.fuel)}%`]]; }
  outcome() { return this.result < 0 ? "It crashed." : "Landed."; }
  /** Moves the world on by `ms` milliseconds. The clock keeps going after the landing. */
  pass(ms) { const end = this.ms + ms; while (this.ms < end) this.result ? (this.ms += 10) : this.tick(); }
}
