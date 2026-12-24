// Interactive terminal front end for DebugSession (`oumua debug`).
import * as readline from "node:readline";
import type { BcProgram } from "../bytecode.js";
import type { Host } from "../runtime/host.js";
import { DebugSession, PauseController, PauseInfo, StepMode } from "./session.js";

const HELP = `commands:
  c, continue          run until the next breakpoint
  s, step              step into the next line
  n, next              step over calls
  o, out               run until the current function returns
  b, break [file:]N    set a breakpoint (moves to the next line with code)
  d, delete [file:]N   remove a breakpoint
  bl                   list breakpoints
  p, print NAME        show a variable (current frame, then globals)
  locals               show variables of the current frame
  globals              show initialised globals
  bt, stack            show the call stack
  f, frame N           select a frame for 'print' and 'locals'
  l, list              show source around the current line
  trace on|off         print every executed line
  q, quit              stop debugging
  h, help              this help`;

export interface CliDebugOptions {
  sources: Map<string, string>;
  out: (s: string) => void;
  input: NodeJS.ReadableStream;
  stopOnEntry?: boolean;
  breakpoints?: string[];
}

export async function runCliDebugger(program: BcProgram, host: Host, opts: CliDebugOptions): Promise<number> {
  const out = opts.out;
  const rl = readline.createInterface({ input: opts.input, terminal: false });
  const lines: string[] = [];
  const waiters: ((l: string | null) => void)[] = [];
  let closed = false;
  rl.on("line", (l) => { const w = waiters.shift(); if (w) w(l); else lines.push(l); });
  rl.on("close", () => { closed = true; for (const w of waiters.splice(0)) w(null); });
  const nextLine = (): Promise<string | null> => {
    if (lines.length) return Promise.resolve(lines.shift()!);
    if (closed) return Promise.resolve(null);
    return new Promise((r) => waiters.push(r));
  };

  let session!: DebugSession;
  const entryFile = program.files[program.functions[program.entry].file];
  const parseLoc = (arg: string, current: string): { file: string; line: number } | null => {
    const m = /^(?:(.+):)?(\d+)$/.exec(arg.trim());
    if (!m) return null;
    return { file: m[1] ?? current, line: Number(m[2]) };
  };
  const showSource = (file: string, line: number, radius = 3) => {
    const src = opts.sources.get(file)?.split(/\r?\n/);
    if (!src) { out(`  (no source for ${file})\n`); return; }
    for (let i = Math.max(1, line - radius); i <= Math.min(src.length, line + radius); i++) {
      out(`${i === line ? "→" : " "} ${String(i).padStart(4)} │ ${src[i - 1]}\n`);
    }
  };
  const describe = (info: PauseInfo) => {
    const where = info.frames[0] ? `${info.frames[0].function} at ${info.file}:${info.line}` : `${info.file}:${info.line}`;
    out(`\n⏸  ${info.reason === "breakpoint" ? "breakpoint" : info.reason === "entry" ? "paused on entry" : "stepped"} — ${where}\n`);
    showSource(info.file, info.line, 1);
  };

  const onPause = (c: PauseController) => {
    describe(c.info);
    let frameIdx = 0;
    const loop = async () => {
      for (;;) {
        out("(oumua-dbg) ");
        const raw = await nextLine();
        if (raw === null) { out("\n"); c.resume("continue"); return; }
        const [cmd, ...rest] = raw.trim().split(/\s+/);
        const arg = rest.join(" ");
        const step = (m: StepMode) => { c.resume(m); };
        switch (cmd) {
          case "": continue;
          case "c": case "continue": return step("continue");
          case "s": case "step": return step("into");
          case "n": case "next": return step("over");
          case "o": case "out": case "finish": return step("out");
          case "q": case "quit": return c.stop();
          case "h": case "help": out(HELP + "\n"); break;
          case "b": case "break": {
            const loc = parseLoc(arg, c.info.file || entryFile);
            if (!loc) { out("usage: break [file:]line\n"); break; }
            const actual = session.setBreakpoint(loc.file, loc.line);
            out(actual === null ? `no code at or after ${loc.file}:${loc.line}\n` : `breakpoint at ${loc.file}:${actual}\n`);
            break;
          }
          case "d": case "delete": {
            const loc = parseLoc(arg, c.info.file || entryFile);
            out(loc && session.clearBreakpoint(loc.file, loc.line) ? "deleted\n" : "no such breakpoint\n");
            break;
          }
          case "bl": {
            const bps = session.listBreakpoints();
            out(bps.length ? bps.map((b, i) => `  #${i + 1} ${b.file}:${b.line}`).join("\n") + "\n" : "no breakpoints\n");
            break;
          }
          case "p": case "print": {
            const v = DebugSession.lookup(c.info, arg, frameIdx);
            out(v ? `${v.name} = ${v.value}\n` : `no variable '${arg}' in scope\n`);
            break;
          }
          case "locals": {
            const vars = c.info.frames[frameIdx]?.variables ?? [];
            out(vars.length ? vars.map((v) => `  ${v.name} = ${v.value}${v.kind === "captured" ? "  (captured)" : ""}`).join("\n") + "\n" : "  (no locals)\n");
            break;
          }
          case "globals":
            out(c.info.globals.length ? c.info.globals.map((g) => `  ${g.name} = ${g.value}`).join("\n") + "\n" : "  (none initialised)\n");
            break;
          case "bt": case "stack": case "backtrace":
            c.info.frames.forEach((f) => out(`${f.index === frameIdx ? "*" : " "} #${f.index} ${f.function} (${f.file}:${f.line})\n`));
            break;
          case "f": case "frame": {
            const n = Number(arg);
            if (Number.isInteger(n) && c.info.frames[n]) { frameIdx = n; out(`frame #${n} ${c.info.frames[n].function}\n`); }
            else out("no such frame\n");
            break;
          }
          case "l": case "list": {
            const f = c.info.frames[frameIdx];
            if (f) showSource(f.file, f.line, 5);
            break;
          }
          case "trace":
            session.tracing = arg !== "off";
            out(`tracing ${session.tracing ? "on" : "off"}\n`);
            break;
          default: out(`unknown command '${cmd}' (type h for help)\n`);
        }
      }
    };
    void loop();
  };

  session = new DebugSession(program, host, onPause, {
    stopOnEntry: opts.stopOnEntry !== false,
    onTrace: (file, line, fn) => { if (file !== "<std>") out(`[trace] ${file}:${line} ${fn}\n`); },
  });
  for (const b of opts.breakpoints ?? []) {
    const loc = parseLoc(b, entryFile);
    const actual = loc && session.setBreakpoint(loc.file, loc.line);
    out(actual ? `breakpoint at ${loc!.file}:${actual}\n` : `cannot set breakpoint '${b}'\n`);
  }
  const result = await session.run();
  rl.close();
  if (result === "panicked" && session.lastPanic) {
    const p = session.lastPanic;
    out(`\n✖ panic: ${p.panic!.message}\n`);
    for (const f of p.frames) {
      out(`  #${f.index} ${f.function} (${f.file}:${f.line})\n`);
      for (const v of f.variables) out(`      ${v.name} = ${v.value}\n`);
    }
    showSource(p.file, p.line, 2);
    return 101;
  }
  out(result === "stopped" ? "debug session stopped\n" : "program finished\n");
  return 0;
}
