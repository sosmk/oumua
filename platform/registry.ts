// OUMUA package registry: publishing, immutable versions, metadata, downloads, maintainers,
// private packages, yanking/deprecation, abuse reports and moderation. Shares the platform database
// with the Marketplace. Uploaded archives are validated but never executed.
import { ArchiveError, integrityOf, MAX_ARCHIVE_BYTES, unpack } from "../src/pkg/archive.js";
import { compareStr, isValidRange, isValidVersion } from "../src/pkg/semver.js";
import { parseToml } from "../src/project.js";
import { App, str } from "./app.js";
import { now } from "./db.js";
import { Ctx, HttpError, send } from "./http.js";

const PKG_NAME = /^[a-z][a-z0-9-]{1,63}$/;
const RESERVED = new Set(["oumua", "std", "core", "admin", "registry", "marketplace"]);

interface PkgRow { name: string; description: string; visibility: string; owner_org_id: string | null; status: string; created_at: string; updated_at: string }

/** Content checks run on every upload. A hook for external malware scanning can be added here. */
export function scanPackage(files: Record<string, string>): string[] {
  const findings: string[] = [];
  for (const [p, c] of Object.entries(files)) {
    if (c.length > 1_000_000) findings.push(`${p}: file larger than 1 MB`);
    if (/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(c)) findings.push(`${p}: contains a private key`);
    if (/\b(sk-[A-Za-z0-9]{20,}|oumua_[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16})\b/.test(c)) findings.push(`${p}: appears to contain an API key`);
  }
  return findings;
}

export const CATEGORIES: Record<string, string> = {
  library: "Libraries", extension: "Extensions", tool: "Developer tools", "ai-agent": "AI agents", "ai-tool": "AI tools",
  integration: "Integrations", template: "Templates", starter: "Starter projects", "ui-component": "UI components",
};

