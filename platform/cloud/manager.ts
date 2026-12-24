// CloudManager supervises one sandboxed worker process per running app release:
// start → wait for "ready" → health check → swap traffic → stop the previous release.
// A deployment is only marked live after its process has started and answered the health check.
import * as os from "node:os";
import { notifyApp } from "../notify.js";
import { sandboxCommand, SandboxMode } from "../sandbox.js";
import { spawn, ChildProcess } from "node:child_process";
import * as crypto from "node:crypto";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { App } from "../app.js";
import { now } from "../db.js";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WORKER = path.join(DIST, "platform", "cloud", "app-worker.js");

export const REQUEST_TIMEOUT_MS = 10_000;
const READY_TIMEOUT_MS = 20_000;
const HEALTH_TIMEOUT_MS = 5_000;
const MAX_LOGS_PER_APP = 5_000;
const STORE_MAX_KEYS = 1_000, STORE_MAX_VALUE = 64 * 1024, STORE_MAX_KEY = 200;

export interface AppRow { id: string; name: string; project_id: string | null; updated_at: string; env_json: string; memory_mb: number; allow_net: number; ai_model: string | null; health_path: string; desired_state: string; live_deployment_id: string | null; owner_user_id: string | null; owner_org_id: string | null }
export interface HttpReply { status: number; headers: Record<string, string>; body: string; ms?: number; error?: string }

interface Instance {
  appId: string; version: number; deploymentId: string; child: ChildProcess; ready: boolean;
  waits: Map<number, { resolve: (v: any) => void; timer: NodeJS.Timeout }>; seq: number; rssMb: number | null;
  startedAt: number; stopping: boolean; actions: string[]; http: boolean;
}

/** AES-256-GCM encryption for app secrets; the key comes from OUMUA_SECRETS_KEY (32 bytes, base64 or hex). */
import { SecretBox } from "../secretbox.js";
export { SecretBox };

export class CloudManager {
  private instances = new Map<string, Instance>();
  private restarts = new Map<string, number[]>();
  private logCount = new Map<string, number>();
  private metricBuf = new Map<string, { requests: number; errors: number; totalMs: number; maxMs: number; rss: number | null }>();
  private flushTimer: NodeJS.Timeout;

  constructor(private app: App, readonly secrets: SecretBox, private opts: { prefix?: string[]; sandbox?: SandboxMode; containerImage?: string; aiKeys?: (n: string) => string | undefined } = {}) {
    this.flushTimer = setInterval(() => this.flushMetrics(), 10_000);
    this.flushTimer.unref();
  }

  // ---------------- logs and metrics ----------------
  log(appId: string, version: number | null, stream: string, message: string) {
    const db = this.app.db;
    if (!db.get("SELECT 1 FROM apps WHERE id = ?", appId)) return; // app was deleted
    db.run("INSERT INTO app_logs (app_id, version, stream, message, created_at) VALUES (?, ?, ?, ?, ?)", appId, version, stream, message.slice(0, 4000), now());
    const n = (this.logCount.get(appId) ?? 0) + 1;
    this.logCount.set(appId, n);
    if (n % 500 === 0) db.run("DELETE FROM app_logs WHERE app_id = ? AND id <= (SELECT id FROM app_logs WHERE app_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)", appId, appId, MAX_LOGS_PER_APP);
  }
  private metric(appId: string, ms: number, error: boolean) {
    const m = this.metricBuf.get(appId) ?? { requests: 0, errors: 0, totalMs: 0, maxMs: 0, rss: null };
    m.requests++; if (error) m.errors++; m.totalMs += ms; m.maxMs = Math.max(m.maxMs, ms);
    this.metricBuf.set(appId, m);
  }
  flushMetrics() {
    const minute = now().slice(0, 16);
    for (const [appId, m] of this.metricBuf) {
      if (!this.app.db.get("SELECT 1 FROM apps WHERE id = ?", appId)) continue;
      this.app.db.run(`INSERT INTO app_metrics (app_id, minute, requests, errors, total_ms, max_ms, rss_mb) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(app_id, minute) DO UPDATE SET requests = requests + excluded.requests, errors = errors + excluded.errors, total_ms = total_ms + excluded.total_ms, max_ms = MAX(max_ms, excluded.max_ms), rss_mb = COALESCE(excluded.rss_mb, rss_mb)`,
        appId, minute, m.requests, m.errors, m.totalMs, m.maxMs, m.rss);
      if (m.requests) this.app.metric("cloud_requests", "", m.requests);
    }
    this.metricBuf.clear();
    for (const inst of this.instances.values()) if (inst.rssMb !== null && this.app.db.get("SELECT 1 FROM apps WHERE id = ?", inst.appId)) this.app.db.run("INSERT INTO app_metrics (app_id, minute, rss_mb) VALUES (?, ?, ?) ON CONFLICT(app_id, minute) DO UPDATE SET rss_mb = excluded.rss_mb", inst.appId, minute, inst.rssMb);
  }

