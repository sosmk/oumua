// OUMUA Studio Desktop — local workspace server.
//
// The desktop app (Electron, desktop/main.js) starts this server on 127.0.0.1 with a random port and
// a random token, and loads the same Studio front end the web uses. Everything here works offline:
// projects are folders on disk, and runs/tests/debugging/profiling go through the same sandboxed
// RunnerService as the web. Features that need an OUMUA account (Cloud, Marketplace installs, the AI
// assistant, project sync) use a connection the user sets up with an API key; the key is stored
// encrypted (when the app provides a key from the OS keychain) and never sent to the browser.
//
// Security model:
//   - Listens on 127.0.0.1 only; the Host header must be 127.0.0.1:<port> or localhost:<port>
//     (blocks DNS-rebinding pages).
//   - Every API call needs the session cookie set by /desktop-auth?token=… (HttpOnly, SameSite=Strict)
//     or the x-oumua-local header; writes also need x-oumua-csrf. No CORS headers are ever sent.
//   - File access is confined to project folders (path validation + realpath checks against
//     symlink escapes). Dot-folders (.git, .oumua) are never exposed through the file API.
//   - User programs run in sandboxed worker processes (platform/sandbox.ts), never in this process.
//   - The integrated terminal is a shell with the user's own permissions on their own machine, like
//     any editor's terminal; it is only reachable with the token.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { execFile, spawn, ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HttpError, Router, Ctx, send, securityHeaders, parseCookies, readBody, serveStatic } from "../http.js";
import { RunnerService, STUDIO_LIMITS, RunHandle } from "../runner/service.js";
import { resolveMode, describeSandbox, SandboxMode } from "../sandbox.js";
import { SecretBox } from "../secretbox.js";
import { ASSIST_ACTIONS, assistAnswer, assistRequest } from "../assist-core.js";
import { LocalAi } from "./ai.js";
import { TEMPLATES, validPath } from "../templates.js";
import { setDependency, install, LOCKFILE, MODULES } from "../../src/pkg/manager.js";
import { parseToml } from "../../src/project.js";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const VERSION = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).version as string;
const MAX_FILES = 2000, MAX_FILE = 2_000_000;
const SKIP_DIRS = new Set([".git", ".oumua", "node_modules", MODULES, "dist", "build"]);
const COOKIE = "oumua_local";

export interface LocalServerOptions {
  /** Folder that holds projects (one sub-folder per project). Created if missing. */
  workspace: string;
  /** App data folder: settings, connection, sync state, opened-folder list. */
  dataDir: string;
  webRoot?: string;
  port?: number;
  token?: string;
  /** 32-byte key (hex/base64) from the OS keychain (Electron safeStorage) used to encrypt the API key. */
  secretKey?: string;
  sandbox?: string;
  /** Overrides for tests. */
  shell?: string;
  fetchImpl?: typeof fetch;
}

const RELEASES = "https://api.github.com/repos/sosmk/oumua/releases/latest";
interface Settings { onboarded: boolean; theme: "dark" | "light" | "system"; fontSize: number; telemetry: false; updateManifest: string | null; autoSave: boolean }
interface Connection { url: string; username: string; key: string; encrypted: boolean; connectedAt: string }

