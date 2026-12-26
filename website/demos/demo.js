// Runs any demo: compiles the program in the editor, gives every machine in the world its own Oumua Core, and keeps them in step.
import { mountShell } from "/ds/shell.js";
import { BuiltinEditor } from "/studio/editor.js";
import { compileSource } from "/lib/compiler.js";
import { serialize } from "/lib/bytecode.js";
import { loadCore } from "./core/core.js";
mountShell("demos");
const $ = (i) => document.getElementById(i), id = document.body.dataset.demo, DRAFT = `oumua.demo.${id}`, narrow = matchMedia("(max-width: 860px)");
const keep = { get: () => { try { return localStorage.getItem(DRAFT); } catch { return null; } }, set: (v) => { try { v === null ? localStorage.removeItem(DRAFT) : localStorage.setItem(DRAFT, v); } catch { /* storage unavailable */ } } };
const [original, core, { World }, { Scene }] = await Promise.all([fetch(`/demos/${id}/program.oum`).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }), fetch("/demos/core/core.wasm").then((r) => r.arrayBuffer()).then(loadCore), import(`/demos/${id}/world.js`), import(`/demos/${id}/scene.js`)])
  .catch((e) => { $("say").textContent = "This demo couldn't load. Check your connection, or try a newer browser."; document.body.classList.add("flying"); throw e; });
const same = () => { $("reset").disabled = editor.value === original; };
const editor = new BuiltinEditor($("editor"), { fontSize: narrow.matches ? 16 : 14, onChange: (v) => { keep.set(v === original ? null : v); same(); } });
editor.value = keep.get() ?? original; same();
$("reset").onclick = () => { editor.value = original; keep.set(null); editor.setDiagnostics([]); $("log").textContent = ""; same(); };
$("option").append(...World.options.map(([v, l]) => new Option(l, v))); $("option").value = World.start ?? World.options[0][0]; $("option-label").textContent = World.label;
const action = World.action && $("action"); if (action) { action.hidden = false; action.textContent = World.action.label; action.disabled = true; action.onclick = () => running && World.action.run(world); }

const scene = new Scene($("sky")), rows = new Map();
if (World.shared) { $("option").append(new Option("Shared planet", "own")); $("option").value = "own"; }
let conditions = World.shared ?? World.conditions?.($("option").value); // worlds with sliders keep their settings here
const fresh = (more) => new World({ option: $("option").value, ...(conditions ? { conditions } : {}), ...more });
const showControls = () => { for (const c of World.controls ?? []) { const r = rows.get(c.id), v = conditions[c.id]; r.input.value = v; r.out.textContent = c.show(v); r.input.setAttribute("aria-valuetext", c.show(v)); r.input.disabled = Boolean(c.before && running); } };
if (World.controls) {
  $("controls").hidden = false;
  for (const c of World.controls) {
    const row = document.createElement("div"), label = document.createElement("label"), input = document.createElement("input"), out = document.createElement("span"); row.className = "rk-slide"; label.textContent = c.label; label.htmlFor = input.id = `c-${c.id}`;
    Object.assign(input, { type: "range", min: c.min, max: c.max, step: c.step }); row.append(label, input, out); $("controls").append(row); rows.set(c.id, { input, out });
    input.oninput = () => { const v = Number(input.value); conditions = { ...conditions, [c.id]: v }; if (!c.apart && ![...$("option").options].some((o) => o.value === "own")) $("option").append(new Option("Your own", "own")); if (!c.apart) $("option").value = "own"; if (running || World.live) world.set[c.id] = v; else { world = fresh(); scene.reset(); } showControls(); };
  }
}
let machines = [], running = false, world = null, goal = 0, before = 0, printed = 0, heard = 0, pending = "", over = false, runs = 0;
const log = (s, cls) => { const x = document.createElement("span"); if (cls) x.className = cls; x.textContent = s; $("log").append(x); $("log").scrollTop = 1e9; };
const say = (s, cls = "") => { $("say").textContent = s; $("say").className = `rk-say ${cls}`; };
const print = (s) => { if (printed > 20_000) return; pending += (printed += s.length) > 20_000 ? "...that's a lot of text, so the rest is hidden\n" : s; };
const flush = () => { if (pending) log(pending); pending = ""; };
const stop = () => { running = false; showControls(); machines = []; $("run").textContent = "Run again"; if (action) action.disabled = true; document.body.classList.remove("playing"); };
/** Shows a first picture before anyone presses Run, for worlds where the program does the drawing. */
function preview() {
  if (!World.preview) return;
  const r = compileSource(editor.value, { file: `${id}.oum`, release: true }); if (!r.ok) return;
  const vm = core.open(serialize(r.program), { millis: () => world.ms, device: world.machines[0].device, random: world.random }, World.memory); for (let i = 0; i < Number(World.preview) * 40 && vm.step(5000) === "more"; i++);
}
$("option").onchange = () => { if (World.conditions && $("option").value !== "own") { const was = conditions; conditions = World.conditions($("option").value); for (const c of World.controls) if (c.apart) conditions[c.id] = was[c.id]; showControls(); } if (!running) { world = fresh(); scene.reset(); preview(); } else start(); };

