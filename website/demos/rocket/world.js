// The rocket the program flies. A toy simulation in metres and seconds, not a model of a real vehicle.
// core/examples/rocket.c has the same rocket in C, and a test checks that both land in exactly the same place.
const DT = 0.01;
export class World {
  static label = "Wind"; static options = [["0", "None"], ["1", "Breezy"], ["3", "Storm"]]; static start = "1"; static memory = 32 * 1024;
  constructor({ option = "1", wind = Number(option), offset = 260 } = {}) {
    Object.assign(this, { ms: 0, x: offset, y: 1500, vx: -12, vy: -90, tilt: 0.12, spin: 0, fuel: 100, engine: 0, steer: 0, power: 0, result: 0, wind, messages: [], maxPower: 0 });
    const device = {
      read: (name) => ({ altitude: this.y, speed: this.vy, offset: this.x, drift: this.vx, tilt: this.tilt * 57.29577951308232, spin: this.spin * 57.29577951308232, fuel: this.fuel, landed: this.result })[name],
      write: (name, v) => {
        if (name === "engine") this.engine = v > 0 ? (v < 1 ? v : 1) : 0;
        else if (name === "steer") this.steer = v > -1 ? (v < 1 ? v : 1) : -1;
        else return false;
        return true;
      },
      send: (name, text) => { if (name !== "radio") return false; this.messages.push({ time: this.time, text }); return true; },
    };
    this.machines = [{ device }];
  }
  get time() { return this.ms / 1000; }
  /** Sideways push from the wind right now. It drops near the ground. */
  gust() { return this.wind * (0.9 + 0.8 * Math.sin(this.time * 0.7) + 0.5 * Math.sin(this.time * 1.9 + 1)) * (this.y < 150 ? 0.2 + this.y / 187.5 : 1); }
  tick() {
    if (this.result) return;
    this.ms += 10;
    const want = this.fuel > 0 ? this.engine : 0;
    this.power += (want - this.power) * 0.06; // engines take a moment to answer
    this.fuel -= this.power * 5.2 * DT; if (this.fuel < 0) this.fuel = 0;
    const push = (this.power * 1000) / (26 + this.fuel * 0.16);
    this.spin += (this.steer * (0.3 + this.power) * 1.6 - this.spin * 0.5 + this.gust() * 0.012) * DT;
    this.tilt += this.spin * DT;
    this.vx += (push * Math.sin(this.tilt) + this.gust() - this.vx * 0.012) * DT;
    this.vy += (push * Math.cos(this.tilt) - 9.81 - this.vy * 0.012) * DT;
    this.x += this.vx * DT; this.y += this.vy * DT;
    if (this.y <= 0) {
      this.y = 0; this.power = 0;
      const soft = this.vy > -4 && Math.abs(this.vx) < 2 && Math.abs(this.tilt) < 0.12 && Math.abs(this.x) < 20;
      this.result = soft ? 1 : -1;
    } else if (this.time > 180) this.result = -1;
  }
  numbers() { return [["Height", `${Math.round(this.y)} m`], ["Falling", `${this.result ? 0 : Math.max(0, Math.round(-this.vy))} m/s`], ["Fuel", `${Math.round(this.fuel)}%`]]; }
  outcome() { return this.result < 0 ? "It crashed." : "Landed."; }
  /** Moves the world on by `ms` milliseconds. The clock keeps going after the landing. */
  pass(ms) { const end = this.ms + ms; while (this.ms < end) this.result ? (this.ms += 10) : this.tick(); }
}
