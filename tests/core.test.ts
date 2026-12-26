// Oumua Core: the C engine (native and WebAssembly) must do exactly what the main VM does, stay inside its memory
// whatever file it is given, and never keep the device to itself.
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
import { MemoryHost } from "../src/runtime/host.js";
import { VM } from "../src/runtime/vm.js";
import { compileFile, REPO, run, runProgram } from "./helpers.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-core-")), core = path.join(REPO, "core");
const has = process.platform !== "win32" && spawnSync("cc", ["--version"]).status === 0;
const cc = (out: string, args: string[]) => execFileSync("cc", ["-std=gnu11", "-O1", "-o", path.join(dir, out), ...args, path.join(core, "oumua.c"), "-lm"], { stdio: "pipe" });
const bytes = (file: string) => { const r = compileFile(file); assert.ok(r.ok, file); return serialize(r.program!); };
// These use files, crypto or an AI provider, which Core answers with "not on this device".
const SKIP = new Set(["fs.oum", "stdlib2.oum", "ai_support_desk.oum", "rocket_landing.oum", "rover.oum", "orbit.oum", "drones.oum", "flyers.oum", "maze.oum", "planet.oum"]);
const programs = ["tests/programs", "tests/programs/fail", "examples"].flatMap((d) => fs.readdirSync(path.join(REPO, d)).filter((f) => f.endsWith(".oum") && !SKIP.has(f)).map((f) => path.join(REPO, d, f))).filter((f) => compileFile(f).ok);
const { loadCore } = await import(pathToFileURL(path.join(core, "web/core.js")).href);
const web = await loadCore(fs.readFileSync(path.join(core, "web/core.wasm")));
const { World: Rocket } = await import(pathToFileURL(path.join(REPO, "website/demos/rocket/world.js")).href);
after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("Oumua Core matches the main engine", () => {
  before(() => { if (has) cc("core", [path.join(core, "main.c")]); });
  for (const f of programs) it(path.relative(REPO, f), async () => {
    const want = await runProgram(compileFile(f).program!), code = bytes(f);
    let out = "", now = 0; const vm = web.open(code, { write: (s: string) => (out += s), millis: () => now }, 8 << 20);
    while (vm.state === "more" || vm.state === "waiting") if (vm.step(1000) === "waiting") now += vm.wait;
    assert.equal(out, want.out, "WebAssembly output"); assert.equal(vm.state === "failed" ? vm.error.split("\n  at ")[0] : undefined, want.panic?.message);
    if (!has) return;
    fs.writeFileSync(path.join(dir, "p.oumb"), code); const c = spawnSync(path.join(dir, "core"), [path.join(dir, "p.oumb")], { encoding: "utf8" });
    assert.equal(c.stdout, want.out, "native output"); if (want.panic) assert.ok(c.stderr.startsWith(`panic: ${want.panic.message}\n  at `), c.stderr);
  });
});

describe("Oumua Core is safe to put in things", () => {
  it("gives control back from a loop that never ends", () => {
    for (const src of ["while true { }", "function f(n: Integer) -> Integer { return g(n) }\nfunction g(n: Integer) -> Integer { return n }\nwhile f(1) == 1 { }"]) {
      const vm = web.open(serialize(compileSource(src).program!)); for (let i = 0; i < 20; i++) assert.equal(vm.step(500), "more");
    }
  });
  it("stops with an error when memory runs out", () => {
    const vm = web.open(serialize(compileSource('var l = [""]\nwhile true { l.push("x".repeat(100)) }').program!), {}, 32 * 1024);
    while (vm.step(1000) === "more"); assert.equal(vm.state, "failed"); assert.match(vm.error, /^out of memory/);
  });
  it("still finds room for a long text after running for a long time", async () => {
    const src = `var kept: List<String> = []
for i in 0..200 { kept.push("\${i}") }
var longest = 0
for i in 0..60000 {
    if i % 40 == 0 { kept[(i / 40 * 7) % 200] = "kept \${i}" }
    let gone = [i, i + 1]
    if i % 5000 == 4999 { longest = "x".repeat(14000 + i % 7).length() }
}
print(longest > 0)`;
    let out = ""; const vm = web.open(serialize(compileSource(src).program!), { write: (t: string) => { out += t; } }, 128 * 1024); while (vm.step(1e6) === "more");
    assert.equal(vm.state, "done", vm.error); assert.equal(out, "true\n");
  });
  it("survives damaged programs", { skip: has ? false : "needs a C compiler" }, () => {
    try { cc("fuzz", ["-g", "-fsanitize=address,undefined", "-fno-sanitize-recover=undefined", path.join(core, "test/fuzz.c")]); } catch { cc("fuzz", [path.join(core, "test/fuzz.c")]); }
    const files = programs.filter((f) => !f.includes("fail")).map((f, i) => { const p = path.join(dir, `f${i}.oumb`); fs.writeFileSync(p, bytes(f)); return p; });
    const r = spawnSync(path.join(dir, "fuzz"), ["20000", "11", ...files], { encoding: "utf8", timeout: 100_000 });
    assert.equal(r.status, 0, r.stdout + r.stderr.slice(0, 2000)); assert.match(r.stdout, /0 crashes/);
  });
});

