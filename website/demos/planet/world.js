// The planet's picture and its dials. It knows nothing about life: the program makes the ground, the rain, the food and every creature.
export const WIDE = 72, TALL = 36;
const HOME = { sun: 1, sea: 0, change: 1, speed: 2 }, PRESETS = { home: {}, ocean: { sea: 0.4 }, dry: { sea: -0.35, sun: 1.05 }, ice: { sun: 0.68 }, hot: { sun: 1.3 } };
const pc = (v) => `${Math.round(v * 100)}%`;
export class World {
  static label = "Planet"; static options = [["home", "Like home"], ["ocean", "Mostly sea"], ["dry", "Mostly land"], ["ice", "Ice age"], ["hot", "Very hot"], ["random", "Surprise me"]]; static memory = 1024 * 1024; static preview = 12; static live = true;
  static controls = [
    { id: "sun", label: "Sun", min: 0.5, max: 1.5, step: 0.01, show: pc },
    { id: "sea", label: "Sea level", min: -0.6, max: 0.8, step: 0.02, show: (v) => (Math.abs(v) < 0.01 ? "normal" : v > 0 ? `${Math.round(v * 100)} higher` : `${Math.round(-v * 100)} lower`) },
    { id: "change", label: "How different children are", min: 0, max: 3, step: 0.1, show: (v) => (v ? `${v.toFixed(1)} times` : "not at all") },
    { id: "speed", apart: true, label: "Time", min: 1, max: 16, step: 1, show: (v) => (v === 1 ? "normal" : `${v} times faster`) },
  ];
  static action = { label: "Throw a space rock", run: (w) => w.throwRock() };
  static speed = 1;
  static conditions(option, random = Math.random) { return option === "random" ? { ...HOME, sun: Math.round(70 + random() * 65) / 100, sea: Math.round(random() * 40 - 15) / 50 } : { ...HOME, ...PRESETS[option] }; }
  constructor({ option = "home", conditions = World.conditions(option), seed = 8 } = {}) {
    let s = seed * 7919 + 11; this.random = () => ((s = (s * 48271) % 2147483647) / 2147483647); for (let i = 0; i < 5; i++) this.random();
    Object.assign(this, { set: { ...conditions }, ms: 0, result: 0, messages: [], ground: new Float32Array(WIDE * TALL * 4), drawn: 0, kinds: new Map(), life: new Map(), at: 0, year: 0, dust: 0, following: -1, about: null, facing: { x: 0, y: 18 }, rock: null, inbox: null });
    World.speed = this.set.speed; const g = this.ground;
    this.machines = [{ device: {
      read: (n) => ({ sun: this.set.sun, "sea level": this.set.sea, change: this.set.change, following: this.following })[n],
      write: (n, v) => { if (n === "year") this.year = v; else if (n === "dust") this.dust = v; else return false; return true; },
      receive: (n) => { if (n !== "meteor") return undefined; const t = this.inbox; this.inbox = null; return t; },
      send: (n, t) => {
        if (n === "news") this.messages.push({ time: this.ms / 1000, text: t, bad: /^Impact|died/.test(t) });
        else if (n === "row") { const v = t.split(" "), o = v[0] * WIDE * 4; for (let i = 0; i < WIDE; i++) { g[o + i * 4 + 1] = v[1 + i * 2] / 99; g[o + i * 4 + 2] = v[2 + i * 2] / 66; } this.drawn++; }
        else if (n === "ground") { const v = t.split(" "), o = v[0] * WIDE * 4; for (let i = 0; i < WIDE; i++) { g[o + i * 4] = v[1 + i * 2] / 500; g[o + i * 4 + 3] = v[2 + i * 2] / 99; } this.drawn++; }
        else if (n === "kind") { const [id, name, words, color, swims, hunts] = t.split("|"); this.kinds.set(+id, { name, words, color: +color, swims: +swims, hunts: +hunts, alive: 0 }); }
        else if (n === "life") this.arrive(t); else if (n === "about") this.about = t.split("|"); else return false; return true;
      },
    } }];
  }
  /** Every creature's new place. The picture glides from the old one to the new one. */
  arrive(t) {
    const v = t ? t.split(" ").map(Number) : [], was = this.life, now = new Map(); for (const k of this.kinds.values()) k.alive = 0;
    for (let i = 0; i < v.length; i += 5) { const x = v[i + 1] / 100, y = v[i + 2] / 100, k = this.kinds.get(v[i + 3]), o = was.get(v[i]); if (!k) continue; k.alive++; now.set(v[i], { id: v[i], x, y, fx: o ? o.x : x, fy: o ? o.y : y, kind: k, size: v[i + 4] / 99, born: o ? o.born : this.ms }); }
    this.life = now; this.at = this.ms; if (this.following >= 0 && !now.has(this.following)) this.following = -1; if (this.following < 0) this.about = null;
    for (const [id, k] of this.kinds) if (!k.alive) this.kinds.delete(id);
  }
  throwRock() { if (!this.rock) this.rock = { ...this.facing, start: performance.now(), hit: 0 }; }
  pass(ms) { this.ms += ms; World.speed = this.set.speed; }
  numbers() { return [["Alive", String(this.life.size)], ["Kinds", String(this.kinds.size)], ["Year", String(Math.floor(this.year))]]; }
  outcome() { return ""; }
}
