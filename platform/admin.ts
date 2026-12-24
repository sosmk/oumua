// OUMUA Admin API. Every route checks a permission from PERMISSIONS on the server, and every
// state-changing action is written to the audit log (`activity`). The admin UI (web/admin) only
// calls these endpoints; hiding a button there is never the security boundary.
import * as fs from "node:fs";
import * as os from "node:os";
import { App, can, PERMISSIONS, PLATFORM_ROLES, str } from "./app.js";
import { issueAuthToken } from "./auth.js";
import { now } from "./db.js";
import { HttpError } from "./http.js";

export interface AdminDeps {
  runnerLoad: () => { active: number; queued: number; max: number };
  aiStatus: () => unknown;
  publicPlayground: () => boolean;
  isolation?: () => string;
  /** Extra health sections contributed by other modules (mail, billing, cloud). */
  health?: Record<string, () => unknown>;
}

export const DEFAULT_FLAGS: Record<string, string> = {
  "registrations.open": "Allow new account registration",
  "marketplace.reviews": "Allow users to post reviews",
  "playground.signed_in": "Allow signed-in users to run code in the Playground",
  "cloud.deploys": "Allow Cloud deployments",
  "billing.checkout": "Allow checkout (also requires a configured payment provider)",
};
const FLAG_DEFAULTS: Record<string, boolean> = { "registrations.open": true, "marketplace.reviews": true, "playground.signed_in": true, "cloud.deploys": true, "billing.checkout": false };
export const flagDefault = (key: string) => FLAG_DEFAULTS[key] ?? false;

