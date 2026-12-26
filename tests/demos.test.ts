// The demos: every program finishes its job on Oumua Core, the website is up to date with the language, and the
// pretend device works in the VM, on the command line and through Studio's local server.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { serialize } from "../src/bytecode.js";
import { compileSource } from "../src/compiler.js";
import { format } from "../src/formatter.js";
import { BenchDevice, BenchEvent } from "../src/runtime/bench.js";
import { MemoryHost } from "../src/runtime/host.js";
import { VM } from "../src/runtime/vm.js";
import { startLocalServer } from "../platform/local/server.js";
import { REPO } from "./helpers.js";

const site = path.join(REPO, "website"), demos = JSON.parse(fs.readFileSync(path.join(site, "demos/demos.json"), "utf8")) as { id: string; example: string }[];
const core = await (await import(pathToFileURL(path.join(REPO, "core/web/core.js")).href)).loadCore(fs.readFileSync(path.join(REPO, "core/web/core.wasm")));
const worldOf = async (id: string) => (await import(pathToFileURL(path.join(site, "demos", id, "world.js")).href)).World;
/** Runs a world and its programs until it's decided, or for `seconds` of its own time. */
function play(World: any, id: string, opts: object, seconds: number, each: (w: any) => void = () => {}) {
  const w = new World(opts), src = fs.readFileSync(path.join(REPO, "examples", `${demos.find((d) => d.id === id)!.example}.oum`), "utf8"), code = serialize(compileSource(src).program!);
  const ms = w.machines.map((m: any) => ({ m, wake: 0, done: false, vm: core.open(code, { device: m.device, millis: () => w.ms, random: w.random }, World.memory) }));
  while (w.ms < seconds * 1000 && !(w.result && ms.every((q: any) => q.done || id === "flyers"))) {
    for (const q of ms) while (!q.done && !q.m.dead && q.wake <= w.ms) { const s = q.vm.step(100_000); if (s === "waiting") q.wake = w.ms + q.vm.wait; else if (s !== "more") { q.done = true; assert.equal(s, "done", q.vm.error); } }
    const next = Math.min(...ms.filter((q: any) => !q.done && !q.m.dead).map((q: any) => q.wake)); if (next === Infinity) break;
    w.pass(next - w.ms); each(w);
  }
  return w;
}