describe("device", () => {
  it("the same program lands the same rocket in every engine", async () => {
    const file = path.join(REPO, "examples/rocket_landing.oum"), r = compileFile(file); assert.ok(r.ok); const src = fs.readFileSync(file, "utf8"); assert.equal(format(src).output, src, "examples must be formatted");
    fs.writeFileSync(path.join(dir, "rocket.oumb"), bytes(file)); if (has) cc("rocket", [path.join(core, "examples/rocket.c")]);
    const days: [string, number][] = [["calm", 0], ["storm", 600], ["sea", 0], ["moon", 300], ["mars", 0], ["heavy", 0], ["all", 900]]; // and the height where an engine fails
    for (const [option, cut] of days) {
      const a = new Rocket({ option }), host = new MemoryHost(), after = (w: any) => { if (w.y < cut) w.cut(); };
      host.device = a.machines[0].device; host.monotonic = () => a.ms; host.setTimer = (ms, cb) => { a.pass(ms); after(a); queueMicrotask(cb); };
      await new VM(r.program!, host).run();
      const b = new Rocket({ option }), vm = web.open(bytes(file), { device: b.machines[0].device, millis: () => b.ms }, 16 * 1024);
      while (vm.state === "more" || vm.state === "waiting") if (vm.step(1000) === "waiting") { b.pass(vm.wait); after(b); }
      assert.equal(vm.state, "done", vm.error);
      assert.equal(a.result, 1, `${option} should land`); assert.deepEqual([b.x, b.vy, b.fuel, b.messages], [a.x, a.vy, a.fuel, a.messages]);
      if (!has) continue;
      const out = execFileSync(path.join(dir, "rocket"), [path.join(dir, "rocket.oumb"), `cut=${cut}`, ...Object.entries(a.set).map(([k, v]) => `${k}=${v}`)], { encoding: "utf8" }), m = /LANDED: (\S+) m from the centre, (\S+) m\/s/.exec(out);
      assert.ok(m, out); assert.ok(Math.abs(Number(m[1]) - (a.x - a.padX())) < 0.005 && Math.abs(Number(m[2]) - a.vy) < 0.005, `${out}\nexpected ${a.x - a.padX()}, ${a.vy}`);
    }
  });
  it("names it doesn't have are a clear error", async () => {
    assert.equal((await run('print(device.read("altitude"))')).panic?.message, "this device has no input called 'altitude'");
    assert.equal((await run('device.write("engine", 1.0)')).panic?.message, "this device has no output called 'engine'");
    assert.equal((await run('print(device.receive("radio"))')).panic?.message, "this device has no channel called 'radio'");
  });
  it("send and receive carry text", async () => {
    const host = new MemoryHost(), sent: string[] = [], inbox = ["go 🚀"]; host.device = { send: (_n, t) => { sent.push(t); return true; }, receive: () => inbox.shift() ?? null };
    const src = 'print(device.receive("radio"))\nprint(device.receive("radio"))\ndevice.send("radio", "héllo")', p = compileSource(src).program!;
    await new VM(p, host).run(); assert.equal(host.output, 'Some("go 🚀")\nNone\n'); assert.deepEqual(sent, ["héllo"]);
    inbox.push("go 🚀"); let out = ""; const vm = web.open(serialize(p), { write: (s: string) => (out += s), device: host.device }); while (vm.step() === "more"); assert.equal(vm.state, "done"); assert.equal(out, host.output);
  });
});

it("programs carry only the library code they use", () => {
  const p = compileSource('print("hi")').program!; assert.ok(p.functions.length <= 10, `${p.functions.length} functions`); assert.ok(serialize(p).length < 1500);
});
it("padding counts an emoji as one character, and impossible dates are refused", async () => {
  assert.equal((await run('print("🚀".padEnd(3, "ab") + "|" + "🚀".padStart(3, "-"))\nprint(time.parseIso("2024-02-30"))\nprint(time.parseIso("2024-02-29"))\nprint(time.parseIso("1900-02-29"))')).out, "🚀ab|--🚀\nNone\nSome(1709164800000)\nNone\n");
});
