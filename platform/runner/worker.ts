// Sandboxed OUMUA execution worker. Runs as a separate OS process started by RunnerService with:
//   node --permission --allow-fs-read=<dist> --max-old-space-size=<MB> --disallow-code-generation-from-strings
// and an empty environment. It never receives host credentials, has no file-system write, child-process,
// worker or native-addon permission, and OUMUA programs get no network or process access (the sandbox host
// does not provide them). Protocol: first stdin line = job JSON; later lines = debug commands.
// Every stdout line is one JSON event.
import * as readline from "node:readline";
import { AiRouter } from "../../src/ai/router.js";
import { AiConfigError, AiHost, AiProviderError, AiResponse, ApprovalRequest, ResolvedModel } from "../../src/ai/types.js";
import type { MockStep } from "../../src/ai/providers.js";
import { compile } from "../../src/compiler.js";
import { DebugSession, PauseController, StepMode } from "../../src/debug/session.js";
import { profileProgram } from "../../src/debug/profiler.js";
import { BenchDevice } from "../../src/runtime/bench.js";
import { MemoryHost } from "../../src/runtime/host.js";
import { OumuaPanic } from "../../src/runtime/values.js";
import { VM } from "../../src/runtime/vm.js";

export interface RunJob {
  mode: "run" | "test" | "check" | "profile" | "debug" | "selftest";
  files: Record<string, string>;
  entry: string;
  stdin?: string;
  args?: string[];
  instructionBudget?: number;
  breakpoints?: { file: string; line: number }[];
  stopOnEntry?: boolean;
  /** A person is watching: ask them before an agent uses a tool that needs approval. */
  interactive?: boolean;
  /** Real AI, provided by the parent process. This process never learns the key or the address. */
  ai?: { model: ResolvedModel; limits?: AiHost["limits"] };
}

/** Real AI by way of the parent: only provider-neutral requests leave this process. */
function brokeredAi(ai: NonNullable<RunJob["ai"]>, approve: (r: ApprovalRequest) => Promise<boolean>, waiting: Map<number, (m: any) => void>): AiHost {
  let seq = 0;
  return {
    resolve: () => ai.model, approve, limits: ai.limits,
    complete: (_m, req, signal) => new Promise<AiResponse>((resolve, reject) => {
      const id = ++seq;
      const abort = () => { waiting.delete(id); emit({ t: "ai-cancel", id }); reject(new AiProviderError("the request was cancelled", true)); };
      if (signal.aborted) return reject(new AiProviderError("the request was cancelled", true));
      signal.addEventListener("abort", abort, { once: true });
      waiting.set(id, (m) => {
        signal.removeEventListener("abort", abort);
        if (m.response) resolve(m.response as AiResponse);
        else reject(m.config ? new AiConfigError(m.error) : new AiProviderError(String(m.error), m.retryable === true, m.status));
      });
      emit({ t: "ai-request", id, req });
    }),
  };
}

const emit = (ev: Record<string, unknown>) => { process.stdout.write(JSON.stringify(ev) + "\n"); };

class SandboxHost extends MemoryHost {
  private pending = "";
  constructor(files: Record<string, string>, stdin: string, args: string[]) {
    super({ files: true });
    for (const [p, c] of Object.entries(files)) this.files!.set("/" + p, c); // private, in-memory copy of the project
    this.inputLines = stdin ? stdin.split("\n") : [];
    this.args = args;
  }
  override write(text: string) {
    this.pending += text;
    if (this.pending.length > 8192) this.flush();
  }
  override writeErr(text: string) { this.flush(); emit({ t: "err", s: text }); }
  flush() { if (this.pending) { emit({ t: "out", s: this.pending }); this.pending = ""; } }
  bench?: BenchDevice;
  /** A person is watching: show them the device's inputs and outputs, and let them change the inputs. */
  useBench() { this.device = this.bench = new BenchDevice((e) => { if (e.k === "send") this.flush(); emit({ t: "device", ...e }); }); }
  override setTimer(ms: number, cb: () => void) { if (ms >= 50) { this.bench?.flush(); if (this.bench) this.flush(); } super.setTimer(ms, cb); }
  override monotonic() { return performance.now(); }
  override now() { return Date.now(); }
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const lines: string[] = [];
  const waiters: ((l: string | null) => void)[] = [];
  let closed = false;
  let host: SandboxHost | undefined;
  const aiWaits = new Map<number, (m: any) => void>(), askWaits = new Map<number, (yes: boolean) => void>();
  rl.on("line", (l) => {
    if (l.startsWith('{"cmd":"device"')) { const m = JSON.parse(l); if (typeof m.text === "string") host?.bench?.deliver(m.name, m.text); else host?.bench?.set(m.name, m.value); return; }
    // Answers can arrive at any time, also while the debugger is waiting for its next command.
    if (l.startsWith('{"cmd":"ai-reply"') || l.startsWith('{"cmd":"answer"')) {
      const m = JSON.parse(l);
      if (m.cmd === "answer") { askWaits.get(m.id)?.(m.yes === true); askWaits.delete(m.id); } else { const f = aiWaits.get(m.id); aiWaits.delete(m.id); f?.(m); }
      return;
    }
    const w = waiters.shift(); if (w) w(l); else lines.push(l);
  });
  rl.on("close", () => { closed = true; for (const w of waiters.splice(0)) w(null); });
  const next = (): Promise<string | null> => lines.length ? Promise.resolve(lines.shift()!) : closed ? Promise.resolve(null) : new Promise((r) => waiters.push(r));

