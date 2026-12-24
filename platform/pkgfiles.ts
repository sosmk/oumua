// Server-side package resolution for projects stored on the platform (Studio runs, Cloud builds).
// Same rules as the CLI: semver ranges, one version per package, lockfile with sha256 integrity,
// no install scripts (archives only contain source and docs). Access rules (private, paid) apply.
import { unpack, integrityOf } from "../src/pkg/archive.js";
import { maxSatisfying, satisfies, isValidRange, compareStr } from "../src/pkg/semver.js";
import { parseToml } from "../src/project.js";
import type { App } from "./app.js";
import { HttpError } from "./http.js";

interface LockEntry { version: string; integrity: string; resolved: string; dependencies: Record<string, string> }
export interface Lockfile { lockfileVersion: 1; packages: Record<string, LockEntry> }

export function createPackageResolver(app: App) {
  const { db } = app;

  const canUse = (name: string, userId?: string) => {
    const p = db.get<{ visibility: string; status: string; owner_org_id: string | null }>("SELECT visibility, status, owner_org_id FROM packages WHERE name = ?", name);
    if (!p || p.status !== "active") return false;
    if (p.visibility === "private") {
      const maint = !!userId && !!db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ?", name, userId);
      if (!maint && !(p.owner_org_id && app.orgRole(p.owner_org_id, userId))) return false;
    }
    return !app.hooks.canDownload || app.hooks.canDownload(name, userId);
  };
  const versions = (name: string) => db.all<{ version: string; integrity: string; manifest_json: string; yanked_at: string | null }>("SELECT version, integrity, manifest_json, yanked_at FROM package_versions WHERE package_name = ?", name);

  const depsOf = (files: Record<string, string>): Record<string, string> => {
    if (!files["oumua.toml"]) return {};
    const deps: Record<string, string> = {};
    for (const [k, v] of Object.entries(parseToml(files["oumua.toml"]).dependencies ?? {})) {
      if (typeof v !== "string" || v.startsWith("path:")) throw new HttpError(400, `dependency '${k}' must be a registry version range on the platform (local path dependencies only work with the CLI)`);
      deps[k] = v;
    }
    return deps;
  };

  /** Resolves the project's dependencies (preferring versions already locked) into a new lockfile. */
  function resolve(files: Record<string, string>, userId: string | undefined, extra: Record<string, string> = {}): Lockfile {
    const root = { ...depsOf(files), ...extra };
    let lock: Lockfile | undefined;
    try { lock = files["oumua.lock"] ? JSON.parse(files["oumua.lock"]) : undefined; } catch { lock = undefined; }
    let picks = new Map<string, LockEntry>();
    for (let round = 0; round < 25; round++) {
      const cons = new Map<string, { range: string; by: string }[]>();
      const add = (n: string, r: string, by: string) => { const l = cons.get(n) ?? []; l.push({ range: r, by }); cons.set(n, l); };
      for (const [n, r] of Object.entries(root)) add(n, r, "your project");
      for (const [n, p] of picks) for (const [d, r] of Object.entries(p.dependencies)) add(d, r, `${n}@${p.version}`);
      const next = new Map<string, LockEntry>();
      for (const [name, cs] of cons) {
        for (const c of cs) if (!isValidRange(c.range)) throw new HttpError(400, `${c.by} has an invalid range for ${name}: '${c.range}'`);
        if (!canUse(name, userId)) throw new HttpError(404, `package '${name}' was not found (or you don't have access to it)`);
        const vs = versions(name);
        const ok = (v: string) => cs.every((c) => satisfies(v, c.range));
        const locked = lock?.packages[name];
        let chosen = locked && vs.some((v) => v.version === locked.version) && ok(locked.version) ? locked.version : null;
        if (!chosen) chosen = maxSatisfying(vs.filter((v) => !v.yanked_at).map((v) => v.version).filter(ok), "*") ?? null;
        if (!chosen) throw new HttpError(409, `cannot find a version of '${name}' that satisfies every requirement:\n${cs.map((c) => `  ${c.by} requires ${name} ${c.range}`).join("\n")}\n  available: ${vs.filter((v) => !v.yanked_at).map((v) => v.version).sort(compareStr).join(", ") || "none"}`);
        const v = vs.find((x) => x.version === chosen)!;
        next.set(name, { version: v.version, integrity: v.integrity, resolved: `registry:${name}@${v.version}`, dependencies: JSON.parse(v.manifest_json).dependencies ?? {} });
      }
      const same = next.size === picks.size && [...next].every(([n, p]) => picks.get(n)?.version === p.version);
      picks = next;
      if (same) break;
    }
    const packages: Record<string, LockEntry> = {};
    for (const n of [...picks.keys()].sort()) packages[n] = picks.get(n)!;
    return { lockfileVersion: 1, packages };
  }

  /** Returns `files` plus oumua_modules/<pkg>/... for every locked package, after verifying integrity. */
  function attach(files: Record<string, string>, userId: string | undefined, log: (s: string) => void = () => {}): Record<string, string> {
    const deps = depsOf(files);
    if (!Object.keys(deps).length) return files;
    if (!files["oumua.lock"]) throw new HttpError(400, "this project declares dependencies but has no oumua.lock; add packages from Studio (Packages panel) or run 'oumua install' and include oumua.lock");
    let lock: Lockfile;
    try { lock = JSON.parse(files["oumua.lock"]); } catch { throw new HttpError(400, "oumua.lock is not valid JSON"); }
    for (const d of Object.keys(deps)) if (!lock.packages?.[d]) throw new HttpError(400, `oumua.lock is out of date: '${d}' is missing; update the lockfile`);
    const out = Object.fromEntries(Object.entries(files).filter(([p]) => !p.startsWith("oumua_modules/")));
    for (const [name, e] of Object.entries(lock.packages)) {
      if (!canUse(name, userId)) throw new HttpError(403, `you don't have access to '${name}'`);
      const row = db.get<{ archive: Uint8Array; integrity: string }>("SELECT archive, integrity FROM package_versions WHERE package_name = ? AND version = ?", name, e.version);
      if (!row) throw new HttpError(404, `${name}@${e.version} from oumua.lock no longer exists`);
      const buf = Buffer.from(row.archive);
      if (integrityOf(buf) !== e.integrity || row.integrity !== e.integrity) throw new HttpError(409, `integrity check failed for ${name}@${e.version}: the lockfile does not match the registry`);
      for (const [p, c] of Object.entries(unpack(buf))) out[`oumua_modules/${name}/${p}`] = c;
      log(`  ${name}@${e.version} (${e.integrity.slice(0, 19)}…) verified`);
    }
    return out;
  }

  return { resolve, attach, depsOf };
}
export type PackageResolver = ReturnType<typeof createPackageResolver>;