const startedAt = Date.now();
const page = (q: URLSearchParams) => {
  const limit = Math.min(Math.max(Number(q.get("limit") ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(q.get("offset") ?? 0) || 0, 0);
  return { limit, offset };
};
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;

export function registerAdminRoutes(app: App, deps: AdminDeps) {
  const { router: r, db } = app;

  // ----- who am I / what may I do (drives which sections the UI shows) -----
  r.get("/api/admin/me", (ctx) => {
    const u = app.requirePermission(ctx, "admin.view");
    const perms = Object.keys(PERMISSIONS).filter((p) => can(u.platform_role, p as keyof typeof PERMISSIONS));
    return { username: u.username, role: u.platform_role, permissions: perms };
  });

  // ----- overview -----
  r.get("/api/admin/overview", (ctx) => {
    app.requirePermission(ctx, "admin.view");
    const n = (sql: string, ...p: unknown[]) => Number(db.get<{ n: number }>(sql, ...p)!.n);
    const day = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
    return {
      users: { total: n("SELECT COUNT(*) AS n FROM users"), verified: n("SELECT COUNT(*) AS n FROM users WHERE email_verified_at IS NOT NULL"), suspended: n("SELECT COUNT(*) AS n FROM users WHERE status = 'suspended'"), new7d: n("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?", day(7)) },
      active: { d1: n("SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?", day(1)), d7: n("SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?", day(7)), d30: n("SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?", day(30)) },
      orgs: n("SELECT COUNT(*) AS n FROM orgs"),
      projects: n("SELECT COUNT(*) AS n FROM projects"),
      packages: { total: n("SELECT COUNT(*) AS n FROM packages"), suspended: n("SELECT COUNT(*) AS n FROM packages WHERE status = 'suspended'"), versions: n("SELECT COUNT(*) AS n FROM package_versions"), downloads: n("SELECT COALESCE(SUM(count), 0) AS n FROM package_downloads") },
      reports: { open: n("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'") },
      securityEvents24h: n("SELECT COUNT(*) AS n FROM activity WHERE action LIKE 'security.%' AND created_at >= ?", day(1)),
    };
  });

  // ----- usage analytics (aggregates only) -----
  r.get("/api/admin/analytics", (ctx) => {
    app.requirePermission(ctx, "admin.view");
    const days = Math.min(Math.max(Number(ctx.query.get("days") ?? 30) || 30, 1), 365);
    const since = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
    const series = db.all<{ day: string; kind: string; events: number; users: number }>(
      "SELECT day, kind, SUM(count) AS events, COUNT(DISTINCT NULLIF(user_id, '')) AS users FROM usage_daily WHERE day >= ? GROUP BY day, kind ORDER BY day", since);
    const signups = db.all<{ day: string; n: number }>("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY day ORDER BY day", since);
    const verified = db.all<{ day: string; n: number }>("SELECT substr(email_verified_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE email_verified_at >= ? GROUP BY day ORDER BY day", since);
    const ai = db.all("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS calls, SUM(input_tokens + output_tokens) AS tokens, SUM(COALESCE(cost_usd, 0)) AS costUsd FROM ai_usage WHERE created_at >= ? GROUP BY day ORDER BY day", since);
    return { days, since, series, signups, verified, ai };
  });

  // ----- privacy-friendly page views (no cookies, no IPs, no user ids; daily counts per path) -----
  r.post("/api/metrics/pageview", (ctx) => {
    app.limiter.check(`pv:${ctx.ip}`, 120, 60_000);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const p = typeof b.path === "string" ? b.path.split("?")[0].split("#")[0].slice(0, 100) : "";
    if (!/^\/[\w./-]*$/.test(p)) throw new HttpError(400, "invalid path");
    const source = typeof b.source === "string" ? b.source.replace(/[^\w.-]/g, "").slice(0, 40) : "";
    db.run("INSERT INTO page_views (day, path, source, count) VALUES (?, ?, ?, 1) ON CONFLICT(day, path, source) DO UPDATE SET count = count + 1", now().slice(0, 10), p, source);
    return { ok: true };
  });

  /** Activation funnel, active users, cohort retention, referrals and sources — the growth dashboard. */
  r.get("/api/admin/analytics/growth", (ctx) => {
    app.requirePermission(ctx, "admin.view");
    const days = Math.min(Math.max(Number(ctx.query.get("days") ?? 30) || 30, 1), 365);
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const n = (sql: string, ...p: unknown[]) => Number(db.get<{ n: number }>(sql, ...p)!.n);
    const cohort = "FROM users u WHERE u.created_at >= ?";
    const funnel = {
      pageViews: n("SELECT COALESCE(SUM(count), 0) AS n FROM page_views WHERE day >= ?", since.slice(0, 10)),
      signups: n(`SELECT COUNT(*) AS n ${cohort}`, since),
      verified: n(`SELECT COUNT(*) AS n ${cohort} AND u.email_verified_at IS NOT NULL`, since),
      createdProject: n(`SELECT COUNT(*) AS n ${cohort} AND EXISTS (SELECT 1 FROM activity a WHERE a.actor_id = u.id AND a.action = 'project.create')`, since),
      ranCode: n(`SELECT COUNT(*) AS n ${cohort} AND EXISTS (SELECT 1 FROM activity a WHERE a.actor_id = u.id AND a.action = 'run.start')`, since),
      published: n(`SELECT COUNT(*) AS n ${cohort} AND EXISTS (SELECT 1 FROM package_maintainers m WHERE m.user_id = u.id)`, since),
      deployed: n(`SELECT COUNT(*) AS n ${cohort} AND EXISTS (SELECT 1 FROM apps x WHERE x.owner_user_id = u.id AND x.live_deployment_id IS NOT NULL)`, since),
      paying: n(`SELECT COUNT(*) AS n ${cohort} AND EXISTS (SELECT 1 FROM orders o WHERE o.buyer_id = u.id AND o.paid_at IS NOT NULL)`, since),
    };
    const activeIn = (d: number) => n("SELECT COUNT(DISTINCT user_id) AS n FROM usage_daily WHERE kind = 'active' AND user_id <> '' AND day >= ?", new Date(Date.now() - d * 864e5).toISOString().slice(0, 10));
    const wau = activeIn(7), mau = activeIn(30);
    // Weekly cohorts: of users who signed up in week W, how many were active 7+ and 28+ days after signing up.
    const cohorts = db.all<{ week: string; users: number; d7: number; d28: number }>(`SELECT strftime('%Y-W%W', u.created_at) AS week, COUNT(*) AS users,
        SUM(EXISTS (SELECT 1 FROM usage_daily x WHERE x.user_id = u.id AND x.kind = 'active' AND x.day >= date(u.created_at, '+7 days'))) AS d7,
        SUM(EXISTS (SELECT 1 FROM usage_daily x WHERE x.user_id = u.id AND x.kind = 'active' AND x.day >= date(u.created_at, '+28 days'))) AS d28
      FROM users u WHERE u.created_at >= ? GROUP BY week ORDER BY week`, new Date(Date.now() - 120 * 864e5).toISOString());
    const paidSubs = n("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'active'");
    const canceled30 = n("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'canceled' AND updated_at >= ?", new Date(Date.now() - 30 * 864e5).toISOString());
    return {
      days, funnel, wau, mau, stickiness: mau ? +(wau / mau).toFixed(3) : 0, cohorts,
      subscriptions: { active: paidSubs, canceledLast30d: canceled30, churn30d: paidSubs + canceled30 ? +(canceled30 / (paidSubs + canceled30)).toFixed(3) : 0 },
      marketplace: { paidOrders: n("SELECT COUNT(*) AS n FROM orders WHERE paid_at >= ?", since), gmvCents: n("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM orders WHERE paid_at >= ?", since) },
      cloud: { deploys: n("SELECT COUNT(*) AS n FROM deployments WHERE created_at >= ?", since), liveApps: n("SELECT COUNT(*) AS n FROM apps WHERE live_deployment_id IS NOT NULL") },
      referrals: db.all("SELECT r.username AS referrer, COUNT(*) AS signups, SUM(u.email_verified_at IS NOT NULL) AS verified FROM users u JOIN users r ON r.id = u.referred_by WHERE u.created_at >= ? GROUP BY r.username ORDER BY signups DESC LIMIT 50", since),
      sources: db.all("SELECT COALESCE(signup_source, '(none)') AS source, COUNT(*) AS signups FROM users WHERE created_at >= ? GROUP BY source ORDER BY signups DESC", since),
      topPages: db.all("SELECT path, SUM(count) AS views FROM page_views WHERE day >= ? GROUP BY path ORDER BY views DESC LIMIT 20", since.slice(0, 10)),
      pageSources: db.all("SELECT source, SUM(count) AS views FROM page_views WHERE day >= ? AND source <> '' GROUP BY source ORDER BY views DESC LIMIT 20", since.slice(0, 10)),
    };
  });

  // ----- users -----
  r.get("/api/admin/users", (ctx) => {
    app.requirePermission(ctx, "users.view");
    const { limit, offset } = page(ctx.query);
    const q = (ctx.query.get("q") ?? "").trim().slice(0, 100);
    const role = ctx.query.get("role") ?? "";
    const status = ctx.query.get("status") ?? "";
    const where: string[] = [], params: unknown[] = [];
    if (q) { where.push("(email LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')"); params.push(like(q), like(q), like(q)); }
    if (role) { where.push("platform_role = ?"); params.push(role); }
    if (status) { where.push("status = ?"); params.push(status); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = Number(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM users ${w}`, ...params)!.n);
    const users = db.all(`SELECT id, email, username, display_name AS displayName, platform_role AS role, status, email_verified_at AS verifiedAt, last_seen_at AS lastSeenAt, created_at AS createdAt FROM users ${w} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
    return { total, users };
  });

  const loadUser = (id: string) => {
    const u = db.get<{ id: string; email: string; username: string; platform_role: string; status: string }>("SELECT id, email, username, platform_role, status FROM users WHERE id = ? OR username = ?", id, id);
    if (!u) throw new HttpError(404, "user not found");
    return u;
  };

  r.get("/api/admin/users/:id", (ctx) => {
    app.requirePermission(ctx, "users.view");
    const u = loadUser(ctx.params.id);
    return {
      user: db.get("SELECT id, email, username, display_name AS displayName, bio, platform_role AS role, status, suspended_reason AS suspendedReason, email_verified_at AS verifiedAt, last_seen_at AS lastSeenAt, created_at AS createdAt FROM users WHERE id = ?", u.id),
      sessions: db.all("SELECT created_at AS createdAt, last_seen_at AS lastSeenAt, user_agent AS userAgent, ip FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC", u.id),
      orgs: db.all("SELECT o.slug, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ?", u.id),
      projects: db.all("SELECT id, name, visibility, updated_at AS updatedAt FROM projects WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 50", u.id),
      packages: db.all("SELECT package_name AS name, role FROM package_maintainers WHERE user_id = ?", u.id),
      apiKeys: db.all("SELECT name, prefix, created_at AS createdAt, last_used_at AS lastUsedAt FROM api_keys WHERE user_id = ? AND revoked_at IS NULL", u.id),
      activity: db.all("SELECT action, target, ip, created_at AS createdAt FROM activity WHERE actor_id = ? ORDER BY id DESC LIMIT 50", u.id),
    };
  });

  r.post("/api/admin/users/:id/suspend", (ctx) => {
    const me = app.requirePermission(ctx, "users.suspend");
    const u = loadUser(ctx.params.id);
    const reason = str(ctx.body, "reason", { min: 3, max: 500 });
    if (u.id === me.id) throw new HttpError(400, "you cannot suspend yourself");
    if (u.platform_role === "owner" || (u.platform_role === "admin" && me.platform_role !== "owner")) throw new HttpError(403, "only the owner can suspend administrators, and the owner cannot be suspended");
    db.tx(() => {
      db.run("UPDATE users SET status = 'suspended', suspended_reason = ?, updated_at = ? WHERE id = ?", reason, now(), u.id);
      db.run("DELETE FROM sessions WHERE user_id = ?", u.id);
    });
    app.hooks.accountState?.(u.id, false);
    app.audit(ctx, "admin.user.suspend", u.username, { reason });
    return { ok: true };
  });

  r.post("/api/admin/users/:id/restore", (ctx) => {
    app.requirePermission(ctx, "users.suspend");
    const u = loadUser(ctx.params.id);
    db.run("UPDATE users SET status = 'active', suspended_reason = NULL, updated_at = ? WHERE id = ?", now(), u.id);
    app.hooks.accountState?.(u.id, true);
    app.audit(ctx, "admin.user.restore", u.username);
    return { ok: true };
  });

  r.post("/api/admin/users/:id/role", (ctx) => {
    const me = app.requirePermission(ctx, "users.roles");
    const u = loadUser(ctx.params.id);
    const role = str(ctx.body, "role");
    if (!(PLATFORM_ROLES as readonly string[]).includes(role)) throw new HttpError(400, "invalid role");
    if (u.id === me.id) throw new HttpError(400, "you cannot change your own role");
    const privileged = (x: string) => x === "owner" || x === "admin";
    if ((privileged(role) || privileged(u.platform_role)) && me.platform_role !== "owner") throw new HttpError(403, "only the owner can grant or remove the owner and administrator roles");
    if (u.platform_role === "owner" && Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE platform_role = 'owner'")!.n) <= 1) throw new HttpError(409, "the platform must keep at least one owner");
    db.run("UPDATE users SET platform_role = ?, updated_at = ? WHERE id = ?", role, now(), u.id);
    app.audit(ctx, "admin.user.role", u.username, { from: u.platform_role, to: role });
    return { ok: true };
  });

  // Support tools: no impersonation, no password viewing; only actions the user could take themselves.
  r.post("/api/admin/users/:id/resend-verification", (ctx) => {
    app.requirePermission(ctx, "users.support");
    const u = db.get<{ id: string; email: string; email_verified_at: string | null }>("SELECT id, email, email_verified_at FROM users WHERE id = ? OR username = ?", ctx.params.id, ctx.params.id);
    if (!u) throw new HttpError(404, "user not found");
    if (u.email_verified_at) throw new HttpError(409, "this email address is already verified");
    const token = issueAuthToken(db, u.id, "verify_email", 48 * 3600_000);
    app.sendMail(u.email, "Verify your OUMUA email address", `Confirm your email address:\n\n${app.config.publicUrl}/verify?token=${token}\n\nThis link expires in 48 hours.`, { kind: "verification" });
    app.audit(ctx, "admin.user.resend_verification", ctx.params.id);
    return { ok: true };
  });

  r.post("/api/admin/users/:id/send-reset", (ctx) => {
    app.requirePermission(ctx, "users.support");
    const u = loadUser(ctx.params.id);
    const token = issueAuthToken(db, u.id, "reset_password", 3600_000);
    app.sendMail(u.email, "Reset your OUMUA password", `A support agent sent you a password reset link at your request:\n\n${app.config.publicUrl}/reset?token=${token}\n\nThis link expires in 1 hour. If you didn't ask for this, ignore this email.`, { kind: "password_reset" });
    app.audit(ctx, "admin.user.send_reset", u.username);
    return { ok: true };
  });

  r.post("/api/admin/users/:id/revoke-sessions", (ctx) => {
    app.requirePermission(ctx, "users.support");
    const u = loadUser(ctx.params.id);
    const res = db.run("DELETE FROM sessions WHERE user_id = ?", u.id);
    app.audit(ctx, "admin.user.revoke_sessions", u.username, { count: Number(res.changes) });
    return { ok: true, revoked: Number(res.changes) };
  });

  // ----- organizations -----
  r.get("/api/admin/orgs", (ctx) => {
    app.requirePermission(ctx, "users.view");
    const { limit, offset } = page(ctx.query);
    const q = (ctx.query.get("q") ?? "").trim().slice(0, 100);
    const rows = db.all(`SELECT o.id, o.slug, o.name, o.created_at AS createdAt, (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id) AS members,
      (SELECT COUNT(*) FROM projects p WHERE p.owner_org_id = o.id) AS projects FROM orgs o WHERE o.slug LIKE ? ESCAPE '\\' OR o.name LIKE ? ESCAPE '\\' ORDER BY o.created_at DESC LIMIT ? OFFSET ?`, like(q), like(q), limit, offset);
    return { orgs: rows };
  });

  r.delete("/api/admin/orgs/:slug", (ctx) => {
    app.requirePermission(ctx, "orgs.manage");
    const o = db.get<{ id: string; slug: string }>("SELECT id, slug FROM orgs WHERE slug = ?", ctx.params.slug);
    if (!o) throw new HttpError(404, "organization not found");
    if (str(ctx.body, "confirm") !== o.slug) throw new HttpError(400, "type the organization slug to confirm");
    db.run("DELETE FROM orgs WHERE id = ?", o.id);
    app.audit(ctx, "admin.org.delete", o.slug);
    return { ok: true };
  });

  // ----- projects -----
  r.get("/api/admin/projects", (ctx) => {
    app.requirePermission(ctx, "projects.manage");
    const { limit, offset } = page(ctx.query);
    const q = (ctx.query.get("q") ?? "").trim().slice(0, 100);
    const rows = db.all(`SELECT p.id, p.name, p.slug, p.visibility, p.updated_at AS updatedAt, COALESCE(u.username, o.slug) AS owner,
      (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS files FROM projects p
      LEFT JOIN users u ON u.id = p.owner_user_id LEFT JOIN orgs o ON o.id = p.owner_org_id
      WHERE p.name LIKE ? ESCAPE '\\' OR p.slug LIKE ? ESCAPE '\\' ORDER BY p.updated_at DESC LIMIT ? OFFSET ?`, like(q), like(q), limit, offset);
    return { projects: rows };
  });

  r.post("/api/admin/projects/:id/unpublish", (ctx) => {
    app.requirePermission(ctx, "projects.manage");
    const p = db.get<{ id: string; slug: string }>("SELECT id, slug FROM projects WHERE id = ?", ctx.params.id);
    if (!p) throw new HttpError(404, "project not found");
    db.run("UPDATE projects SET visibility = 'private', updated_at = ? WHERE id = ?", now(), p.id);
    app.audit(ctx, "admin.project.unpublish", p.slug, { reason: str(ctx.body, "reason", { optional: true }) }, { projectId: p.id });
    return { ok: true };
  });

  r.delete("/api/admin/projects/:id", (ctx) => {
    app.requirePermission(ctx, "projects.manage");
    const p = db.get<{ id: string; slug: string }>("SELECT id, slug FROM projects WHERE id = ?", ctx.params.id);
    if (!p) throw new HttpError(404, "project not found");
    if (str(ctx.body, "confirm") !== p.slug) throw new HttpError(400, "type the project slug to confirm");
    db.run("DELETE FROM projects WHERE id = ?", p.id);
    app.audit(ctx, "admin.project.delete", p.slug);
    return { ok: true };
  });

  // ----- packages (listing for moderators; suspend/unsuspend live in registry.ts) -----
  r.get("/api/admin/packages", (ctx) => {
    app.requirePermission(ctx, "packages.moderate");
    const q = (ctx.query.get("q") ?? "").trim().slice(0, 100);
    const status = ctx.query.get("status") ?? "";
    return {
      packages: db.all(`SELECT p.name, p.visibility, p.status, p.updated_at AS updatedAt, (SELECT COUNT(*) FROM package_versions v WHERE v.package_name = p.name) AS versions,
        (SELECT COUNT(*) FROM reports x WHERE x.kind = 'package' AND x.target = p.name AND x.status = 'open') AS openReports FROM packages p
        WHERE p.name LIKE ? ESCAPE '\\' ${status ? "AND p.status = ?" : ""} ORDER BY openReports DESC, p.updated_at DESC LIMIT 200`, like(q), ...(status ? [status] : [])),
    };
  });

  // ----- audit log and security events -----
  const activityQuery = (ctx: Parameters<Parameters<typeof r.get>[1]>[0], prefix?: string) => {
    const { limit, offset } = page(ctx.query);
    const action = (ctx.query.get("action") ?? "").trim();
    const actor = (ctx.query.get("actor") ?? "").trim();
    const where: string[] = [], params: unknown[] = [];
    if (prefix) { where.push("a.action LIKE ?"); params.push(prefix + "%"); }
    if (action) { where.push("a.action LIKE ? ESCAPE '\\'"); params.push(like(action)); }
    if (actor) { where.push("u.username = ?"); params.push(actor); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    return db.all(`SELECT a.id, a.action, a.target, a.meta_json AS meta, a.ip, a.created_at AS createdAt, u.username AS actor FROM activity a LEFT JOIN users u ON u.id = a.actor_id ${w} ORDER BY a.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset)
      .map((row) => ({ ...row, meta: JSON.parse(String((row as { meta: string }).meta)) }));
  };
  r.get("/api/admin/audit", (ctx) => { app.requirePermission(ctx, "audit.view"); return { events: activityQuery(ctx) }; });
  r.get("/api/admin/security", (ctx) => { app.requirePermission(ctx, "security.view"); return { events: activityQuery(ctx, "security.") }; });

  // ----- feature flags -----
  r.get("/api/admin/flags", (ctx) => {
    app.requirePermission(ctx, "admin.view");
    const stored = new Map(db.all<{ key: string; enabled: number; updated_at: string; by: string | null }>("SELECT f.key, f.enabled, f.updated_at, u.username AS by FROM feature_flags f LEFT JOIN users u ON u.id = f.updated_by").map((f) => [f.key, f]));
    return { flags: Object.entries(DEFAULT_FLAGS).map(([key, description]) => { const s = stored.get(key); return { key, description, enabled: s ? s.enabled === 1 : flagDefault(key), default: flagDefault(key), updatedAt: s?.updated_at ?? null, updatedBy: s?.by ?? null }; }) };
  });
  r.put("/api/admin/flags/:key", (ctx) => {
    const u = app.requirePermission(ctx, "flags.manage");
    const key = ctx.params.key;
    if (!(key in DEFAULT_FLAGS)) throw new HttpError(404, "unknown feature flag");
    const enabled = (ctx.body as { enabled?: unknown })?.enabled;
    if (typeof enabled !== "boolean") throw new HttpError(400, "enabled must be true or false");
    db.run("INSERT INTO feature_flags (key, enabled, description, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
      key, enabled ? 1 : 0, DEFAULT_FLAGS[key], u.id, now());
    app.audit(ctx, "admin.flag.set", key, { enabled });
    return { ok: true };
  });

  // ----- system health, runner, AI configuration -----
  r.get("/api/admin/system", (ctx) => {
    app.requirePermission(ctx, "system.view");
    let dbBytes: number | null = null;
    try { if (app.config.dbPath !== ":memory:") dbBytes = fs.statSync(app.config.dbPath).size; } catch { /* unavailable */ }
    const mem = process.memoryUsage();
    const extra: Record<string, unknown> = {};
    for (const [k, f] of Object.entries(deps.health ?? {})) { try { extra[k] = f(); } catch (e) { extra[k] = { error: (e as Error).message }; } }
    return {
      server: { node: process.version, uptimeSec: Math.round((Date.now() - startedAt) / 1000), rssMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576), load: os.loadavg(), cpus: os.cpus().length, freeMemMb: Math.round(os.freemem() / 1048576) },
      database: { schema: db.version(), path: app.config.dbPath === ":memory:" ? ":memory:" : "configured", sizeBytes: dbBytes },
      runner: { ...deps.runnerLoad(), publicPlayground: deps.publicPlayground(), isolation: deps.isolation?.() ?? "unknown" },
      ai: deps.aiStatus(),
      ...extra,
    };
  });

  // Admin-visible report detail with reporter (support can view; resolution lives in registry.ts).
  r.get("/api/admin/reports", (ctx) => {
    app.requirePermission(ctx, "reports.view");
    const status = ctx.query.get("status") ?? "open";
    return { reports: db.all("SELECT r.id, r.kind, r.target, r.reason, r.status, r.resolution, r.created_at AS createdAt, r.resolved_at AS resolvedAt, u.username AS reporter, v.username AS resolvedBy FROM reports r LEFT JOIN users u ON u.id = r.reporter_id LEFT JOIN users v ON v.id = r.resolved_by WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 200", status) };
  });

}
