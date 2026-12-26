#!/usr/bin/env node
// The `oumua` command-line interface.
import * as fs from "node:fs";
import * as path from "node:path";
import { BcProgram, deserialize, disassemble, serialize } from "./bytecode.js";
import { compile, CompileResult } from "./compiler.js";
import { renderDiagnostic } from "./diagnostics.js";
import { format } from "./formatter.js";
import { NodeHost } from "./host/node.js";
import { irToString } from "./ir.js";
import { Manifest, ManifestError, parseManifest, scaffold } from "./project.js";
import { BenchDevice } from "./runtime/bench.js";
import { formatFloat, OumuaPanic } from "./runtime/values.js";
import { VM } from "./runtime/vm.js";
import { runCliDebugger } from "./debug/cli-debugger.js";
import { formatProfile, profileProgram } from "./debug/profiler.js";
import { BYTECODE_VERSION, SUPPORTED_BYTECODE_VERSIONS } from "./bytecode.js";
import { compileSource } from "./compiler.js";
import * as os from "node:os";
import { AiRouter, aiSettingsFromToml } from "./ai/router.js";
import { ledgerTotals } from "./ai/runtime.js";
import type { MockStep } from "./ai/providers.js";
import type { ApprovalRequest } from "./ai/types.js";
import { AiConfigError } from "./ai/types.js";
import { pkgCommand, PKG_COMMANDS, readSecretLine } from "./cli-pkg.js";
import { cloudCommand, CLOUD_COMMANDS } from "./cli-cloud.js";
import { PkgError } from "./pkg/manager.js";

export const VERSION = "1.2.0";

const EXIT = { ok: 0, fail: 1, usage: 2, panic: 101 };
const color = process.stderr.isTTY && !process.env.NO_COLOR;
const paint = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);

const HELP = `OUMUA ${VERSION} — one language, infinite possibilities.

Usage: oumua <command> [options]

Commands:
  new <name>             Create a new project in ./<name>
  run [file] [-- args]   Compile and run a file, a .oumb bytecode file, or the project entry  [--trace]
  build [file]           Compile to bytecode (build/<name>.oumb)  [-o out] [--emit ir|asm] [--release]
  debug [file]           Debug interactively  [--break N | file:N]... [--no-stop]
  profile [file]         Run with the profiler and print hot functions and lines  [--json]
  doctor                 Check the installation and environment

Packages:
  add <pkg>[@range]      Add a dependency (or: add <name> --path ../dir)
  remove <pkg>           Remove a dependency
  install [--frozen]     Install dependencies from oumua.toml / oumua.lock
  update [pkg...]        Update dependencies within their ranges
  list | info <pkg> | search <query> | audit
  login | logout | whoami   Registry credentials (API key from Studio → Account)
  publish [--dry-run]    Publish this package to the registry

Cloud (uses the same login):
  deploy [app] [--create]          Upload this project and release it (health-checked)
  apps [list|create|info|releases|stop|start|restart|delete] <app>
  logs <app> [--follow] [--lines N]
  env [list|set|unset] <app> [NAME=value...]
  secrets [list|set|unset] <app> [NAME]   (values are read from stdin)
  rollback <app> [version]
  cloud [status|run <app> <workflow> --input '{...}']
  check [file]           Type-check without running
  test [files...]        Run 'test' blocks (default: tests/**/*.oum)
  format [files...]      Format sources in place  [--check]
  version                Print the version

Run options:
  --deny-fs              Disallow file-system access from the program
  --deny-net             Disallow network access from the program
  --device[=NAME=N,...]  Pretend to be a device: outputs are printed, inputs have the values you give (or 0)
  --allow-process        Allow process.run (off by default; or [permissions] process = true)

AI options:
  --no-ai                Refuse all AI calls (they return Err with kind "disabled")
  --ai-model=P:MODEL     Use this model for the "default" profile (e.g. anthropic:<model-id>, mock:demo)
  --ai-approve=ask|all|none   How to handle tools that need approval (default: ask in a terminal)
  --ai-report            Print AI usage (calls, tokens, cost) when the program ends
  --ai-audit[=path]      Append an audit log (JSON lines; default .oumua/ai-audit.jsonl)
  --live-ai              Under 'oumua test', call real providers instead of the mock
`;

