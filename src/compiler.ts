// Compiler driver: loads modules, runs the pipeline
//   source -> lexer -> parser -> checker -> IR -> bytecode
// Platform-independent: file access is injected through `CompilerIO`.
import * as A from "./ast.js";
import { assemble, BcProgram } from "./bytecode.js";
import { Checker, ModuleInfo, ModuleInput } from "./checker.js";
import { Diagnostic, DiagnosticBag, NO_SPAN, Span } from "./diagnostics.js";
import { IRProgram, Lowerer } from "./ir.js";
import { lex } from "./lexer.js";
import { Parser } from "./parser.js";
import { PRELUDE_SOURCE } from "./std/prelude.generated.js";

export interface CompilerIO {
  readFile(path: string): string | undefined;
}

export interface CompileOptions {
  entry: string; // absolute or root-relative path of the entry module
  io: CompilerIO;
  testMode?: boolean;
  /** Extra module roots to compile in test mode (e.g. all files under tests/). */
  extraEntries?: string[];
  /** Display paths relative to this directory. */
  root?: string;
  /** Release mode strips variable debug info (line tables are always kept for stack traces). */
  release?: boolean;
  /** Directory containing oumua_modules/, for package imports like `import { x } from "pkg"`. */
  packageRoot?: string;
}

export interface CompileResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  sources: Map<string, string>; // display path -> source
  ir?: IRProgram;
  program?: BcProgram;
}

export const STD_FILE = "<std>";

// ---------- minimal POSIX path helpers (no Node dependency) ----------
export function normalizePath(p: string): string {
  const abs = p.startsWith("/");
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (out.length && out[out.length - 1] !== "..") out.pop(); else if (!abs) out.push(".."); }
    else out.push(part);
  }
  return (abs ? "/" : "") + out.join("/");
}
export function dirnameOf(p: string): string { const i = p.lastIndexOf("/"); return i <= 0 ? (i === 0 ? "/" : ".") : p.slice(0, i); }
function relativeTo(root: string | undefined, p: string): string {
  if (!root) return p;
  const n = normalizePath(root);
  const r = n.endsWith("/") ? n : n + "/";
  return p.startsWith(r) ? p.slice(r.length) : p;
}

export interface AnalysisResult {
  diagnostics: Diagnostic[];
  sources: Map<string, string>;
  checker?: Checker;
  modules?: ModuleInfo[];
}

export function compile(opts: CompileOptions): CompileResult {
  const a = analyze(opts);
  if (!a.checker || !a.modules || a.diagnostics.some((d) => d.severity === "error")) return { ok: false, diagnostics: sortDiags(a.diagnostics), sources: a.sources };
  const ir = new Lowerer(a.checker).lower(a.modules);
  const program = assemble(ir, { debugInfo: !opts.release });
  return { ok: true, diagnostics: a.diagnostics, sources: a.sources, ir, program };
}

