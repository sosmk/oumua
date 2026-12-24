// Platform application: configuration, middleware pipeline, auth/account/org routes.
// Other modules (projects, registry, runner...) register routes through `App.router`.
import * as http from "node:http";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { welcomeBody } from "./notify.js";
import { consumeAuthToken, createApiKey, createSession, dummyVerify, hashPassword, issueAuthToken, newToken, SESSION_COOKIE, sha256, userFromApiKey, userFromSession, validatePassword, verifyPassword } from "./auth.js";
import { Db, now } from "./db.js";
import { AuthUser, Ctx, HttpError, parseCookies, RateLimiter, readBody, Router, securityHeaders, send, serveStatic } from "./http.js";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface PlatformConfig {
  dbPath: string;
  publicUrl: string;          // used in emailed links
  secureCookies: boolean;     // set when served over HTTPS
  trustProxy?: boolean;         // exactly one reverse proxy in front (Caddy): read the client address from X-Forwarded-For
  bootstrapOwnerEmail?: string; // first account with this email becomes platform owner
  webRoot: string;
  logMail?: boolean;          // print outgoing mail to the console (development)
  registerLimitPerHour?: number; // per client IP (default 10)
  publicPlayground?: boolean;   // allow anonymous runs (keep false until isolation is verified in production)
  runnerConcurrency?: number;
  runnerPrefix?: string[];      // legacy: explicit command wrapping the sandbox worker
  sandbox?: string;             // OUMUA_SANDBOX: none | namespaces | container | auto
  sandboxImage?: string;        // OUMUA_SANDBOX_IMAGE (container mode)
  releasesDir?: string;         // OUMUA_RELEASES_DIR: downloads center storage (manifest.json + files/)
  env?: (name: string) => string | undefined; // override environment lookups (tests)
  mailWorker?: boolean;         // start the outbox delivery worker (default true when a provider is configured)
}

export function configFromEnv(env = process.env): PlatformConfig {
  return {
    dbPath: env.OUMUA_DB_PATH ?? path.join(REPO_ROOT, "data", "oumua.db"),
    publicUrl: (env.OUMUA_PUBLIC_URL ?? `http://localhost:${env.OUMUA_PORT ?? 8787}`).replace(/\/$/, ""),
    secureCookies: env.OUMUA_SECURE_COOKIES === "1",
    trustProxy: env.OUMUA_TRUST_PROXY === "1",
    bootstrapOwnerEmail: env.OUMUA_BOOTSTRAP_OWNER_EMAIL,
    webRoot: path.join(REPO_ROOT, "web"),
    logMail: env.OUMUA_MAIL_LOG !== "0",
    publicPlayground: env.OUMUA_PLAYGROUND_PUBLIC === "1",
    runnerConcurrency: env.OUMUA_RUNNER_CONCURRENCY ? Number(env.OUMUA_RUNNER_CONCURRENCY) : undefined,
    runnerPrefix: env.OUMUA_RUNNER_PREFIX ? env.OUMUA_RUNNER_PREFIX.split(" ").filter(Boolean) : undefined,
    sandbox: env.OUMUA_SANDBOX ?? "auto",
    sandboxImage: env.OUMUA_SANDBOX_IMAGE || undefined,
    releasesDir: env.OUMUA_RELEASES_DIR || path.join(REPO_ROOT, "data", "releases"),
  };
}

export const PLATFORM_ROLES = ["owner", "admin", "support", "moderator", "developer", "finance"] as const;
/** Platform permission matrix. The owner has every permission. Enforced on the server only. */
export const PERMISSIONS = {
  "admin.view": ["admin", "support", "moderator", "finance"],
  "users.view": ["admin", "support", "moderator"],
  "users.support": ["admin", "support"],          // resend verification, send reset, revoke sessions
  "users.suspend": ["admin", "moderator"],
  "users.roles": ["admin"],                       // admins cannot grant/revoke owner or admin
  "orgs.manage": ["admin"],
  "projects.manage": ["admin", "moderator"],
  "reports.view": ["admin", "moderator", "support"],
  "reports.resolve": ["admin", "moderator"],
  "packages.moderate": ["admin", "moderator"],
  "marketplace.moderate": ["admin", "moderator"],
  "audit.view": ["admin"],
  "security.view": ["admin"],
  "flags.manage": ["admin"],
  "system.view": ["admin", "support"],
  "billing.view": ["admin", "finance"],
  "billing.refund": ["finance"],
  "cloud.manage": ["admin"],
} as const;
export type Permission = keyof typeof PERMISSIONS;
export function can(role: string, perm: Permission): boolean {
  return role === "owner" || (PERMISSIONS[perm] as readonly string[]).includes(role);
}

export const ORG_ROLES = ["owner", "admin", "member", "viewer"] as const;
const ORG_RANK: Record<string, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/;

