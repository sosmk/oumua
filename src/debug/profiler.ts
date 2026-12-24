// Deterministic instruction-count profiler with inclusive wall-clock time per function.
import type { BcProgram } from "../bytecode.js";
import type { Host } from "../runtime/host.js";
import { VM } from "../runtime/vm.js";

export interface FunctionProfile { name: string; file: string; calls: number; selfInstructions: number; inclusiveMs: number }
export interface LineProfile { file: string; line: number; instructions: number }
export interface ProfileReport { totalInstructions: number; wallMs: number; functions: FunctionProfile[]; lines: LineProfile[] }

export async function profileProgram(program: BcProgram, host: Host): Promise<{ report: ProfileReport; error?: unknown }> {
  const vm = new VM(program, host);
  const n = program.functions.length;
  const calls = new Float64Array(n), self = new Float64Array(n), incl = new Float64Array(n);
  const lineCounts = new Map<number, number>(); // key = fnIndex * 1e6 + line
  let total = 0;
  const stack: { fn: number; t: number }[] = [];
  const active = new Int32Array(n);
  vm.instrument = {
    onInstr(fn, line) {
      total++;
      self[fn]++;
      const k = fn * 1e6 + line;
      lineCounts.set(k, (lineCounts.get(k) ?? 0) + 1);
    },
    onCall(fn) {
      calls[fn]++;
      // Inclusive time is measured from the outermost activation only, so recursion is not double counted.
      if (active[fn]++ === 0) stack.push({ fn, t: performance.now() });
    },
    onReturn(fn) {
      if (--active[fn] > 0) return;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].fn === fn) { incl[fn] += performance.now() - stack[i].t; stack.splice(i, 1); break; }
      }
    },
  };
  const t0 = performance.now();
  let error: unknown;
  try { await vm.run(); } catch (e) { error = e; }
  const wallMs = performance.now() - t0;
  const functions: FunctionProfile[] = [];
  for (let i = 0; i < n; i++) {
    if (!calls[i] && !self[i]) continue;
    const f = program.functions[i];
    functions.push({ name: f.name, file: program.files[f.file], calls: calls[i], selfInstructions: self[i], inclusiveMs: incl[i] });
  }
  functions.sort((a, b) => b.selfInstructions - a.selfInstructions);
  const lines: LineProfile[] = [...lineCounts].map(([k, c]) => {
    const fn = Math.floor(k / 1e6);
    return { file: program.files[program.functions[fn].file], line: k % 1e6, instructions: c };
  });
  // merge same file:line across functions
  const merged = new Map<string, LineProfile>();
  for (const l of lines) {
    const key = `${l.file}:${l.line}`;
    const m = merged.get(key);
    if (m) m.instructions += l.instructions; else merged.set(key, { ...l });
  }
  return { report: { totalInstructions: total, wallMs, functions, lines: [...merged.values()].sort((a, b) => b.instructions - a.instructions) }, error };
}

export function formatProfile(r: ProfileReport, top = 15): string {
  const pct = (x: number) => ((100 * x) / Math.max(1, r.totalInstructions)).toFixed(1).padStart(5) + "%";
  const out = [`total: ${r.totalInstructions.toLocaleString("en-US")} instructions in ${r.wallMs.toFixed(1)} ms`, "", "functions (by self instructions):",
    `  ${"self".padStart(7)}  ${"calls".padStart(9)}  ${"incl ms".padStart(9)}  function`];
  for (const f of r.functions.slice(0, top)) {
    out.push(`  ${pct(f.selfInstructions)}  ${String(f.calls).padStart(9)}  ${f.inclusiveMs.toFixed(1).padStart(9)}  ${f.name} (${f.file})`);
  }
  out.push("", "hot lines:");
  for (const l of r.lines.filter((x) => x.file !== "<std>").slice(0, 10)) out.push(`  ${pct(l.instructions)}  ${l.file}:${l.line}`);
  return out.join("\n") + "\n";
}