/** Front end only (parse + check). Returns the checked modules even when there are errors (for tooling). */
export function analyze(opts: CompileOptions): AnalysisResult {
  const diags = new DiagnosticBag();
  const sources = new Map<string, string>();
  sources.set(STD_FILE, PRELUDE_SOURCE);

  // ---- parse std ----
  const stdTokens = lex(PRELUDE_SOURCE, STD_FILE, diags);
  const stdProgram = new Parser(stdTokens, STD_FILE, diags).setStdMode(true).parseProgram();
  if (diags.hasErrors) return { diagnostics: diags.items, sources };

  // ---- load user modules ----
  interface Loaded { path: string; display: string; program: A.Program; deps: { spec: string; path: string; span: Span }[] }
  const loaded = new Map<string, Loaded>();
  const queue: { path: string; from?: Span }[] = [];
  const entries = [opts.entry, ...(opts.extraEntries ?? [])].map(normalizePath);
  for (const e of entries) queue.push({ path: e });

  while (queue.length) {
    const { path, from } = queue.shift()!;
    if (loaded.has(path)) continue;
    const display = relativeTo(opts.root, path);
    const src = opts.io.readFile(path);
    if (src === undefined) {
      diags.error("E0801", `cannot read module '${display}'`, from ?? { ...NO_SPAN, file: display });
      continue;
    }
    sources.set(display, src);
    const program = new Parser(lex(src, display, diags), display, diags).parseProgram();
    const deps: Loaded["deps"] = [];
    for (const item of program.items) {
      if (item.kind !== "import") continue;
      let target: string;
      if (item.path.startsWith("./") || item.path.startsWith("../")) {
        target = normalizePath(dirnameOf(path) + "/" + item.path);
        if (!target.endsWith(".oum")) target += ".oum";
      } else {
        const m = /^([a-z][a-z0-9-]{1,63})(\/[\w./-]+)?$/.exec(item.path);
        if (!m || item.path.includes("..")) { diags.error("E0804", `invalid module path '${item.path}'`, item.span, "use ./relative/path or a package name"); continue; }
        if (!opts.packageRoot) { diags.error("E0805", `package '${m[1]}' cannot be imported here (no project)`, item.span, "package imports work inside a project with oumua.toml"); continue; }
        const pkgDir = normalizePath(`${opts.packageRoot}/oumua_modules/${m[1]}`);
        const toml = opts.io.readFile(`${pkgDir}/oumua.toml`);
        if (toml === undefined) { diags.error("E0805", `package '${m[1]}' is not installed`, item.span, `add it with 'oumua add ${m[1]}' (or run 'oumua install')`); continue; }
        if (m[2]) target = pkgDir + m[2] + (m[2].endsWith(".oum") ? "" : ".oum");
        else target = `${pkgDir}/${/^\s*entry\s*=\s*"([^"]+)"/m.exec(toml)?.[1] ?? "src/lib.oum"}`;
      }
      deps.push({ spec: item.path, path: target, span: item.span });
      queue.push({ path: target, from: item.span });
    }
    loaded.set(path, { path, display, program, deps });
  }
  if (diags.hasErrors) return { diagnostics: diags.items, sources };

  // ---- topological order with cycle detection ----
  const order: Loaded[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (m: Loaded, stack: string[]) => {
    const st = state.get(m.path);
    if (st === "done") return;
    if (st === "visiting") return;
    state.set(m.path, "visiting");
    for (const d of m.deps) {
      const dm = loaded.get(d.path);
      if (!dm) continue;
      if (state.get(dm.path) === "visiting") {
        const cycle = [...stack.slice(stack.indexOf(dm.display)), m.display, dm.display].join(" -> ");
        diags.error("E0802", `import cycle: ${cycle}`, d.span, "move shared declarations into a separate module");
        continue;
      }
      visit(dm, [...stack, m.display]);
    }
    state.set(m.path, "done");
    order.push(m);
  };
  for (const e of entries) { const m = loaded.get(e); if (m) visit(m, []); }
  if (diags.hasErrors) return { diagnostics: diags.items, sources };

  // ---- check ----
  const ids = new Map<string, number>(order.map((m, i) => [m.path, i + 1]));
  const inputs: ModuleInput[] = [
    { id: 0, file: STD_FILE, program: stdProgram, imports: new Map(), isStd: true },
    ...order.map((m, i) => ({
      id: i + 1, file: m.display, program: m.program, isStd: false,
      imports: new Map(m.deps.map((d) => [d.spec, ids.get(d.path)!])),
    })),
  ];
  const checker = new Checker(diags, !!opts.testMode);
  const modules = checker.checkProgram(inputs);
  return { diagnostics: sortDiags(diags.items), sources, checker, modules };
}

function sortDiags(d: Diagnostic[]): Diagnostic[] {
  return [...d].sort((a, b) => (a.span.file === b.span.file ? a.span.offset - b.span.offset : 0));
}

/** Convenience: compile a single in-memory source (tests, playground). */
export function compileSource(source: string, opts: { file?: string; testMode?: boolean; release?: boolean; files?: Record<string, string> } = {}): CompileResult {
  const file = "/" + (opts.file ?? "main.oum");
  const files: Record<string, string> = { [file]: source };
  for (const [k, v] of Object.entries(opts.files ?? {})) files[normalizePath("/" + k)] = v;
  return compile({ entry: file, io: { readFile: (p) => files[p] }, testMode: opts.testMode, release: opts.release, root: "/" });
}
