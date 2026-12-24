// Website back end: the downloads center (release manifest built only from artifacts that really
// exist, with verified checksums), public site configuration (community links that the operator
// has configured), the onboarding checklist and Learning Center progress.
//
// Release storage: OUMUA_RELEASES_DIR (default data/releases) holds manifest.json, written by
// scripts/publish-release.mjs, and the artifact files themselves (served from
// /api/downloads/files/<name>). An artifact may instead point to an external https URL (e.g. object
// storage or GitHub Releases); those are checked with a HEAD request before they are listed.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { App } from "./app.js";
import { HttpError } from "./http.js";
import { now } from "./db.js";

export interface ManifestArtifact { file: string; os: "mac" | "windows" | "linux" | "any"; arch: string; kind: "installer" | "archive" | "source" | "checksums"; format: string; size: number; sha256: string; url?: string; signed?: boolean; notarized?: boolean }
export interface ManifestRelease { version: string; date: string; channel: "stable" | "beta"; notes: string; artifacts: ManifestArtifact[] }
export interface Manifest { product: "oumua"; releases: ManifestRelease[] }

const REQUIREMENTS = {
  mac: "macOS 12 Monterey or later, Apple silicon or Intel, 4 GB RAM, 500 MB disk",
  windows: "Windows 10 (64-bit, version 1809) or later, x64 or ARM64, 4 GB RAM, 500 MB disk",
  linux: "64-bit Linux with glibc 2.31+ (Ubuntu 20.04, Debian 11, Fedora 36 or newer), 4 GB RAM, 500 MB disk; git for source control",
  cli: "Node.js 22 or later on macOS, Windows or Linux",
};
const SAFE_FILE = /^[\w][\w.+-]{0,150}$/;
export const LESSON_ID = /^(beginner|intermediate|advanced)-\d{2}-[a-z0-9-]{1,60}$/;