  // ---------------- processes ----------------
  status(appId: string) {
    const i = this.instances.get(appId);
    return i ? { running: i.ready, version: i.version, rssMb: i.rssMb, startedAt: new Date(i.startedAt).toISOString(), restarts: (this.restarts.get(appId) ?? []).length, actions: i.actions, http: i.http } : null;
  }
  runningCount() { return [...this.instances.values()].filter((i) => i.ready).length; }
  instancesList() { return [...this.instances.values()].map((i) => ({ appId: i.appId, version: i.version, ready: i.ready, rssMb: i.rssMb, startedAt: new Date(i.startedAt).toISOString(), restarts: (this.restarts.get(i.appId) ?? []).length })); }

  private envFor(app: AppRow): Record<string, string> {
    const env: Record<string, string> = { ...JSON.parse(app.env_json), OUMUA_APP: app.name };
    for (const s of this.app.db.all<{ name: string; ciphertext: string }>("SELECT name, ciphertext FROM app_secrets WHERE app_id = ?", app.id)) env[s.name] = this.secrets.open(s.ciphertext);
    return env;
  }

  /** Starts a worker for a release and resolves once it is ready (or failed). Does not route traffic. */
  private spawnRelease(app: AppRow, dep: { id: string; version: number; files: Record<string, string>; entry: string }, onLog: (s: string) => void): Promise<{ ok: true; inst: Instance } | { ok: false; error: string }> {
    const nodeArgs = ["--permission", `--allow-fs-read=${DIST}`, `--max-old-space-size=${app.memory_mb}`, "--disallow-code-generation-from-strings", "--no-warnings", WORKER];
    const sc = sandboxCommand(this.opts.sandbox ?? "none", { nodeArgs, readPath: DIST, memoryMb: app.memory_mb, network: app.allow_net === 1 }, { image: this.opts.containerImage, legacyPrefix: this.opts.prefix });
    const child = spawn(sc.cmd, sc.args, { env: {}, cwd: "/", stdio: ["pipe", "pipe", "pipe"] });
    const inst: Instance = { appId: app.id, version: dep.version, deploymentId: dep.id, child, ready: false, waits: new Map(), seq: 0, rssMb: null, startedAt: Date.now(), stopping: false, actions: [], http: false };
    child.stdin!.on("error", () => {}); // the app may die mid-write (EPIPE); "exit" reports it
    return new Promise((resolve) => {
      child.on("error", (e) => settle({ ok: false, error: `could not start the app process: ${e.message}` }));
      let settled = false, buf = "", stderr = "";
      const settle = (v: { ok: true; inst: Instance } | { ok: false; error: string }) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => { settle({ ok: false, error: `the app did not start within ${READY_TIMEOUT_MS / 1000} s` }); child.kill("SIGKILL"); }, READY_TIMEOUT_MS);
      child.stdout!.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let ev: any; try { ev = JSON.parse(line); } catch { continue; }
          if (ev.t === "log") { this.log(app.id, dep.version, ev.stream, ev.s); if (!inst.ready) onLog(`  [${ev.stream}] ${ev.s}`); }
          else if (ev.t === "ready") { inst.ready = true; inst.actions = ev.actions ?? []; inst.http = !!ev.http; settle({ ok: true, inst }); }
          else if (ev.t === "failed") { const msg = ev.diagnostics?.length ? `compilation failed:\n${ev.diagnostics.join("\n")}` : ev.message ?? ev.error; settle({ ok: false, error: msg }); child.kill("SIGKILL"); }
          else if (ev.t === "reply") { const w = inst.waits.get(ev.id); if (w) { clearTimeout(w.timer); inst.waits.delete(ev.id); w.resolve(ev); } }
          else if (ev.t === "stats") { inst.rssMb = ev.rssMb; }
          else if (ev.t === "store") void this.storeOp(app.id, ev).then((r) => { if (child.stdin!.writable) child.stdin!.write(JSON.stringify({ t: "store-reply", id: ev.id, ...r }) + "\n"); });
        }
      });
      child.stderr!.on("data", (d: Buffer) => { stderr = (stderr + d.toString("utf8")).slice(-4000); });
      child.on("exit", (code, signal) => {
        for (const w of inst.waits.values()) { clearTimeout(w.timer); w.resolve({ error: "the app process exited" }); }
        inst.waits.clear();
        const oom = /heap out of memory|Allocation failed/i.test(stderr);
        if (!settled) settle({ ok: false, error: oom ? `out of memory (limit ${app.memory_mb} MB)` : `the app process exited during startup (${signal ?? `code ${code}`})${stderr ? `: ${stderr.trim().split("\n").pop()}` : ""}` });
        else if (!inst.stopping) this.onCrash(app.id, inst, oom ? `out of memory (limit ${app.memory_mb} MB)` : `exited unexpectedly (${signal ?? `code ${code}`})`);
      });
      let env: Record<string, string>;
      try { env = this.envFor(app); } catch (e) { settle({ ok: false, error: `could not decrypt secrets: ${(e as Error).message}` }); child.kill("SIGKILL"); return; }
      const ai = app.ai_model ? { model: app.ai_model, keys: Object.fromEntries(["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OLLAMA_HOST"].filter((k) => env[k]).map((k) => [k, env[k]])) } : null;
      child.stdin!.write(JSON.stringify({ t: "start", files: dep.files, entry: dep.entry, env, allowNet: app.allow_net === 1, ownAddresses: Object.values(os.networkInterfaces()).flatMap((l) => (l ?? []).map((x) => x.address)), ai }) + "\n");
    });
  }

  private send(inst: Instance, msg: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<any> {
    if (!inst.child.stdin!.writable) return Promise.resolve({ error: "the app process exited" });
    return new Promise((resolve) => {
      const id = ++inst.seq;
      const timer = setTimeout(() => {
        inst.waits.delete(id);
        resolve({ error: `timed out after ${timeoutMs / 1000} s`, timeout: true });
        // A request that never yields blocks the app's single VM thread: restart the instance.
        this.log(inst.appId, inst.version, "system", `request timed out after ${timeoutMs / 1000} s; restarting the instance`);
        inst.child.kill("SIGKILL");
      }, timeoutMs);
      inst.waits.set(id, { resolve, timer });
      inst.child.stdin!.write(JSON.stringify({ ...msg, id }) + "\n");
    });
  }

  private async healthCheck(app: AppRow, inst: Instance): Promise<string | null> {
    if (!inst.http) return null; // worker/action-only apps have nothing to probe beyond a successful start
    const r = await this.send(inst, { t: "http", method: "GET", path: app.health_path, query: {}, headers: { "user-agent": "oumua-health-check" }, body: "" }, HEALTH_TIMEOUT_MS);
    if (r.error) return `health check GET ${app.health_path} failed: ${r.error}`;
    if (r.status >= 500) return `health check GET ${app.health_path} returned ${r.status}`;
    return null;
  }

  /** Starts `dep`, health-checks it and makes it the live release. Previous release keeps serving on failure. */
  async release(app: AppRow, dep: { id: string; version: number; files: Record<string, string>; entry: string }, onLog: (s: string) => void): Promise<{ ok: boolean; error?: string }> {
    onLog(`Starting release v${dep.version} (${app.memory_mb} MB memory, network ${app.allow_net ? "allowed" : "disabled"})`);
    const t0 = Date.now();
    const r = await this.spawnRelease(app, dep, onLog);
    if (!r.ok) { onLog(`✖ ${r.error}`); return { ok: false, error: r.error }; }
    onLog(`Process ready in ${Date.now() - t0} ms${r.inst.http ? "" : " (no handle function: actions only)"}${r.inst.actions.length ? `; actions: ${r.inst.actions.join(", ")}` : ""}`);
    const h0 = Date.now();
    const bad = await this.healthCheck(app, r.inst);
    if (bad) { onLog(`✖ ${bad}`); r.inst.stopping = true; r.inst.child.kill("SIGKILL"); return { ok: false, error: bad }; }
    if (r.inst.http) onLog(`Health check GET ${app.health_path} passed in ${Date.now() - h0} ms`);
    if (!this.mayRun(app.id)) { r.inst.stopping = true; r.inst.child.kill("SIGKILL"); return { ok: false, error: "this app was deleted or its owner is suspended" }; }
    const old = this.instances.get(app.id);
    this.instances.set(app.id, r.inst);
    this.restarts.delete(app.id);
    if (old) { old.stopping = true; old.child.stdin!.end(); setTimeout(() => old.child.kill("SIGKILL"), 2000).unref(); }
    this.log(app.id, dep.version, "system", `release v${dep.version} is live`);
    return { ok: true };
  }

  /** False once the app is deleted or the account that owns it is suspended. */
  mayRun(appId: string): boolean {
    return !!this.app.db.get("SELECT 1 FROM apps a LEFT JOIN users u ON u.id = a.owner_user_id WHERE a.id = ? AND (u.id IS NULL OR u.status <> 'suspended')", appId);
  }
  private appsOf(userId: string) { return this.app.db.all<{ id: string }>("SELECT id FROM apps WHERE owner_user_id = ?", userId).map((a) => a.id); }
  /** Takes a user's apps offline (account suspended or about to be deleted). */
  stopOwnedBy(userId: string) { for (const id of this.appsOf(userId)) this.stop(id); }
  /** Brings them back after a suspension is lifted. */
  async startOwnedBy(userId: string) { for (const id of this.appsOf(userId)) await this.restartLive(id).catch(() => {}); }

  stop(appId: string) {
    const inst = this.instances.get(appId);
    if (!inst) return false;
    inst.stopping = true;
    this.instances.delete(appId);
    inst.child.stdin!.end();
    setTimeout(() => inst.child.kill("SIGKILL"), 2000).unref();
    this.log(appId, inst.version, "system", "stopped");
    return true;
  }

  private onCrash(appId: string, inst: Instance, reason: string) {
    if (this.instances.get(appId) !== inst) return;
    this.instances.delete(appId);
    this.log(appId, inst.version, "system", `instance ${reason}`);
    const recent = (this.restarts.get(appId) ?? []).filter((t) => t > Date.now() - 10 * 60_000);
    if (recent.length >= 5) {
      this.log(appId, inst.version, "system", "crashed 5 times in 10 minutes; not restarting automatically (restart it from the dashboard or CLI)");
      this.restarts.set(appId, recent);
      notifyApp(this.app, appId, "{app} stopped after repeated crashes", `{app} v${inst.version} crashed 5 times in 10 minutes (last: ${reason}), so OUMUA Cloud stopped restarting it. Check the logs, fix the problem and deploy again, or restart it from the dashboard.`);
      return;
    }
    recent.push(Date.now());
    this.restarts.set(appId, recent);
    const delay = [1000, 5000, 15000, 30000, 60000][recent.length - 1];
    setTimeout(() => void this.restartLive(appId).catch(() => {}), delay).unref();
  }

  /** (Re)starts the app's live deployment, e.g. after a crash, a restart request or server boot. */
  async restartLive(appId: string): Promise<{ ok: boolean; error?: string }> {
    const db = this.app.db;
    const app = db.get<AppRow>("SELECT * FROM apps WHERE id = ?", appId);
    if (!app || app.desired_state !== "running" || !app.live_deployment_id) return { ok: false, error: "the app has no live release" };
    if (!this.mayRun(appId)) return { ok: false, error: "the account that owns this app is suspended" };
    const dep = db.get<{ id: string; version: number; files_json: string; entry: string }>("SELECT id, version, files_json, entry FROM deployments WHERE id = ?", app.live_deployment_id);
    if (!dep) return { ok: false, error: "live release not found" };
    return this.release(app, { id: dep.id, version: dep.version, files: JSON.parse(dep.files_json), entry: dep.entry }, (s) => this.log(appId, dep.version, "system", s));
  }

  async startAll() {
    for (const a of this.app.db.all<{ id: string }>("SELECT id FROM apps WHERE desired_state = 'running' AND live_deployment_id IS NOT NULL")) await this.restartLive(a.id).catch(() => {});
  }

  // ---------------- traffic ----------------
  async request(appId: string, req: { method: string; path: string; query: Record<string, string>; headers: Record<string, string>; body: string }): Promise<HttpReply> {
    const inst = this.instances.get(appId);
    if (!inst?.ready) return { status: 503, headers: { "content-type": "text/plain; charset=utf-8" }, body: "This app is not running." };
    const t0 = performance.now();
    const r = await this.send(inst, { t: "http", ...req });
    const ms = performance.now() - t0;
    const failed = !!r.error || r.status >= 500;
    this.metric(appId, ms, failed);
    this.log(appId, inst.version, "request", `${req.method} ${req.path} → ${r.error ? (r.timeout ? 504 : 500) : r.status} (${ms.toFixed(1)} ms)`);
    if (r.error) return { status: r.timeout ? 504 : 500, headers: { "content-type": "text/plain; charset=utf-8" }, body: r.timeout ? "The app took too long to respond." : "The app failed while handling this request.", error: r.error };
    return { status: r.status, headers: r.headers ?? {}, body: r.body ?? "", ms };
  }

  async call(appId: string, action: string, input: string, timeoutMs = 60_000): Promise<{ output?: string; error?: string; ms?: number }> {
    const inst = this.instances.get(appId);
    if (!inst?.ready) return { error: "the app is not running" };
    const r = await this.send(inst, { t: "call", action, input }, timeoutMs);
    return r.error ? { error: r.error } : { output: r.output, ms: r.ms };
  }

  // ---------------- app storage (store.* in OUMUA) ----------------
  private async storeOp(appId: string, ev: { op: string; key: string; value?: string }): Promise<{ value?: unknown; error?: string }> {
    const db = this.app.db;
    try {
      if (typeof ev.key !== "string" || ev.key.length > STORE_MAX_KEY) return { error: `keys must be strings of at most ${STORE_MAX_KEY} characters` };
      switch (ev.op) {
        case "get": return { value: db.get<{ value: string }>("SELECT value FROM app_kv WHERE app_id = ? AND key = ?", appId, ev.key)?.value ?? null };
        case "set": {
          if (typeof ev.value !== "string" || ev.value.length > STORE_MAX_VALUE) return { error: `values are limited to ${STORE_MAX_VALUE / 1024} KB` };
          const exists = db.get("SELECT 1 FROM app_kv WHERE app_id = ? AND key = ?", appId, ev.key);
          if (!exists && Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM app_kv WHERE app_id = ?", appId)!.n) >= STORE_MAX_KEYS) return { error: `storage is limited to ${STORE_MAX_KEYS} keys per app` };
          db.run("INSERT INTO app_kv (app_id, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(app_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", appId, ev.key, ev.value, now());
          return { value: null };
        }
        case "delete": db.run("DELETE FROM app_kv WHERE app_id = ? AND key = ?", appId, ev.key); return { value: null };
        case "keys": return { value: db.all<{ key: string }>("SELECT key FROM app_kv WHERE app_id = ? AND key LIKE ? ESCAPE '\\' ORDER BY key LIMIT 1000", appId, ev.key.replace(/[%_\\]/g, (c) => "\\" + c) + "%").map((r) => r.key) };
      }
      return { error: "unknown storage operation" };
    } catch (e) { return { error: (e as Error).message }; }
  }

  async close() {
    clearInterval(this.flushTimer);
    this.flushMetrics();
    for (const id of [...this.instances.keys()]) this.stop(id);
  }
}
