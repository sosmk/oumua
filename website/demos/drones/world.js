// A sky full of drones. Every one runs its own copy of the program and only knows its own position, its nearest neighbour and what it hears on the radio.
const N = 48;
export class World {
  static label = "Wind"; static options = [["0", "Still"], ["1", "Windy"]]; static memory = 40 * 1024;
  static action = { label: "Knock out the leader", run: (w) => w.knockOut() };
  constructor({ option = "0" } = {}) {
    Object.assign(this, { ms: 0, wind: Number(option), result: 0, messages: [], radio: 0, leader: -1 });
    this.drones = Array.from({ length: N }, (_, i) => ({ i, x: ((i % 8) - 3.5) * 2.4, y: 0, z: (Math.floor(i / 8) - 2.5) * 2.4, vx: 0, vy: 0, vz: 0, px: 0, py: 0, pz: 0, hue: 265, glow: 0, inbox: [], near: null, spin: i }));
    this.machines = this.drones.map((d) => ({ get dead() { return d.down; }, device: {
      read: (n) => ({ number: i1(d), count: N, x: d.x, y: d.y, z: d.z, "speed x": d.vx, "speed y": d.vy, "speed z": d.vz, "near x": d.near ? d.near.x - d.x : 99, "near y": d.near ? d.near.y - d.y : 99, "near z": d.near ? d.near.z - d.z : 99 })[n],
      write: (n, v) => { v = Number.isFinite(v) ? v : 0; if (n === "push x") d.px = cap(v); else if (n === "push y") d.py = cap(v); else if (n === "push z") d.pz = cap(v); else if (n === "color") d.hue = v; else if (n === "light") d.glow = Math.max(0, Math.min(1, v)); else return false; return true; },
      send: (n, t) => { if (n === "radio") { this.radio++; this.leader = d.i; for (const o of this.drones) if (o !== d && !o.down && o.inbox.length < 40) o.inbox.push(t); } else if (n === "crew") this.messages.push({ time: this.ms / 1000, text: t }); else return false; return true; },
      receive: (n) => (n === "radio" ? (d.inbox.shift() ?? null) : undefined),
    } }));
  }
  knockOut() { const d = this.drones[this.leader]; if (!d || d.down) return; d.down = true; this.messages.push({ time: this.ms / 1000, text: `Drone ${i1(d)} is out`, bad: true }); }
  get flying() { return this.drones.filter((d) => !d.down).length; }
  pass(ms) { const end = this.ms + ms; while (this.ms < end) { this.ms += 10; this.tick(0.01); } }
  tick(dt) {
    const t = this.ms / 1000, D = this.drones;
    if (this.ms % 50 === 0) for (const d of D) { let best = 9; d.near = null; for (const o of D) if (o !== d && !o.down) { const q = Math.hypot(o.x - d.x, o.y - d.y, o.z - d.z); if (q < best) { best = q; d.near = o; } } }
    for (const d of D) {
      if (d.down) { d.vy -= 9.8 * dt; d.glow *= 0.97; } else { d.vx += (d.px + this.wind * (1.6 * Math.sin(t * 0.9 + d.z * 0.1) + 1)) * dt; d.vy += d.py * dt; d.vz += (d.pz + this.wind * Math.sin(t * 0.6 + d.x * 0.1)) * dt; }
      const k = 1 - 0.35 * dt; d.vx *= k; d.vy *= k; d.vz *= k; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; if (d.y < 0) { d.y = 0; d.vx = d.vy = d.vz = 0; }
    }
  }
  numbers() { return [["Programs running", String(this.flying)], ["Radio messages", String(this.radio)], ["Leader", this.leader < 0 ? "none yet" : `drone ${this.leader + 1}`]]; }
}
const i1 = (d) => d.i + 1, cap = (v) => Math.max(-14, Math.min(14, v));
