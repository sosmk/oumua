// HTTP API for sandboxed runs (Studio and Playground). Execution always happens in RunnerService workers.
import type { App } from "../app.js";
import { str } from "../app.js";
import { Ctx, HttpError } from "../http.js";
import type { registerProjectRoutes } from "../projects.js";
import { Limits, PLAYGROUND_LIMITS, RunHandle, RunnerService, STUDIO_LIMITS } from "./service.js";

export interface RunRoutesOptions {
  attachPackages?: (files: Record<string, string>, userId: string) => Record<string, string>; publicPlayground: boolean }

const MODES = ["run", "test", "check", "profile", "debug"] as const;

export function registerRunRoutes(app: App, runner: RunnerService, projects: ReturnType<typeof registerProjectRoutes>, opts: RunRoutesOptions) {
  const { router: r } = app;
  const owners = new Map<string, string>(); // runId -> owner key (user id or anonymous IP)

  const ownerKey = (ctx: Ctx) => ctx.user ? `u:${ctx.user.id}` : `ip:${ctx.ip}`;
  const getRun = (ctx: Ctx): RunHandle => {
    const h = runner.runs.get(ctx.params.id);
    // Run ids are unguessable capabilities; signed-in users additionally must own the run.
    if (!h || (owners.get(h.id)?.startsWith("u:") && owners.get(h.id) !== ownerKey(ctx))) throw new HttpError(404, "run not found");
    return h;
  };

  r.post("/api/runs", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const mode = (str(b, "mode", { optional: true }) || "run") as (typeof MODES)[number];
    if (!MODES.includes(mode)) throw new HttpError(400, `mode must be one of ${MODES.join(", ")}`);
    let files: Record<string, string>, entry: string, limits: Limits;
    if (typeof b.projectId === "string") {
      app.requireUser(ctx);
      app.limiter.check(`run:${ctx.user!.id}`, 120, 60_000);
      const p = projects.readFiles(ctx, b.projectId);
      files = opts.attachPackages ? opts.attachPackages(p.files, ctx.user!.id) : p.files;
      entry = /entry\s*=\s*"([^"]+)"/.exec(files["oumua.toml"] ?? "")?.[1] ?? (files["src/main.oum"] !== undefined ? "src/main.oum" : Object.keys(files).find((f) => f.endsWith(".oum")) ?? "");
      if (typeof b.entry === "string" && b.entry) entry = str(b, "entry", { max: 200 });
      limits = STUDIO_LIMITS;
    } else {
      // Inline source (Playground). Anonymous execution stays off until isolation is verified in production.
      if (!ctx.user && !opts.publicPlayground) throw new HttpError(403, "anonymous execution is disabled on this server; sign in to run code");
      if (ctx.user && !app.flag("playground.signed_in", true)) throw new HttpError(503, "the Playground is temporarily disabled");
      app.limiter.check(`run:${ownerKey(ctx)}`, ctx.user ? 60 : 20, 60_000);
      if (!b.files || typeof b.files !== "object") throw new HttpError(400, "files are required");
      files = {};
      let total = 0;
      for (const [k, v] of Object.entries(b.files as Record<string, unknown>)) {
        if (typeof v !== "string" || !/^[\w./-]{1,120}$/.test(k) || k.includes("..")) throw new HttpError(400, `invalid file '${k}'`);
        total += v.length;
        files[k] = v;
      }
      if (Object.keys(files).length > 20 || total > 200_000) throw new HttpError(413, "playground programs are limited to 20 files and 200 KB");
      entry = str(b, "entry", { optional: true, max: 120 }) || Object.keys(files)[0];
      limits = ctx.user ? { ...PLAYGROUND_LIMITS, wallMs: 10_000 } : PLAYGROUND_LIMITS;
      if (mode === "debug" && !ctx.user) throw new HttpError(403, "sign in to use the debugger");
    }
    if (!files[entry]) throw new HttpError(400, `entry file '${entry}' not found`);
    const breakpoints = Array.isArray(b.breakpoints) ? (b.breakpoints as { file: string; line: number }[]).filter((x) => typeof x?.file === "string" && Number.isInteger(x?.line)).slice(0, 200) : [];
    const h = runner.start({ mode, files, entry, stdin: typeof b.stdin === "string" ? b.stdin.slice(0, 100_000) : "", args: [], breakpoints, stopOnEntry: b.stopOnEntry === true }, limits);
    owners.set(h.id, ownerKey(ctx));
    void h.finished.then(() => setTimeout(() => owners.delete(h.id), 5 * 60_000).unref());
    if (ctx.user) app.audit(ctx, "run.start", mode, { projectId: b.projectId ?? null });
    app.metric(typeof b.projectId === "string" ? "studio_run" : "playground_run", ctx.user?.id ?? "");
    return { created: true, runId: h.id, entry, limits };
  });

  /** Server-Sent Events: replays everything so far, then streams until the run ends. */
  r.get("/api/runs/:id/events", (ctx) => {
    const h = getRun(ctx);
    const res = ctx.res;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
    const write = (e: Record<string, unknown>) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    for (const e of h.events) write(e);
    if (h.done) { res.end(); return; }
    const off = h.onEvent((e) => { write(e); if (e.t === "exit") { off(); res.end(); } });
    ctx.req.on("close", off);
  });

  /** Polling alternative to SSE (simpler clients, tests): events after index `from`. */
  r.get("/api/runs/:id", (ctx) => {
    const h = getRun(ctx);
    const from = Math.max(0, Number(ctx.query.get("from") ?? 0) || 0);
    return { done: h.done, events: h.events.slice(from), next: h.events.length };
  });

  r.post("/api/runs/:id/stop", (ctx) => { getRun(ctx).stop(); return { ok: true }; });

  r.post("/api/runs/:id/debug", (ctx) => {
    const h = getRun(ctx);
    if (h.done) throw new HttpError(409, "the run has ended");
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const cmd = str(b, "cmd");
    if (!["resume", "stop", "break", "clear"].includes(cmd)) throw new HttpError(400, "unknown debug command");
    const mode = str(b, "mode", { optional: true });
    if (mode && !["continue", "into", "over", "out"].includes(mode)) throw new HttpError(400, "invalid step mode");
    h.send({ cmd, mode: mode || undefined, file: typeof b.file === "string" ? b.file : undefined, line: Number.isInteger(b.line) ? b.line : undefined });
    return { ok: true };
  });

  r.get("/api/runner/status", () => ({ ...runner.load, publicPlayground: opts.publicPlayground }));
}