export class App {
  readonly db: Db;
  readonly router = new Router();
  readonly limiter = new RateLimiter();
  /** Cross-module hooks (set by billing etc.) so modules don't import each other in cycles. */
  readonly hooks: {
    canDownload?: (pkg: string, userId?: string) => boolean;
    /** The user's plan limits (billing.ts). */
    /** An account was suspended, restored, or is about to be deleted (stops or restarts its Cloud apps). */
    accountState?: (userId: string, active: boolean) => void;
    planLimits?: (userId: string) => { privatePackages: number };
    /** Serves Cloud app traffic (/apps/<name>/… or app hostnames). Returns true when it handled the request. */
    proxy?: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<boolean>;
  } = {};
  readonly server: http.Server;

  constructor(readonly config: PlatformConfig) {
    this.db = new Db(config.dbPath);
    this.server = http.createServer((req, res) => { void this.handle(req, res); });
    registerAccountRoutes(this);
  }

  // ---------- request pipeline ----------
  /** Behind one trusted proxy, the last X-Forwarded-For entry is the address that proxy saw; earlier ones can be forged. */
  private clientIp(req: http.IncomingMessage): string {
    const forwarded = this.config.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").pop()!.trim() : "";
    return (forwarded || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  }
  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    securityHeaders(res);
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    const ip = this.clientIp(req);
    try {
      if (this.hooks.proxy && await this.hooks.proxy(req, res, url)) return;
      if (!url.pathname.startsWith("/api/")) {
        if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "method not allowed");
        if (this.serveWeb(res, url.pathname)) return;
        throw new HttpError(404, "not found");
      }
      const m = this.router.match(method, url.pathname);
      if (m === "method") throw new HttpError(405, "method not allowed");
      if (!m) throw new HttpError(404, "no such API endpoint");
      this.limiter.check(`api:${ip}`, 600, 60_000);
      const ctx: Ctx = { req, res, method, path: url.pathname, params: m.params, query: url.searchParams, ip, body: undefined };
      this.authenticate(ctx);
      if (method !== "GET" && ctx.sessionId && req.headers["x-oumua-csrf"] !== "1") {
        throw new HttpError(403, "missing CSRF header (x-oumua-csrf)");
      }
      if (method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE") {
        const buf = await readBody(req, m.route.raw ? 25 * 1024 * 1024 : 5 * 1024 * 1024);
        ctx.rawBody = buf;
        if (!m.route.raw && buf.length) {
          try { ctx.body = JSON.parse(buf.toString("utf8")); } catch { throw new HttpError(400, "invalid JSON body"); }
        }
      }
      const out = await m.route.handler(ctx);
      if (!res.headersSent) send(res, method === "POST" && out && typeof out === "object" && (out as { created?: boolean }).created ? 201 : 200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) {
        const headers: Record<string, string> = e.status === 429 && e.data?.retryAfterMs ? { "retry-after": String(Math.ceil(Number(e.data.retryAfterMs) / 1000)) } : {};
        send(res, e.status, { error: e.message, ...(e.data ?? {}) }, headers);
      } else {
        console.error("[oumua-platform] unhandled error:", e);
        send(res, 500, { error: "internal server error" });
      }
    }
  }

  /** Web products are static apps under web/, all on the same origin as the API. */
  private serveWeb(res: http.ServerResponse, p: string): boolean {
    const root = this.config.webRoot;
    if (p.startsWith("/lib/") && p.endsWith(".js")) {
      // The compiler/language service for browser workers: same code as the CLI and server use.
      return serveStatic(res, path.join(REPO_ROOT, "dist", "src"), p.slice(5));
    }
    const mounts: [string, string][] = [["/ds/", "design-system"], ["/vendor/", "vendor"], ["/studio", "studio"], ["/playground", "playground"], ["/marketplace", "marketplace"], ["/cloud", "cloud"], ["/admin", "admin"], ["/docs", "hub/docs"]];
    for (const [prefix, dir] of mounts) {
      if (p === prefix.replace(/\/$/, "") || p.startsWith(prefix.endsWith("/") ? prefix : prefix + "/")) {
        return serveStatic(res, path.join(root, dir), p.slice(prefix.replace(/\/$/, "").length) || "/");
      }
    }
    if (p === "/favicon.ico") return serveStatic(res, root, "favicon.ico");
    if (p === "/favicon.svg") return serveStatic(res, path.join(root, "design-system"), "favicon.svg");
    return serveStatic(res, path.join(root, "hub"), p);
  }

  private authenticate(ctx: Ctx) {
    const auth = ctx.req.headers.authorization;
    if (auth?.startsWith("Bearer ")) {
      const user = userFromApiKey(this.db, auth.slice(7).trim());
      if (!user) throw new HttpError(401, "invalid API key");
      ctx.user = user; ctx.viaApiKey = true;
    } else {
      const token = parseCookies(ctx.req.headers.cookie)[SESSION_COOKIE];
      if (token) {
        const s = userFromSession(this.db, token);
        if (s) { ctx.user = s.user; ctx.sessionId = s.sessionId; }
      }
    }
    if (ctx.user?.status === "suspended") throw new HttpError(403, "this account is suspended");
    if (ctx.user) this.touchUser(ctx.user.id);
  }

  private seen = new Map<string, number>();
  /** Records activity for active-user metrics, at most once per user per 10 minutes. */
  private touchUser(id: string) {
    const t = Date.now();
    if ((this.seen.get(id) ?? 0) > t - 600_000) return;
    this.seen.set(id, t);
    this.db.run("UPDATE users SET last_seen_at = ? WHERE id = ?", now(), id);
    this.metric("active", id);
  }

  /** Increments a daily usage counter (aggregate analytics; no content is recorded). */
  metric(kind: string, userId = "", n = 1) {
    this.db.run("INSERT INTO usage_daily (day, kind, user_id, count) VALUES (?, ?, ?, ?) ON CONFLICT(day, kind, user_id) DO UPDATE SET count = count + excluded.count",
      now().slice(0, 10), kind, userId, n);
  }

  /** Feature flags stored in the DB; `fallback` applies when the flag has never been set. */
  flag(key: string, fallback = false): boolean {
    const r = this.db.get<{ enabled: number }>("SELECT enabled FROM feature_flags WHERE key = ?", key);
    return r ? r.enabled === 1 : fallback;
  }

  /** Server-side permission check against the platform role matrix (see PERMISSIONS). */
  requirePermission(ctx: Ctx, perm: Permission): AuthUser {
    const u = this.requireUser(ctx);
    if (!can(u.platform_role, perm)) throw new HttpError(403, "not permitted");
    return u;
  }

  // ---------- helpers used by route modules ----------
  requireUser(ctx: Ctx): AuthUser {
    if (!ctx.user) throw new HttpError(401, "sign in required");
    return ctx.user;
  }
  requireVerified(ctx: Ctx): AuthUser {
    const u = this.requireUser(ctx);
    if (!u.email_verified_at) throw new HttpError(403, "verify your email address first");
    return u;
  }
  requirePlatformRole(ctx: Ctx, ...roles: string[]): AuthUser {
    const u = this.requireUser(ctx);
    if (u.platform_role !== "owner" && !roles.includes(u.platform_role)) throw new HttpError(403, "not permitted");
    return u;
  }
  orgRole(orgId: string, userId: string | undefined): string | undefined {
    if (!userId) return undefined;
    return this.db.get<{ role: string }>("SELECT role FROM memberships WHERE org_id = ? AND user_id = ?", orgId, userId)?.role;
  }
  requireOrgRole(orgId: string, ctx: Ctx, min: (typeof ORG_ROLES)[number]): string {
    const u = this.requireUser(ctx);
    const r = this.orgRole(orgId, u.id);
    if (!r || ORG_RANK[r] < ORG_RANK[min]) throw new HttpError(r ? 403 : 404, r ? `requires the ${min} role in this organization` : "organization not found");
    return r;
  }
  audit(ctx: Ctx | undefined, action: string, target = "", meta: Record<string, unknown> = {}, scope: { orgId?: string; projectId?: string } = {}) {
    this.db.run("INSERT INTO activity (actor_id, org_id, project_id, action, target, meta_json, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ctx?.user?.id ?? null, scope.orgId ?? null, scope.projectId ?? null, action, target, JSON.stringify(meta), ctx?.ip ?? "", now());
  }
  /** Queues an email in the durable outbox; the mail worker (mail.ts) delivers it. */
  sendMail(to: string, subject: string, body: string, opts: { kind?: string; category?: "transactional" | "marketing"; userId?: string } = {}) {
    this.db.run("INSERT INTO outbox (id, to_email, subject, body, kind, category, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      crypto.randomUUID(), to.toLowerCase(), subject, body, opts.kind ?? "general", opts.category ?? "transactional", opts.userId ?? null, now());
    if (this.config.logMail) console.log(`[oumua-mail] queued to=${to} subject="${subject}"\n${body}\n`);
  }
  /** Functions run when the server shuts down (workers, timers). */
  readonly closers: (() => void | Promise<void>)[] = [];
  setSessionCookie(ctx: Ctx, token: string | null) {
    const attrs = ["Path=/", "HttpOnly", "SameSite=Lax", ...(this.config.secureCookies ? ["Secure"] : [])];
    ctx.res.setHeader("set-cookie", token ? `${SESSION_COOKIE}=${token}; Max-Age=${30 * 86400}; ${attrs.join("; ")}` : `${SESSION_COOKIE}=; Max-Age=0; ${attrs.join("; ")}`);
  }

  listen(port: number, host = "127.0.0.1"): Promise<number> {
    return new Promise((resolve) => this.server.listen(port, host, () => resolve((this.server.address() as { port: number }).port)));
  }
  async close() {
    for (const c of this.closers.splice(0)) await c();
    const closed = new Promise<void>((r) => this.server.close(() => r()));
    this.server.closeIdleConnections?.();
    this.server.closeAllConnections?.(); // includes keep-alive sockets and open event streams
    await closed;
    this.db.close();
  }
}

// ---------- validation helpers ----------
export function str(body: unknown, key: string, opts: { min?: number; max?: number; optional?: boolean; re?: RegExp; label?: string } = {}): string {
  const v = (body as Record<string, unknown> | undefined)?.[key];
  if (v === undefined || v === null || v === "") {
    if (opts.optional) return "";
    throw new HttpError(400, `${opts.label ?? key} is required`);
  }
  if (typeof v !== "string") throw new HttpError(400, `${opts.label ?? key} must be a string`);
  const s = v.trim();
  if (opts.min && s.length < opts.min) throw new HttpError(400, `${opts.label ?? key} must be at least ${opts.min} characters`);
  if (s.length > (opts.max ?? 500)) throw new HttpError(400, `${opts.label ?? key} is too long`);
  if (opts.re && !opts.re.test(s)) throw new HttpError(400, `${opts.label ?? key} has an invalid format`);
  return s;
}
export const validName = (s: string, label: string) => { if (!NAME_RE.test(s)) throw new HttpError(400, `${label} must be 1–39 lowercase letters, digits or '-' (not at the ends)`); return s; };

function publicUser(db: Db, id: string) {
  return db.get("SELECT id, email, username, display_name AS displayName, bio, platform_role AS platformRole, email_verified_at AS emailVerifiedAt, notify_json AS notify, created_at AS createdAt FROM users WHERE id = ?", id) as Record<string, unknown> | undefined;
}
function withNotify(u: Record<string, unknown> | undefined) { if (u) u.notify = JSON.parse(String(u.notify)); return u; }

// =====================================================================================
// Accounts, sessions, API keys, organizations
// =====================================================================================
function registerAccountRoutes(app: App) {
  const { router: r, db } = app;

  r.get("/api/health", () => ({ ok: true, service: "oumua-platform", schema: db.version(), time: now() }));

  r.post("/api/auth/register", async (ctx) => {
    app.limiter.check(`register:${ctx.ip}`, app.config.registerLimitPerHour ?? 10, 3600_000);
    if (!app.flag("registrations.open", true)) throw new HttpError(503, "registration is temporarily closed");
    const email = str(ctx.body, "email", { re: EMAIL_RE, max: 254 }).toLowerCase();
    const username = validName(str(ctx.body, "username", { max: 39 }).toLowerCase(), "username");
    const password = validatePassword((ctx.body as Record<string, unknown>)?.password, email);
    if (db.get("SELECT 1 FROM users WHERE email = ? OR username = ?", email, username)) throw new HttpError(409, "that email or username is already registered");
    const hash = await hashPassword(password);
    const id = crypto.randomUUID();
    const t = now();
    // Referral attribution only (no rewards): ?ref=<username> on the sign-up link.
    const refUser = typeof (ctx.body as Record<string, unknown>)?.ref === "string" ? db.get<{ id: string }>("SELECT id FROM users WHERE username = ?", String((ctx.body as Record<string, unknown>).ref).toLowerCase().slice(0, 40)) : undefined;
    const source = typeof (ctx.body as Record<string, unknown>)?.source === "string" ? String((ctx.body as Record<string, unknown>).source).replace(/[^\w.-]/g, "").slice(0, 40) || null : null;
    const isFirstOwner = !!app.config.bootstrapOwnerEmail && app.config.bootstrapOwnerEmail.toLowerCase() === email && !db.get("SELECT 1 FROM users WHERE platform_role = 'owner'");
    db.run("INSERT INTO users (id, email, username, display_name, password_hash, platform_role, referred_by, signup_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, email, username, str(ctx.body, "displayName", { optional: true, max: 80 }) || username, hash, isFirstOwner ? "owner" : "developer", refUser?.id ?? null, source, t, t);
    const token = issueAuthToken(db, id, "verify_email", 48 * 3600_000);
    app.sendMail(email, "Verify your OUMUA account", `Welcome to OUMUA!\n\nConfirm your email address to publish packages, use the assistant and deploy apps.\n\nVerify email: ${app.config.publicUrl}/verify?token=${token}\n\nThis link expires in 48 hours. If you didn't create an account, ignore this email.`, { kind: "verification" });
    app.setSessionCookie(ctx, createSession(db, id, String(ctx.req.headers["user-agent"] ?? ""), ctx.ip));
    ctx.user = { id } as AuthUser;
    app.audit(ctx, "account.register", username);
    return { created: true, user: withNotify(publicUser(db, id)) };
  });

  r.post("/api/auth/login", async (ctx) => {
    app.limiter.check(`login:${ctx.ip}`, 20, 15 * 60_000);
    const login = str(ctx.body, "login", { label: "email or username", max: 254 }).toLowerCase();
    const password = str(ctx.body, "password", { max: 256 });
    app.limiter.check(`login-account:${login}`, 10, 15 * 60_000);
    const row = db.get<{ id: string; password_hash: string; status: string }>("SELECT id, password_hash, status FROM users WHERE email = ? OR username = ?", login, login);
    const ok = row ? await verifyPassword(password, row.password_hash) : await dummyVerify(password);
    if (!row || !ok) {
      app.audit(ctx, "security.login_failed", login.includes("@") ? login.replace(/^(.).*@/, "$1***@") : login, { knownAccount: !!row });
      throw new HttpError(401, "incorrect email/username or password");
    }
    if (row.status === "suspended") throw new HttpError(403, "this account is suspended");
    app.setSessionCookie(ctx, createSession(db, row.id, String(ctx.req.headers["user-agent"] ?? ""), ctx.ip));
    ctx.user = { id: row.id } as AuthUser;
    app.audit(ctx, "auth.login");
    return { user: withNotify(publicUser(db, row.id)) };
  });

  r.post("/api/auth/logout", (ctx) => {
    if (ctx.sessionId) db.run("DELETE FROM sessions WHERE id = ?", ctx.sessionId);
    app.setSessionCookie(ctx, null);
    return { ok: true };
  });

  r.get("/api/auth/me", (ctx) => ({ user: ctx.user ? withNotify(publicUser(db, ctx.user.id)) : null }));

  r.post("/api/auth/verify", (ctx) => {
    const userId = consumeAuthToken(db, (ctx.body as Record<string, unknown>)?.token, "verify_email");
    const first = !db.get("SELECT 1 FROM users WHERE id = ? AND email_verified_at IS NOT NULL", userId);
    db.run("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?", now(), now(), userId);
    app.audit({ ...ctx, user: { id: userId } as AuthUser }, "account.verify_email");
    if (first) { const u = db.get<{ email: string; username: string }>("SELECT email, username FROM users WHERE id = ?", userId)!; app.sendMail(u.email, "Welcome to OUMUA", welcomeBody(app.config.publicUrl, u.username), { kind: "welcome", userId }); }
    return { ok: true };
  });

  r.post("/api/auth/resend-verification", (ctx) => {
    const u = app.requireUser(ctx);
    app.limiter.check(`resend:${u.id}`, 5, 3600_000);
    if (u.email_verified_at) return { ok: true, alreadyVerified: true };
    const token = issueAuthToken(db, u.id, "verify_email", 48 * 3600_000);
    app.sendMail(u.email, "Verify your OUMUA account", `Confirm your email address.\n\nVerify email: ${app.config.publicUrl}/verify?token=${token}\n\nThis link expires in 48 hours.`, { kind: "verification" });
    return { ok: true };
  });

  r.post("/api/auth/forgot", (ctx) => {
    app.limiter.check(`forgot:${ctx.ip}`, 10, 3600_000);
    const email = str(ctx.body, "email", { max: 254 }).toLowerCase();
    const u = db.get<{ id: string }>("SELECT id FROM users WHERE email = ?", email);
    if (u) {
      const token = issueAuthToken(db, u.id, "reset_password", 3600_000);
      app.sendMail(email, "Reset your OUMUA password", `Someone asked to reset your OUMUA password. If it was you, choose a new one.\n\nReset password: ${app.config.publicUrl}/reset?token=${token}\n\nThe link expires in 1 hour. If it wasn't you, ignore this email; your password stays the same.`, { kind: "password_reset" });
    }
    return { ok: true }; // same answer whether or not the account exists
  });

  r.post("/api/auth/reset", async (ctx) => {
    app.limiter.check(`reset:${ctx.ip}`, 10, 3600_000);
    const userId = consumeAuthToken(db, (ctx.body as Record<string, unknown>)?.token, "reset_password");
    const email = db.get<{ email: string }>("SELECT email FROM users WHERE id = ?", userId)!.email;
    const pw = validatePassword((ctx.body as Record<string, unknown>)?.password, email);
    db.run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", await hashPassword(pw), now(), userId);
    db.run("DELETE FROM sessions WHERE user_id = ?", userId); // sign out everywhere
    app.audit({ ...ctx, user: { id: userId } as AuthUser }, "account.password_reset");
    return { ok: true };
  });

  r.post("/api/auth/password", async (ctx) => {
    const u = app.requireUser(ctx);
    const row = db.get<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = ?", u.id)!;
    if (!(await verifyPassword(str(ctx.body, "current", { max: 256 }), row.password_hash))) throw new HttpError(403, "current password is incorrect");
    const pw = validatePassword((ctx.body as Record<string, unknown>)?.next, u.email);
    db.run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", await hashPassword(pw), now(), u.id);
    db.run("DELETE FROM sessions WHERE user_id = ? AND id <> ?", u.id, ctx.sessionId ?? "");
    app.audit(ctx, "account.password_change");
    app.sendMail(ctx.user!.email, "Your OUMUA password was changed", `The password for ${ctx.user!.username} was changed${ctx.ip ? ` from ${ctx.ip}` : ""} at ${now().replace("T", " ").slice(0, 16)} UTC. Other sessions were signed out.\n\nIf this wasn't you, reset your password now: ${app.config.publicUrl}/signin/?mode=forgot`, { kind: "security" });
    return { ok: true };
  });

  r.get("/api/auth/sessions", (ctx) => {
    const u = app.requireUser(ctx);
    return { sessions: db.all("SELECT id, created_at AS createdAt, last_seen_at AS lastSeenAt, user_agent AS userAgent, ip FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC", u.id)
      .map((s) => ({ ...s, current: s.id === ctx.sessionId })) };
  });
  r.delete("/api/auth/sessions/:id", (ctx) => {
    const u = app.requireUser(ctx);
    const res = db.run("DELETE FROM sessions WHERE id = ? AND user_id = ?", ctx.params.id, u.id);
    if (!Number(res.changes)) throw new HttpError(404, "session not found");
    return { ok: true };
  });

  // ---------- account ----------
  r.patch("/api/account", (ctx) => {
    const u = app.requireUser(ctx);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    if (b.displayName !== undefined) db.run("UPDATE users SET display_name = ? WHERE id = ?", str(b, "displayName", { max: 80, optional: true }), u.id);
    if (b.bio !== undefined) db.run("UPDATE users SET bio = ? WHERE id = ?", str(b, "bio", { max: 500, optional: true }), u.id);
    if (b.notify !== undefined) {
      const n = b.notify as Record<string, unknown>;
      if (!n || typeof n !== "object") throw new HttpError(400, "notify must be an object");
      const clean = { security: true, product: n.product === true, packages: n.packages !== false, deploys: n.deploys !== false }; // security mail cannot be disabled
      db.run("UPDATE users SET notify_json = ? WHERE id = ?", JSON.stringify(clean), u.id);
    }
    db.run("UPDATE users SET updated_at = ? WHERE id = ?", now(), u.id);
    app.audit(ctx, "account.update");
    return { user: withNotify(publicUser(db, u.id)) };
  });

  r.get("/api/account/export", (ctx) => {
    const u = app.requireUser(ctx);
    app.limiter.check(`export:${u.id}`, 10, 3600_000);
    const projects = db.all("SELECT * FROM projects WHERE owner_user_id = ?", u.id).map((p) => ({ ...p, files: db.all("SELECT path, content, updated_at FROM project_files WHERE project_id = ?", p.id) }));
    return {
      exportedAt: now(),
      user: withNotify(publicUser(db, u.id)),
      sessions: db.all("SELECT created_at, last_seen_at, user_agent, ip FROM sessions WHERE user_id = ?", u.id),
      apiKeys: db.all("SELECT name, prefix, created_at, last_used_at, revoked_at FROM api_keys WHERE user_id = ?", u.id),
      memberships: db.all("SELECT o.slug, m.role, m.created_at FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ?", u.id),
      projects,
      activity: db.all("SELECT action, target, meta_json, created_at FROM activity WHERE actor_id = ? ORDER BY id", u.id),
    };
  });

  r.delete("/api/account", async (ctx) => {
    const u = app.requireUser(ctx);
    const row = db.get<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = ?", u.id)!;
    if (!(await verifyPassword(str(ctx.body, "password", { max: 256 }), row.password_hash))) throw new HttpError(403, "password is incorrect");
    const soleOwner = db.get<{ slug: string }>(`SELECT o.slug FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? AND m.role = 'owner'
      AND (SELECT COUNT(*) FROM memberships x WHERE x.org_id = m.org_id AND x.role = 'owner') = 1`, u.id);
    if (soleOwner) throw new HttpError(409, `you are the only owner of '${soleOwner.slug}'; transfer ownership or delete the organization first`);
    app.hooks.accountState?.(u.id, false);
    db.tx(() => {
      app.audit(ctx, "account.delete", u.username);
      db.run("DELETE FROM users WHERE id = ?", u.id); // cascades sessions, keys, memberships, personal projects
      db.run("UPDATE activity SET actor_id = NULL, ip = '' WHERE actor_id = ?", u.id); // keep audit trail, drop personal data
    });
    app.setSessionCookie(ctx, null);
    return { ok: true };
  });

  // ---------- API keys ----------
  r.get("/api/keys", (ctx) => {
    const u = app.requireUser(ctx);
    return { keys: db.all("SELECT id, name, prefix, created_at AS createdAt, last_used_at AS lastUsedAt FROM api_keys WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC", u.id) };
  });
  r.post("/api/keys", (ctx) => {
    const u = app.requireUser(ctx);
    if (ctx.viaApiKey) throw new HttpError(403, "API keys cannot create API keys; sign in to the website");
    const name = str(ctx.body, "name", { max: 60 });
    if (Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND revoked_at IS NULL", u.id)!.n) >= 25) throw new HttpError(409, "you have reached the limit of 25 active API keys");
    const k = createApiKey(db, u.id, name);
    app.audit(ctx, "apikey.create", name);
    app.sendMail(u.email, "A new OUMUA API key was created", `An API key named "${name}" was created for your account. API keys can publish packages and deploy apps as you.\n\nIf you didn't create it, revoke it in Studio → Account and change your password: ${app.config.publicUrl}/account/`, { kind: "security" });
    return { created: true, id: k.id, key: k.key, prefix: k.prefix, note: "Copy this key now; it will not be shown again." };
  });
  r.delete("/api/keys/:id", (ctx) => {
    const u = app.requireUser(ctx);
    const res = db.run("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL", now(), ctx.params.id, u.id);
    if (!Number(res.changes)) throw new HttpError(404, "API key not found");
    app.audit(ctx, "apikey.revoke", ctx.params.id);
    return { ok: true };
  });

  // ---------- organizations ----------
  const orgBySlug = (slug: string) => {
    const o = db.get<{ id: string; slug: string; name: string; created_at: string }>("SELECT * FROM orgs WHERE slug = ?", slug);
    if (!o) throw new HttpError(404, "organization not found");
    return o;
  };

  r.post("/api/orgs", (ctx) => {
    const u = app.requireVerified(ctx);
    const slug = validName(str(ctx.body, "slug", { max: 39 }).toLowerCase(), "organization slug");
    const name = str(ctx.body, "name", { max: 80 });
    if (db.get("SELECT 1 FROM orgs WHERE slug = ?", slug) || db.get("SELECT 1 FROM users WHERE username = ?", slug)) throw new HttpError(409, "that name is taken");
    const id = crypto.randomUUID();
    db.tx(() => {
      db.run("INSERT INTO orgs (id, slug, name, created_at) VALUES (?, ?, ?, ?)", id, slug, name, now());
      db.run("INSERT INTO memberships (org_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)", id, u.id, now());
    });
    app.audit(ctx, "org.create", slug, {}, { orgId: id });
    return { created: true, org: { id, slug, name, role: "owner" } };
  });

  r.get("/api/orgs", (ctx) => {
    const u = app.requireUser(ctx);
    return { orgs: db.all("SELECT o.id, o.slug, o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.slug", u.id) };
  });

  r.get("/api/orgs/:slug", (ctx) => {
    const o = orgBySlug(ctx.params.slug);
    const role = app.requireOrgRole(o.id, ctx, "viewer");
    const members = db.all("SELECT u.id, u.username, u.display_name AS displayName, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY u.username", o.id);
    const invites = ORG_RANK[role] >= ORG_RANK.admin ? db.all("SELECT email, role, created_at AS createdAt, expires_at AS expiresAt FROM invites WHERE org_id = ? AND accepted_at IS NULL AND expires_at > ?", o.id, now()) : [];
    return { org: { ...o, role }, members, invites };
  });

  r.post("/api/orgs/:slug/invites", (ctx) => {
    const o = orgBySlug(ctx.params.slug);
    app.requireOrgRole(o.id, ctx, "admin");
    app.limiter.check(`invite:${ctx.user!.id}`, 50, 3600_000);
    const email = str(ctx.body, "email", { re: EMAIL_RE, max: 254 }).toLowerCase();
    const role = str(ctx.body, "role", { optional: true }) || "member";
    if (!["admin", "member", "viewer"].includes(role)) throw new HttpError(400, "role must be admin, member or viewer");
    const existing = db.get<{ id: string }>("SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.email = ? AND m.org_id = ?", email, o.id);
    if (existing) throw new HttpError(409, "that person is already a member");
    const token = newToken();
    db.run("INSERT INTO invites (id, org_id, email, role, invited_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)", sha256(token), o.id, email, role, ctx.user!.id, now(), new Date(Date.now() + 7 * 864e5).toISOString());
    app.sendMail(email, `You're invited to ${o.name} on OUMUA`, `${ctx.user!.username} invited you to join ${o.name} on OUMUA as ${role}.\n\nAccept invitation: ${app.config.publicUrl}/invite?token=${token}\n\nThe invitation expires in 7 days. You need an OUMUA account with this email address.`, { kind: "invite" });
    app.audit(ctx, "org.invite", email, { role }, { orgId: o.id });
    return { created: true };
  });

  r.post("/api/invites/accept", (ctx) => {
    const u = app.requireVerified(ctx);
    const token = str(ctx.body, "token");
    const inv = db.get<{ id: string; org_id: string; email: string; role: string; expires_at: string; accepted_at: string | null }>("SELECT * FROM invites WHERE id = ?", sha256(token));
    if (!inv || inv.accepted_at || inv.expires_at < now()) throw new HttpError(400, "this invitation is invalid or has expired");
    if (inv.email.toLowerCase() !== u.email.toLowerCase()) throw new HttpError(403, "this invitation was sent to a different email address");
    db.tx(() => {
      db.run("INSERT OR IGNORE INTO memberships (org_id, user_id, role, created_at) VALUES (?, ?, ?, ?)", inv.org_id, u.id, inv.role, now());
      db.run("UPDATE invites SET accepted_at = ? WHERE id = ?", now(), inv.id);
    });
    app.audit(ctx, "org.join", u.username, { role: inv.role }, { orgId: inv.org_id });
    const o = db.get<{ slug: string }>("SELECT slug FROM orgs WHERE id = ?", inv.org_id)!;
    return { ok: true, org: o.slug, role: inv.role };
  });

  r.patch("/api/orgs/:slug/members/:userId", (ctx) => {
    const o = orgBySlug(ctx.params.slug);
    const myRole = app.requireOrgRole(o.id, ctx, "admin");
    const role = str(ctx.body, "role");
    if (!(ORG_ROLES as readonly string[]).includes(role)) throw new HttpError(400, "invalid role");
    const target = app.orgRole(o.id, ctx.params.userId);
    if (!target) throw new HttpError(404, "member not found");
    if ((role === "owner" || target === "owner") && myRole !== "owner") throw new HttpError(403, "only owners can grant or remove ownership");
    if (target === "owner" && role !== "owner" && countOwners(db, o.id) === 1) throw new HttpError(409, "an organization needs at least one owner");
    db.run("UPDATE memberships SET role = ? WHERE org_id = ? AND user_id = ?", role, o.id, ctx.params.userId);
    app.audit(ctx, "org.member_role", ctx.params.userId, { from: target, to: role }, { orgId: o.id });
    return { ok: true };
  });

  r.delete("/api/orgs/:slug/members/:userId", (ctx) => {
    const o = orgBySlug(ctx.params.slug);
    const self = ctx.user?.id === ctx.params.userId;
    const myRole = self ? app.requireOrgRole(o.id, ctx, "viewer") : app.requireOrgRole(o.id, ctx, "admin");
    const target = app.orgRole(o.id, ctx.params.userId);
    if (!target) throw new HttpError(404, "member not found");
    if (target === "owner" && !self && myRole !== "owner") throw new HttpError(403, "only owners can remove owners");
    if (target === "owner" && countOwners(db, o.id) === 1) throw new HttpError(409, "an organization needs at least one owner");
    db.run("DELETE FROM memberships WHERE org_id = ? AND user_id = ?", o.id, ctx.params.userId);
    app.audit(ctx, self ? "org.leave" : "org.member_remove", ctx.params.userId, {}, { orgId: o.id });
    return { ok: true };
  });

  r.delete("/api/orgs/:slug", (ctx) => {
    const o = orgBySlug(ctx.params.slug);
    app.requireOrgRole(o.id, ctx, "owner");
    if (str(ctx.body, "confirm") !== o.slug) throw new HttpError(400, "type the organization slug to confirm");
    app.audit(ctx, "org.delete", o.slug, {}, { orgId: o.id });
    db.run("DELETE FROM orgs WHERE id = ?", o.id);
    return { ok: true };
  });

  r.get("/api/orgs/:slug/activity", (ctx) => {
    const o = orgBySlug(ctx.params.slug);
    app.requireOrgRole(o.id, ctx, "member");
    return { activity: db.all("SELECT a.id, u.username AS actor, a.action, a.target, a.meta_json AS meta, a.created_at AS createdAt FROM activity a LEFT JOIN users u ON u.id = a.actor_id WHERE a.org_id = ? ORDER BY a.id DESC LIMIT 200", o.id) };
  });

  r.get("/api/activity", (ctx) => {
    const u = app.requireUser(ctx);
    return { activity: db.all("SELECT id, action, target, meta_json AS meta, created_at AS createdAt FROM activity WHERE actor_id = ? ORDER BY id DESC LIMIT 200", u.id) };
  });

  r.get("/api/users/:username", (ctx) => {
    const u = db.get("SELECT id, username, display_name AS displayName, bio, created_at AS createdAt FROM users WHERE username = ?", ctx.params.username);
    if (!u) throw new HttpError(404, "user not found");
    return { user: u };
  });
}

function countOwners(db: Db, orgId: string): number {
  return Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'owner'", orgId)!.n);
}
