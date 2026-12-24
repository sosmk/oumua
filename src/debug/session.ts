// Platform-independent debugging engine. The CLI (`oumua debug`) and OUMUA Studio both drive this
// class; neither re-implements stepping or inspection.
import type { BcProgram } from "../bytecode.js";
import type { Host } from "../runtime/host.js";
import { Cell, OumuaPanic, stringify, UNINIT, Value } from "../runtime/values.js";
import { Fiber, Frame, VM } from "../runtime/vm.js";

export interface VariableView { name: string; value: string; kind: "local" | "captured" | "global" }
export interface FrameView { index: number; function: string; file: string; line: number; variables: VariableView[] }
export interface PauseInfo {
  reason: "entry" | "breakpoint" | "step" | "panic";
  file: string;
  line: number;
  frames: FrameView[]; // innermost first
  globals: VariableView[];
  panic?: { message: string; trace: string[] };
}

export type StepMode = "continue" | "into" | "over" | "out";

export interface DebugOptions {
  stopOnEntry?: boolean;
  /** Called on every line event when tracing is enabled. */
  onTrace?: (file: string, line: number, fn: string, depth: number) => void;
}

/** Controller passed to the front end on each pause. Exactly one resume method must be called. */
export interface PauseController {
  info: PauseInfo;
  resume(mode: StepMode): void;
  stop(): void;
}

export class DebugStopped extends Error { constructor() { super("debug session stopped"); } }

export class DebugSession {
  readonly vm: VM;
  private breakpoints = new Map<string, Set<number>>(); // file -> lines
  private mode: StepMode = "continue";
  private stepFiber: Fiber | null = null;
  private stepDepth = 0;
  private stepFrame: Frame | null = null;
  private stepLine = 0;
  private pendingReason: PauseInfo["reason"] = "step";
  private entryFiles = new Set<string>();
  private stopRequested = false;
  tracing = false;
  lastPanic: PauseInfo | null = null;

  constructor(public program: BcProgram, host: Host, private onPause: (c: PauseController) => void, private opts: DebugOptions = {}) {
    this.vm = new VM(program, host);
    const entryFile = program.files[program.functions[program.entry].file];
    if (opts.stopOnEntry !== false && entryFile && entryFile !== "<std>") this.entryFiles.add(entryFile);
    this.vm.instrument = {
      onLine: (fiber, frame, line, afterReturn) => this.onLine(fiber, frame, line, afterReturn),
      onPanic: (fiber, panic) => {
        this.lastPanic = { ...this.snapshot(fiber, "panic"), panic: { message: panic.message, trace: panic.trace } };
      },
      paused: (fiber) => this.waitForResume(fiber),
    };
  }

  // ---------- breakpoints ----------
  /** Lines in `file` where execution can stop (lines that have code). */
  breakableLines(file: string): Set<number> {
    const fi = this.program.files.indexOf(file);
    const out = new Set<number>();
    for (const f of this.program.functions) if (f.file === fi) for (const l of f.lines) if (l > 0) out.add(l);
    return out;
  }

  /** Adds a breakpoint, moving it to the next line with code. Returns the actual line or null. */
  setBreakpoint(file: string, line: number): number | null {
    const lines = [...this.breakableLines(file)].filter((l) => l >= line).sort((a, b) => a - b);
    if (!lines.length) return null;
    const actual = lines[0];
    if (!this.breakpoints.has(file)) this.breakpoints.set(file, new Set());
    this.breakpoints.get(file)!.add(actual);
    return actual;
  }
  clearBreakpoint(file: string, line: number): boolean { return this.breakpoints.get(file)?.delete(line) ?? false; }
  listBreakpoints(): { file: string; line: number }[] {
    return [...this.breakpoints].flatMap(([file, ls]) => [...ls].sort((a, b) => a - b).map((line) => ({ file, line })));
  }

  // ---------- execution ----------
  async run(): Promise<"finished" | "panicked" | "stopped"> {
    try {
      await this.vm.run();
      return "finished";
    } catch (e) {
      if (e instanceof DebugStopped) return "stopped";
      if (e instanceof OumuaPanic) return "panicked";
      throw e;
    }
  }

