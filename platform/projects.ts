// Projects and their files, with server-side access control on every operation.
import { App, str, validName } from "./app.js";
import { now, Row } from "./db.js";
import { Ctx, HttpError } from "./http.js";

export interface ProjectRow { id: string; owner_user_id: string | null; owner_org_id: string | null; slug: string; name: string; description: string; visibility: string; forked_from: string | null; created_at: string; updated_at: string }
export type Access = "none" | "read" | "write" | "admin";

const MAX_FILES = 300, MAX_FILE = 1_000_000, MAX_TOTAL = 8_000_000;

export { validPath, TEMPLATES } from "./templates.js";
import { validPath, TEMPLATES } from "./templates.js";

export function registerProjectRoutes(app: App) {
  const { router: r, db } = app;

  const access = (p: ProjectRow, ctx: Ctx): Access => {
    const uid = ctx.user?.id;
    let a: Access = "none";
    if (p.owner_user_id && uid === p.owner_user_id) a = "admin";
    else if (p.owner_org_id && uid) {
      const role = app.orgRole(p.owner_org_id, uid);
      a = role === "owner" || role === "admin" ? "admin" : role === "member" ? "write" : role === "viewer" ? "read" : "none";
    }
    if (a === "none" && (p.visibility === "public" || p.visibility === "unlisted")) a = "read";
    return a;
  };
  const RANK: Record<Access, number> = { none: 0, read: 1, write: 2, admin: 3 };
  const load = (ctx: Ctx, need: Access): ProjectRow => {
    const p = db.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", ctx.params.id);
    const a = p ? access(p, ctx) : "none";
    if (!p || a === "none") throw new HttpError(404, "project not found");
    if (RANK[a] < RANK[need]) throw new HttpError(ctx.user ? 403 : 401, need === "admin" ? "only project admins can do that" : "you have read-only access to this project");
    return p;
  };
  const view = (p: ProjectRow, ctx: Ctx) => {
    const owner = p.owner_user_id
      ? { kind: "user", name: db.get<{ username: string }>("SELECT username FROM users WHERE id = ?", p.owner_user_id)?.username }
      : { kind: "org", name: db.get<{ slug: string }>("SELECT slug FROM orgs WHERE id = ?", p.owner_org_id)?.slug };
    return { id: p.id, slug: p.slug, name: p.name, description: p.description, visibility: p.visibility, owner, forkedFrom: p.forked_from, createdAt: p.created_at, updatedAt: p.updated_at, access: access(p, ctx) };
  };
  const totalSize = (projectId: string) => Number(db.get<{ n: number }>("SELECT COALESCE(SUM(LENGTH(content)), 0) AS n FROM project_files WHERE project_id = ?", projectId)!.n);
  const fileCount = (projectId: string) => Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM project_files WHERE project_id = ?", projectId)!.n);

  const create = (ctx: Ctx, opts: { name: string; slug?: string; description?: string; visibility?: string; org?: string; files: Record<string, string>; forkedFrom?: string }) => {
    const u = app.requireUser(ctx);
    const slug = validName((opts.slug || opts.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")).slice(0, 39), "project slug");
    const visibility = opts.visibility || "private";
    if (!["private", "unlisted", "public"].includes(visibility)) throw new HttpError(400, "visibility must be private, unlisted or public");
    let ownerUser: string | null = u.id, ownerOrg: string | null = null;
    if (opts.org) {
      const o = db.get<{ id: string }>("SELECT id FROM orgs WHERE slug = ?", opts.org);
      if (!o) throw new HttpError(404, "organization not found");
      app.requireOrgRole(o.id, ctx, "member");
      ownerUser = null; ownerOrg = o.id;
    }
    const clash = ownerUser ? db.get("SELECT 1 FROM projects WHERE owner_user_id = ? AND slug = ?", ownerUser, slug) : db.get("SELECT 1 FROM projects WHERE owner_org_id = ? AND slug = ?", ownerOrg, slug);
    if (clash) throw new HttpError(409, `a project named '${slug}' already exists here`);
    const entries = Object.entries(opts.files);
    if (entries.length > MAX_FILES) throw new HttpError(413, `projects are limited to ${MAX_FILES} files`);
    let total = 0;
    for (const [, c] of entries) { if (typeof c !== "string") throw new HttpError(400, "file contents must be strings"); if (c.length > MAX_FILE) throw new HttpError(413, "a file exceeds 1 MB"); total += c.length; }
    if (total > MAX_TOTAL) throw new HttpError(413, "project exceeds 8 MB");
    const id = crypto.randomUUID(), t = now();
    db.tx(() => {
      db.run("INSERT INTO projects (id, owner_user_id, owner_org_id, slug, name, description, visibility, forked_from, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, ownerUser, ownerOrg, slug, opts.name, opts.description ?? "", visibility, opts.forkedFrom ?? null, t, t);
      for (const [p, c] of entries) db.run("INSERT INTO project_files (project_id, path, content, updated_at) VALUES (?, ?, ?, ?)", id, validPath(p), c, t);
    });
    app.audit(ctx, opts.forkedFrom ? "project.fork" : "project.create", slug, { files: entries.length }, { orgId: ownerOrg ?? undefined, projectId: id });
    return db.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id)!;
  };

  r.get("/api/templates", () => ({ templates: Object.entries(TEMPLATES).map(([id, t]) => ({ id, description: t.description, files: Object.keys(t.files) })) }));

  r.get("/api/projects", (ctx) => {
    const u = app.requireUser(ctx);
    const rows = db.all<ProjectRow>(`SELECT p.* FROM projects p WHERE p.owner_user_id = ?
      UNION SELECT p.* FROM projects p JOIN memberships m ON m.org_id = p.owner_org_id WHERE m.user_id = ? ORDER BY updated_at DESC`, u.id, u.id);
    return { projects: rows.map((p) => view(p, ctx)) };
  });

  r.post("/api/projects", (ctx) => {
    app.limiter.check(`project-create:${ctx.user?.id ?? ctx.ip}`, 60, 3600_000);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const name = str(b, "name", { max: 80 });
    let files: Record<string, string>;
    if (b.files && typeof b.files === "object") files = b.files as Record<string, string>;
    else {
      const tpl = TEMPLATES[String(b.template ?? "hello")];
      if (!tpl) throw new HttpError(400, `unknown template '${b.template}'`);
      const slug = String(b.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")).slice(0, 39);
      files = Object.fromEntries(Object.entries(tpl.files).map(([p, c]) => [p, c.replaceAll("{{slug}}", slug).replaceAll("{{name}}", name.replace(/["\\]/g, ""))]));
    }
    const p = create(ctx, { name, slug: str(b, "slug", { optional: true, max: 39 }), description: str(b, "description", { optional: true, max: 500 }), visibility: str(b, "visibility", { optional: true }), org: str(b, "org", { optional: true }), files });
    return { created: true, project: view(p, ctx) };
  });

  r.get("/api/projects/:id", (ctx) => {
    const p = load(ctx, "read");
    return { project: view(p, ctx), files: db.all("SELECT path, LENGTH(content) AS size, updated_at AS updatedAt FROM project_files WHERE project_id = ? ORDER BY path", p.id) };
  });

  r.patch("/api/projects/:id", (ctx) => {
    const p = load(ctx, "admin");
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    if (b.name !== undefined) db.run("UPDATE projects SET name = ? WHERE id = ?", str(b, "name", { max: 80 }), p.id);
    if (b.description !== undefined) db.run("UPDATE projects SET description = ? WHERE id = ?", str(b, "description", { max: 500, optional: true }), p.id);
    if (b.visibility !== undefined) {
      const v = str(b, "visibility");
      if (!["private", "unlisted", "public"].includes(v)) throw new HttpError(400, "invalid visibility");
      db.run("UPDATE projects SET visibility = ? WHERE id = ?", v, p.id);
    }
    db.run("UPDATE projects SET updated_at = ? WHERE id = ?", now(), p.id);
    app.audit(ctx, "project.update", p.slug, b as Record<string, unknown>, { projectId: p.id, orgId: p.owner_org_id ?? undefined });
    return { project: view(db.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", p.id)!, ctx) };
  });

  r.delete("/api/projects/:id", (ctx) => {
    const p = load(ctx, "admin");
    app.audit(ctx, "project.delete", p.slug, {}, { orgId: p.owner_org_id ?? undefined });
    db.run("DELETE FROM projects WHERE id = ?", p.id);
    return { ok: true };
  });

  r.get("/api/projects/:id/files/:path*", (ctx) => {
    const p = load(ctx, "read");
    const f = db.get<Row>("SELECT path, content, updated_at AS updatedAt FROM project_files WHERE project_id = ? AND path = ?", p.id, validPath(ctx.params.path));
    if (!f) throw new HttpError(404, "file not found");
    return f;
  });

  r.put("/api/projects/:id/files/:path*", (ctx) => {
    const p = load(ctx, "write");
    const path = validPath(ctx.params.path);
    const content = (ctx.body as Record<string, unknown>)?.content;
    if (typeof content !== "string") throw new HttpError(400, "content must be a string");
    if (content.length > MAX_FILE) throw new HttpError(413, "file exceeds 1 MB");
    const existing = db.get<{ content: string }>("SELECT content FROM project_files WHERE project_id = ? AND path = ?", p.id, path);
    if (!existing && fileCount(p.id) >= MAX_FILES) throw new HttpError(413, `projects are limited to ${MAX_FILES} files`);
    if (totalSize(p.id) - (existing?.content.length ?? 0) + content.length > MAX_TOTAL) throw new HttpError(413, "project would exceed 8 MB");
    const t = now();
    db.run("INSERT INTO project_files (project_id, path, content, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at", p.id, path, content, t);
    db.run("UPDATE projects SET updated_at = ? WHERE id = ?", t, p.id);
    if (!existing) app.audit(ctx, "file.create", path, {}, { projectId: p.id, orgId: p.owner_org_id ?? undefined });
    return { ok: true, path, updatedAt: t };
  });

  r.delete("/api/projects/:id/files/:path*", (ctx) => {
    const p = load(ctx, "write");
    const path = validPath(ctx.params.path);
    // deleting a folder removes everything beneath it
    const res = db.run("DELETE FROM project_files WHERE project_id = ? AND (path = ? OR path LIKE ? ESCAPE '\\')", p.id, path, path.replace(/[%_\\]/g, (c) => "\\" + c) + "/%");
    if (!Number(res.changes)) throw new HttpError(404, "file not found");
    db.run("UPDATE projects SET updated_at = ? WHERE id = ?", now(), p.id);
    app.audit(ctx, "file.delete", path, { removed: Number(res.changes) }, { projectId: p.id, orgId: p.owner_org_id ?? undefined });
    return { ok: true, removed: Number(res.changes) };
  });

  r.post("/api/projects/:id/rename-file", (ctx) => {
    const p = load(ctx, "write");
    const from = validPath((ctx.body as Record<string, unknown>)?.from), to = validPath((ctx.body as Record<string, unknown>)?.to);
    if (db.get("SELECT 1 FROM project_files WHERE project_id = ? AND path = ?", p.id, to)) throw new HttpError(409, `'${to}' already exists`);
    const res = db.run("UPDATE project_files SET path = ?, updated_at = ? WHERE project_id = ? AND path = ?", to, now(), p.id, from);
    if (!Number(res.changes)) throw new HttpError(404, "file not found");
    app.audit(ctx, "file.rename", `${from} -> ${to}`, {}, { projectId: p.id });
    return { ok: true };
  });

  r.get("/api/projects/:id/export", (ctx) => {
    const p = load(ctx, "read");
    const files: Record<string, string> = {};
    for (const f of db.all<{ path: string; content: string }>("SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path", p.id)) files[f.path] = f.content;
    return { format: "oumua-project@1", name: p.name, description: p.description, files };
  });

  r.post("/api/projects/import", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    if (b.format !== "oumua-project@1" || !b.files || typeof b.files !== "object") throw new HttpError(400, "expected an OUMUA project export (format oumua-project@1)");
    const p = create(ctx, { name: str(b, "name", { max: 80 }), slug: str(b, "slug", { optional: true, max: 39 }), description: str(b, "description", { optional: true, max: 500 }), files: b.files as Record<string, string>, visibility: "private" });
    return { created: true, project: view(p, ctx) };
  });

  r.post("/api/projects/:id/fork", (ctx) => {
    const src = load(ctx, "read");
    const files: Record<string, string> = {};
    for (const f of db.all<{ path: string; content: string }>("SELECT path, content FROM project_files WHERE project_id = ?", src.id)) files[f.path] = f.content;
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const p = create(ctx, { name: str(b, "name", { optional: true, max: 80 }) || src.name, slug: str(b, "slug", { optional: true, max: 39 }) || `${src.slug}-fork-${Math.random().toString(36).slice(2, 6)}`.slice(0, 39), description: src.description, files, forkedFrom: src.id });
    return { created: true, project: view(p, ctx) };
  });

  r.get("/api/projects/:id/activity", (ctx) => {
    const p = load(ctx, "write");
    return { activity: db.all("SELECT a.id, u.username AS actor, a.action, a.target, a.created_at AS createdAt FROM activity a LEFT JOIN users u ON u.id = a.actor_id WHERE a.project_id = ? ORDER BY a.id DESC LIMIT 200", p.id) };
  });

  /** All files of a project the caller can read (used by the runner and language service). */
  return {
    readFiles(ctx: Ctx, projectId: string): { project: ProjectRow; files: Record<string, string>; access: Access } {
      const p = load({ ...ctx, params: { id: projectId } }, "read");
      const files: Record<string, string> = {};
      for (const f of db.all<{ path: string; content: string }>("SELECT path, content FROM project_files WHERE project_id = ?", p.id)) files[f.path] = f.content;
      return { project: p, files, access: access(p, ctx) };
    },
    /** Creates a private project for the caller, picking a free slug (templates, Playground saves). */
    createFrom(ctx: Ctx, name: string, files: Record<string, string>, opts: { visibility?: string; forkedFrom?: string } = {}): ProjectRow {
      const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project").slice(0, 32);
      for (let i = 1; i < 50; i++) {
        const slug = i === 1 ? base : `${base}-${i}`;
        if (db.get("SELECT 1 FROM projects WHERE owner_user_id = ? AND slug = ?", ctx.user!.id, slug)) continue;
        return create(ctx, { name, slug, files, visibility: opts.visibility, forkedFrom: opts.forkedFrom });
      }
      throw new HttpError(409, "pick a different project name");
    },
  };
}
