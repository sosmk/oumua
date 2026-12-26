// The planet's picture and its dials. It knows nothing about life: the program makes the ground, the rain, the food and every creature.
export const WIDE = 72, TALL = 36;
const HOME = { sun: 1, sea: 0, change: 1, speed: 2 }, PRESETS = { home: {}, ocean: { sea: 0.4 }, dry: { sea: -0.35, sun: 1.05 }, ice: { sun: 0.68 }, hot: { sun: 1.3 } };
const pc = (v) => `${Math.round(v * 100)}%`;
export class World {
  static label = "Planet"; static options = [["home", "Like home"], ["ocean", "Mostly sea"], ["dry", "Mostly land"], ["ice", "Ice age"], ["hot", "Very hot"], ["random", "Surprise me"]]; static memory = 2048 * 1024; static preview = 12; static live = true;
  static controls = [
    { id: "sun", label: "Sun", min: 0.5, max: 1.5, step: 0.01, show: pc },
    { id: "sea", label: "Sea level", min: -0.6, max: 0.8, step: 0.02, show: (v) => (Math.abs(v) < 0.01 ? "normal" : v > 0 ? `${Math.round(v * 100)} higher` : `${Math.round(-v * 100)} lower`) },
    { id: "change", label: "How different children are", min: 0, max: 3, step: 0.1, show: (v) => (v ? `${v.toFixed(1)} times` : "not at all") },
    { id: "speed", apart: true, label: "Time", min: 1, max: 16, step: 1, show: (v) => (v === 1 ? "normal" : `${v} times faster`) },
  ];
  static speed = 1; static seed = 8; static shared = null;
  /** A shared link holds the planet's number and its dials. */
  static open(hash) { const m = /^#planet=(\d{1,7}),(\d{1,3}),(-?\d{1,3}),(\d{1,2})$/.exec(hash); if (!m) return; const [n, sun, sea, change] = m.slice(1).map(Number), c = (v, a, b) => Math.min(b, Math.max(a, v)); World.seed = Math.max(1, n); World.shared = { ...HOME, sun: c(sun / 100, 0.5, 1.5), sea: c(sea / 100, -0.6, 0.8), change: c(change / 10, 0, 3) }; }
  static conditions(option, random = Math.random) { return option === "random" ? { ...HOME, sun: Math.round(70 + random() * 65) / 100, sea: Math.round(random() * 40 - 15) / 50 } : { ...HOME, ...PRESETS[option] }; }
  constructor({ option = "home", conditions = World.conditions(option), seed = World.seed } = {}) {
    let s = seed * 7919 + 11; this.random = () => ((s = (s * 48271) % 2147483647) / 2147483647); for (let i = 0; i < 5; i++) this.random();
    Object.assign(this, { seed, set: { ...conditions }, ms: 0, result: 0, messages: [], ground: new Float32Array(WIDE * TALL * 4), drawn: 0, kinds: new Map(), bodies: new Map(), life: new Map(), homes: [], paths: [], asked: [], at: 0, year: 0, dust: 0, following: -1, about: null });
    World.speed = this.set.speed; const g = this.ground;
    this.machines = [{ device: {
      read: (n) => ({ sun: this.set.sun, "sea level": this.set.sea, change: this.set.change, following: this.following })[n],
      write: (n, v) => { if (n === "year") this.year = v; else if (n === "dust") this.dust = v; else return false; return true; },
      receive: (n) => (n === "power" ? this.asked.shift() ?? null : undefined),
      send: (n, t) => {
        if (n === "news") this.messages.push({ time: this.ms / 1000, text: t, bad: /^Impact|died|sick|attacked|ruins/.test(t) });
        else if (n === "row") { const v = t.split(" "), o = v[0] * WIDE * 4; for (let i = 0; i < WIDE; i++) { g[o + i * 4 + 1] = v[1 + i * 2] / 99; g[o + i * 4 + 2] = v[2 + i * 2] / 66; } this.drawn++; }
        else if (n === "ground") { const v = t.split(" "), o = v[0] * WIDE * 4; for (let i = 0; i < WIDE; i++) { g[o + i * 4] = v[1 + i * 2] / 500; g[o + i * 4 + 3] = v[2 + i * 2] / 99; } this.drawn++; }
        else if (n === "kind") { const [id, name, words, color, parent, genes] = t.split("|"); this.kinds.set(+id, { id: +id, name, words, color: +color, parent: +parent, genes: genes.split(" ").map(Number), from: this.year, until: null, alive: 0, most: 0 }); }
        else if (n === "born") { const [id, kind, ...genes] = t.split(" ").map(Number); this.bodies.set(id, { kind: this.kinds.get(kind), genes: genes.map((v) => v / 99) }); }
        else if (n === "life") this.arrive(t); else if (n === "about") this.about = t.split("|");
        else if (n === "homes") this.homes = t ? t.split("|").map((h) => { const [name, x, y, kind, people, food] = h.split(" "); return { name, x: x / 100, y: y / 100, kind: this.kinds.get(+kind), people: +people, food: +food }; }) : [];
        else if (n === "path") { const [what, ...p] = t.split(" "); this.paths.push({ what, p: p.map(Number), ms: this.ms, start: null }); if (this.paths.length > 60) this.paths.shift(); }
        else return false; return true;
      },
    } }];
  }
  /** Every creature's new place. The picture glides from the old one to the new one. */
  arrive(t) {
    const v = t ? t.split(" ").map(Number) : [], was = this.life, now = new Map(); for (const k of this.kinds.values()) k.alive = 0;
    for (let i = 0; i < v.length; i += 4) { const x = v[i + 1] / 100, y = v[i + 2] / 100, body = this.bodies.get(v[i]), o = was.get(v[i]); if (!body) continue; body.kind.alive++; now.set(v[i], { id: v[i], x, y, fx: o ? o.x : x, fy: o ? o.y : y, kind: body.kind, genes: body.genes, eating: v[i + 3] & 1, fire: v[i + 3] & 2, sick: v[i + 3] & 4, born: o ? o.born : this.ms, turn: o?.turn }); }
    for (const id of this.bodies.keys()) if (!now.has(id)) this.bodies.delete(id);
    this.life = now; this.at = this.ms; if (this.following >= 0 && !now.has(this.following)) this.following = -1; if (this.following < 0) this.about = null;
    for (const k of this.kinds.values()) { if (k.alive > k.most) k.most = k.alive; k.until = k.alive ? null : k.until ?? this.year; }
    if (this.kinds.size > 600) this.forget();
  }
  /** Small families that left nobody behind are forgotten, so a planet can run for days. */
  forget() { const needed = new Set(); for (const k of this.kinds.values()) if (k.alive || k.most >= 12) for (let q = k; q && !needed.has(q.id); q = this.kinds.get(q.parent)) needed.add(q.id); for (const id of [...this.kinds.keys()]) if (!needed.has(id)) this.kinds.delete(id); }
  /** Asks the program to do something to the planet, such as "volcano" at a place. */
  ask(what, at, more = "") { this.asked.push(`${what} ${at.x.toFixed(2)} ${at.y.toFixed(2)}${more}`); }
  pass(ms) { this.ms += ms; World.speed = this.set.speed; }
  numbers() { return [["Alive", String(this.life.size)], ["Kinds", String([...this.kinds.values()].filter((k) => k.alive).length)], ["Year", String(Math.floor(this.year))]]; }
  outcome() { return ""; }
}
World.open(globalThis.location?.hash ?? "");