  private onLine(fiber: Fiber, frame: Frame, line: number, afterReturn = false): boolean {
    if (this.stopRequested) throw new DebugStopped();
    const file = this.program.files[frame.fn.file];
    const depth = fiber.frames.length;
    if (line <= 0 || frame.fn.name === "<main>") return false; // synthetic entry code
    if (this.tracing) this.opts.onTrace?.(file, line, frame.fn.name, depth);
    if (file === "<std>") return false; // never stop inside the standard library
    if (this.entryFiles.has(file)) { this.entryFiles.clear(); this.pendingReason = "entry"; return true; }
    if (this.breakpoints.get(file)?.has(line)) { this.pendingReason = "breakpoint"; return true; }
    switch (this.mode) {
      case "into": this.pendingReason = "step"; return true;
      case "over":
        // Returning into the line we stepped over from is the same statement continuing.
        if (afterReturn && frame === this.stepFrame && line === this.stepLine) return false;
        if (fiber === this.stepFiber && depth <= this.stepDepth) { this.pendingReason = "step"; return true; }
        return false;
      case "out": if (fiber === this.stepFiber && depth < this.stepDepth) { this.pendingReason = "step"; return true; } return false;
      default: return false;
    }
  }

  private waitForResume(fiber: Fiber): Promise<void> {
    const info = this.snapshot(fiber, this.pendingReason);
    return new Promise<void>((resolve, reject) => {
      let done = false;
      this.onPause({
        info,
        resume: (mode) => {
          if (done) return;
          done = true;
          this.mode = mode;
          this.stepFiber = fiber;
          this.stepDepth = fiber.frames.length;
          this.stepFrame = fiber.frames[fiber.frames.length - 1] ?? null;
          this.stepLine = info.line;
          resolve();
        },
        stop: () => {
          if (done) return;
          done = true;
          this.stopRequested = true;
          reject(new DebugStopped());
        },
      });
    });
  }

  // ---------- inspection ----------
  snapshot(fiber: Fiber, reason: PauseInfo["reason"]): PauseInfo {
    const frames: FrameView[] = [];
    for (let i = fiber.frames.length - 1; i >= 0; i--) {
      const fr = fiber.frames[i];
      if (fr.fn.name === "<main>") continue;
      const isTop = i === fiber.frames.length - 1;
      const pc = Math.max(0, isTop ? fr.ip : fr.ip - 1);
      const line = fr.fn.lines[Math.min(pc, fr.fn.lines.length - 1)] ?? 0;
      const variables: VariableView[] = [];
      for (const l of fr.fn.debug?.locals ?? []) {
        if (pc < l.start || pc >= l.end) continue;
        variables.push({ name: l.name, value: show(fiber.stack[fr.base + l.slot]), kind: "local" });
      }
      (fr.fn.debug?.upvals ?? []).forEach((name, ui) => {
        const cell = fr.cells?.[ui];
        if (cell) variables.push({ name, value: show(cell.v), kind: "captured" });
      });
      frames.push({ index: frames.length, function: fr.fn.name, file: this.program.files[fr.fn.file], line, variables });
    }
    const globals: VariableView[] = [];
    this.vm.globals.forEach((v, gi) => {
      if (v === UNINIT) return;
      globals.push({ name: this.program.globals[gi], value: show(v), kind: "global" });
    });
    const top = frames[0];
    return { reason, file: top?.file ?? "", line: top?.line ?? 0, frames, globals };
  }

  /** Looks a variable up in a frame (locals, then captured, then globals). */
  static lookup(info: PauseInfo, name: string, frameIndex = 0): VariableView | undefined {
    const fr = info.frames[frameIndex];
    const scoped = fr?.variables.filter((v) => v.name === name) ?? [];
    return scoped[scoped.length - 1] ?? info.globals.find((g) => g.name === name);
  }
}

function show(v: Value | undefined): string {
  if (v === undefined) return "<unavailable>";
  if (v === UNINIT) return "<uninitialized>";
  if (v instanceof Cell) return show(v.v);
  const s = stringify(v, true);
  return s.length > 400 ? s.slice(0, 400) + "…" : s;
}