describe("demos", () => {
  for (const d of demos) it(`${d.id}: the program is formatted, and its page and picture exist`, () => {
    const src = fs.readFileSync(path.join(REPO, "examples", `${d.example}.oum`), "utf8"); assert.equal(format(src).output, src);
    for (const f of [`demos/${d.id}/index.html`, `demos/${d.id}/scene.js`, `media/demos/${d.id}.webp`]) assert.ok(fs.existsSync(path.join(site, f)), f);
  });
  it("the rocket lands on almost any day, even when an engine fails", async () => {
    const W = await worldOf("rocket"); let s = 21, landed = 0; const random = () => ((s = (s * 48271) % 2147483647) / 2147483647), days = 200;
    for (let i = 0; i < days; i++) { const cut = i % 2 ? random() * 1400 : 0; if (play(W, "rocket", { conditions: W.conditions("random", random) }, 300, (w) => { if (w.y < cut) w.cut(); }).result === 1) landed++; }
    assert.ok(landed >= days * 0.97, `landed ${landed} of ${days}`);
  });
  it("the rover reaches the beacon on every kind of ground", async () => { const W = await worldOf("rover"); for (const [option] of W.options) assert.equal(play(W, "rover", { option }, 240).result, 1, option); });
  it("the satellite reaches its orbit and holds it in any weather", async () => { const W = await worldOf("orbit"); for (const [option] of W.options) { const w = play(W, "orbit", { option }, 60_000); assert.equal(w.result, 1, option); assert.ok(w.fuel > 10); } });
  it("the flyers learn", async () => { const W = await worldOf("flyers"); for (const seed of [9, 5]) { const w = play(W, "flyers", { seed }, 1500); assert.equal(w.result, 1, `seed ${seed}`); assert.ok(w.scores[0] < 5, "hopeless at first"); } });
  it("the maze can be finished", async () => { const w = play(await worldOf("maze"), "maze", { option: "auto" }, 120); assert.equal(w.result, 1); assert.equal(w.front.filter((c: any) => c.kind === "wall").length, 160); });
  it("life on the planet leaves the sea, hunts, keeps fire and builds, but only if children can be different", async () => {
    const W = await worldOf("planet"), said = (w: any, what: RegExp) => w.messages.some((m: any) => what.test(m.text)), count = { land: 0, hunt: 0, flee: 0, fire: 0, home: 0 };
    for (const seed of [300, 301, 302, 303]) { const w = play(W, "planet", { seed }, 900); if (said(w, /walks on land/)) count.land++; if (said(w, /eat others/)) count.hunt++; if (said(w, /run from hunters/)) count.flee++; if (said(w, /kept the fire/)) count.fire++; if (said(w, /first village/)) count.home++; }
    assert.ok(Object.values(count).every((n) => n >= 2), JSON.stringify(count));
    const same = play(W, "planet", { seed: 300, conditions: { ...W.conditions("home"), change: 0 } }, 600); assert.ok(!said(same, /land|eat others|run from|fire|village/)); assert.ok(same.life.size > 20);
  });
  it("the same planet number gives the same history", async () => { const W = await worldOf("planet"), story = () => JSON.stringify(play(W, "planet", { seed: 305 }, 200).messages); assert.equal(story(), story()); });
  it("a shared link opens the same planet, and a broken one is ignored", async () => {
    const W = await worldOf("planet"), seed = W.seed; W.open("#planet=305,120,-20,15"); assert.equal(W.seed, 305); assert.deepEqual([W.shared.sun, W.shared.sea, W.shared.change], [1.2, -0.2, 1.5]);
    W.seed = seed; W.shared = null; for (const bad of ["", "#planet=", "#planet=1,2", "#planet=x,1,1,1", "#planet=99999999999,1,1,1"]) W.open(bad); assert.equal(W.seed, seed); assert.equal(W.shared, null);
  });
  it("the planet survives every power, floods and a weak sun", async () => {
    const W = await worldOf("planet"); let next = 40_000, k = 0; const powers = ["rock", "lightning", "volcano", "plague", "split", "creature"];
    const w = play(W, "planet", { seed: 303 }, 900, (w) => { if (w.ms < next) return; next += 25_000; k++; if (k % 5 === 0) w.set.sea = k % 2 ? 0.7 : -0.5; else if (k % 7 === 0) w.set.sun = k % 2 ? 0.6 : 1.2; else { const what = powers[k % 6]; w.ask(what, { x: (k * 13) % 72, y: 4 + ((k * 7) % 28) }, what === "creature" ? " Blorp 0.1 0.2 0.5 0.5 0.5 0.5 0.3 0.5 0.3 0.9" : ""); } });
    assert.ok(w.ms >= 900_000, "it kept running"); for (const what of [/^Impact/, /^A volcano/, /are sick/, /split in two/, /The Blorp arrived/]) assert.ok(w.messages.some((m: any) => what.test(m.text)), String(what));
  });
  it("the drones keep their shape and replace a lost leader", async () => {
    const lost = new Set<number>(); let knocked = 0;
    const w = play(await worldOf("drones"), "drones", { option: "1" }, 50, (w) => { if (w.ms > 20_000 + knocked * 6000 && knocked < 3) { knocked++; lost.add(w.leader); w.knockOut(); } });
    assert.equal(lost.size, 3); assert.equal(w.flying, 45); assert.ok(!lost.has(w.leader)); assert.ok(w.drones.filter((d: any) => !d.down).every((d: any) => d.y > 2 && d.y < 32), "everyone else is still in the air");
  });
});