export function registerSiteRoutes(app: App, env: (n: string) => string | undefined, releasesDir: string) {
  const { router: r, db } = app;

  // ---------- downloads ----------
  const hashCache = new Map<string, { mtime: number; size: number; sha256: string }>();
  const remoteCache = new Map<string, { at: number; ok: boolean }>();
  const localSha = (file: string) => {
    const st = fs.statSync(file);
    const c = hashCache.get(file);
    if (c && c.mtime === st.mtimeMs && c.size === st.size) return c;
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    const v = { mtime: st.mtimeMs, size: st.size, sha256 };
    hashCache.set(file, v);
    return v;
  };
  const remoteOk = async (url: string, size: number) => {
    const c = remoteCache.get(url);
    if (c && c.at > Date.now() - 10 * 60_000) return c.ok;
    let ok = false;
    try { const res = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(8000) }); ok = res.ok && (!res.headers.get("content-length") || Number(res.headers.get("content-length")) === size); } catch { ok = false; }
    remoteCache.set(url, { at: Date.now(), ok });
    return ok;
  };
  /** The published manifest, keeping only artifacts that exist and match their recorded checksum/size. */
  async function verifiedManifest() {
    let m: Manifest;
    try { m = JSON.parse(fs.readFileSync(path.join(releasesDir, "manifest.json"), "utf8")); } catch { return { releases: [] as (ManifestRelease & { missing: number })[], latest: null as string | null, problems: [] as string[] }; }
    const problems: string[] = [];
    const releases = [];
    for (const rel of m.releases ?? []) {
      const ok: (ManifestArtifact & { download: string })[] = [];
      for (const a of rel.artifacts ?? []) {
        if (!SAFE_FILE.test(a.file)) { problems.push(`${rel.version}: invalid file name ${a.file}`); continue; }
        if (a.url) {
          if (!/^https:\/\//.test(a.url)) { problems.push(`${a.file}: external URL must be https`); continue; }
          if (await remoteOk(a.url, a.size)) ok.push({ ...a, download: a.url }); else problems.push(`${a.file}: not reachable at ${a.url}`);
          continue;
        }
        const f = path.join(releasesDir, "files", a.file);
        if (!fs.existsSync(f)) { problems.push(`${a.file}: file missing from release storage`); continue; }
        const h = localSha(f);
        if (h.sha256 !== a.sha256 || h.size !== a.size) { problems.push(`${a.file}: checksum or size does not match the manifest`); continue; }
        ok.push({ ...a, download: `/api/downloads/files/${encodeURIComponent(a.file)}` });
      }
      releases.push({ ...rel, artifacts: ok, missing: (rel.artifacts?.length ?? 0) - ok.length });
    }
    const latest = releases.find((x) => x.channel !== "beta" && x.artifacts.length)?.version ?? null;
    return { releases, latest, problems };
  }
  r.get("/api/downloads/manifest", async () => {
    const v = await verifiedManifest();
    return { product: "oumua", latest: v.latest, releases: v.releases.filter((x) => x.artifacts.length).map(({ missing: _m, ...x }) => x), requirements: REQUIREMENTS };
  });
  r.get("/api/admin/downloads", async (ctx) => { app.requirePermission(ctx, "system.view"); const v = await verifiedManifest(); return { dir: releasesDir, ...v }; });
  r.get("/api/downloads/files/:name", async (ctx) => {
    const name = ctx.params.name;
    if (!SAFE_FILE.test(name)) throw new HttpError(404, "not found");
    const v = await verifiedManifest();
    const a = v.releases.flatMap((x) => x.artifacts).find((x) => x.file === name && !x.url);
    if (!a) throw new HttpError(404, "not found");
    const f = path.join(releasesDir, "files", name);
    app.metric("download", name);
    ctx.res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(a.size), "content-disposition": `attachment; filename="${name}"`, "x-checksum-sha256": a.sha256, "cache-control": "public, max-age=3600" });
    await new Promise<void>((ok, fail) => fs.createReadStream(f).on("error", fail).on("end", () => ok()).pipe(ctx.res));
  });

  // ---------- public site configuration ----------
  r.get("/api/site/config", () => {
    const links: { id: string; label: string; url: string }[] = [];
    for (const [id, label, key] of [["github", "Source code and issues (GitHub)", "OUMUA_COMMUNITY_GITHUB"], ["discussions", "Discussions", "OUMUA_COMMUNITY_DISCUSSIONS"], ["discord", "Discord", "OUMUA_COMMUNITY_DISCORD"], ["x", "X (Twitter)", "OUMUA_COMMUNITY_X"], ["youtube", "YouTube", "OUMUA_COMMUNITY_YOUTUBE"], ["reddit", "Reddit", "OUMUA_COMMUNITY_REDDIT"]] as const) {
      const url = env(key);
      if (url && /^https:\/\/[^\s]+$/.test(url)) links.push({ id, label, url });
    }
    const contact = env("OUMUA_CONTACT_EMAIL");
    return { links, contactEmail: contact && /^[^\s@]+@[^\s@]+$/.test(contact) ? contact : null };
  });

  // ---------- Learning Center progress ----------
  r.get("/api/learn/progress", (ctx) => {
    const u = app.requireUser(ctx);
    return { completed: db.all<{ lesson_id: string; completed_at: string }>("SELECT lesson_id, completed_at FROM learn_progress WHERE user_id = ? ORDER BY completed_at", u.id).map((x) => ({ lesson: x.lesson_id, completedAt: x.completed_at })) };
  });
  r.put("/api/learn/progress/:lesson", (ctx) => {
    const u = app.requireUser(ctx);
    if (!LESSON_ID.test(ctx.params.lesson)) throw new HttpError(400, "unknown lesson");
    const done = (ctx.body as Record<string, unknown>)?.completed !== false;
    if (done) db.run("INSERT INTO learn_progress (user_id, lesson_id, completed_at) VALUES (?, ?, ?) ON CONFLICT(user_id, lesson_id) DO NOTHING", u.id, ctx.params.lesson, now());
    else db.run("DELETE FROM learn_progress WHERE user_id = ? AND lesson_id = ?", u.id, ctx.params.lesson);
    if (done) app.metric("lesson_complete", u.id);
    return { ok: true };
  });

  // ---------- onboarding checklist (derived from real account activity) ----------
  r.get("/api/onboarding", (ctx) => {
    const u = app.requireUser(ctx);
    const has = (sql: string, ...a: unknown[]) => !!db.get(sql, ...a);
    const steps = [
      { id: "account", title: "Create your account", done: true, href: "/account/" },
      { id: "verify", title: "Confirm your email address", done: has("SELECT 1 FROM users WHERE id = ? AND email_verified_at IS NOT NULL", u.id), href: "/account/" },
      { id: "studio", title: "Get Studio — download it or open Web Studio", done: has("SELECT 1 FROM projects WHERE owner_user_id = ?", u.id) || has("SELECT 1 FROM api_keys WHERE user_id = ?", u.id), href: "/downloads/" },
      { id: "project", title: "Create your first project", done: has("SELECT 1 FROM projects WHERE owner_user_id = ?", u.id), href: "/studio/" },
      { id: "run", title: "Run a program", done: has("SELECT 1 FROM activity WHERE actor_id = ? AND action = 'run.start'", u.id), href: "/studio/" },
      { id: "learn", title: "Complete a lesson in the Learning Center", done: has("SELECT 1 FROM learn_progress WHERE user_id = ?", u.id), href: "/learn/" },
      { id: "connect", title: "Connect Studio or the CLI with an API key", done: has("SELECT 1 FROM api_keys WHERE user_id = ?", u.id), href: "/account/#keys" },
      { id: "deploy", title: "Deploy an app to OUMUA Cloud", done: has("SELECT 1 FROM deployments WHERE created_by = ? AND status IN ('live','superseded')", u.id), href: "/docs/#/platform/cloud" },
    ];
    return { steps, completed: steps.filter((s) => s.done).length, total: steps.length };
  });
}
