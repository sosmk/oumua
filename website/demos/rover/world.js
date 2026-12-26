// Ground nobody has mapped. The rover only knows what its scanner has seen.
const rng = (s) => () => ((s = (s * 48271) % 2147483647) / 2147483647);
export class World {
  static label = "Ground"; static options = [["7", "Boulders"], ["21", "Canyons"], ["5", "Maze"]]; static memory = 192 * 1024; static speed = 1.5;
  constructor({ option = "7" } = {}) {
    Object.assign(this, { ms: 0, w: 25, h: 29, angle: -Math.PI / 2, left: 0, right: 0, vl: 0, vr: 0, result: 0, messages: [], inbox: [], plan: [], trail: [], found: 0 });
    this.x = 2.5; this.y = this.h - 2.5; this.goal = { x: this.w - 2.5, y: 2.5 }; this.make(option);
    this.seen = new Uint8Array(this.w * this.h); this.look();
    const read = { x: () => this.x, y: () => this.y, heading: () => (this.angle * 180) / Math.PI, "goal x": () => this.goal.x, "goal y": () => this.goal.y, width: () => this.w, height: () => this.h, arrived: () => (this.result ? 1 : 0) };
    this.machines = [{ device: {
      read: (n) => read[n]?.(),
      write: (n, v) => { v = Math.max(-1, Math.min(1, v || 0)); if (n === "left wheel") this.left = v; else if (n === "right wheel") this.right = v; else return false; return true; },
      send: (n, t) => { if (n === "radio") this.messages.push({ time: this.ms / 1000, text: t }); else if (n === "plan") this.plan = t.split(" ").filter(Boolean).map((c) => { const i = Number(c); return [(i % this.w) + 0.5, Math.floor(i / this.w) + 0.5]; }); else return false; return true; },
      receive: (n) => (n === "scanner" ? (this.inbox.shift() ?? null) : undefined),
    } }];
  }
  rock(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h || this.rocks[y * this.w + x] === 1; }
  make(option) {
    const { w, h } = this, sx = 2, sy = h - 3, gx = w - 3, gy = 2;
    for (let seed = Number(option) * 1000 + 1; ; seed++) {
      const r = rng(seed), k = (this.rocks = new Uint8Array(w * h)); this.shape = r;
      if (option === "5") { // carve corridors
        k.fill(1); const stack = [[2, h - 3]]; k[(h - 3) * w + 2] = 0;
        while (stack.length) { const [x, y] = stack.at(-1), d = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([a, b]) => x + a > 0 && y + b > 0 && x + a < w - 1 && y + b < h - 1 && k[(y + b) * w + x + a]); if (!d.length) { stack.pop(); continue; } const [a, b] = d[Math.floor(r() * d.length)]; k[(y + b / 2) * w + x + a / 2] = 0; k[(y + b) * w + x + a] = 0; stack.push([x + a, y + b]); }
        for (let i = 0; i < 26; i++) k[(1 + Math.floor(r() * (h - 2))) * w + 1 + Math.floor(r() * (w - 2))] = 0;
      } else if (option === "21") for (let i = 4; i < h - 5; i += 4) { const gap = 1 + Math.floor(r() * (w - 4)), wide = 2; for (let x = 0; x < w; x++) if (x < gap || x >= gap + wide) { k[i * w + x] = 1; if (r() < 0.5) k[(i + 1) * w + x] = 1; } }
      else for (let i = 0; i < w * h; i++) k[i] = r() < 0.31 ? 1 : 0;
      for (const [x, y] of [[sx, sy], [gx, gy]]) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (option !== "5" || (!a && !b)) k[(y + b) * w + x + a] = 0;
      const far = new Int16Array(w * h).fill(-1), q = [sy * w + sx]; far[q[0]] = 0; // only keep ground with a way through
      for (let i = 0; i < q.length; i++) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = (q[i] % w) + a, y = Math.floor(q[i] / w) + b; if (!this.rock(x, y) && far[y * w + x] < 0) { far[y * w + x] = far[q[i]] + 1; q.push(y * w + x); } }
      if (far[gy * w + gx] > 0) return;
    }
  }
  /** Sends out rays; the first rock each one hits is reported once. */
  look() {
    const fresh = [];
    for (let i = 0; i < 180; i++) { const a = (i / 180) * Math.PI * 2, c = Math.cos(a) * 0.12, s = Math.sin(a) * 0.12; let x = this.x, y = this.y;
      for (let d = 0; d < 5.2; d += 0.12) { x += c; y += s; const cx = Math.floor(x), cy = Math.floor(y); if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.h) break; const at = cy * this.w + cx, hit = this.rocks[at]; if (!this.seen[at]) { this.seen[at] = 1; if (hit) fresh.push(at); } if (hit) break; } }
    this.found += fresh.length; for (let i = 0; i < fresh.length; i += 60) this.inbox.push(fresh.slice(i, i + 60).join(" "));
  }
  pass(ms) { const end = this.ms + ms; while (this.ms < end) { this.ms += 10; if (!this.result) this.tick(0.01); } }
  tick(dt) {
    this.vl += (this.left - this.vl) * 0.12; this.vr += (this.right - this.vr) * 0.12;
    const v = (this.vl + this.vr) * 1.6, x = this.x + Math.cos(this.angle) * v * dt, y = this.y + Math.sin(this.angle) * v * dt; this.angle += (this.vr - this.vl) * 3.6 * dt;
    if (this.rock(Math.floor(x), Math.floor(y))) { this.result = -1; return; }
    this.x = x; this.y = y; if (this.ms % 50 === 0) this.look();
    const l = this.trail.at(-1); if (!l || Math.hypot(l[0] - x, l[1] - y) > 0.25) this.trail.push([x, y]);
    if (Math.hypot(x - this.goal.x, y - this.goal.y) < 0.35) this.result = 1; else if (this.ms > 240000) this.result = -1;
  }
  outcome() { return this.result < 0 ? "It hit a rock." : "It found the beacon."; }
  numbers() { const far = this.trail.length * 0.25; return [["To the beacon", `${Math.hypot(this.x - this.goal.x, this.y - this.goal.y).toFixed(0)} m`], ["Driven", `${far.toFixed(0)} m`], ["Rocks found", String(this.found)]]; }
}