describe("the pretend device", () => {
  const src = 'for _ in 0..3 {\n    device.write("double", device.read("n") * 2.0)\n    await sleep(5)\n}\nprint(device.receive("radio"))\ndevice.send("radio", "bye")';
  it("reports names and values, and remembers what you set", async () => {
    const seen: BenchEvent[] = [], host = new MemoryHost(), bench = new BenchDevice((e) => { seen.push(e); if (e.k === "in") bench.set("n", 7); if (e.k === "ask") bench.deliver("radio", "hi"); }, { n: 2 }, 0);
    host.device = bench; await new VM(compileSource(src).program!, host).run();
    assert.deepEqual(seen.map((e) => e.k), ["in", "out", "out", "ask", "send"]); assert.equal(bench.outputs.get("double"), 14); assert.equal(host.output, 'Some("hi")\n');
  });
  it("limits how many names a program can make up", () => { const b = new BenchDevice(); let n = 0; while (b.read(`x${n}`) !== undefined && n < 1000) n++; assert.equal(n, 40); });
  it("works on the command line", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "oumua-dev-")), "a.oum"); fs.writeFileSync(f, src); const cli = path.join(REPO, "dist/src/cli.js");
    assert.equal(execFileSync(process.execPath, [cli, "run", "--device=n=4,other thing=1", f], { encoding: "utf8" }), "[double] 8.0\nNone\n[radio] bye\n");
    assert.match(spawnSync(process.execPath, [cli, "run", "--device=n", f], { encoding: "utf8" }).stderr, /names and numbers/);
    assert.match(spawnSync(process.execPath, [cli, "run", f], { encoding: "utf8" }).stderr, /no input called 'n'/);
  });
  it("is live in Studio: inputs move while the program runs", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-dev-")), L = await startLocalServer({ workspace: path.join(tmp, "ws"), dataDir: path.join(tmp, "data"), secretKey: "11".repeat(32) });
    try {
      const boot = await fetch(L.authUrl, { redirect: "manual" }), cookie = boot.headers.get("set-cookie")!.split(";")[0];
      const call = async (m: string, p: string, body?: unknown) => { const r = await fetch(L.url + p, { method: m, headers: { cookie, "x-oumua-csrf": "1", "content-type": "application/json", origin: L.url }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json() as any }; };
      const code = 'while device.read("n") < 5.0 { await sleep(20) }\ndevice.write("lamp", 1.0)\nprint("lit")';
      const started = await call("POST", "/api/runs", { mode: "run", files: { "main.oum": code }, entry: "main.oum" }), id = started.data.runId; assert.ok(id, JSON.stringify(started));
      const until = async (ok: (e: any[]) => boolean) => { for (let i = 0; i < 200; i++) { const { data } = await call("GET", `/api/runs/${id}`); if (ok(data.events)) return data.events as any[]; await new Promise((r) => setTimeout(r, 50)); } throw new Error("timed out"); };
      await until((e) => e.some((x) => x.t === "device" && x.k === "in" && x.name === "n"));
      assert.equal((await call("POST", `/api/runs/${id}/device`, { name: "n" })).status, 400);
      assert.equal((await call("POST", `/api/runs/${id}/device`, { name: "n", value: 9 })).status, 200);
      const ev = await until((e) => e.some((x) => x.t === "exit")); assert.ok(ev.some((x) => x.t === "device" && x.k === "out" && x.name === "lamp" && x.value === 1)); assert.equal(ev.at(-1).code, 0); assert.match(ev.filter((x) => x.t === "out").map((x) => x.s).join(""), /lit/);
    } finally { await L.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});

it("the website is up to date: running scripts/sync-website.mjs changes nothing", () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = ["lib", "demos", "downloads"].flatMap((d) => walk(path.join(site, d))), was = files.map((f) => fs.readFileSync(f));
  execFileSync(process.execPath, [path.join(REPO, "scripts/sync-website.mjs")]);
  files.forEach((f, i) => assert.ok(fs.readFileSync(f).equals(was[i]), `${path.relative(REPO, f)} was old: run node scripts/sync-website.mjs and commit the result`));
  assert.deepEqual(["lib", "demos", "downloads"].flatMap((d) => walk(path.join(site, d))), files);
  assert.equal(fs.readFileSync(path.join(site, "ds/bench.js"), "utf8"), fs.readFileSync(path.join(REPO, "web/design-system/bench.js"), "utf8"));
});
it("every page of the website links to pages and lessons that exist", () => {
  const pages = ["index.html", "core/index.html", "demos/index.html", ...demos.map((d) => `demos/${d.id}/index.html`)], lessons = new Set(JSON.parse(fs.readFileSync(path.join(site, "learn/content/index.json"), "utf8")).lessons.map((l: any) => l.id)), docs = JSON.stringify(JSON.parse(fs.readFileSync(path.join(site, "docs/content/nav.json"), "utf8")));
  for (const p of pages) for (const [, url] of fs.readFileSync(path.join(site, p), "utf8").matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
    const [file, hash] = url.split("?")[0].split("#"); assert.ok(fs.existsSync(path.join(site, file.endsWith("/") ? `${file}index.html` : file)), `${p} links to ${url}`);
    if (file === "/learn/" && hash) assert.ok(lessons.has(hash.slice(1)), url); if (file === "/docs/" && hash) assert.ok(docs.includes(`"${hash.slice(1)}"`), url);
  }
});
