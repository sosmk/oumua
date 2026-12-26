// RunnerService: launches sandboxed worker processes with hard resource limits and relays their events.
// The platform server never executes user programs itself.
import { sandboxCommand, SandboxMode } from "../sandbox.js";
import { ChildProcess, spawn } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { RunJob } from "./worker.js";
import { AiConfigError, AiProviderError, AiRequest, AiResponse } from "../../src/ai/types.js";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WORKER = path.join(DIST, "platform", "runner", "worker.js");

export interface Limits {
  wallMs: number;          // hard wall-clock limit (SIGKILL)
  memoryMb: number;        // V8 heap cap for the worker
  outputBytes: number;     // total stdout events
  instructionBudget: number; // VM calls + backward jumps
}

export const PLAYGROUND_LIMITS: Limits = { wallMs: 5_000, memoryMb: 96, outputBytes: 256 * 1024, instructionBudget: 50_000_000 };
export const STUDIO_LIMITS: Limits = { wallMs: 30_000, memoryMb: 256, outputBytes: 2 * 1024 * 1024, instructionBudget: 2_000_000_000 };
export const DEBUG_IDLE_MS = 10 * 60_000;

export type RunEvent = Record<string, unknown> & { t: string };

export interface RunHandle {
  id: string;
  events: RunEvent[];
  done: boolean;
  send(cmd: Record<string, unknown>): void;
  /** Moves a pretend sensor, or sends the program a message, while it runs. */
  device(name: string, change: { value: number } | { text: string }): void;
  /** Answers an approval question. False when it isn't waiting (any more). */
  answer(id: number, yes: boolean): boolean;
  stop(reason?: string): void;
  onEvent(cb: (e: RunEvent) => void): () => void;
  finished: Promise<RunEvent>;
}

/** Answers a run's AI requests in this process, so the key never reaches the program. */
export type AiBroker = (req: AiRequest, signal: AbortSignal) => Promise<AiResponse>;
/** Real models cost money: a program stuck in a loop gets cut off here. */
export const MAX_AI_CALLS = 200;
const MAX_AI_PARALLEL = 4;

export interface RunnerOptions {
  maxConcurrent?: number;
  /** Legacy: explicit command prefix (OUMUA_RUNNER_PREFIX). Prefer `sandbox`. */
  prefix?: string[];
  /** Isolation mode for worker processes (platform/sandbox.ts). Default "none" (tests/dev). */
  sandbox?: SandboxMode;
  containerImage?: string;
}

export class RunnerService {
  private active = 0;
  private queue: (() => void)[] = [];
  readonly runs = new Map<string, RunHandle>();

  constructor(private opts: RunnerOptions = {}) {}

  get load() { return { active: this.active, queued: this.queue.length, max: this.opts.maxConcurrent ?? 4 }; }

  private acquire(): Promise<void> {
    if (this.active < (this.opts.maxConcurrent ?? 4)) { this.active++; return Promise.resolve(); }
    if (this.queue.length >= 50) return Promise.reject(new Error("the runner queue is full; try again shortly"));
    return new Promise((r) => this.queue.push(() => { this.active++; r(); }));
  }
  private release() { this.active--; this.queue.shift()?.(); }