interface Args { positional: string[]; flags: Map<string, string | true>; rest: string[] }

function parseArgs(argv: string[]): Args {
  const positional: string[] = [], flags = new Map<string, string | true>();
  let rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { rest = argv.slice(i + 1); break; }
    if (a === "-o") { flags.set("o", argv[++i] ?? ""); continue; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("="), k = a.slice(2, eq < 0 ? undefined : eq), v = eq < 0 ? undefined : a.slice(eq + 1);
      if (v !== undefined) flags.set(k, v);
      else if (k === "break") { flags.set("break", [flags.get("break"), argv[++i] ?? ""].filter((x) => typeof x === "string" && x).join(",")); }
      else if (k === "emit" || k === "path" || k === "registry" || k === "app" || k === "input" || k === "to" || k === "lines" || k === "memory") flags.set(k, argv[++i] ?? "");
      else flags.set(k, true);
      continue;
    }
    positional.push(a);
  }
  return { positional, flags, rest };
}

// ---------- project discovery ----------
interface Project { root: string; manifest: Manifest }

function findProject(start: string): Project | undefined {
  let dir = path.resolve(start);
  for (;;) {
    const p = path.join(dir, "oumua.toml");
    if (fs.existsSync(p)) return { root: dir, manifest: parseManifest(fs.readFileSync(p, "utf8")) };
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

const io = { readFile: (p: string) => { try { return fs.readFileSync(p, "utf8"); } catch { return undefined; } } };

function reportDiagnostics(r: CompileResult) {
  for (const d of r.diagnostics) process.stderr.write(renderDiagnostic(d, r.sources, color) + "\n\n");
  const n = r.diagnostics.filter((d) => d.severity === "error").length;
  if (n) process.stderr.write(paint("1;31", `error: `) + `could not compile due to ${n} error${n === 1 ? "" : "s"}\n`);
}

function resolveEntry(file: string | undefined): { entry: string; root: string; project?: Project } {
  if (file) {
    const entry = path.resolve(file);
    const project = findProject(path.dirname(entry));
    return { entry, root: project?.root ?? path.dirname(entry), project };
  }
  const project = findProject(process.cwd());
  if (!project) throw new UsageError("no file given and no oumua.toml found in this directory or its parents\n  hint: run 'oumua new my-project' or pass a file: oumua run hello.oum");
  return { entry: path.join(project.root, project.manifest.package.entry), root: project.root, project };
}

class UsageError extends Error {}

function compileOrReport(entry: string, root: string, extra?: string[], testMode = false, release = false): CompileResult | undefined {
  if (!fs.existsSync(entry)) throw new UsageError(`file not found: ${path.relative(process.cwd(), entry) || entry}`);
  const packageRoot = findProject(path.dirname(entry))?.root;
  const r = compile({ entry, io, root, testMode, extraEntries: extra, release, packageRoot });
  if (!r.ok) { reportDiagnostics(r); return undefined; }
  return r;
}

async function execute(program: BcProgram, host: NodeHost, trace = false, aiReport = false): Promise<number> {
  const vm = new VM(program, host);
  if (aiReport) process.on("exit", () => printAiReport(vm));
  if (trace) vm.instrument = { onLine: (_f, frame, line, _ret) => { const file = program.files[frame.fn.file]; if (file !== "<std>" && frame.fn.name !== "<main>" && line > 0) process.stderr.write(`[trace] ${file}:${line} ${frame.fn.name}\n`); return false; } };
  try {
    await vm.run();
    host.flush();
    return EXIT.ok;
  } catch (e) {
    host.flush();
    if (e instanceof OumuaPanic) {
      process.stderr.write(paint("1;31", "panic: ") + e.message + "\n" + e.trace.filter((t) => !t.startsWith("at <main>")).map((t) => `    ${t}`).join("\n") + "\n");
      return EXIT.panic;
    }
    throw e;
  }
}

function promptApproval(req: ApprovalRequest): boolean {
  const input = JSON.stringify(req.input);
  process.stderr.write(`\n${paint("1;33", "⚠ approval needed")}: AI agent '${req.agent}' wants to call ${req.tool}(${input.length > 300 ? input.slice(0, 300) + "…" : input})\n  Allow? [y/N] `);
  const buf = Buffer.alloc(1);
  let answer = "";
  for (;;) {
    let n = 0;
    try { n = fs.readSync(0, buf, 0, 1, null); } catch { break; }
    if (n === 0 || buf[0] === 10) break;
    answer += String.fromCharCode(buf[0]);
  }
  return /^y(es)?$/i.test(answer.trim());
}

function aiHostFor(args: Args, project: Project | undefined, testMode: boolean): AiRouter | undefined {
  if (args.flags.has("no-ai")) return undefined;
  const settings = aiSettingsFromToml(project?.manifest.raw ?? {});
  const override = args.flags.get("ai-model");
  if (typeof override === "string") settings.models.default = override;
  const mode = String(args.flags.get("ai-approve") ?? "ask");
  if (!["ask", "all", "none"].includes(mode)) throw new UsageError("--ai-approve must be ask, all or none");
  let auditPath: string | undefined;
  const auditFlag = args.flags.get("ai-audit");
  if (auditFlag === true || project?.manifest.raw.ai?.audit === true) auditPath = path.join(project?.root ?? process.cwd(), ".oumua", "ai-audit.jsonl");
  if (typeof auditFlag === "string") auditPath = path.resolve(auditFlag);
  let fixtures: Record<string, MockStep[]> | undefined;
  const live = args.flags.has("live-ai");
  if (testMode && !live) {
    const f = path.join(project?.root ?? process.cwd(), "tests", "ai-fixtures.json");
    if (fs.existsSync(f)) fixtures = JSON.parse(fs.readFileSync(f, "utf8")) as Record<string, MockStep[]>;
  }
  return new AiRouter({
    settings,
    env: (n) => process.env[n],
    forceProvider: testMode && !live ? "mock" : undefined,
    mockFixtures: fixtures,
    approve: async (req) => {
      if (mode === "all") return true;
      if (mode === "none") return false;
      if (!process.stdin.isTTY) {
        process.stderr.write(`AI agent '${req.agent}' requested '${req.tool}', which needs approval; denied because no terminal is attached (use --ai-approve=all to allow)\n`);
        return false;
      }
      return promptApproval(req);
    },
    audit: auditPath ? (rec) => { fs.mkdirSync(path.dirname(auditPath!), { recursive: true }); fs.appendFileSync(auditPath!, JSON.stringify(rec) + "\n"); } : undefined,
  });
}

function printAiReport(vm: VM) {
  if (!vm.aiLedger.length) return;
  const t = ledgerTotals(vm.aiLedger);
  const byModel = new Map<string, { calls: number; tokens: number }>();
  for (const e of vm.aiLedger) {
    const k = `${e.provider}:${e.model}`;
    const m = byModel.get(k) ?? { calls: 0, tokens: 0 };
    m.calls++; m.tokens += e.inputTokens + e.outputTokens;
    byModel.set(k, m);
  }
  process.stderr.write(`\nAI usage: ${t.calls} call(s), ${t.inputTokens} input + ${t.outputTokens} output tokens, ${(t.durationMs / 1000).toFixed(2)}s, cost ${t.costUsd === null ? "unknown (configure [ai.pricing])" : "$" + t.costUsd.toFixed(6)}\n`);
  for (const [k, m] of byModel) process.stderr.write(`  ${k}: ${m.calls} call(s), ${m.tokens} tokens\n`);
}

function hostFor(args: Args, project?: Project, testMode = false): NodeHost {
  const perms = project?.manifest.permissions ?? { fs: true, net: true, process: false };
  const host = new NodeHost({
    ai: aiHostFor(args, project, testMode),
    args: args.rest,
    allowFs: perms.fs && !args.flags.has("deny-fs"),
    allowNet: perms.net && !args.flags.has("deny-net"),
    allowProcess: (perms.process || args.flags.has("allow-process")) && !args.flags.has("deny-process"),
  });
  const device = args.flags.get("device");
  if (device) {
    const inputs = (device === true ? [] : device.split(",")).map((x): [string, number] => { const i = x.lastIndexOf("="), v = Number(x.slice(i + 1)); if (i < 1 || x.slice(i + 1).trim() === "" || !Number.isFinite(v)) throw new UsageError(`--device needs names and numbers, such as --device=temperature=21,distance=5 (got '${x}')`); return [x.slice(0, i).trim(), v]; });
    host.device = new BenchDevice((e) => { if (e.k === "out") host.write(`[${e.name}] ${formatFloat(e.value)}\n`); else if (e.k === "send") host.write(`[${e.name}] ${e.text}\n`); }, Object.fromEntries(inputs), 0);
  }
  return host;
}

// ---------- commands ----------
async function cmdRun(args: Args): Promise<number> {
  const file = args.positional[0];
  if (file?.endsWith(".oumb")) {
    const program = deserialize(new Uint8Array(fs.readFileSync(file)));
    return execute(program, hostFor(args), args.flags.has("trace"), args.flags.has("ai-report"));
  }
  const { entry, root, project } = resolveEntry(file);
  const r = compileOrReport(entry, root);
  if (!r) return EXIT.fail;
  return execute(r.program!, hostFor(args, project), args.flags.has("trace"), args.flags.has("ai-report"));
}

async function cmdDebug(args: Args): Promise<number> {
  const { entry, root, project } = resolveEntry(args.positional[0]);
  const r = compileOrReport(entry, root);
  if (!r) return EXIT.fail;
  const host = hostFor(args, project);
  const bps = String(args.flags.get("break") ?? "").split(",").filter(Boolean);
  process.stdout.write(`OUMUA debugger — type 'h' for help\n`);
  const code = await runCliDebugger(r.program!, host, {
    sources: r.sources, input: process.stdin, stopOnEntry: !args.flags.has("no-stop"), breakpoints: bps,
    out: (t) => { host.flush(); process.stdout.write(t); },
  });
  host.flush();
  return code;
}

async function cmdProfile(args: Args): Promise<number> {
  const { entry, root, project } = resolveEntry(args.positional[0]);
  const r = compileOrReport(entry, root);
  if (!r) return EXIT.fail;
  const host = hostFor(args, project);
  const { report, error } = await profileProgram(r.program!, host);
  host.flush();
  if (args.flags.has("json")) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  else process.stderr.write("\n" + formatProfile(report));
  if (error instanceof OumuaPanic) { process.stderr.write(paint("1;31", "panic: ") + error.message + "\n"); return EXIT.panic; }
  if (error) throw error;
  return EXIT.ok;
}

async function cmdDoctor(): Promise<number> {
  let problems = 0;
  const ok = (m: string) => process.stdout.write(`${paint("32", "  ✓")} ${m}\n`);
  const warn = (m: string) => process.stdout.write(`${paint("33", "  !")} ${m}\n`);
  const bad = (m: string) => { problems++; process.stdout.write(`${paint("31", "  ✗")} ${m}\n`); };
  process.stdout.write(`oumua ${VERSION} — bytecode v${BYTECODE_VERSION} (loads v${SUPPORTED_BYTECODE_VERSIONS.join(", v")})\n\nsystem\n`);
  const major = Number(process.versions.node.split(".")[0]);
  (major >= 20 ? ok : bad)(`Node.js ${process.versions.node} ${major >= 20 ? "" : "(OUMUA needs 20 or newer)"}`);
  ok(`${os.platform()} ${os.arch()}`);
  try { fs.accessSync(process.cwd(), fs.constants.W_OK); ok("current directory is writable"); } catch { warn("current directory is not writable (oumua build/new will fail here)"); }
  process.stdout.write("\ntoolchain\n");
  const self = compileSource('let xs = [3, 1, 2]\nprint(xs.sortBy(fn(a, b) => a < b))');
  if (!self.ok) bad("standard library failed to compile"); else {
    const { CaptureHostLite } = await import("./host/capture.js");
    const h = new CaptureHostLite();
    try { await new VM(self.program!, h).run(); (h.out === "[1, 2, 3]\n" ? ok : bad)("compiler and VM self-test"); } catch (e) { bad(`VM self-test failed: ${e}`); }
  }
  process.stdout.write("\nproject\n");
  try {
    const p = findProject(process.cwd());
    if (p) ok(`${p.manifest.package.name} ${p.manifest.package.version} (${path.relative(process.cwd(), p.root) || "."}) — permissions: fs=${p.manifest.permissions.fs} net=${p.manifest.permissions.net} process=${p.manifest.permissions.process}`);
    else warn("no oumua.toml here (that's fine outside a project)");
  } catch (e) { bad(e instanceof Error ? e.message : String(e)); }
  process.stdout.write("\nAI providers (values are never printed)\n");
  for (const v of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OLLAMA_HOST"]) (process.env[v] ? ok : warn)(`${v} ${process.env[v] ? "is set" : "is not set"}`);
  process.stdout.write(problems ? `\n${problems} problem(s) found\n` : "\neverything looks good\n");
  return problems ? EXIT.fail : EXIT.ok;
}

function cmdCheck(args: Args): number {
  const { entry, root } = resolveEntry(args.positional[0]);
  const r = compileOrReport(entry, root);
  if (!r) return EXIT.fail;
  process.stdout.write(paint("32", "ok") + ` ${path.relative(process.cwd(), entry) || entry} type-checks\n`);
  return EXIT.ok;
}

function cmdBuild(args: Args): number {
  const { entry, root, project } = resolveEntry(args.positional[0]);
  const r = compileOrReport(entry, root, undefined, false, args.flags.has("release"));
  if (!r) return EXIT.fail;
  const emit = args.flags.get("emit");
  if (emit === "ir") { process.stdout.write(irToString(r.ir!)); return EXIT.ok; }
  if (emit === "asm") { process.stdout.write(disassemble(r.program!)); return EXIT.ok; }
  if (emit && emit !== "bytecode") throw new UsageError(`unknown --emit value '${emit}' (expected ir, asm or bytecode)`);
  const name = project?.manifest.package.name ?? path.basename(entry, ".oum");
  const out = (args.flags.get("o") as string | undefined) ?? path.join(project ? project.root : path.dirname(entry), "build", `${name}.oumb`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const bytes = serialize(r.program!);
  fs.writeFileSync(out, bytes);
  process.stdout.write(`${paint("32", "built")} ${path.relative(process.cwd(), out)} (${bytes.length} bytes, ${r.program!.functions.length} functions)\n`);
  return EXIT.ok;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith(".") || e.name === "build" || e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".oum")) out.push(p);
  }
  return out;
}

async function cmdTest(args: Args): Promise<number> {
  let files = args.positional.map((f) => path.resolve(f));
  let root = process.cwd();
  const project = findProject(process.cwd());
  if (!files.length) {
    if (!project) throw new UsageError("no test files given and no oumua.toml found");
    root = project.root;
    files = walk(path.join(project.root, "tests"));
    if (!files.length) { process.stdout.write("no test files found in tests/\n"); return EXIT.ok; }
  } else if (project) root = project.root;
  const r = compileOrReport(files[0], root, files.slice(1), true);
  if (!r) return EXIT.fail;
  const program = r.program!;
  const host = hostFor(args, project, true);
  const vm = new VM(program, host);
  try { await vm.run(); } catch (e) {
    host.flush();
    if (e instanceof OumuaPanic) { process.stderr.write(paint("1;31", "panic during module initialisation: ") + e.message + "\n"); return EXIT.fail; }
    throw e;
  }
  let passed = 0, failed = 0;
  const t0 = performance.now();
  for (const t of program.tests) {
    const start = performance.now();
    try {
      await vm.runFunction(t.fn);
      host.flush();
      passed++;
      process.stdout.write(`${paint("32", "  ✓")} ${t.name} ${paint("2", `(${program.files[t.file]}, ${(performance.now() - start).toFixed(1)}ms)`)}\n`);
    } catch (e) {
      host.flush();
      if (!(e instanceof OumuaPanic)) throw e;
      failed++;
      process.stdout.write(`${paint("31", "  ✗")} ${t.name} ${paint("2", `(${program.files[t.file]})`)}\n      ${e.message}\n${e.trace.filter((x) => !x.startsWith("at <main>")).map((x) => `        ${x}`).join("\n")}\n`);
    }
  }
  const summary = `${passed} passed, ${failed} failed, ${program.tests.length} total (${(performance.now() - t0).toFixed(0)}ms)`;
  process.stdout.write("\n" + (failed ? paint("1;31", "FAIL ") : paint("1;32", "PASS ")) + summary + "\n");
  return failed ? EXIT.fail : EXIT.ok;
}

function cmdFormat(args: Args): number {
  let files = args.positional.map((f) => path.resolve(f));
  if (!files.length) {
    const project = findProject(process.cwd());
    if (!project) throw new UsageError("no files given and no oumua.toml found");
    files = walk(project.root);
  }
  const check = args.flags.has("check");
  let changed = 0, errors = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    const r = format(src, f);
    const rel = path.relative(process.cwd(), f);
    if (!r.ok) { errors++; process.stderr.write(`${rel}: cannot format: ${r.errors.join("; ")}\n`); continue; }
    if (r.output === src) continue;
    changed++;
    if (check) process.stdout.write(`would reformat ${rel}\n`);
    else { fs.writeFileSync(f, r.output); process.stdout.write(`formatted ${rel}\n`); }
  }
  if (!changed && !errors) process.stdout.write(`${files.length} file(s) already formatted\n`);
  return errors || (check && changed) ? EXIT.fail : EXIT.ok;
}