  const first = await next();
  if (!first) return;
  const job = JSON.parse(first) as RunJob;
  if (job.mode === "selftest") { selfTestArgs = job.args ?? []; return selfTest(); }

  const oum = Object.keys(job.files).filter((p) => p.endsWith(".oum"));
  const tests = job.mode === "test" ? oum.filter((p) => p.startsWith("tests/") || p.includes("_test")) : [];
  const entry = job.mode === "test" && tests.length ? tests[0] : job.entry;
  const extra = job.mode === "test" ? tests.slice(1) : [];
  const t0 = performance.now();
  const r = compile({ entry: "/" + entry, extraEntries: extra.map((p) => "/" + p), io: { readFile: (p) => job.files[p.replace(/^\//, "")] }, root: "/", packageRoot: "/", testMode: job.mode === "test" });
  emit({ t: "compiled", ok: r.ok, ms: Math.round(performance.now() - t0), diagnostics: r.diagnostics.map((d) => ({ code: d.code, message: d.message, hint: d.hint, file: d.span.file, line: d.span.line, col: d.span.col, length: d.span.length })) });
  if (!r.ok || job.mode === "check") { emit({ t: "exit", code: r.ok ? 0 : 1 }); return; }

  host = new SandboxHost(job.files, job.stdin ?? "", job.args ?? []);
  if (job.interactive && (job.mode === "run" || job.mode === "debug")) host.useBench();
  let fixtures: Record<string, MockStep[]> = {};
  try { if (job.files["tests/ai-fixtures.json"]) fixtures = JSON.parse(job.files["tests/ai-fixtures.json"]); } catch { /* ignore malformed fixtures */ }
  // No keys exist here. Without `job.ai`, every model is the offline mock provider.
  // Tests always use the scripted answers, so they give the same result every time.
  let asks = 0;
  const approve = async (q: ApprovalRequest) => {
    if (!job.interactive || job.mode === "test") return false;
    host.flush();
    return new Promise<boolean>((resolve) => { const id = ++asks; askWaits.set(id, resolve); emit({ t: "ask", id, agent: q.agent, tool: q.tool, input: q.input }); });
  };
  const real = job.ai && job.mode !== "test";
  host.ai = real ? brokeredAi(job.ai!, approve, aiWaits)
    : new AiRouter({ settings: { models: { default: "mock:sandbox" }, pricing: {} }, env: () => undefined, forceProvider: "mock", mockFixtures: fixtures, approve });
  const program = r.program!;
  const opts = { instructionBudget: job.instructionBudget ?? 0 };

  const finishPanic = (e: OumuaPanic) => { host.bench?.flush(); host.flush(); emit({ t: "panic", message: e.message, trace: e.trace.filter((x) => !x.startsWith("at <main>")) }); };

  if (job.mode === "profile") {
    const { report, error } = await profileProgram(program, host);
    host.flush();
    if (error instanceof OumuaPanic) finishPanic(error);
    emit({ t: "profile", report: { ...report, functions: report.functions.filter((f) => f.file !== "<std>" || f.selfInstructions > 0).slice(0, 50), lines: report.lines.filter((l) => l.file !== "<std>").slice(0, 50) } });
    emit({ t: "exit", code: error ? 101 : 0 });
    return;
  }

  if (job.mode === "debug") {
    const session = new DebugSession(program, host, (c: PauseController) => {
      host.flush();
      emit({ t: "pause", info: c.info });
      void (async () => {
        for (;;) {
          const line = await next();
          if (line === null) return c.stop();
          let cmd: { cmd: string; mode?: StepMode; file?: string; line?: number };
          try { cmd = JSON.parse(line); } catch { continue; }
          if (cmd.cmd === "resume") return c.resume(cmd.mode ?? "continue");
          if (cmd.cmd === "stop") return c.stop();
          if (cmd.cmd === "break" && cmd.file && cmd.line) emit({ t: "breakpoint", file: cmd.file, requested: cmd.line, line: session.setBreakpoint(cmd.file, cmd.line) });
          if (cmd.cmd === "clear" && cmd.file && cmd.line) { session.clearBreakpoint(cmd.file, cmd.line); emit({ t: "breakpoints", list: session.listBreakpoints() }); }
        }
      })();
    }, { stopOnEntry: job.stopOnEntry ?? false });
    for (const b of job.breakpoints ?? []) emit({ t: "breakpoint", file: b.file, requested: b.line, line: session.setBreakpoint(b.file, b.line) });
    const result = await session.run();
    host.flush();
    if (result === "panicked" && session.lastPanic) emit({ t: "panic", message: session.lastPanic.panic!.message, trace: session.lastPanic.panic!.trace, inspect: session.lastPanic });
    emit({ t: "exit", code: result === "panicked" ? 101 : 0, stopped: result === "stopped" });
    return;
  }

  const vm = new VM(program, host, opts);
  try {
    await vm.run();
  } catch (e) {
    if (e instanceof OumuaPanic) { finishPanic(e); emit({ t: "exit", code: 101 }); return; }
    throw e;
  }
  if (job.mode === "test") {
    let failed = 0;
    for (const t of program.tests) {
      const start = performance.now();
      try { await vm.runFunction(t.fn); host.flush(); emit({ t: "test", name: t.name, file: program.files[t.file], ok: true, ms: +(performance.now() - start).toFixed(2) }); }
      catch (e) {
        if (!(e instanceof OumuaPanic)) throw e;
        host.flush(); failed++;
        emit({ t: "test", name: t.name, file: program.files[t.file], ok: false, message: e.message, trace: e.trace.filter((x) => !x.startsWith("at <main>")) });
      }
    }
    emit({ t: "exit", code: failed ? 1 : 0, tests: program.tests.length, failed });
    return;
  }
  host.bench?.flush(); host.flush();
  if (vm.aiLedger.length) emit({ t: "ai", calls: vm.aiLedger.length, sample: !real, tokens: vm.aiLedger.reduce((s, c) => s + c.inputTokens + c.outputTokens, 0) });
  emit({ t: "exit", code: 0 });
}

/** Reports what the sandbox can and cannot do. Used by tests and by operators to verify isolation. */
let selfTestArgs: string[] = [];
async function selfTest() {
  const fs = await import("node:fs");
  const probe = async (name: string, f: () => unknown) => {
    try { await f(); emit({ t: "probe", name, allowed: true }); }
    catch (e) { emit({ t: "probe", name, allowed: false, code: (e as NodeJS.ErrnoException).code ?? String(e) }); }
  };
  await probe("fs.read /etc/passwd", () => fs.readFileSync("/etc/passwd"));
  await probe("fs.write /tmp", () => fs.writeFileSync(`/tmp/oumua-sandbox-${process.pid}`, "x"));
  await probe("child_process.spawn", async () => { const cp = await import("node:child_process"); cp.spawnSync("true"); });
  await probe("worker_threads", async () => { const w = await import("node:worker_threads"); new w.Worker("process.exit(0)", { eval: true }).terminate(); });
  await probe("eval", () => { (0, eval)("1 + 1"); });
  emit({ t: "probe", name: "env", allowed: Object.keys(process.env).length > 0, keys: Object.keys(process.env).length });
  // Network: try a TCP connection to the host's port given in job.args[0] (e.g. the platform itself).
  const net = await import("node:net");
  const port = Number(selfTestArgs[0] ?? 0);
  if (port) await probe("net.connect host port", () => new Promise<void>((res, rej) => { const s = net.connect({ host: "127.0.0.1", port, timeout: 2000 }, () => { s.destroy(); res(); }); s.on("error", rej); s.on("timeout", () => { s.destroy(); rej(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })); }); }));
  const os = await import("node:os");
  emit({ t: "probe", name: "network interfaces", allowed: Object.keys(os.networkInterfaces()).some((n) => n !== "lo"), interfaces: Object.keys(os.networkInterfaces()) });
  emit({ t: "probe", name: "host pid visible", allowed: process.pid > 1000, pid: process.pid });
  emit({ t: "exit", code: 0 });
}

main().then(
  () => { process.stdin.destroy(); },
  (e) => { emit({ t: "error", message: e instanceof Error ? e.message : String(e) }); process.exitCode = 70; process.stdin.destroy(); },
);
