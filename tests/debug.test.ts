// Debugger, profiler, tracing and bytecode-compatibility tests.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { deserialize, serialize } from "../src/bytecode.js";
import { compileSource } from "../src/compiler.js";
import { DebugSession, PauseController, PauseInfo, StepMode } from "../src/debug/session.js";
import { profileProgram } from "../src/debug/profiler.js";
import { MemoryHost } from "../src/runtime/host.js";
import { REPO } from "./helpers.js";

const SRC = `function square(n: Integer) -> Integer {
    let result = n * n
    return result
}
var total = 0
for i in 0..3 {
    total += square(i)
}
let base = 100
let addBase = fn(x: Integer) -> Integer {
    return x + base
}
print(addBase(total))
`;

/** Drives a session with a script of resume modes; records each pause. */
async function script(src: string, steps: StepMode[], setup?: (s: DebugSession) => void, stopOnEntry = true) {
  const r = compileSource(src);
  assert.ok(r.ok, r.diagnostics.map((d) => d.message).join());
  const pauses: PauseInfo[] = [];
  const host = new MemoryHost();
  const session = new DebugSession(r.program!, host, (c: PauseController) => {
    pauses.push(c.info);
    const m = steps.shift();
    if (m === undefined) c.stop(); else c.resume(m);
  }, { stopOnEntry });
  setup?.(session);
  const result = await session.run();
  return { pauses, result, host, session };
}

describe("debugger", () => {
  it("pauses on entry at the first user line", async () => {
    const { pauses, result } = await script(SRC, []);
    assert.equal(result, "stopped");
    assert.equal(pauses[0].reason, "entry");
    assert.equal(pauses[0].line, 5);
  });

  it("stops at breakpoints and shows scoped locals", async () => {
    const { pauses, host, result } = await script(SRC, ["continue", "continue", "continue", "continue", "continue"], (s) => assert.equal(s.setBreakpoint("main.oum", 3), 3), false);
    assert.equal(result, "finished");
    assert.equal(pauses.length, 3, "one stop per call of square");
    assert.deepEqual(pauses.map((p) => DebugSession.lookup(p, "result")?.value), ["0", "1", "4"]);
    assert.deepEqual(pauses.map((p) => p.frames.map((f) => f.function)), Array(3).fill(["square", "<init main.oum>"]));
    assert.equal(host.output, "105\n");
  });

  it("does not show a local before its declaration", async () => {
    const { pauses } = await script(SRC, ["continue"], (s) => s.setBreakpoint("main.oum", 2), false);
    assert.equal(DebugSession.lookup(pauses[0], "result"), undefined);
    assert.equal(DebugSession.lookup(pauses[0], "n")?.value, "0");
  });

  it("moves a breakpoint on a blank line to the next line with code", async () => {
    const r = compileSource("let a = 1\n\n\nprint(a)\n");
    const s = new DebugSession(r.program!, new MemoryHost(), (c) => c.resume("continue"));
    assert.equal(s.setBreakpoint("main.oum", 2), 4);
    assert.equal(s.setBreakpoint("main.oum", 99), null);
  });

  it("step into enters calls, step over skips them, step out returns", async () => {
    const into = await script(SRC, ["over", "over", "into", "into"]);
    assert.deepEqual(into.pauses.map((p) => `${p.frames[0].function}:${p.line}`), ["<init main.oum>:5", "<init main.oum>:6", "<init main.oum>:7", "square:2", "square:3"]);
    const over = await script(SRC, ["over", "over", "over", "over"]);
    assert.deepEqual(over.pauses.map((p) => p.line), [5, 6, 7, 6, 7], "step over stays in the module frame (loop back to 6)");
    const out = await script(SRC, ["over", "over", "into", "out"]);
    const last = out.pauses[out.pauses.length - 1];
    assert.equal(last.frames[0].function, "<init main.oum>");
    assert.equal(last.line, 7, "step out returns to the calling line");
  });

  it("shows captured variables inside closures and globals", async () => {
    const { pauses } = await script(SRC, ["continue"], (s) => s.setBreakpoint("main.oum", 11), false);
    const p = pauses[0];
    assert.equal(p.frames[0].function, "<lambda main.oum:10>");
    assert.equal(DebugSession.lookup(p, "x")?.value, "5");
    assert.equal(DebugSession.lookup(p, "total")?.value, "5", "globals are visible");
    const closure = await script("function mk() -> () -> Integer {\n    var count = 41\n    return fn() -> Integer {\n        count += 1\n        return count\n    }\n}\nlet f = mk()\nprint(f())\n", ["continue"], (s) => s.setBreakpoint("main.oum", 5), false);
    const v = closure.pauses[0].frames[0].variables.find((x) => x.name === "count");
    assert.deepEqual(v, { name: "count", value: "42", kind: "captured" });
  });

  it("captures the full state when a panic escapes", async () => {
    const { result, session } = await script("function f(xs: List<Integer>, i: Integer) -> Integer {\n    return xs[i]\n}\nprint(f([1, 2], 7))\n", [], undefined, false);
    assert.equal(result, "panicked");
    const p = session.lastPanic!;
    assert.match(p.panic!.message, /out of bounds/);
    assert.equal(p.frames[0].function, "f");
    assert.equal(p.line, 2);
    assert.equal(DebugSession.lookup(p, "i")?.value, "7");
  });

  it("traces line events", async () => {
    const r = compileSource("let a = 1\nlet b = a + 1\nprint(b)\n");
    const seen: number[] = [];
    const s = new DebugSession(r.program!, new MemoryHost(), (c) => c.resume("continue"), { stopOnEntry: false, onTrace: (f, line) => { if (f === "main.oum") seen.push(line); } });
    s.tracing = true;
    await s.run();
    assert.deepEqual(seen, [1, 2, 3]);
  });

  it("never stops inside the standard library", async () => {
    const { pauses } = await script("let xs = [3, 1, 2].sortBy(fn(a, b) => a < b)\nprint(xs)\n", ["into", "into", "into", "into", "into", "into"]);
    assert.ok(pauses.every((p) => p.file === "main.oum"));
  });
});

