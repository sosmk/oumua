import { GENES, portrait, upkeep } from "./body.js";
// Everything around the globe: the powers, the card of the creature you follow, the family tree, the creature maker and sharing.
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const POWERS = [
  ["rock", "Rock", '<circle cx="9" cy="15" r="5.5"/><path d="M13.5 10.5L21 3M15.5 14L20 9.5M10 8.5L14.5 4"/>'], ["lightning", "Lightning", '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>'], ["volcano", "Volcano", '<path d="M3 21l6-10h6l6 10zM10 7c0-2 1-2 1-4M14 8c0-2 1.5-2 1.5-4"/>'],
  ["plague", "Sickness", '<circle cx="12" cy="12" r="5"/><path d="M12 7V3M12 21v-4M7 12H3M21 12h-4M8.5 8.5L5.7 5.7M18.3 18.3l-2.8-2.8M8.5 15.5l-2.8 2.8M18.3 5.7l-2.8 2.8"/>'], ["split", "Split", '<path d="M12 2l-2 5 4 4-4 5 2 6M7 12H2.5M5 9.5L2.5 12 5 14.5M17 12h4.5M19 9.5l2.5 2.5-2.5 2.5"/>'], ["creature", "Creature", '<path d="M12 3c4 0 6.5 6 6.5 10.5A6.5 6.5 0 0 1 5.5 13.5C5.5 9 8 3 12 3zM12 10v6M9 13h6"/>'],
];
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }, big = (s) => (s ? s[0].toUpperCase() + s.slice(1) : ""), hue = (k) => `hsl(${k.color} 88% 74%)`;

