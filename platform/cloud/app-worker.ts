// OUMUA Cloud app worker: one long-lived, sandboxed OS process per running release. Started by
// CloudManager with the same Node permission flags as the runner (read-only access to the toolchain,
// no fs writes, no child processes/workers/addons, empty OS environment). The app's own variables and
// decrypted secrets arrive in the first stdin message and are visible only through `env.get`.
// Protocol (JSON lines): stdin  {t:"start", files, entry, env, allowNet, ai} then {t:"http"|"call", id, ...}
//                         stdout {t:"ready"} | {t:"failed", error} | {t:"log", stream, s} | {t:"reply", id, ...} | {t:"stats", rssMb}
import * as readline from "node:readline";
import { safeFetch } from "./safe-fetch.js";
import { AiRouter } from "../../src/ai/router.js";
import { compile } from "../../src/compiler.js";
import { MemoryHost } from "../../src/runtime/host.js";
import { OObject, OOk, OTask, OumuaPanic, Value } from "../../src/runtime/values.js";
import { VM } from "../../src/runtime/vm.js";
import { typeToString } from "../../src/types.js";

const emit = (ev: Record<string, unknown>) => { process.stdout.write(JSON.stringify(ev) + "\n"); };

interface StartMsg { t: "start"; files: Record<string, string>; entry: string; env: Record<string, string>; allowNet: boolean; ownAddresses?: string[]; ai?: { model: string; keys: Record<string, string> } | null; instructionBudget?: number }

class AppHost extends MemoryHost {
  private buf = "";
  constructor(files: Record<string, string>, private envVars: Record<string, string>) {
    super({ files: true });
    for (const [p, c] of Object.entries(files)) this.files!.set("/" + p, c);
  }
  override write(text: string) { this.buf += text; let i; while ((i = this.buf.indexOf("\n")) >= 0) { emit({ t: "log", stream: "stdout", s: this.buf.slice(0, i) }); this.buf = this.buf.slice(i + 1); } if (this.buf.length > 4000) this.flush(); }
  override writeErr(text: string) { this.flush(); for (const l of text.replace(/\n$/, "").split("\n")) emit({ t: "log", stream: "stderr", s: l }); }
  flush() { if (this.buf) { emit({ t: "log", stream: "stdout", s: this.buf }); this.buf = ""; } }
  override env(name: string) { return this.envVars[name]; }
  override now() { return Date.now(); }
  override random() { return Math.random(); }
}

const toStrMap = (o: Record<string, string>) => new Map<Value, Value>(Object.entries(o).map(([k, v]) => [k, String(v)]));