describe("profiler", () => {
  it("counts calls and instructions per function without double-counting recursion", async () => {
    const r = compileSource("function fib(n: Integer) -> Integer {\n    if n < 2 { return n }\n    return fib(n - 1) + fib(n - 2)\n}\nprint(fib(15))\n");
    const { report } = await profileProgram(r.program!, new MemoryHost());
    const fib = report.functions.find((f) => f.name === "fib")!;
    assert.equal(fib.calls, 1973);
    assert.ok(fib.inclusiveMs <= report.wallMs + 1, "inclusive time cannot exceed wall time");
    assert.equal(report.functions.reduce((a, f) => a + f.selfInstructions, 0), report.totalInstructions);
    assert.ok(report.lines.some((l) => l.file === "main.oum" && l.line === 3));
  });
});

describe("bytecode compatibility and build modes", () => {
  it("runs a v1 .oumb produced by the Phase 1 compiler", () => {
    const r = spawnSync(process.execPath, [path.join(REPO, "dist/src/cli.js"), "run", path.join(REPO, "tests/fixtures/bank.v1.oumb")], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, fs.readFileSync(path.join(REPO, "tests/fixtures/bank.v1.out"), "utf8"));
  });
  it("v2 files carry debug info, release builds strip it, both round-trip", () => {
    const dbg = compileSource(SRC).program!;
    const rel = compileSource(SRC, { release: true }).program!;
    assert.ok(dbg.functions.some((f) => f.debug?.locals.some((l) => l.name === "result")));
    const back = deserialize(serialize(dbg));
    assert.deepEqual(back.functions.map((f) => f.debug), dbg.functions.map((f) => f.debug));
    assert.ok(rel.functions.every((f) => f.debug === undefined));
    assert.ok(serialize(rel).length < serialize(dbg).length);
  });
});