export class Ui {
  constructor(scene) {
    this.s = scene; const stage = (this.stage = document.getElementById("stage")); this.armed = null; this.tools = make("div", { className: "pl-tools", role: "group", ariaLabel: "Powers" });
    for (const [id, label, d] of POWERS) { const b = make("button", { type: "button", innerHTML: `${icon(d)}<span>${label}</span>` }); b.dataset.power = id; b.setAttribute("aria-pressed", "false"); b.onclick = () => (id === "creature" && this.armed !== id ? this.openMaker() : this.arm(this.armed === id ? null : id)); this.tools.append(b); }
    this.treeButton = make("button", { type: "button", textContent: "Family tree", disabled: true, onclick: () => this.openTree() }); const top = make("div", { className: "pl-top" }, this.treeButton, make("button", { type: "button", textContent: "Share", onclick: () => this.openShare() }));
    this.card = make("div", { className: "pl-card", hidden: true }); this.face = make("canvas"); this.card.append(this.face, (this.name = make("h2")), (this.words = make("p")), (this.doing = make("p", { className: "now" })), (this.facts = make("p")), make("div", { className: "pl-bar", title: "Energy" }, (this.energy = make("i"))), make("div", { className: "pl-row" }, make("button", { type: "button", className: "o-btn", textContent: "Its family", onclick: () => this.openTree(this.shown?.kind) }), make("button", { type: "button", className: "o-btn", textContent: "Let it go", onclick: () => scene.letGo() })));
    this.panel = make("div", { className: "pl-panel", hidden: true, role: "dialog" }); this.panel.tabIndex = -1; stage.append(this.tools, top, this.card, this.panel); addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (!this.panel.hidden) this.close(); else this.arm(null); });
  }
  get w() { return this.s.w; }
  reset() { this.arm(null); this.close(); this.card.hidden = true; }
  /** Picks a power. The next tap on the planet uses it. */
  arm(id, more = "") { this.armed = id; this.more = more; for (const b of this.tools.children) b.setAttribute("aria-pressed", String(b.dataset.power === id)); this.s.c.style.cursor = id ? "crosshair" : "grab"; if (id) document.getElementById("say").textContent = id === "creature" ? "Tap where it should live" : "Tap a place on the planet"; }
  use(at) { const id = this.armed; this.s.strike(id, at, this.more); this.arm(null); document.getElementById("say").textContent = ""; }
  open(title, ...rest) { this.last = document.activeElement; this.panel.replaceChildren(make("div", { className: "pl-head" }, make("h2", { textContent: title }), make("button", { type: "button", className: "o-btn", textContent: "Close", onclick: () => this.close() })), ...rest); this.panel.setAttribute("aria-label", title); this.panel.hidden = false; this.panel.focus({ preventScroll: true }); }
  close() { if (this.panel.hidden) return; this.panel.hidden = true; this.tree = this.maker = null; this.last?.focus?.({ preventScroll: true }); }
  /** Called for every picture. Words change a few times a second at most. */
  update(t) {
    const w = this.w, c = w.life.get(w.following); this.treeButton.disabled = !w.kinds.size; const playing = document.body.classList.contains("playing"); if (!playing && this.armed) this.arm(null);
    this.card.hidden = !(c && w.about); if (!this.card.hidden) { portrait(this.face, c.genes, c.kind.color, t); if (t - (this.told ?? 0) > 150 || this.shown?.id !== c.id) { this.told = t; this.shown = c; const [doing, age, kids, energy, mood] = w.about; this.name.textContent = c.kind.name; this.name.style.color = hue(c.kind); this.words.textContent = big(c.kind.words); this.doing.textContent = big(doing); this.facts.textContent = `${mood}. ${age === "0" ? "Born this year" : age === "1" ? "1 year old" : `${age} years old`}, ${kids === "0" ? "no children" : kids === "1" ? "1 child" : `${kids} children`}.`; this.energy.style.width = `${Math.min(100, energy)}%`; this.energy.className = energy < 20 ? "low" : ""; } }
    if (this.maker) portrait(this.maker.canvas, this.maker.genes, this.maker.color, t, 0.8); if (this.tree && t - this.tree.at > 1000) this.drawTree();
  }

  // the family tree
  openTree(kind) {
    const w = this.w, chosen = kind ?? [...w.kinds.values()].filter((k) => k.alive).sort((a, b) => b.alive - a.alive)[0] ?? [...w.kinds.values()][0]; if (!chosen) return; const canvas = make("canvas", { className: "pl-tree" }), line = make("div", { className: "pl-line" }), intro = make("p", { textContent: "Each line is a family, from the year it appeared to the year it died out. Tap one to see everyone it came from." });
    this.open("Family tree", line, make("div", { className: "pl-body" }, intro, canvas)); this.tree = { canvas, line, chosen, rows: [], at: 0 }; canvas.onclick = (e) => { const r = this.tree.rows[Math.floor((e.clientY - canvas.getBoundingClientRect().top - 22) / 34)]; if (r) this.choose(r.k); }; this.choose(chosen); const row = this.tree.rows.find((r) => r.k === chosen); if (row) canvas.parentElement.scrollTop = Math.max(0, row.y - 60);
  }
  /** Everyone a family comes from, oldest first. */
  ancestors(k) { const out = []; for (let q = k; q && !out.includes(q); q = this.w.kinds.get(q.parent)) out.unshift(q); return out; }
  choose(k) {
    this.tree.chosen = k; const line = this.ancestors(k); this.tree.line.replaceChildren(...line.map((q) => { const c = make("canvas"), b = make("button", { type: "button", onclick: () => this.choose(q) }, c, q.name, make("small", { textContent: q.until === null ? `${q.alive} alive` : `died year ${Math.floor(q.until)}` })); b.style.color = hue(q); b.title = big(q.words); requestAnimationFrame(() => portrait(c, q.genes, q.color)); return b; }));
    this.tree.line.scrollLeft = 1e6; this.drawTree();
  }
  drawTree() {
    const w = this.w, T = this.tree, keep = new Set(), lineage = new Set(this.ancestors(T.chosen)); for (const k of w.kinds.values()) if (k.most >= 12 || k.alive >= 5 || lineage.has(k)) for (const q of this.ancestors(k)) keep.add(q);
    const rows = [], kids = new Map(); for (const k of keep) { const p = keep.has(w.kinds.get(k.parent)) ? k.parent : -9; kids.set(p, [...(kids.get(p) ?? []), k]); } const add = (k, up) => { const r = { k, up, y: 40 + rows.length * 34 }; rows.push(r); for (const c of (kids.get(k.id) ?? []).sort((a, b) => b.from - a.from)) add(c, r); }; for (const k of kids.get(-9) ?? []) add(k, null);
    T.rows = rows; T.at = performance.now(); const c = T.canvas, d = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth || 600, H = 40 + rows.length * 34; c.style.height = `${H}px`; c.width = Math.round(W * d); c.height = Math.round(H * d); const g = c.getContext("2d"); g.scale(d, d); const end = Math.max(1, w.year), X = (y) => 4 + (y / end) * (W - 100);
    g.font = "500 13px Inter, sans-serif"; g.fillStyle = "#A79DBA"; const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => end / s <= (W < 500 ? 5 : 9)) ?? 5000; for (let y = 0; y <= end; y += step) { g.fillText(y ? y : "Year 0", X(y), 13); g.fillStyle = "rgba(212,192,255,.09)"; g.fillRect(X(y), 20, 1, H); g.fillStyle = "#A79DBA"; }
    for (const { k, up, y } of rows) { const on = lineage.has(k), x0 = X(k.from), x1 = X(k.until ?? end); g.globalAlpha = on ? 1 : k.alive ? 0.75 : 0.4; if (up) { g.strokeStyle = on ? "#F7F4FC" : `hsl(${k.color} 40% 55%)`; g.lineWidth = on ? 2 : 1.2; g.beginPath(); g.moveTo(x0, up.y + 8); g.lineTo(x0, y + 8); g.stroke(); } g.fillStyle = `hsl(${k.color} 85% 66%)`; const h = on ? 6 : 4; g.beginPath(); g.roundRect(x0, y + 8 - h / 2, Math.max(5, x1 - x0), h, 3); g.fill(); g.font = `${on ? 700 : 600} 14px Inter, sans-serif`; g.fillStyle = `hsl(${k.color} 85% 78%)`; g.fillText(k.name, x0 + 7, y); if (k.alive) { g.fillStyle = "#F7F4FC"; g.fillText(k.alive, x1 + 8, y + 13); } }
    g.globalAlpha = 1;
  }

  // making a creature
  openMaker() {
    const m = (this.maker = { genes: this.made?.genes ?? [0.1, 0.2, 0.55, 0.5, 0.5, 0.5, 0.3, 0.5, 0.35, 0.6], color: this.made?.color ?? Math.floor(Math.random() * 360), canvas: make("canvas", { className: "pl-show" }) }), cost = make("span", { className: "pl-cost" }), name = make("input", { className: "o-input", maxLength: 12, value: this.made?.name ?? "Blorp", ariaLabel: "Its name", autocomplete: "off", spellcheck: false }), show = () => { const u = upkeep(m.genes); cost.textContent = `Needs ${u < 0.014 ? "little food" : u < 0.021 ? "a fair amount of food" : "a lot of food"}`; };
    const sliders = GENES.map(([, low, high], i) => { const input = make("input", { type: "range", min: 0, max: 100, value: m.genes[i] * 100, ariaLabel: `${low} to ${high.toLowerCase()}`, oninput: () => { m.genes[i] = input.value / 100; show(); } }); return make("label", {}, make("span", { textContent: low }), make("span", { textContent: high }), input); }); show();
    const go = make("button", { type: "button", className: "o-btn o-btn--primary", textContent: "Put 10 on the planet", onclick: () => { const n = name.value.replace(/[^A-Za-z]/g, "") || "Blorp", clean = n[0].toUpperCase() + n.slice(1).toLowerCase(); this.made = { genes: m.genes, color: m.color, name: clean }; this.close(); this.arm("creature", ` ${clean} ${m.genes.map((v) => v.toFixed(2)).join(" ")}`); } });
    this.open("Make a creature", make("div", { className: "pl-body" }, m.canvas, make("div", { className: "pl-name" }, name, go, cost), make("div", { className: "pl-make" }, ...sliders))); this.maker = m;
  }

  // sharing
  openShare() {
    const w = this.w, c = w.set, url = `${location.origin}${location.pathname}#planet=${w.seed},${Math.round(c.sun * 100)},${Math.round(c.sea * 100)},${Math.round(c.change * 10)}`, link = make("input", { className: "o-input pl-link", readOnly: true, value: url, ariaLabel: "Link to this planet", onfocus: () => link.select() }), copy = make("button", { type: "button", className: "o-btn o-btn--primary", textContent: "Copy link" }), picture = make("button", { type: "button", className: "o-btn", textContent: "Save a picture", onclick: () => { this.s.snap = true; this.close(); } });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(url); copy.textContent = "Copied"; } catch { link.select(); copy.textContent = "Press copy"; } }; const buttons = make("div", { className: "pl-name" }, copy, picture); if (navigator.share) buttons.append(make("button", { type: "button", className: "o-btn", textContent: "Send to a friend", onclick: () => navigator.share({ title: "A living planet", text: `Planet ${w.seed}, made with Oumua. What evolves on yours?`, url }).catch(() => {}) }));
    this.open(`Planet ${w.seed}`, make("div", { className: "pl-body" }, make("p", { textContent: "The link starts this same planet from year 0, with the same ground and the same first creatures. Change anything along the way and history goes differently." }), link, buttons));
  }
}