async function main() {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  let vm: VM | null = null, host: AppHost | null = null;
  let handleFn = -1, reqCls: any = null, isAsync = false;
  const actions = new Map<string, { fn: number; isAsync: boolean }>();

  let storeSeq = 0;
  const storeWaits = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  const storeCall = (op: string, key: string, value?: string) => new Promise<any>((ok, fail) => { const id = ++storeSeq; storeWaits.set(id, { ok, fail }); emit({ t: "store", id, op, key, value }); });
  const resolve = async (v: Value): Promise<Value> => (v instanceof OTask ? resolve(await vm!.awaitTask(v)) : v);

  const startApp = async (m: StartMsg) => {
    const r = compile({ entry: "/" + m.entry, io: { readFile: (p) => m.files[p.replace(/^\//, "")] }, root: "/", packageRoot: "/", release: false });
    if (!r.ok) { emit({ t: "failed", error: "compile", diagnostics: r.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.span.file}:${d.span.line}:${d.span.col} error[${d.code}]: ${d.message}`) }); return; }
    const program = r.program!;
    // Find handle(req: HttpRequest) -> HttpResponse and String -> String actions declared in the entry module.
    const { analyze } = await import("../../src/compiler.js");
    const a = analyze({ entry: "/" + m.entry, io: { readFile: (p) => m.files[p.replace(/^\//, "")] }, root: "/", packageRoot: "/" });
    const entryMod = a.modules!.find((x) => !x.isStd && (x.file === m.entry || x.file === "/" + m.entry || x.file.endsWith("/" + m.entry)))!;
    const entryIdx = program.files.findIndex((f) => f === entryMod.file);
    const fnIndex = (name: string) => program.functions.findIndex((f) => f.name === name && f.file === entryIdx);
    for (const f of entryMod.functions) {
      if (f.typeParams.length) continue;
      const sig = `(${f.params.map(typeToString).join(", ")}) -> ${typeToString(f.ret)}`;
      if (f.name === "handle") {
        if (sig !== "(HttpRequest) -> HttpResponse") { emit({ t: "failed", error: "signature", message: `handle must be declared as function handle(req: HttpRequest) -> HttpResponse (found ${sig})` }); return; }
        handleFn = fnIndex("handle"); isAsync = f.isAsync;
      } else if (sig === "(String) -> String") actions.set(f.name, { fn: fnIndex(f.name), isAsync: f.isAsync });
    }
    reqCls = program.classes.find((c) => c.name === "HttpRequest");
    host = new AppHost(m.files, m.env);
    host.store = { get: (k: string) => storeCall("get", k), set: (k: string, v: string) => storeCall("set", k, v), delete: (k: string) => storeCall("delete", k), keys: (p: string) => storeCall("keys", p) };
    if (m.allowNet) host.httpRequest = async (method, url, body) => {
      const res = await safeFetch(url, { method, body: method === "POST" ? body : undefined, signal: AbortSignal.timeout(15_000) }, m.ownAddresses);
      return await res.text();
    };
    // The AI providers use the global fetch, and an app can choose their address (OLLAMA_HOST).
    globalThis.fetch = ((url: string, init: Parameters<typeof safeFetch>[1]) => safeFetch(String(url), init, m.ownAddresses)) as unknown as typeof fetch;
    host.ai = m.ai
      ? new AiRouter({ settings: { models: { default: m.ai.model }, pricing: {} }, env: (n) => m.ai!.keys[n], approve: async () => false })
      : new AiRouter({ settings: { models: { default: "mock:cloud" }, pricing: {} }, env: () => undefined, forceProvider: "mock", approve: async () => false });
    vm = new VM(program, host, { instructionBudget: m.instructionBudget ?? 0 });
    try { await vm.run(); } catch (e) { host.flush(); emit({ t: "failed", error: "init", message: e instanceof OumuaPanic ? `panic during startup: ${e.message}` : String(e) }); return; }
    host.flush();
    emit({ t: "ready", http: handleFn >= 0, actions: [...actions.keys()] });
  };

  const handle = async (msg: any) => {
    if (!vm || !host) return emit({ t: "reply", id: msg.id, error: "app is not running" });
    const t0 = performance.now();
    try {
      if (msg.t === "http") {
        if (handleFn < 0) return emit({ t: "reply", id: msg.id, status: 501, headers: { "content-type": "text/plain" }, body: "This app has no handle(req: HttpRequest) -> HttpResponse function." });
        const req = new OObject(reqCls, [String(msg.method), String(msg.path), toStrMap(msg.query ?? {}), toStrMap(msg.headers ?? {}), String(msg.body ?? "")]);
        let v = await vm.invoke(handleFn, [req]);
        if (isAsync) v = await resolve(v);
        host.flush();
        const res = v as OObject;
        const [status, headers, body] = res.fields as [bigint, Map<Value, Value>, string];
        emit({ t: "reply", id: msg.id, status: Number(status), headers: Object.fromEntries([...headers].map(([k, x]) => [String(k), String(x)])), body: String(body), ms: +(performance.now() - t0).toFixed(2) });
      } else if (msg.t === "call") {
        const a = actions.get(msg.action);
        if (!a) return emit({ t: "reply", id: msg.id, error: `no action '${msg.action}' (actions are functions declared as function name(input: String) -> String in the entry module)` });
        let v = await vm.invoke(a.fn, [String(msg.input ?? "")]);
        if (a.isAsync) v = await resolve(v);
        host.flush();
        emit({ t: "reply", id: msg.id, output: String(v instanceof OOk ? v.value : v), ms: +(performance.now() - t0).toFixed(2) });
      }
    } catch (e) {
      host.flush();
      const message = e instanceof OumuaPanic ? `panic: ${e.message}` : `internal error: ${(e as Error).message}`;
      if (e instanceof OumuaPanic) for (const l of e.trace.slice(0, 10)) emit({ t: "log", stream: "stderr", s: `  ${l}` });
      emit({ t: "log", stream: "stderr", s: message });
      emit({ t: "reply", id: msg.id, error: message, ms: +(performance.now() - t0).toFixed(2) });
    }
  };

  let queue: Promise<unknown> = Promise.resolve();
  rl.on("line", (line) => {
    let msg: any;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.t === "start") void startApp(msg);
    else if (msg.t === "store-reply") { const w = storeWaits.get(msg.id); storeWaits.delete(msg.id); if (w) msg.error ? w.fail(new Error(msg.error)) : w.ok(msg.value ?? null); }
    else queue = queue.then(() => handle(msg)); // one invocation at a time: the VM is single-threaded
  });
  rl.on("close", () => process.exit(0));
  setInterval(() => emit({ t: "stats", rssMb: Math.round(process.memoryUsage().rss / 1048576), heapMb: Math.round(process.memoryUsage().heapUsed / 1048576) }), 15_000).unref();
}

void main();