function start() {
  $("log").textContent = ""; say(""); printed = heard = 0; pending = ""; over = false; editor.setDiagnostics([]);
  const r = compileSource(editor.value, { file: `${id}.oum`, release: true });
  if (!r.ok) {
    const errs = r.diagnostics.filter((d) => d.severity !== "warning");
    editor.setDiagnostics(errs.map((d) => ({ severity: "error", message: d.message, code: d.code, range: { line: d.span.line, col: d.span.col, endLine: d.span.line, endCol: d.span.col + 1 } })));
    log(errs.map((d) => `Line ${d.span.line}: ${d.message}${d.hint ? `\n    ${d.hint}` : ""}\n`).join(""), "err"); document.body.classList.add("flying"); stop();
    return say("The program has a mistake, so it can't run yet.", "bad");
  }
  const bytes = serialize(r.program); runs++;
  if (World.conditions && $("option").value === "random") { const was = conditions; conditions = World.conditions("random"); for (const c of World.controls) if (c.apart) conditions[c.id] = was[c.id]; } // a new surprise every time
  if (runs > 1) { const seed = 1 + Math.floor(Math.random() * 1e6); if (World.seed) World.seed = seed; world = fresh({ seed }); } else world = fresh(); scene.reset(); goal = 0;
  machines = world.machines.map((m) => ({ m, wake: 0, vm: core.open(bytes, { write: print, millis: () => world.ms, device: m.device, random: world.random }, World.memory) }));
  $("fact").textContent = `This program is ${(bytes.length / 1000).toFixed(1)} KB${machines.length > 1 ? `, and ${machines.length} copies of it are running` : ""}, on Oumua Core with ${World.memory / 1024} KB of memory${machines.length > 1 ? " each" : ""}. `;
  $("run").textContent = "Stop"; if (action) action.disabled = false; running = true; showControls(); document.body.classList.add("flying", "playing");
  if (narrow.matches) scrollTo({ top: 0, behavior: "smooth" }); if (World.keys) $("stage").focus({ preventScroll: true });
}
/** Lets the programs and the world run side by side until the world's clock reaches `goal`. A program that never sleeps can't freeze the page. */
function advance() {
  const until = performance.now() + 11;
  while (world.ms < goal) {
    for (const q of machines) while (!q.done && !q.m.dead && q.wake <= world.ms) {
      const state = q.vm.step(3000);
      if (state === "waiting") q.wake = world.ms + q.vm.wait; else if (state !== "more") { q.done = true; flush(); if (state === "failed") log(`panic: ${q.vm.error}\n`, "err"); else if (!world.result && machines.length === 1) log("The program ended.\n"); }
      if (performance.now() > until) { if (state === "more") world.pass(Math.min(50, goal - world.ms)); goal = world.ms; return; }
    }
    world.pass(Math.max(1, Math.min(goal, ...machines.filter((q) => !q.done && !q.m.dead).map((q) => q.wake)) - world.ms));
    if (performance.now() > until) { goal = Math.min(goal, world.ms); return; }
  }
}
$("run").onclick = () => { if (running) { stop(); say("Stopped."); } else start(); };

if (World.keys) { // arrow keys, WASD, or the buttons on the picture
  const down = new Set(), KEYS = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
  const set = () => { const has = (k) => (down.has(k) ? 1 : 0); world.walk = has("up") - has("down"); world.turn = has("right") - has("left"); };
  addEventListener("keydown", (e) => { const k = KEYS[e.code]; if (!k || !running || e.ctrlKey || e.metaKey || /TEXTAREA|INPUT|SELECT/.test(e.target.tagName)) return; e.preventDefault(); down.add(k); set(); });
  addEventListener("keyup", (e) => { down.delete(KEYS[e.code]); set(); }); addEventListener("blur", () => { down.clear(); set(); });
  $("pad").hidden = false; for (const b of $("pad").children) { const k = b.dataset.k, off = () => { down.delete(k); set(); }; b.onpointerdown = (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); down.add(k); set(); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = off; b.oncontextmenu = (e) => e.preventDefault(); }
}

world = fresh(); showControls(); let ended = 0; preview();
requestAnimationFrame(function frame(now) {
  const dt = Math.min(0.05, (now - before) / 1000 || 0); before = now;
  if (running) {
    goal += Math.round(dt * 100) * 10 * (World.speed ?? 1); advance(); flush();
    for (; heard < world.messages.length; heard++) { const m = world.messages[heard]; say(m.text, m.bad ? "bad" : ""); log(`${m.time.toFixed(1).padStart(5)}  ${m.text}\n`); }
    if (world.result && !over) { over = true; ended = now; }
    if (over && now - ended > 120) { const good = world.result > 0; if (!good || !world.messages.length || machines.some((q) => !q.done)) say(world.outcome(), good ? "good" : "bad"); else $("say").classList.add("good"); stop(); }
  }
  for (const [i, [l, v]] of world.numbers().entries()) { const d = $("nums").children[i]; if (d.firstChild.textContent !== l) d.firstChild.textContent = l; if (d.lastChild.textContent !== v) d.lastChild.textContent = v; }
  scene.draw(world, running || scene.bits?.length ? dt : 0); requestAnimationFrame(frame);
});
document.documentElement.dataset.ready = "1";
