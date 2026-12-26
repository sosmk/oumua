// Small space rocks that have to fly through gaps. Nobody tells them how: the program scores them and breeds the best.
const N = 40, GAP = 4.6, EVERY = 12, TOP = 20;
export class World {
  static label = "Speed"; static options = [["1", "Normal"], ["4", "4 times"], ["12", "12 times"]]; static memory = 128 * 1024;
  static get speed() { return World.fast; } static fast = 1;
  constructor({ option = "1", seed = 11 } = {}) {
    World.fast = Number(option); let s = seed; this.random = () => ((s = (s * 48271) % 2147483647) / 2147483647); let g = seed * 7 + 5; this.dice = () => ((g = (g * 48271) % 2147483647) / 2147483647);
    Object.assign(this, { ms: 0, result: 0, messages: [], round: 0, best: 0, brain: null, scores: [] }); this.begin();
    const pick = (n) => { const i = n.lastIndexOf(" "), k = Number(n.slice(i + 1)); return Number.isInteger(k) && k >= 0 && k < N ? [n.slice(0, i), this.flyers[k]] : [n]; };
    this.machines = [{ device: {
      read: (n) => { if (n === "count") return N; if (n === "flying") return this.alive; const [what, f] = pick(n); if (f) return { height: f.y, climb: f.v, flying: f.down ? 0 : 1, score: f.score }[what]; const q = this.gates.find((x) => x.x > -0.8); return { "gap distance": q.x, "gap height": q.y }[n]; },
      write: (n, v) => { const [what, f] = pick(n); if (what !== "flap" || !f) return false; if (v > 0 && !f.down) { f.v = 7.4; f.kick = 1; } return true; },
      send: (n, t) => { if (n === "new round") { this.scores.push(this.passed); this.begin(); } else if (n === "brain") this.brain = t.split(" ").map(Number); else if (n === "radio") this.messages.push({ time: this.ms / 1000, text: t }); else return false; return true; },
    } }];
  }
  get alive() { let k = 0; for (const f of this.flyers) if (!f.down) k++; return k; }
  /** Gaps drift up and down, so aiming at where one is now isn't enough. */
  gate() { const y = 5.5 + this.dice() * (TOP - 11); return { y, mid: y, sway: this.dice() * 6.28 }; }
  begin() { this.round++; this.passed = 0; this.gone = 0; this.gates = Array.from({ length: 5 }, (_, i) => ({ x: 16 + i * EVERY, ...this.gate() })); this.flyers = Array.from({ length: N }, (_, i) => ({ y: TOP / 2 + (this.dice() - 0.5) * 5, v: 0, down: false, score: 0, kick: 0, i })); }
  pass(ms) { const end = this.ms + ms; while (this.ms < end) { this.ms += 10; if (!this.result) this.tick(0.01); } }
  tick(dt) {
    const move = 7.5 * dt; this.gone += move; for (const g of this.gates) { g.x -= move; g.y = g.mid + Math.sin(this.ms / 700 + g.sway) * 1.6; }
    if (this.gates[0].x < -9) { this.gates.shift(); this.gates.push({ x: this.gates.at(-1).x + EVERY, ...this.gate() }); }
    const g = this.gates.find((x) => x.x > -0.8); if (this.at && this.at !== g && this.alive && this.gates.includes(this.at)) { this.passed++; if (this.passed > this.best) this.best = this.passed; if (this.passed >= 30) this.result = 1; } this.at = g;
    for (const f of this.flyers) { if (f.down) { f.x = (f.x ?? 0) - move; continue; } f.v -= 21 * dt; f.y += f.v * dt; f.kick *= 0.94; f.score = this.gone; if (f.y < 0.5 || f.y > TOP - 0.5 || (Math.abs(g.x) < 0.85 && Math.abs(f.y - g.y) > GAP / 2 - 0.45)) { f.down = true; f.x = 0; f.score -= Math.abs(f.y - g.y) * 0.15; } }
  }
  outcome() { return `They learned it in round ${this.round}.`; }
  numbers() { return [["Round", String(this.round)], ["Still flying", String(this.alive)], ["Best run", `${this.best} gaps`]]; }
}
