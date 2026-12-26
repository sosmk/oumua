// Runs one Oumua program with the real compiler and VM. The page can stop it at any time by ending this worker.
import { compileSource } from "/lib/compiler.js";
import { VM } from "/lib/runtime/vm.js";
import { MemoryHost } from "/lib/runtime/host.js";
import { BenchDevice } from "/lib/runtime/bench.js";
import { OumuaPanic } from "/lib/runtime/values.js";
import { AiRouter } from "/lib/ai/router.js";

const MAX_OUTPUT = 200_000;
let approvals = 0, bench; const waiting = new Map();
class PageHost extends MemoryHost {
  buf = ""; total = 0; last = 0;
  write(s) {
    this.total += s.length;
    if (this.total > MAX_OUTPUT) { this.flush(); throw new OumuaPanic("stopped: this program printed too much for the Playground"); }
    this.buf += s; if (performance.now() - this.last > 40) this.flush();
  }
  writeErr(s) { this.write(s); }
  flush() { if (this.buf) postMessage({ t: "out", s: this.buf }); this.buf = ""; this.last = performance.now(); }
  setTimer(ms, cb) { if (ms >= 50) bench.flush(); setTimeout(cb, ms); }
  now() { return Date.now(); }
  monotonic() { return performance.now(); }
  random() { return Math.random(); }
}
async function run({ code, fixtures = {} }) {
  const hasTests = /^\s*test\s+"/m.test(code);
  const r = compileSource(code, { file: "main.oum", testMode: hasTests });
  if (!r.ok) return postMessage({ t: "done", ok: false, diagnostics: r.diagnostics.filter((d) => d.severity !== "warning").map((d) => ({ code: d.code, message: d.message, line: d.span?.line, col: d.span?.col, hint: d.hint })) });
  const host = new PageHost({ files: true });
  host.device = bench = new BenchDevice((e) => { if (e.k === "send") host.flush(); postMessage({ t: "device", ...e }); });
  const kv = new Map();
  host.store = { get: async (k) => kv.get(k) ?? null, set: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k), keys: async (p) => [...kv.keys()].filter((k) => k.startsWith(p)).sort() };
  // AI never leaves the page: every model name goes to the scripted stand-in, and there are no keys here.
  host.ai = new AiRouter({ settings: { models: { default: "mock:playground" }, pricing: {} }, env: () => undefined, forceProvider: "mock", mockFixtures: fixtures,
    approve: (req) => new Promise((resolve) => { const id = ++approvals; waiting.set(id, resolve); host.flush(); postMessage({ t: "ask", id, agent: req.agent, tool: req.tool, input: JSON.stringify(req.input) }); }) });
  const panic = (e) => { host.flush(); if (!(e instanceof OumuaPanic)) return postMessage({ t: "panic", message: String(e?.message ?? e), trace: [] }); postMessage({ t: "panic", message: e.message, trace: e.trace.filter((x) => !x.startsWith("at <main>")) }); };
  const vm = new VM(r.program, host);
  let ok = true;
  try { await vm.run(); } catch (e) { panic(e); ok = false; }
  if (ok && hasTests) for (const t of r.program.tests) {
    try { await vm.runFunction(t.fn); host.flush(); postMessage({ t: "test", ok: true, name: t.name }); }
    catch (e) { host.flush(); ok = false; postMessage({ t: "test", ok: false, name: t.name, message: e.message }); }
  }
  bench.flush(); host.flush(); postMessage({ t: "done", ok, usedAi: vm.aiLedger.length > 0 });
}
onmessage = (e) => { if (e.data.device) { "text" in e.data ? bench?.deliver(e.data.device, e.data.text) : bench?.set(e.data.device, e.data.value); return; } if (e.data.answer) { waiting.get(e.data.answer)?.(e.data.yes); waiting.delete(e.data.answer); return; } run(e.data).catch((x) => { postMessage({ t: "panic", message: String(x?.message ?? x), trace: [] }); postMessage({ t: "done", ok: false }); }); };
postMessage({ t: "ready" });