/** Marketplace listing fields from [package] in oumua.toml (category, keywords, license, repository, homepage). */
export function listingFromManifest(pkg: Record<string, unknown>) {
  const category = typeof pkg.category === "string" ? pkg.category : "library";
  if (!(category in CATEGORIES)) throw new HttpError(400, `unknown category '${category}' (use one of: ${Object.keys(CATEGORIES).join(", ")})`);
  const kw = Array.isArray(pkg.keywords) ? pkg.keywords : [];
  if (kw.length > 10 || kw.some((k) => typeof k !== "string" || !/^[a-z0-9-]{1,30}$/.test(k))) throw new HttpError(400, "keywords must be up to 10 lowercase words (letters, digits, '-')");
  const url = (v: unknown, label: string) => {
    if (v === undefined || v === "") return "";
    if (typeof v !== "string" || !/^https:\/\/[^\s"<>]{3,300}$/.test(v)) throw new HttpError(400, `${label} must be an https:// URL`);
    return v;
  };
  const license = typeof pkg.license === "string" ? pkg.license.slice(0, 64) : "";
  return { category, keywords: (kw as string[]).join(" "), license, repository: url(pkg.repository, "repository"), homepage: url(pkg.homepage, "homepage") };
}

export function registerRegistryRoutes(app: App) {
  const { router: r, db } = app;

  const isMaintainer = (name: string, userId?: string) => !!userId && !!db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ?", name, userId);
  const canRead = (p: PkgRow, ctx: Ctx) => {
    if (p.status === "suspended" && !["owner", "admin", "moderator"].includes(ctx.user?.platform_role ?? "") && !isMaintainer(p.name, ctx.user?.id)) return false;
    if (p.visibility === "public") return true;
    if (isMaintainer(p.name, ctx.user?.id)) return true;
    return !!(p.owner_org_id && app.orgRole(p.owner_org_id, ctx.user?.id));
  };
  const load = (ctx: Ctx, name = ctx.params.name): PkgRow => {
    const p = db.get<PkgRow>("SELECT * FROM packages WHERE name = ?", name);
    if (!p || !canRead(p, ctx)) throw new HttpError(404, `package '${name}' not found`);
    return p;
  };
  const requireMaintainer = (ctx: Ctx, p: PkgRow) => {
    const u = app.requireUser(ctx);
    if (!isMaintainer(p.name, u.id) && !(p.owner_org_id && ["owner", "admin"].includes(app.orgRole(p.owner_org_id, u.id) ?? ""))) throw new HttpError(403, "only package maintainers can do that");
    return u;
  };
  const versionsOf = (name: string) => db.all<{ version: string; integrity: string; size: number; manifest_json: string; published_at: string; deprecated: string | null; yanked_at: string | null; publisher: string | null }>(
    "SELECT v.version, v.integrity, v.size, v.manifest_json, v.published_at, v.deprecated, v.yanked_at, u.username AS publisher FROM package_versions v LEFT JOIN users u ON u.id = v.published_by WHERE v.package_name = ?", name)
    .sort((a, b) => compareStr(a.version, b.version));

  r.get("/api/registry/search", (ctx) => {
    const q = (ctx.query.get("q") ?? "").trim().toLowerCase().slice(0, 100);
    const like = `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
    const rows = db.all<PkgRow & { downloads: number }>(`SELECT p.*, COALESCE((SELECT SUM(count) FROM package_downloads d WHERE d.package_name = p.name), 0) AS downloads FROM packages p
      WHERE p.status = 'active' AND p.visibility = 'public' AND (p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\') ORDER BY (p.name = ?) DESC, downloads DESC, p.name LIMIT 50`, like, like, q);
    return { packages: rows.map((p) => { const vs = versionsOf(p.name).filter((v) => !v.yanked_at); return { name: p.name, description: p.description, latest: vs[vs.length - 1]?.version ?? null, downloads: Number(p.downloads), updatedAt: p.updated_at }; }) };
  });

  r.get("/api/registry/packages/:name", (ctx) => {
    const p = load(ctx);
    const versions: Record<string, unknown> = {};
    for (const v of versionsOf(p.name)) {
      const m = JSON.parse(v.manifest_json) as { dependencies?: Record<string, string>; entry?: string };
      versions[v.version] = { integrity: v.integrity, size: v.size, dependencies: m.dependencies ?? {}, entry: m.entry, publishedAt: v.published_at, publisher: v.publisher, deprecated: v.deprecated, yanked: !!v.yanked_at };
    }
    const live = Object.entries(versions).filter(([, v]) => !(v as { yanked: boolean }).yanked).map(([k]) => k);
    const readme = db.get<{ readme: string }>("SELECT readme FROM package_versions WHERE package_name = ? ORDER BY published_at DESC LIMIT 1", p.name)?.readme ?? "";
    const maintainers = db.all<{ username: string }>("SELECT u.username FROM package_maintainers m JOIN users u ON u.id = m.user_id WHERE m.package_name = ? ORDER BY m.role, u.username", p.name).map((m) => m.username);
    const downloads = Number(db.get<{ n: number }>("SELECT COALESCE(SUM(count), 0) AS n FROM package_downloads WHERE package_name = ?", p.name)!.n);
    return { name: p.name, description: p.description, visibility: p.visibility, status: p.status, latest: live.sort(compareStr).pop() ?? null, versions, readme, maintainers, downloads };
  });

  r.get("/api/registry/packages/:name/:version/archive", (ctx) => {
    const p = load(ctx);
    const v = db.get<{ archive: Uint8Array; integrity: string }>("SELECT archive, integrity FROM package_versions WHERE package_name = ? AND version = ?", p.name, ctx.params.version);
    if (!v) throw new HttpError(404, `version ${ctx.params.version} of '${p.name}' not found`);
    if (app.hooks.canDownload && !app.hooks.canDownload(p.name, ctx.user?.id)) throw new HttpError(402, `'${p.name}' is a paid package: purchase it on the Marketplace, then install with your API key (oumua login)`);
    db.run("INSERT INTO package_downloads (package_name, version, day, count) VALUES (?, ?, ?, 1) ON CONFLICT(package_name, version, day) DO UPDATE SET count = count + 1", p.name, ctx.params.version, now().slice(0, 10));
    app.metric("package_install", ctx.user?.id ?? "");
    send(ctx.res, 200, Buffer.from(v.archive), { "content-type": "application/gzip", "x-oumua-integrity": v.integrity, "cache-control": "public, max-age=31536000, immutable" });
  });

  r.put("/api/registry/packages/:name/:version", (ctx) => {
    const u = app.requireVerified(ctx);
    app.limiter.check(`publish:${u.id}`, 30, 3600_000);
    const { name, version } = ctx.params;
    if (!PKG_NAME.test(name) || RESERVED.has(name)) throw new HttpError(400, `invalid package name '${name}' (2–64 lowercase letters, digits or '-', starting with a letter)`);
    if (!isValidVersion(version)) throw new HttpError(400, `invalid version '${version}' (use semantic versioning, e.g. 1.2.3)`);
    const buf = ctx.rawBody ?? Buffer.alloc(0);
    if (!buf.length) throw new HttpError(400, "request body must be the package archive");
    if (buf.length > MAX_ARCHIVE_BYTES) throw new HttpError(413, "package archive exceeds 5 MB");
    const integrity = integrityOf(buf);
    const claimed = ctx.req.headers["x-oumua-integrity"];
    if (claimed && claimed !== integrity) throw new HttpError(400, "integrity mismatch: the archive was corrupted in transit");
    let files: Record<string, string>;
    try { files = unpack(buf); } catch (e) { if (e instanceof ArchiveError) throw new HttpError(400, e.message); throw e; }
    if (!files["oumua.toml"]) throw new HttpError(400, "package is missing oumua.toml");
    let manifest: Record<string, Record<string, unknown>>;
    try { manifest = parseToml(files["oumua.toml"]); } catch (e) { throw new HttpError(400, (e as Error).message); }
    const pkg = manifest.package ?? {};
    if (pkg.name !== name || pkg.version !== version) throw new HttpError(400, `oumua.toml says ${String(pkg.name)}@${String(pkg.version)} but you are publishing ${name}@${version}`);
    const entry = typeof pkg.entry === "string" ? pkg.entry : "src/lib.oum";
    if (!files[entry]) throw new HttpError(400, `the package entry '${entry}' is not included`);
    const deps: Record<string, string> = {};
    for (const [d, range] of Object.entries(manifest.dependencies ?? {})) {
      if (typeof range !== "string" || range.startsWith("path:")) throw new HttpError(400, `dependency '${d}' must be a registry version range (local path dependencies cannot be published)`);
      if (!isValidRange(range)) throw new HttpError(400, `dependency '${d}' has an invalid version range '${range}'`);
      deps[d] = range;
    }
    const findings = scanPackage(files);
    if (findings.length) throw new HttpError(422, "package rejected by content checks", { findings });
    const existing = db.get<PkgRow>("SELECT * FROM packages WHERE name = ?", name);
    let orgId: string | null = null;
    if (existing) {
      if (existing.status === "suspended") throw new HttpError(403, "this package is suspended");
      requireMaintainer(ctx, existing);
      if (db.get("SELECT 1 FROM package_versions WHERE package_name = ? AND version = ?", name, version)) throw new HttpError(409, `${name}@${version} already exists; versions are immutable — publish a new version`);
    } else if (typeof pkg.org === "string") {
      const o = db.get<{ id: string }>("SELECT id FROM orgs WHERE slug = ?", pkg.org);
      if (!o) throw new HttpError(404, `organization '${pkg.org}' not found`);
      app.requireOrgRole(o.id, ctx, "member");
      orgId = o.id;
    }
    const visibility = pkg.private === true ? "private" : "public";
    if (!existing && visibility === "private" && !orgId && app.hooks.planLimits) {
      const limit = app.hooks.planLimits(u.id).privatePackages;
      const owned = Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM packages p JOIN package_maintainers m ON m.package_name = p.name AND m.role = 'owner' WHERE m.user_id = ? AND p.visibility = 'private' AND p.owner_org_id IS NULL", u.id)!.n);
      if (owned >= limit) throw new HttpError(402, `your plan allows ${limit} private package${limit === 1 ? "" : "s"}; publish it publicly, delete one, or upgrade`);
    }
    const listing = listingFromManifest(pkg);
    db.tx(() => {
      if (!existing) {
        db.run("INSERT INTO packages (name, description, visibility, owner_org_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", name, String(pkg.description ?? "").slice(0, 300), visibility, orgId, now(), now());
        db.run("INSERT INTO package_maintainers (package_name, user_id, role) VALUES (?, ?, 'owner')", name, u.id);
      } else db.run("UPDATE packages SET description = ?, updated_at = ? WHERE name = ?", String(pkg.description ?? existing.description).slice(0, 300), now(), name);
      db.run("UPDATE packages SET category = ?, keywords = ?, license = ?, repository = ?, homepage = ? WHERE name = ?", listing.category, listing.keywords, listing.license, listing.repository, listing.homepage, name);
      db.run("INSERT INTO package_versions (package_name, version, integrity, size, manifest_json, readme, archive, published_by, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        name, version, integrity, buf.length, JSON.stringify({ entry, dependencies: deps }), (files["README.md"] ?? "").slice(0, 200_000), buf, u.id, now());
    });
    app.audit(ctx, "package.publish", `${name}@${version}`, { integrity, size: buf.length });
    app.metric("package_publish", u.id);
    return { created: true, name, version, integrity };
  }, { raw: true });

  const setFlag = (ctx: Ctx, action: string, column: "yanked_at" | "deprecated", value: string | null) => {
    const p = load(ctx);
    requireMaintainer(ctx, p);
    const res = db.run(`UPDATE package_versions SET ${column} = ? WHERE package_name = ? AND version = ?`, value, p.name, ctx.params.version);
    if (!Number(res.changes)) throw new HttpError(404, "version not found");
    app.audit(ctx, action, `${p.name}@${ctx.params.version}`, value ? { value } : {});
    return { ok: true };
  };
  r.post("/api/registry/packages/:name/:version/yank", (ctx) => setFlag(ctx, "package.yank", "yanked_at", now()));
  r.post("/api/registry/packages/:name/:version/unyank", (ctx) => setFlag(ctx, "package.unyank", "yanked_at", null));
  r.post("/api/registry/packages/:name/:version/deprecate", (ctx) => setFlag(ctx, "package.deprecate", "deprecated", str(ctx.body, "message", { max: 300 })));

  r.post("/api/registry/packages/:name/maintainers", (ctx) => {
    const p = load(ctx); requireMaintainer(ctx, p);
    const target = db.get<{ id: string }>("SELECT id FROM users WHERE username = ?", str(ctx.body, "username", { max: 39 }).toLowerCase());
    if (!target) throw new HttpError(404, "user not found");
    db.run("INSERT OR IGNORE INTO package_maintainers (package_name, user_id, role) VALUES (?, ?, 'maintainer')", p.name, target.id);
    app.audit(ctx, "package.maintainer_add", p.name, { user: target.id });
    return { ok: true };
  });
  r.delete("/api/registry/packages/:name/maintainers/:username", (ctx) => {
    const p = load(ctx); requireMaintainer(ctx, p);
    const target = db.get<{ id: string }>("SELECT id FROM users WHERE username = ?", ctx.params.username);
    if (!target) throw new HttpError(404, "user not found");
    if (Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM package_maintainers WHERE package_name = ?", p.name)!.n) <= 1) throw new HttpError(409, "a package needs at least one maintainer");
    db.run("DELETE FROM package_maintainers WHERE package_name = ? AND user_id = ?", p.name, target.id);
    app.audit(ctx, "package.maintainer_remove", p.name, { user: target.id });
    return { ok: true };
  });

  r.post("/api/registry/packages/:name/report", (ctx) => {
    const u = app.requireUser(ctx);
    app.limiter.check(`report:${u.id}`, 20, 3600_000);
    const p = load(ctx);
    db.run("INSERT INTO reports (id, kind, target, reporter_id, reason, created_at) VALUES (?, 'package', ?, ?, ?, ?)", crypto.randomUUID(), p.name, u.id, [str(ctx.body, "reason", { min: 3, max: 200 }), str(ctx.body, "details", { optional: true, max: 2000 })].filter(Boolean).join(": "), now());
    app.audit(ctx, "package.report", p.name);
    return { created: true };
  });

  // ---------------- moderation (platform roles) ----------------
  r.get("/api/moderation/reports", (ctx) => {
    app.requirePlatformRole(ctx, "admin", "moderator", "support");
    const status = ctx.query.get("status") ?? "open";
    return { reports: db.all("SELECT r.id, r.kind, r.target, r.reason, r.status, r.resolution, r.created_at AS createdAt, u.username AS reporter FROM reports r LEFT JOIN users u ON u.id = r.reporter_id WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 200", status) };
  });
  r.post("/api/moderation/reports/:id/resolve", (ctx) => {
    app.requirePlatformRole(ctx, "admin", "moderator");
    const status = str(ctx.body, "status");
    if (!["resolved", "dismissed"].includes(status)) throw new HttpError(400, "status must be resolved or dismissed");
    const res = db.run("UPDATE reports SET status = ?, resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'", status, str(ctx.body, "resolution", { optional: true, max: 1000 }), ctx.user!.id, now(), ctx.params.id);
    if (!Number(res.changes)) throw new HttpError(404, "open report not found");
    app.audit(ctx, "moderation.resolve", ctx.params.id, { status });
    return { ok: true };
  });
  r.post("/api/moderation/packages/:name/suspend", (ctx) => {
    app.requirePlatformRole(ctx, "admin", "moderator");
    const reason = str(ctx.body, "reason", { min: 5, max: 1000 });
    const res = db.run("UPDATE packages SET status = 'suspended', updated_at = ? WHERE name = ?", now(), ctx.params.name);
    if (!Number(res.changes)) throw new HttpError(404, "package not found");
    app.audit(ctx, "moderation.suspend", ctx.params.name, { reason });
    return { ok: true };
  });
  r.post("/api/moderation/packages/:name/unsuspend", (ctx) => {
    app.requirePlatformRole(ctx, "admin", "moderator");
    const res = db.run("UPDATE packages SET status = 'active', updated_at = ? WHERE name = ?", now(), ctx.params.name);
    if (!Number(res.changes)) throw new HttpError(404, "package not found");
    app.audit(ctx, "moderation.unsuspend", ctx.params.name);
    return { ok: true };
  });
}