/** Studio "Packages" panel: add/remove registry dependencies of a platform project (writes oumua.toml + oumua.lock). */
export function registerProjectPackageRoutes(app: App, resolver: PackageResolver, readFiles: (ctx: import("./http.js").Ctx, id: string) => { project: { id: string; slug: string }; files: Record<string, string>; access: string }) {
  const { router: r, db } = app;
  const write = (projectId: string, files: Record<string, string>) => {
    const t = new Date().toISOString();
    db.tx(() => {
      for (const [p, c] of Object.entries(files)) db.run("INSERT INTO project_files (project_id, path, content, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at", projectId, p, c, t);
      db.run("UPDATE projects SET updated_at = ? WHERE id = ?", t, projectId);
    });
  };
  const load = (ctx: import("./http.js").Ctx) => {
    const p = readFiles(ctx, ctx.params.id);
    if (p.access !== "write" && p.access !== "admin") throw new HttpError(403, "you can't change this project");
    if (!p.files["oumua.toml"]) throw new HttpError(400, "this project has no oumua.toml");
    return p;
  };

  r.get("/api/projects/:id/dependencies", (ctx) => {
    const p = readFiles(ctx, ctx.params.id);
    let lock: Lockfile | null = null;
    try { lock = p.files["oumua.lock"] ? JSON.parse(p.files["oumua.lock"]) : null; } catch { lock = null; }
    return { dependencies: resolver.depsOf(p.files), locked: lock?.packages ?? {} };
  });

  /** Installed package sources for the editor's language service (from oumua.lock, integrity-checked). */
  r.get("/api/projects/:id/package-files", (ctx) => {
    const p = readFiles(ctx, ctx.params.id);
    const all = resolver.attach(p.files, ctx.user?.id);
    return { files: Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith("oumua_modules/"))) };
  });

  r.post("/api/projects/:id/dependencies", async (ctx) => {
    const u = app.requireUser(ctx);
    const p = load(ctx);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(name)) throw new HttpError(400, "invalid package name");
    let range = typeof b.range === "string" && b.range.trim() ? b.range.trim() : "";
    if (!range) {
      const latest = db.all<{ version: string }>("SELECT version FROM package_versions WHERE package_name = ? AND yanked_at IS NULL", name).map((v) => v.version).sort(compareStr).pop();
      if (!latest) throw new HttpError(404, `package '${name}' was not found`);
      range = `^${latest}`;
    }
    const lock = resolver.resolve(p.files, u.id, { [name]: range });
    const toml = (await import("../src/pkg/manager.js")).withDependency(p.files["oumua.toml"], name, range);
    write(p.project.id, { "oumua.toml": toml, "oumua.lock": JSON.stringify(lock, null, 2) + "\n" });
    app.audit(ctx, "project.dependency_add", `${name} ${range}`, {}, { projectId: p.project.id });
    return { ok: true, range, locked: lock.packages };
  });

  r.delete("/api/projects/:id/dependencies/:name", async (ctx) => {
    const u = app.requireUser(ctx);
    const p = load(ctx);
    const toml = (await import("../src/pkg/manager.js")).withDependency(p.files["oumua.toml"], ctx.params.name, null);
    const lock = resolver.resolve({ ...p.files, "oumua.toml": toml }, u.id);
    write(p.project.id, { "oumua.toml": toml, "oumua.lock": JSON.stringify(lock, null, 2) + "\n" });
    app.audit(ctx, "project.dependency_remove", ctx.params.name, {}, { projectId: p.project.id });
    return { ok: true, locked: lock.packages };
  });
}