  start(job: RunJob, limits: Limits, ai?: AiBroker): RunHandle {
    const id = crypto.randomUUID();
    const listeners = new Set<(e: RunEvent) => void>();
    let child: ChildProcess | undefined;
    let outBytes = 0, outputFull = false, killedFor = "", buf = "", stderr = "";
    let resolveDone!: (e: RunEvent) => void;
    let answer: (id: number, yes: boolean) => boolean = () => false;
    const handle: RunHandle = {
      id, events: [], done: false,
      send: (cmd) => { if (child?.stdin?.writable) child.stdin.write(JSON.stringify(cmd) + "\n"); },
      device: (name, change) => handle.send({ cmd: "device", name, ...change }),
      answer: (id, yes) => answer(id, yes),
      stop: (reason = "stopped by user") => { if (!handle.done) { killedFor = reason; child?.kill("SIGKILL"); if (!child) finish({ t: "exit", code: 137, killed: reason }); } },
      onEvent: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
      finished: new Promise((r) => { resolveDone = r; }),
    };
    const push = (e: RunEvent) => {
      if (handle.done) return;
      handle.events.push(e);
      for (const l of listeners) l(e);
    };
    const finish = (e: RunEvent) => {
      if (handle.done) return;
      push(e);
      handle.done = true;
      resolveDone(e);
      setTimeout(() => this.runs.delete(id), 5 * 60_000).unref();
    };
    this.runs.set(id, handle);

    void this.acquire().then(() => {
      if (handle.done) { this.release(); return; }
      const nodeArgs = [
        "--permission", `--allow-fs-read=${DIST}`, `--max-old-space-size=${limits.memoryMb}`,
        "--disallow-code-generation-from-strings", "--no-warnings", WORKER,
      ];
      const sc = sandboxCommand(this.opts.sandbox ?? "none", { nodeArgs, readPath: DIST, memoryMb: limits.memoryMb, network: false }, { image: this.opts.containerImage, legacyPrefix: this.opts.prefix });
      child = spawn(sc.cmd, sc.args, { env: {}, cwd: "/", stdio: ["pipe", "pipe", "pipe"] });
      child.stdin!.on("error", () => {}); // the program may die mid-write (EPIPE); "exit" reports it
      // The clock stops while the program waits for a model or a person.
      let left = job.mode === "debug" ? DEBUG_IDLE_MS : limits.wallMs, since = 0, waits = 0, timer: NodeJS.Timeout | undefined;
      const resume = () => { since = Date.now(); timer = setTimeout(() => { killedFor = `time limit of ${limits.wallMs / 1000}s exceeded`; child!.kill("SIGKILL"); }, left); };
      const hold = () => { if (waits++ === 0) { clearTimeout(timer); left = Math.max(1, left - (Date.now() - since)); } };
      const unhold = () => { if (--waits === 0 && !handle.done) resume(); };
      resume();
      const calls = new Map<number, AbortController>(), asked = new Set<number>(), line: (() => void)[] = [];
      let total = 0, busy = 0, bench = false;
      const reply = (id: number, m: Record<string, unknown>) => { if (child!.stdin!.writable) child!.stdin!.write(`{"cmd":"ai-reply","id":${id},${JSON.stringify(m).slice(1)}\n`); };
      const callAi = async (id: number, req: AiRequest) => {
        const c = new AbortController(); calls.set(id, c); hold();
        if (busy >= MAX_AI_PARALLEL) await new Promise<void>((r) => line.push(r));
        busy++;
        try {
          if (!ai) throw new AiConfigError("no AI is connected");
          if (++total > MAX_AI_CALLS) throw new AiConfigError(`this run reached the limit of ${MAX_AI_CALLS} AI calls`);
          if (c.signal.aborted) return;
          const response = await ai(req, c.signal);
          if (!c.signal.aborted) reply(id, { response });
        } catch (e) {
          if (!c.signal.aborted) reply(id, { error: (e as Error).message, config: e instanceof AiConfigError, retryable: e instanceof AiProviderError && e.retryable, status: (e as AiProviderError).status });
        } finally { busy--; line.shift()?.(); calls.delete(id); unhold(); }
      };
      answer = (id, yes) => { if (!asked.delete(id)) return false; unhold(); push({ t: "answered", id, yes }); if (child!.stdin!.writable) child!.stdin!.write(`{"cmd":"answer","id":${id},"yes":${yes}}\n`); return true; };
      child.stdout!.on("data", (d: Buffer) => {
        if (outputFull) return; // the kill isn't instant: drop whatever was already in the pipe
        buf += d.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let ev: RunEvent;
          try { ev = JSON.parse(line); } catch { continue; }
          if (ev.t === "out" || ev.t === "err") {
            const s = String(ev.s);
            if (outBytes + s.length > limits.outputBytes) {
              push({ ...ev, s: s.slice(0, Math.max(0, limits.outputBytes - outBytes)) });
              outputFull = true;
              killedFor = `output limit of ${Math.round(limits.outputBytes / 1024)} KB exceeded`;
              child!.kill("SIGKILL");
              return;
            }
            outBytes += s.length;
          }
          if (ev.t === "ai-request") { void callAi(Number(ev.id), ev.req as AiRequest); continue; }
          if (ev.t === "ai-cancel") { calls.get(Number(ev.id))?.abort(); continue; }
          if (ev.t === "device" && !bench) { bench = true; hold(); } // someone is moving its sensors, so it runs until they press Stop
          if (ev.t === "ask") { asked.add(Number(ev.id)); hold(); }
          if (ev.t === "exit") {
            clearTimeout(timer);
            finish(ev);
            // The worker should exit on its own; make sure an idle process never lingers.
            child!.stdin?.end();
            setTimeout(() => { if (child!.exitCode === null && child!.signalCode === null) child!.kill("SIGKILL"); }, 2000).unref();
            continue;
          }
          push(ev);
        }
      });
      child.stderr!.on("data", (d: Buffer) => { stderr = (stderr + d.toString()).slice(-4000); });
      child.on("exit", (code, signal) => {
        clearTimeout(timer);
        for (const c of calls.values()) c.abort();
        this.release();
        if (handle.done) return;
        const oom = /heap out of memory|Allocation failed|JavaScript heap/.test(stderr);
        const reason = killedFor || (oom ? `memory limit of ${limits.memoryMb} MB exceeded` : signal ? `terminated by ${signal}` : `runner exited unexpectedly (code ${code})`);
        finish({ t: "exit", code: code ?? 137, killed: reason });
      });
      child.stdin!.write(JSON.stringify({ ...job, instructionBudget: limits.instructionBudget }) + "\n");
      if (job.mode !== "debug" && !job.ai && !job.interactive) child.stdin!.end();
    }, (e: Error) => finish({ t: "exit", code: 75, killed: e.message }));
    return handle;
  }

  /** Runs a job to completion and returns all events (convenience for tests and simple callers). */
  async runToEnd(job: RunJob, limits: Limits): Promise<RunEvent[]> {
    const h = this.start(job, limits);
    await h.finished;
    return h.events;
  }
}