export async function startLocalServer(o: LocalServerOptions) {
  fs.mkdirSync(o.workspace, { recursive: true });
  fs.mkdirSync(o.dataDir, { recursive: true, mode: 0o700 });
  const workspace = fs.realpathSync(o.workspace);
  const webRoot = o.webRoot ?? path.join(REPO, "web");
  const token = o.token ?? crypto.randomBytes(32).toString("hex");
  const box = new SecretBox(o.secretKey);
  const sandbox: SandboxMode = resolveMode(o.sandbox ?? "auto", () => {});
  const runner = new RunnerService({ maxConcurrent: 2, sandbox });
  const doFetch = o.fetchImpl ?? fetch;
  const r = new Router();
  let port = 0;

  // ---------- persisted state ----------
  const dataFile = (n: string) => path.join(o.dataDir, n);
  const readJson = <T>(n: string, d: T): T => { try { return JSON.parse(fs.readFileSync(dataFile(n), "utf8")); } catch { return d; } };
  const writeJson = (n: string, v: unknown) => { const f = dataFile(n); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f + ".tmp", JSON.stringify(v, null, 2), { mode: 0o600 }); fs.renameSync(f + ".tmp", f); };
  const DEFAULT_SETTINGS: Settings = { onboarded: false, theme: "dark", fontSize: 14, telemetry: false, updateManifest: null, autoSave: true };
  const settings = (): Settings => ({ ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>("settings.json", {}) });
  const connection = (): (Connection & { apiKey: string }) | null => {
    const c = readJson<Connection | null>("connection.json", null);
    if (!c) return null;
    try { return { ...c, apiKey: c.encrypted ? box.open(c.key) : c.key }; } catch { return null; }
  };

  const ai = new LocalAi({ box, fetchImpl: o.fetchImpl, read: () => readJson("ai.json", null), write: (v) => v ? writeJson("ai.json", v) : fs.rmSync(dataFile("ai.json"), { force: true }) });

  // ---------- projects on disk ----------
  // Workspace projects have id = folder name; folders opened from elsewhere get id "ext-<hash>".
  const external = () => readJson<Record<string, string>>("folders.json", {});
  const rootOf = (id: string): string => {
    if (/^ext-[0-9a-f]{12}$/.test(id)) { const p = external()[id]; if (p && fs.existsSync(p)) return fs.realpathSync(p); throw new HttpError(404, "project not found"); }
    if (!/^[\w.-]{1,80}$/.test(id) || id.startsWith(".")) throw new HttpError(404, "project not found");
    const p = path.join(workspace, id);
    if (!fs.existsSync(path.join(p, "oumua.toml"))) throw new HttpError(404, "project not found");
    return fs.realpathSync(p);
  };
  /** Resolves a project-relative path, refusing anything that escapes the project (incl. via symlinks). */
  const inside = (root: string, rel: string, mustExist = false) => {
    const clean = validPath(rel);
    const abs = path.join(root, clean);
    let probe = abs;
    while (!fs.existsSync(probe)) { const up = path.dirname(probe); if (up === probe) break; probe = up; }
    const real = fs.realpathSync(probe);
    if (real !== root && !real.startsWith(root + path.sep)) throw new HttpError(403, "path is outside the project");
    if (mustExist && !fs.existsSync(abs)) throw new HttpError(404, "file not found");
    return { abs, clean };
  };
  const walk = (root: string, opts: { content?: boolean; modules?: boolean } = {}) => {
    const out: { path: string; size: number; updatedAt: string; content?: string }[] = [];
    const visit = (dir: string, rel: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (out.length >= MAX_FILES) return;
        const p = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { if (e.name === MODULES && opts.modules && !rel) visit(path.join(dir, e.name), p); else if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) visit(path.join(dir, e.name), p); continue; }
        if (!e.isFile() || (e.name.startsWith(".") && e.name !== ".gitignore")) continue;
        const st = fs.statSync(path.join(dir, e.name));
        if (st.size > MAX_FILE) continue;
        const item: (typeof out)[number] = { path: p, size: st.size, updatedAt: st.mtime.toISOString() };
        if (opts.content) { const buf = fs.readFileSync(path.join(dir, e.name)); if (buf.includes(0)) continue; item.content = buf.toString("utf8"); }
        out.push(item);
      }
    };
    visit(root, "");
    return out;
  };
  const filesOf = (root: string, modules = false) => Object.fromEntries(walk(root, { content: true, modules }).map((f) => [f.path, f.content!]));
  const projectView = (id: string, root: string) => {
    let name = path.basename(root), description = "";
    try { const t = parseToml(fs.readFileSync(path.join(root, "oumua.toml"), "utf8")); name = String(t.package?.name ?? name); description = String(t.package?.description ?? ""); } catch { /* keep folder name */ }
    const st = fs.statSync(root);
    return { id, slug: path.basename(root), name, description, visibility: "local", owner: { kind: "local", name: os.userInfo().username }, path: root, local: true, createdAt: st.birthtime.toISOString(), updatedAt: st.mtime.toISOString(), access: "admin", git: fs.existsSync(path.join(root, ".git")) };
  };
  const listProjects = () => {
    const out = [];
    for (const e of fs.readdirSync(workspace, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith(".") && fs.existsSync(path.join(workspace, e.name, "oumua.toml"))) out.push(projectView(e.name, path.join(workspace, e.name)));
    for (const [id, p] of Object.entries(external())) if (fs.existsSync(path.join(p, "oumua.toml"))) out.push(projectView(id, p));
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  };
  const slugify = (s: string) => (s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project").slice(0, 39);
  const createProject = (name: string, files: Record<string, string>, slug?: string) => {
    const base = slugify(slug || name);
    let id = base;
    for (let i = 2; fs.existsSync(path.join(workspace, id)); i++) id = `${base}-${i}`;
    const root = path.join(workspace, id);
    fs.mkdirSync(root);
    const real = fs.realpathSync(root);
    for (const [p, c] of Object.entries(files)) { if (typeof c !== "string") throw new HttpError(400, "file contents must be strings"); const { abs } = inside(real, p); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, c); }
    if (!files[".gitignore"]) fs.writeFileSync(path.join(real, ".gitignore"), `${MODULES}/\n.oumua/\n`);
    return projectView(id, real);
  };
  const entryOf = (files: Record<string, string>) => /entry\s*=\s*"([^"]+)"/.exec(files["oumua.toml"] ?? "")?.[1] ?? (files["src/main.oum"] !== undefined ? "src/main.oum" : Object.keys(files).find((f) => f.endsWith(".oum")) ?? "");

  // ---------- identity & desktop info ----------
  const localUser = () => { const c = connection(); return { id: "local", username: os.userInfo().username, local: true, platformRole: "developer", emailVerifiedAt: "local", notify: {}, connection: c ? { url: c.url, username: c.username } : null }; };
  r.get("/api/auth/me", () => ({ user: localUser() }));
  r.get("/api/desktop/info", () => ({ version: VERSION, platform: process.platform, arch: process.arch, workspace, sandbox, isolation: describeSandbox(sandbox), offlineCapable: true, settings: settings(), ai: ai.status(), connection: localUser().connection,
    // Accounts, Cloud and the AI assistant need a server. They stay hidden until one is open (set OUMUA_ACCOUNTS=1 for your own).
    accounts: process.env.OUMUA_ACCOUNTS === "1" || !!connection() }));
  r.get("/api/desktop/settings", () => ({ settings: settings() }));
  r.put("/api/desktop/settings", (ctx) => {
    const b = (ctx.body ?? {}) as Partial<Settings>;
    const s = settings();
    if (typeof b.onboarded === "boolean") s.onboarded = b.onboarded;
    if (b.theme && ["dark", "light", "system"].includes(b.theme)) s.theme = b.theme;
    if (Number.isInteger(b.fontSize) && b.fontSize! >= 10 && b.fontSize! <= 28) s.fontSize = b.fontSize!;
    if (typeof b.autoSave === "boolean") s.autoSave = b.autoSave;
    if (b.updateManifest === null || (typeof b.updateManifest === "string" && /^https:\/\/[^\s]+$/.test(b.updateManifest))) s.updateManifest = b.updateManifest ?? null;
    writeJson("settings.json", s);
    return { settings: s };
  });

  // ---------- the user's own AI ----------
  const body = (ctx: Ctx) => (ctx.body ?? {}) as Record<string, unknown>;
  r.get("/api/desktop/ai", () => ai.status());
  r.put("/api/desktop/ai", (ctx) => ai.save(body(ctx)));
  r.delete("/api/desktop/ai", () => ai.disconnect());
  r.post("/api/desktop/ai/models", (ctx) => ai.models(body(ctx)));
  r.post("/api/desktop/ai/test", (ctx) => ai.test(body(ctx)));

  // ---------- projects ----------
  r.get("/api/templates", () => ({ templates: Object.entries(TEMPLATES).map(([id, t]) => ({ id, description: t.description, files: Object.keys(t.files) })) }));
  r.get("/api/projects", () => ({ projects: listProjects() }));
  r.post("/api/projects", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const name = String(b.name ?? "").trim().slice(0, 80);
    if (!name) throw new HttpError(400, "name is required");
    let files: Record<string, string>;
    if (b.files && typeof b.files === "object") files = b.files as Record<string, string>;
    else {
      const tpl = TEMPLATES[String(b.template ?? "hello")];
      if (!tpl) throw new HttpError(400, `unknown template '${b.template}'`);
      const slug = slugify(String(b.slug || name));
      files = Object.fromEntries(Object.entries(tpl.files).map(([p, c]) => [p, c.replaceAll("{{slug}}", slug).replaceAll("{{name}}", name.replace(/["\\]/g, ""))]));
    }
    return { created: true, project: createProject(name, files, typeof b.slug === "string" ? b.slug : undefined) };
  });
  r.post("/api/desktop/open-folder", (ctx) => {
    const p = String((ctx.body as Record<string, unknown>)?.path ?? "");
    if (!path.isAbsolute(p) || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw new HttpError(400, "choose an existing folder");
    const real = fs.realpathSync(p);
    if (real === path.parse(real).root || real === fs.realpathSync(os.homedir())) throw new HttpError(400, "open a project folder, not your whole drive or home folder");
    if (!fs.existsSync(path.join(real, "oumua.toml"))) throw new HttpError(400, "that folder has no oumua.toml (create a project, or run 'oumua new' there first)");
    if (real.startsWith(workspace + path.sep)) return { project: projectView(path.relative(workspace, real), real) };
    const id = `ext-${crypto.createHash("sha256").update(real).digest("hex").slice(0, 12)}`;
    writeJson("folders.json", { ...external(), [id]: real });
    return { project: projectView(id, real) };
  });
  r.get("/api/projects/:id", (ctx) => { const root = rootOf(ctx.params.id); return { project: projectView(ctx.params.id, root), files: walk(root).map(({ path: p, size, updatedAt }) => ({ path: p, size, updatedAt })) }; });
  r.patch("/api/projects/:id", (ctx) => { const root = rootOf(ctx.params.id); return { project: projectView(ctx.params.id, root) }; });
  r.delete("/api/projects/:id", (ctx) => {
    // Deleting a local project removes it from the list; the folder is moved to the OS-independent
    // trash folder inside the app data directory so nothing is lost by accident.
    const root = rootOf(ctx.params.id);
    if (ctx.params.id.startsWith("ext-")) { const f = external(); delete f[ctx.params.id]; writeJson("folders.json", f); return { ok: true, removed: "from list" }; }
    const trash = dataFile(path.join("trash", `${path.basename(root)}-${Date.now()}`));
    fs.mkdirSync(path.dirname(trash), { recursive: true });
    fs.renameSync(root, trash);
    return { ok: true, movedTo: trash };
  });
  r.get("/api/projects/:id/files/:path*", (ctx) => {
    const { abs, clean } = inside(rootOf(ctx.params.id), ctx.params.path, true);
    const st = fs.statSync(abs);
    if (!st.isFile()) throw new HttpError(404, "file not found");
    return { path: clean, content: fs.readFileSync(abs, "utf8"), updatedAt: st.mtime.toISOString() };
  });
  r.put("/api/projects/:id/files/:path*", (ctx) => {
    const { abs, clean } = inside(rootOf(ctx.params.id), ctx.params.path);
    const content = (ctx.body as Record<string, unknown>)?.content;
    if (typeof content !== "string") throw new HttpError(400, "content must be a string");
    if (content.length > MAX_FILE) throw new HttpError(413, "file exceeds 2 MB");
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs + ".oumua-tmp", content);
    fs.renameSync(abs + ".oumua-tmp", abs);
    return { ok: true, path: clean, updatedAt: fs.statSync(abs).mtime.toISOString() };
  });
  r.delete("/api/projects/:id/files/:path*", (ctx) => {
    const root = rootOf(ctx.params.id);
    const { abs } = inside(root, ctx.params.path, true);
    const n = fs.statSync(abs).isDirectory() ? walk(abs).length : 1;
    fs.rmSync(abs, { recursive: true, force: false });
    return { ok: true, removed: n };
  });
  r.post("/api/projects/:id/rename-file", (ctx) => {
    const root = rootOf(ctx.params.id);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const from = inside(root, String(b.from), true), to = inside(root, String(b.to));
    if (fs.existsSync(to.abs)) throw new HttpError(409, `'${to.clean}' already exists`);
    fs.mkdirSync(path.dirname(to.abs), { recursive: true });
    fs.renameSync(from.abs, to.abs);
    return { ok: true };
  });
  r.get("/api/projects/:id/export", (ctx) => { const root = rootOf(ctx.params.id); const v = projectView(ctx.params.id, root); return { format: "oumua-project@1", name: v.name, description: v.description, files: filesOf(root) }; });
  r.post("/api/projects/import", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    if (b.format !== "oumua-project@1" || !b.files || typeof b.files !== "object") throw new HttpError(400, "expected an OUMUA project export (format oumua-project@1)");
    return { created: true, project: createProject(String(b.name ?? "imported").slice(0, 80), b.files as Record<string, string>, typeof b.slug === "string" ? b.slug : undefined) };
  });
  r.post("/api/projects/:id/fork", (ctx) => {
    const root = rootOf(ctx.params.id);
    const v = projectView(ctx.params.id, root);
    return { created: true, project: createProject(String((ctx.body as Record<string, unknown>)?.name || `${v.name} copy`), filesOf(root)) };
  });
  r.get("/api/projects/:id/search", (ctx) => {
    const root = rootOf(ctx.params.id);
    const q = ctx.query.get("q") ?? "";
    if (!q) return { matches: [] };
    let re: RegExp;
    try { re = new RegExp(ctx.query.get("regex") === "1" ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ctx.query.get("case") === "1" ? "g" : "gi"); } catch { throw new HttpError(400, "invalid regular expression"); }
    const matches: { path: string; line: number; col: number; text: string }[] = [];
    for (const f of walk(root, { content: true })) {
      f.content!.split("\n").forEach((text, i) => { re.lastIndex = 0; const m = re.exec(text); if (m && matches.length < 1000) matches.push({ path: f.path, line: i + 1, col: m.index + 1, text: text.slice(0, 300) }); });
    }
    return { matches, truncated: matches.length >= 1000 };
  });

  // ---------- packages (registry of the connected account, or OUMUA_REGISTRY) ----------
  const registry = () => { const c = connection(); return { base: c?.url ?? process.env.OUMUA_REGISTRY ?? "https://oumua-lang.vercel.app", token: c?.apiKey }; };
  r.get("/api/projects/:id/dependencies", (ctx) => {
    const root = rootOf(ctx.params.id);
    const deps = parseToml(fs.readFileSync(path.join(root, "oumua.toml"), "utf8")).dependencies ?? {};
    let locked = {};
    try { locked = JSON.parse(fs.readFileSync(path.join(root, LOCKFILE), "utf8")).packages ?? {}; } catch { /* no lockfile */ }
    return { dependencies: deps, locked };
  });
  r.get("/api/projects/:id/package-files", (ctx) => {
    const root = rootOf(ctx.params.id);
    return { files: Object.fromEntries(Object.entries(filesOf(root, true)).filter(([k]) => k.startsWith(`${MODULES}/`))) };
  });
  const installOrExplain = async (root: string) => {
    try { return await install(root, registry()); }
    catch (e) { const m = (e as Error).message; throw new HttpError(/fetch failed|ENOTFOUND|ECONNREFUSED|unreachable/i.test(m) ? 503 : 400, /fetch failed|ENOTFOUND|ECONNREFUSED/i.test(m) ? "can't reach the package registry — check your connection (installed packages keep working offline)" : m); }
  };
  r.post("/api/projects/:id/dependencies", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const name = String(b.name ?? "").trim();
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(name)) throw new HttpError(400, "invalid package name");
    const before = fs.readFileSync(path.join(root, "oumua.toml"), "utf8");
    let range = typeof b.range === "string" && b.range.trim() ? b.range.trim() : "*";
    setDependency(root, name, range);
    try {
      const rep = await installOrExplain(root);
      const lock = JSON.parse(fs.readFileSync(path.join(root, LOCKFILE), "utf8"));
      if (range === "*" && lock.packages[name]) { range = `^${lock.packages[name].version}`; setDependency(root, name, range); }
      return { ok: true, range, locked: lock.packages, report: rep };
    } catch (e) { fs.writeFileSync(path.join(root, "oumua.toml"), before); throw e; }
  });
  r.delete("/api/projects/:id/dependencies/:name", async (ctx) => {
    const root = rootOf(ctx.params.id);
    setDependency(root, ctx.params.name, null);
    await installOrExplain(root);
    let locked = {};
    try { locked = JSON.parse(fs.readFileSync(path.join(root, LOCKFILE), "utf8")).packages; } catch { /* none */ }
    return { ok: true, locked };
  });

  // ---------- runs (sandboxed, same protocol as the web) ----------
  r.post("/api/runs", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const mode = String(b.mode || "run");
    if (!["run", "test", "check", "profile", "debug"].includes(mode)) throw new HttpError(400, "invalid mode");
    let files: Record<string, string>, entry: string;
    if (typeof b.projectId === "string") { files = filesOf(rootOf(b.projectId), true); entry = typeof b.entry === "string" && b.entry ? b.entry : entryOf(files); }
    else if (b.files && typeof b.files === "object") { files = b.files as Record<string, string>; entry = String(b.entry || Object.keys(files)[0]); }
    else throw new HttpError(400, "projectId or files is required");
    if (!files[entry]) throw new HttpError(400, `entry file '${entry}' not found`);
    const breakpoints = Array.isArray(b.breakpoints) ? (b.breakpoints as { file: string; line: number }[]).filter((x) => typeof x?.file === "string" && Number.isInteger(x?.line)).slice(0, 200) : [];
    const real = mode === "test" || mode === "check" ? null : ai.forRun(files);
    const h = runner.start({ mode: mode as "run", files, entry, stdin: typeof b.stdin === "string" ? b.stdin : "", args: [], breakpoints, stopOnEntry: b.stopOnEntry === true, interactive: true, ...(real ? { ai: { model: real.model, limits: real.limits } } : {}) }, STUDIO_LIMITS, real?.broker);
    return { created: true, runId: h.id, entry, limits: STUDIO_LIMITS };
  });
  const getRun = (ctx: Ctx): RunHandle => { const h = runner.runs.get(ctx.params.id); if (!h) throw new HttpError(404, "run not found"); return h; };
  r.get("/api/runs/:id/events", (ctx) => {
    const h = getRun(ctx);
    ctx.res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    const write = (e: Record<string, unknown>) => ctx.res.write(`data: ${JSON.stringify(e)}\n\n`);
    for (const e of h.events) write(e);
    if (h.done) { ctx.res.end(); return; }
    const off = h.onEvent((e) => { write(e); if (e.t === "exit") { off(); ctx.res.end(); } });
    ctx.req.on("close", off);
  });
  r.get("/api/runs/:id", (ctx) => { const h = getRun(ctx); const from = Math.max(0, Number(ctx.query.get("from") ?? 0) || 0); return { done: h.done, events: h.events.slice(from), next: h.events.length }; });
  r.post("/api/runs/:id/stop", (ctx) => { getRun(ctx).stop(); return { ok: true }; });
  r.post("/api/runs/:id/device", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>, name = b.name;
    if (typeof name !== "string" || name.length > 200) throw new HttpError(400, "name is required");
    if (typeof b.text === "string" && b.text.length <= 2000) getRun(ctx).device(name, { text: b.text });
    else if (typeof b.value === "number" && Number.isFinite(b.value)) getRun(ctx).device(name, { value: b.value });
    else throw new HttpError(400, "a value or some text is required");
    return { ok: true };
  });
  r.post("/api/runs/:id/answer", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(b.id) || typeof b.yes !== "boolean") throw new HttpError(400, "id and yes are required");
    if (!getRun(ctx).answer(Number(b.id), b.yes)) throw new HttpError(409, "that question is already answered");
    return { ok: true };
  });
  r.post("/api/runs/:id/debug", (ctx) => {
    const h = getRun(ctx);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    if (!["resume", "stop", "break", "clear"].includes(String(b.cmd))) throw new HttpError(400, "unknown debug command");
    h.send({ cmd: String(b.cmd), mode: typeof b.mode === "string" ? b.mode : undefined, file: typeof b.file === "string" ? b.file : undefined, line: Number.isInteger(b.line) ? Number(b.line) : undefined });
    return { ok: true };
  });

  // ---------- integrated terminal (line-based; see docs/site/guides/studio-desktop.md) ----------
  interface Term { id: string; child: ChildProcess; buf: { t: string; s: string }[]; listeners: Set<(e: { t: string; s: string }) => void>; done: boolean; code: number | null }
  const terms = new Map<string, Term>();
  r.post("/api/terminal", (ctx) => {
    if (terms.size >= 8) throw new HttpError(429, "close a terminal first (8 open)");
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const cwd = typeof b.projectId === "string" ? rootOf(b.projectId) : workspace;
    const shell = o.shell ?? (process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : process.env.SHELL || "/bin/sh");
    const args = process.platform === "win32" ? [] : ["-s"];
    // The user's own shell with their environment, minus anything identifying this server.
    const env = { ...process.env, OUMUA_LOCAL_TOKEN: undefined, OUMUA_LOCAL_SECRET_KEY: undefined, TERM: "dumb", OUMUA_STUDIO: "1" } as NodeJS.ProcessEnv;
    const child = spawn(shell, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    const t: Term = { id: crypto.randomUUID(), child, buf: [], listeners: new Set(), done: false, code: null };
    const emit = (e: { t: string; s: string }) => { t.buf.push(e); if (t.buf.length > 5000) t.buf.splice(0, 1000); for (const l of t.listeners) l(e); };
    child.stdout!.on("data", (d) => emit({ t: "out", s: d.toString("utf8") }));
    child.stderr!.on("data", (d) => emit({ t: "err", s: d.toString("utf8") }));
    child.on("error", (e) => emit({ t: "err", s: `could not start ${shell}: ${e.message}\n` }));
    child.on("close", (code) => { t.done = true; t.code = code; emit({ t: "exit", s: String(code) }); setTimeout(() => terms.delete(t.id), 60_000).unref(); });
    terms.set(t.id, t);
    return { created: true, id: t.id, shell, cwd };
  });
  const getTerm = (ctx: Ctx) => { const t = terms.get(ctx.params.id); if (!t) throw new HttpError(404, "terminal not found"); return t; };
  r.get("/api/terminal/:id/events", (ctx) => {
    const t = getTerm(ctx);
    ctx.res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    const write = (e: { t: string; s: string }) => ctx.res.write(`data: ${JSON.stringify(e)}\n\n`);
    for (const e of t.buf) write(e);
    if (t.done) { ctx.res.end(); return; }
    const l = (e: { t: string; s: string }) => { write(e); if (e.t === "exit") { t.listeners.delete(l); ctx.res.end(); } };
    t.listeners.add(l);
    ctx.req.on("close", () => t.listeners.delete(l));
  });
  r.get("/api/terminal/:id", (ctx) => { const t = getTerm(ctx); const from = Math.max(0, Number(ctx.query.get("from") ?? 0) || 0); return { done: t.done, code: t.code, events: t.buf.slice(from), next: t.buf.length }; });
  r.post("/api/terminal/:id/input", (ctx) => {
    const t = getTerm(ctx);
    if (t.done) throw new HttpError(409, "the shell has exited");
    const data = String((ctx.body as Record<string, unknown>)?.data ?? "");
    if (data.length > 100_000) throw new HttpError(413, "input too long");
    t.child.stdin!.write(data);
    return { ok: true };
  });
  r.post("/api/terminal/:id/kill", (ctx) => { const t = getTerm(ctx); t.child.kill("SIGTERM"); setTimeout(() => t.child.kill("SIGKILL"), 2000).unref(); return { ok: true }; });

  // ---------- Git (the git CLI installed on this computer) ----------
  const git = (root: string, args: string[], timeout = 30_000) => new Promise<{ code: number; out: string; err: string }>((res) => {
    execFile("git", args, { cwd: root, timeout, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" } }, (e, out, err) => {
      if (e && (e as NodeJS.ErrnoException).code === "ENOENT") res({ code: 127, out: "", err: "git is not installed (https://git-scm.com/downloads)" });
      else res({ code: e ? (typeof (e as { code?: unknown }).code === "number" ? (e as { code: number }).code : 1) : 0, out, err });
    });
  });
  const gitOk = async (root: string, args: string[]) => { const x = await git(root, args); if (x.code !== 0) throw new HttpError(x.code === 127 ? 501 : 400, (x.err || x.out).trim() || `git ${args[0]} failed`); return x.out; };
  const REF = /^(?!-)(?!.*\.\.)[\w./-]{1,100}$/;
  r.get("/api/projects/:id/git/status", async (ctx) => {
    const root = rootOf(ctx.params.id);
    if (!fs.existsSync(path.join(root, ".git"))) return { repo: false };
    const s = await gitOk(root, ["status", "--porcelain=v1", "-b", "-uall"]);
    const [head, ...lines] = s.split("\n").filter(Boolean);
    const m = /^## (?:No commits yet on )?([^.\s]+)(?:\.\.\.(\S+))?(?: \[(?:ahead (\d+))?,? ?(?:behind (\d+))?\])?/.exec(head ?? "");
    return { repo: true, branch: m?.[1] ?? null, upstream: m?.[2] ?? null, ahead: Number(m?.[3] ?? 0), behind: Number(m?.[4] ?? 0), changes: lines.map((l) => ({ index: l[0], worktree: l[1], path: l.slice(3) })) };
  });
  r.get("/api/projects/:id/git/diff", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const p = ctx.query.get("path");
    return { diff: await gitOk(root, ["diff", "--no-color", "HEAD", "--", ...(p ? [inside(root, p).clean] : [])]).catch(() => gitOk(root, ["diff", "--no-color", "--", ...(p ? [inside(root, p).clean] : [])])) };
  });
  r.get("/api/projects/:id/git/log", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const out = await git(root, ["log", "-n", "50", "--pretty=format:%H%x1f%an%x1f%aI%x1f%s"]);
    return { commits: out.code ? [] : out.out.split("\n").filter(Boolean).map((l) => { const [hash, author, date, subject] = l.split("\x1f"); return { hash, author, date, subject }; }) };
  });
  r.get("/api/projects/:id/git/branches", async (ctx) => ({ branches: (await gitOk(rootOf(ctx.params.id), ["branch", "--format=%(refname:short)"])).split("\n").filter(Boolean) }));
  r.post("/api/projects/:id/git/init", async (ctx) => { const root = rootOf(ctx.params.id); await gitOk(root, ["init", "-b", "main"]); return { ok: true }; });
  r.post("/api/projects/:id/git/commit", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const message = String(b.message ?? "").trim();
    if (!message || message.length > 5000) throw new HttpError(400, "a commit message is required");
    const paths = Array.isArray(b.paths) && b.paths.length ? (b.paths as string[]).map((p) => inside(root, p).clean) : null;
    await gitOk(root, ["add", "-A", "--", ...(paths ?? ["."])]);
    const out = await gitOk(root, ["commit", "-m", message]);
    return { ok: true, summary: out.split("\n")[0] };
  });
  r.post("/api/projects/:id/git/checkout", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const branch = String(b.branch ?? "");
    if (!REF.test(branch)) throw new HttpError(400, "invalid branch name");
    await gitOk(root, b.create ? ["checkout", "-b", branch] : ["checkout", branch]);
    return { ok: true };
  });
  for (const op of ["pull", "push", "fetch"] as const) {
    r.post(`/api/projects/:id/git/${op}`, async (ctx) => {
      const root = rootOf(ctx.params.id);
      // Uses the remotes and credentials already configured for git on this computer; never prompts.
      const x = await git(root, op === "pull" ? ["pull", "--ff-only"] : op === "push" ? ["push"] : ["fetch", "--prune"], 120_000);
      if (x.code) throw new HttpError(x.code === 127 ? 501 : 400, (x.err || x.out).trim());
      return { ok: true, output: (x.out + x.err).trim() };
    });
  }

  // ---------- connection to an OUMUA account (Cloud, Marketplace, AI, sync) ----------
  const remoteCall = async (method: string, p: string, body?: unknown) => {
    const c = connection();
    if (!c) throw new HttpError(409, "connect Studio to your OUMUA account first (Account → Connect)");
    let res: Response;
    try { res = await doFetch(c.url + p, { method, headers: { authorization: `Bearer ${c.apiKey}`, accept: "application/json", ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120_000) }); }
    catch (e) { throw new HttpError(503, `can't reach ${c.url}: ${(e as Error).message}. Local projects keep working offline.`); }
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok) throw new HttpError(res.status === 401 ? 401 : res.status, String(data.error ?? `request failed (${res.status})`), data.error ? undefined : data);
    return data;
  };
  r.get("/api/desktop/connection", () => { const c = connection(); return { connected: !!c, url: c?.url ?? null, username: c?.username ?? null, encrypted: c?.encrypted ?? null }; });
  r.post("/api/desktop/connection", async (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const url = String(b.url ?? "").replace(/\/+$/, "");
    const key = String(b.apiKey ?? "").trim();
    if (!/^https:\/\/[\w.-]+(:\d+)?$/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) throw new HttpError(400, "use the https:// address of your OUMUA server (http:// is only allowed for localhost)");
    if (!/^oumua_[\w-]{20,}$/.test(key)) throw new HttpError(400, "paste an OUMUA API key (create one in Account → API keys on the website)");
    let me: { user?: { username?: string } };
    try { const res = await doFetch(`${url}/api/auth/me`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, signal: AbortSignal.timeout(20_000) }); me = await res.json() as typeof me; if (!res.ok) throw new HttpError(401, "that API key was rejected by the server"); }
    catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(503, `can't reach ${url}: ${(e as Error).message}`); }
    if (!me.user?.username) throw new HttpError(401, "that API key was rejected by the server");
    const c: Connection = { url, username: me.user.username, key: box.available ? box.seal(key) : key, encrypted: box.available, connectedAt: new Date().toISOString() };
    writeJson("connection.json", c);
    return { connected: true, url, username: c.username, encrypted: c.encrypted };
  });
  r.delete("/api/desktop/connection", () => { try { fs.rmSync(dataFile("connection.json")); } catch { /* not connected */ } return { ok: true }; });
  // AI assistant and API keys go to the connected account (same request/response shapes as the web).
  r.get("/api/assist/status", async () => ai.status().connected ? { model: { provider: ai.status().provider, model: ai.status().model }, problem: null, mock: false, own: true, actions: ASSIST_ACTIONS } : connection() ? remoteCall("GET", "/api/assist/status") : { model: null, mock: false, usedTokens24h: 0, dailyTokenLimit: 0, actions: [], connected: false, problem: "Connect Studio to your OUMUA account to use the AI assistant (Account → Connect). Everything else works offline." });
  r.post("/api/assist", async (ctx) => {
    if (!ai.status().connected) return remoteCall("POST", "/api/assist", ctx.body ?? {});
    const { action, req } = assistRequest((ctx.body ?? {}) as Record<string, unknown>);
    const { response, model } = await ai.ask(req, 180_000); // local models can be slow
    const { explanation, edits } = assistAnswer(action, response);
    return { explanation, edits, model, mock: false, usage: response.usage, note: edits.length ? "Proposed changes are not applied until you approve them." : undefined };
  });
  r.get("/api/keys", async () => remoteCall("GET", "/api/keys"));
  // Cloud: an allow-listed pass-through to the account's /api/cloud endpoints, plus deploy-from-disk.
  for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE"]) r.add(m, "/api/remote/cloud/:rest*", async (ctx) => remoteCall(m, `/api/cloud/${ctx.params.rest.split("/").map(encodeURIComponent).join("/")}${ctx.query.size ? `?${ctx.query}` : ""}`, m === "GET" ? undefined : ctx.body ?? {}));
  r.get("/api/remote/cloud", async () => remoteCall("GET", "/api/cloud/apps"));
  r.post("/api/projects/:id/deploy", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const appName = String((ctx.body as Record<string, unknown>)?.app ?? "");
    if (!/^[a-z][a-z0-9-]{1,38}$/.test(appName)) throw new HttpError(400, "choose a Cloud app name (lowercase letters, digits, dashes)");
    const files = filesOf(root); // packages are resolved by the server from oumua.lock
    const apps = await remoteCall("GET", "/api/cloud/apps") as { apps: { name: string }[] };
    if (!apps.apps.some((a) => a.name === appName)) await remoteCall("POST", "/api/cloud/apps", { name: appName });
    return remoteCall("POST", `/api/cloud/apps/${appName}/deploy`, { files, client: "studio-desktop" });
  });

  // ---------- project sync with the account (explicit push/pull with conflict detection) ----------
  const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
  const syncState = (id: string) => readJson<{ remoteId: string | null; base: Record<string, string> }>(path.join("sync", `${id}.json`), { remoteId: null, base: {} });
  r.get("/api/projects/:id/sync", (ctx) => { rootOf(ctx.params.id); const s = syncState(ctx.params.id); return { linked: !!s.remoteId, remoteId: s.remoteId, lastSyncedFiles: Object.keys(s.base).length }; });
  r.post("/api/projects/:id/sync/push", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const local = filesOf(root);
    const s = syncState(ctx.params.id);
    if (!s.remoteId) {
      const v = projectView(ctx.params.id, root);
      const created = await remoteCall("POST", "/api/projects/import", { format: "oumua-project@1", name: v.name, files: local }) as { project: { id: string } };
      writeJson(path.join("sync", `${ctx.params.id}.json`), { remoteId: created.project.id, base: Object.fromEntries(Object.entries(local).map(([p, c]) => [p, hash(c)])) });
      return { ok: true, created: true, remoteId: created.project.id, uploaded: Object.keys(local).length, deleted: 0 };
    }
    const remote = (await remoteCall("GET", `/api/projects/${s.remoteId}/export`) as { files: Record<string, string> }).files;
    const conflicts = Object.keys({ ...remote, ...s.base }).filter((p) => (remote[p] === undefined ? undefined : hash(remote[p])) !== s.base[p] && (local[p] === undefined ? undefined : hash(local[p])) !== s.base[p] && local[p] !== remote[p]);
    if (conflicts.length && (ctx.body as Record<string, unknown>)?.force !== true) throw new HttpError(409, "the project changed in your account since the last sync; pull first or push with force", { conflicts });
    let uploaded = 0, deleted = 0;
    for (const [p, c] of Object.entries(local)) if (remote[p] !== c) { await remoteCall("PUT", `/api/projects/${s.remoteId}/files/${p.split("/").map(encodeURIComponent).join("/")}`, { content: c }); uploaded++; }
    for (const p of Object.keys(remote)) if (local[p] === undefined) { await remoteCall("DELETE", `/api/projects/${s.remoteId}/files/${p.split("/").map(encodeURIComponent).join("/")}`); deleted++; }
    writeJson(path.join("sync", `${ctx.params.id}.json`), { remoteId: s.remoteId, base: Object.fromEntries(Object.entries(local).map(([p, c]) => [p, hash(c)])) });
    return { ok: true, uploaded, deleted };
  });
  r.post("/api/projects/:id/sync/pull", async (ctx) => {
    const root = rootOf(ctx.params.id);
    const s = syncState(ctx.params.id);
    if (!s.remoteId) throw new HttpError(409, "push this project once to link it with your account");
    const local = filesOf(root);
    const remote = (await remoteCall("GET", `/api/projects/${s.remoteId}/export`) as { files: Record<string, string> }).files;
    const conflicts = Object.keys({ ...local, ...remote }).filter((p) => local[p] !== remote[p] && (local[p] === undefined ? undefined : hash(local[p])) !== s.base[p] && (remote[p] === undefined ? undefined : hash(remote[p])) !== s.base[p]);
    if (conflicts.length && (ctx.body as Record<string, unknown>)?.force !== true) throw new HttpError(409, "both copies changed since the last sync", { conflicts });
    let written = 0, deleted = 0;
    for (const [p, c] of Object.entries(remote)) if (local[p] !== c) { const { abs } = inside(root, p); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, c); written++; }
    for (const p of Object.keys(local)) if (remote[p] === undefined && s.base[p] !== undefined) { fs.rmSync(inside(root, p).abs); deleted++; }
    writeJson(path.join("sync", `${ctx.params.id}.json`), { remoteId: s.remoteId, base: Object.fromEntries(Object.entries(remote).map(([p, c]) => [p, hash(c)])) });
    return { ok: true, written, deleted };
  });

  // ---------- updates: compares this version with the published release manifest ----------
  r.get("/api/desktop/update", async () => {
    const manifest = settings().updateManifest ?? (connection() ? `${connection()!.url}/api/downloads/manifest` : null);
    try {
      if (!manifest) {
        const res = await doFetch(RELEASES, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const tag = /^v(\d+\.\d+\.\d+)$/.exec(String((await res.json() as { tag_name?: unknown }).tag_name))?.[1];
        if (!tag) throw new Error("no release found");
        return { current: VERSION, checked: true, latest: tag, updateAvailable: cmpVersion(tag, VERSION) > 0, notes: "", downloadPage: "https://oumua-lang.vercel.app/#download" };
      }
      const res = await doFetch(manifest, { signal: AbortSignal.timeout(15_000) });
      const m = await res.json() as { latest?: string; releases?: { version: string; notes?: string; date?: string }[] };
      const latest = m.latest ?? m.releases?.[0]?.version ?? null;
      const newer = !!latest && cmpVersion(latest, VERSION) > 0;
      return { current: VERSION, checked: true, latest, updateAvailable: newer, notes: m.releases?.find((x) => x.version === latest)?.notes ?? "", downloadPage: manifest.endsWith("/api/downloads/manifest") ? manifest.replace(/\/api\/downloads\/manifest$/, "/downloads/") : manifest.replace(/manifest\.json$/, "") };
    } catch (e) { return { current: VERSION, checked: false, reason: `couldn't check for updates: ${(e as Error).message}` }; }
  });

  // ---------- HTTP plumbing ----------
  const allowedHost = (h: string | undefined) => h === `127.0.0.1:${port}` || h === `localhost:${port}`;
  const server = http.createServer(async (req, res) => {
    securityHeaders(res);
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (!allowedHost(req.headers.host)) throw new HttpError(421, "wrong host");
      const cookieOk = parseCookies(req.headers.cookie)[COOKIE] === token;
      const headerOk = req.headers["x-oumua-local"] === token;
      if (url.pathname === "/desktop-auth") {
        const t = url.searchParams.get("token") ?? "";
        if (t.length !== token.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token))) throw new HttpError(403, "invalid desktop token");
        res.writeHead(302, { "set-cookie": `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict`, location: url.searchParams.get("next")?.startsWith("/") ? url.searchParams.get("next")! : "/studio/" });
        res.end(); return;
      }
      if (!url.pathname.startsWith("/api/")) {
        if (!cookieOk && !headerOk) throw new HttpError(403, "open OUMUA Studio from the desktop app");
        if (url.pathname.startsWith("/lib/") && url.pathname.endsWith(".js") && serveStatic(res, path.join(REPO, "dist", "src"), url.pathname.slice(5))) return;
        const mounts: [string, string][] = [["/ds/", "design-system"], ["/vendor/", "vendor"], ["/studio", "studio"], ["/docs", "hub/docs"]];
        for (const [prefix, dir] of mounts) if (url.pathname === prefix.replace(/\/$/, "") || url.pathname.startsWith(prefix.endsWith("/") ? prefix : prefix + "/")) { if (serveStatic(res, path.join(webRoot, dir), url.pathname.slice(prefix.replace(/\/$/, "").length) || "/")) return; }
        if (url.pathname === "/" || url.pathname === "/favicon.ico") { res.writeHead(302, { location: url.pathname === "/" ? "/studio/" : "/ds/favicon.svg" }); res.end(); return; }
        throw new HttpError(404, "not found");
      }
      if (!cookieOk && !headerOk) throw new HttpError(401, "missing desktop token");
      if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-oumua-csrf"] !== "1") throw new HttpError(403, "missing CSRF header (x-oumua-csrf)");
      const m = r.match(req.method ?? "GET", url.pathname);
      if (m === "method") throw new HttpError(405, "method not allowed");
      if (!m) throw new HttpError(404, "no such API endpoint");
      const ctx: Ctx = { req, res, method: req.method ?? "GET", path: url.pathname, params: m.params, query: url.searchParams, ip: "127.0.0.1", body: undefined };
      if (req.method !== "GET") { const buf = await readBody(req, 20 * 1024 * 1024); if (buf.length) { try { ctx.body = JSON.parse(buf.toString("utf8")); } catch { throw new HttpError(400, "invalid JSON body"); } } }
      const out = await m.route.handler(ctx);
      if (!res.headersSent) send(res, req.method === "POST" && (out as { created?: boolean })?.created ? 201 : 200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { error: e.message, ...(e.data ?? {}) });
      else { console.error("[oumua-desktop] error:", e); send(res, 500, { error: (e as Error).message || "internal error" }); }
    }
  });
  await new Promise<void>((ok) => server.listen(o.port ?? 0, "127.0.0.1", () => ok()));
  port = (server.address() as { port: number }).port;
  return {
    port, token, url: `http://127.0.0.1:${port}`, authUrl: `http://127.0.0.1:${port}/desktop-auth?token=${token}`, sandbox,
    close: async () => { for (const t of terms.values()) t.child.kill("SIGKILL"); for (const h of runner.runs.values()) h.stop(); server.closeAllConnections(); await new Promise<void>((ok) => server.close(() => ok())); },
  };
}

export function cmpVersion(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x)), pb = b.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}