function cmdNew(args: Args): number {
  const name = args.positional[0];
  if (!name) throw new UsageError("usage: oumua new <name>");
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name)) throw new UsageError("project names must be lowercase letters, digits, '-' or '_' and start with a letter");
  const dir = path.resolve(name);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new UsageError(`directory '${name}' already exists and is not empty`);
  for (const [rel, content] of Object.entries(scaffold(name))) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  process.stdout.write(`${paint("32", "created")} ${name}/\n\n  cd ${name}\n  oumua run\n  oumua test\n`);
  return EXIT.ok;
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const args = parseArgs(rest);
  try {
    switch (cmd) {
      case "run": return await cmdRun(args);
      case "build": return cmdBuild(args);
      case "check": return cmdCheck(args);
      case "test": return await cmdTest(args);
      case "format": case "fmt": return cmdFormat(args);
      case "new": return cmdNew(args);
      case "debug": return await cmdDebug(args);
      case "profile": return await cmdProfile(args);
      case "doctor": return await cmdDoctor();
      case "version": case "--version": case "-v": process.stdout.write(`oumua ${VERSION} (bytecode v${BYTECODE_VERSION})\n`); return EXIT.ok;
      case undefined: case "help": case "--help": case "-h": process.stdout.write(HELP); return EXIT.ok;
      default:
        if (CLOUD_COMMANDS.includes(cmd)) {
          let root: string | undefined;
          try { root = findProject(process.cwd())?.root; } catch { root = undefined; }
          return await cloudCommand(cmd, args.positional, args.flags, root, (t) => process.stdout.write(t), readSecretLine);
        }
        if (PKG_COMMANDS.includes(cmd)) {
          let root: string | undefined;
          try { root = findProject(process.cwd())?.root; } catch { root = undefined; }
          return await pkgCommand(cmd, args.positional, args.flags, root, (t) => process.stdout.write(t));
        }
        if (cmd.endsWith(".oum") || cmd.endsWith(".oumb")) return await cmdRun(parseArgs(argv));
        process.stderr.write(`unknown command '${cmd}'\n\n${HELP}`);
        return EXIT.usage;
    }
  } catch (e) {
    if (e instanceof UsageError || e instanceof ManifestError || e instanceof AiConfigError || e instanceof PkgError) { process.stderr.write(paint("1;31", "error: ") + e.message + "\n"); return EXIT.usage; }
    if (e instanceof Error && /bytecode/.test(e.message)) { process.stderr.write(paint("1;31", "error: ") + e.message + "\n"); return EXIT.fail; }
    throw e;
  }
}

const invokedDirectly = process.argv[1] && /cli\.js$/.test(process.argv[1]);
if (invokedDirectly) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(`internal compiler error: ${e instanceof Error ? e.stack : e}\nThis is a bug in OUMUA; please report it.\n`);
    process.exitCode = 70;
  });
}
