// OUMUA Cloud API: apps, deployments (build → start → health check → live), rollbacks, logs,
// metrics, environment variables, encrypted secrets, custom domains, app storage, workflows and
// schedules, usage, and administration. Every route checks ownership on the server.
import { notifyApp } from "../notify.js";
import * as dns from "node:dns/promises";
import * as http from "node:http";
import * as crypto from "node:crypto";
import { App, str } from "../app.js";
import { now } from "../db.js";
import { Ctx, HttpError, send } from "../http.js";
import type { PackageResolver } from "../pkgfiles.js";
import { AppRow, CloudManager } from "./manager.js";
import { parseCron, runWorkflow, validateDefinition, validateInput, WorkflowDef, WorkflowError } from "./workflows.js";

const APP_NAME = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;
const RESERVED = new Set(["www", "api", "admin", "app", "apps", "studio", "docs", "cloud", "mail", "status", "oumua"]);
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const MAX_FILES = 300, MAX_BYTES = 8 * 1024 * 1024;

export interface CloudDeps {
  manager: CloudManager;
  resolver: PackageResolver;
  readFiles: (ctx: Ctx, id: string) => { project: { id: string }; files: Record<string, string> };
  limitsFor: (userId: string) => { cloudApps: number; cloudMemoryMb: number };
  appsDomain?: string;            // e.g. apps.example.com → <name>.apps.example.com
  domainTarget?: string;          // CNAME target shown to users for custom domains
}

export function registerCloudRoutes(app: App, deps: CloudDeps) {
  const { router: r, db } = app;
  const { manager } = deps;
  const deploying = new Set<string>();

  // ---------- access ----------
  const canManage = (a: AppRow, ctx: Ctx) => {
    const u = ctx.user;
    if (!u) return false;
    if (a.owner_user_id === u.id) return true;
    return !!a.owner_org_id && ["owner", "admin", "member"].includes(app.orgRole(a.owner_org_id, u.id) ?? "");
  };
  const load = (ctx: Ctx): AppRow => {
    app.requireUser(ctx);
    const a = db.get<AppRow>("SELECT * FROM apps WHERE name = ?", ctx.params.name);
    if (!a || !canManage(a, ctx)) throw new HttpError(404, `app '${ctx.params.name}' not found`);
    return a;
  };
  const urlOf = (a: { name: string }) => deps.appsDomain ? `https://${a.name}.${deps.appsDomain}` : `${app.config.publicUrl}/apps/${a.name}/`;
  const view = (a: AppRow) => {
    const live = a.live_deployment_id ? db.get<{ version: number; created_at: string }>("SELECT version, created_at FROM deployments WHERE id = ?", a.live_deployment_id) : undefined;
    const st = manager.status(a.id);
    return {
      name: a.name, url: urlOf(a), projectId: a.project_id, desiredState: a.desired_state, memoryMb: a.memory_mb, allowNet: a.allow_net === 1, aiModel: a.ai_model, healthPath: a.health_path,
      env: JSON.parse(a.env_json), secrets: db.all<{ name: string }>("SELECT name FROM app_secrets WHERE app_id = ? ORDER BY name", a.id).map((s) => s.name),
      status: st?.running ? "running" : a.desired_state === "stopped" ? "stopped" : a.live_deployment_id ? "crashed" : "not deployed",
      live: live ? { version: live.version, deployedAt: live.created_at } : null, instance: st,
      domains: db.all("SELECT hostname, verified_at AS verifiedAt FROM app_domains WHERE app_id = ?", a.id),
      owner: a.owner_org_id ? db.get<{ slug: string }>("SELECT slug FROM orgs WHERE id = ?", a.owner_org_id)?.slug : db.get<{ username: string }>("SELECT username FROM users WHERE id = ?", a.owner_user_id)?.username,
    };
  };

  // ---------- apps ----------
  r.get("/api/cloud/apps", (ctx) => {
    const u = app.requireUser(ctx);
    const rows = db.all<AppRow>("SELECT * FROM apps WHERE owner_user_id = ? OR owner_org_id IN (SELECT org_id FROM memberships WHERE user_id = ? AND role IN ('owner','admin','member')) ORDER BY name", u.id, u.id);
    return { apps: rows.map(view), limits: deps.limitsFor(u.id), deploysEnabled: app.flag("cloud.deploys", true), secretsAvailable: manager.secrets.available };
  });

  r.post("/api/cloud/apps", (ctx) => {
    const u = app.requireVerified(ctx);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const name = str(b, "name", { max: 40 }).toLowerCase();
    if (!APP_NAME.test(name) || RESERVED.has(name)) throw new HttpError(400, "app names are 3–40 lowercase letters, digits or '-', starting with a letter");
    if (db.get("SELECT 1 FROM apps WHERE name = ?", name)) throw new HttpError(409, `the name '${name}' is taken`);
    let orgId: string | null = null;
    if (typeof b.org === "string" && b.org) {
      const o = db.get<{ id: string }>("SELECT id FROM orgs WHERE slug = ?", b.org);
      if (!o) throw new HttpError(404, "organization not found");
      app.requireOrgRole(o.id, ctx, "admin");
      orgId = o.id;
    }
    const limits = deps.limitsFor(u.id);
    const owned = Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM apps WHERE owner_user_id = ?", u.id)!.n);
    if (!orgId && owned >= limits.cloudApps) throw new HttpError(402, `your plan allows ${limits.cloudApps} Cloud app${limits.cloudApps === 1 ? "" : "s"}; delete one or upgrade`);
    const memory = b.memoryMb === undefined ? Math.min(128, limits.cloudMemoryMb) : Number(b.memoryMb);
    if (!Number.isInteger(memory) || memory < 64 || memory > limits.cloudMemoryMb) throw new HttpError(400, `memoryMb must be 64–${limits.cloudMemoryMb} on your plan`);
    let projectId: string | null = null;
    if (typeof b.projectId === "string") projectId = deps.readFiles(ctx, b.projectId).project.id;
    const id = crypto.randomUUID();
    db.run("INSERT INTO apps (id, name, owner_user_id, owner_org_id, project_id, memory_mb, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, name, orgId ? null : u.id, orgId, projectId, memory, now(), now());
    app.audit(ctx, "cloud.app.create", name);
    return { created: true, app: view(db.get<AppRow>("SELECT * FROM apps WHERE id = ?", id)!) };
  });

  r.get("/api/cloud/apps/:name", (ctx) => ({ app: view(load(ctx)) }));

  r.patch("/api/cloud/apps/:name", (ctx) => {
    const a = load(ctx);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const limits = deps.limitsFor(ctx.user!.id);
    if (b.memoryMb !== undefined) { const m = Number(b.memoryMb); if (!Number.isInteger(m) || m < 64 || m > limits.cloudMemoryMb) throw new HttpError(400, `memoryMb must be 64–${limits.cloudMemoryMb} on your plan`); db.run("UPDATE apps SET memory_mb = ? WHERE id = ?", m, a.id); }
    if (b.allowNet !== undefined) { if (typeof b.allowNet !== "boolean") throw new HttpError(400, "allowNet must be true or false"); db.run("UPDATE apps SET allow_net = ? WHERE id = ?", b.allowNet ? 1 : 0, a.id); }
    if (b.aiModel !== undefined) { const m = b.aiModel === null || b.aiModel === "" ? null : str(b, "aiModel", { max: 100, re: /^(anthropic|openai|ollama|mock):[\w.:-]+$/ }); db.run("UPDATE apps SET ai_model = ? WHERE id = ?", m, a.id); }
    if (b.healthPath !== undefined) db.run("UPDATE apps SET health_path = ? WHERE id = ?", str(b, "healthPath", { max: 200, re: /^\/[\w./-]*$/ }), a.id);
    if (b.projectId !== undefined) db.run("UPDATE apps SET project_id = ? WHERE id = ?", b.projectId ? deps.readFiles(ctx, String(b.projectId)).project.id : null, a.id);
    db.run("UPDATE apps SET updated_at = ? WHERE id = ?", now(), a.id);
    app.audit(ctx, "cloud.app.update", a.name, { fields: Object.keys(b) });
    return { app: view(db.get<AppRow>("SELECT * FROM apps WHERE id = ?", a.id)!), note: "Settings apply on the next deploy or restart." };
  });

  r.delete("/api/cloud/apps/:name", (ctx) => {
    const a = load(ctx);
    if (str(ctx.body, "confirm") !== a.name) throw new HttpError(400, "type the app name to confirm");
    manager.stop(a.id);
    db.run("DELETE FROM apps WHERE id = ?", a.id);
    app.audit(ctx, "cloud.app.delete", a.name);
    return { ok: true };
  });

  // ---------- deploy / rollback ----------
  const doDeploy = async (ctx: Ctx, a: AppRow, files: Record<string, string>, entry: string, source: string, rollbackOf: number | null) => {
    if (!app.flag("cloud.deploys", true)) throw new HttpError(503, "deployments are temporarily disabled");
    if (deploying.has(a.id)) throw new HttpError(409, "a deployment of this app is already in progress");
    deploying.add(a.id);
    const version = Number(db.get<{ v: number }>("SELECT COALESCE(MAX(version), 0) AS v FROM deployments WHERE app_id = ?", a.id)!.v) + 1;
    const id = crypto.randomUUID();
    const lines: string[] = [];
    const logLine = (s: string) => { lines.push(`${new Date().toISOString().slice(11, 19)} ${s}`); };
    db.run("INSERT INTO deployments (id, app_id, version, status, source, files_json, entry, rollback_of, created_by, created_at) VALUES (?, ?, ?, 'building', ?, '{}', ?, ?, ?, ?)", id, a.id, version, source, entry, rollbackOf, ctx.user!.id, now());
    const finish = (status: string, error: string | null) => {
      db.run("UPDATE deployments SET status = ?, log = ?, error = ?, finished_at = ? WHERE id = ?", status, lines.join("\n"), error, now(), id);
      if (status === "failed") notifyApp(app, a.id, "Deployment of {app} v" + version + " failed", `The deployment of {app} v${version} (${source}) failed:\n\n${error}\n\n${a.live_deployment_id ? "The previous release is still serving traffic." : "Nothing is serving traffic for this app yet."}`);
      deploying.delete(a.id);
      return { version, status, error, log: lines, url: urlOf(a) };
    };
    try {
      logLine(`Deploying ${a.name} v${version} from ${source}${rollbackOf ? ` (rollback to v${rollbackOf})` : ""}`);
      const n = Object.keys(files).length, bytes = Object.values(files).reduce((s, c) => s + c.length, 0);
      if (n > MAX_FILES || bytes > MAX_BYTES) return finish("failed", `deployments are limited to ${MAX_FILES} files and 8 MB`);
      if (!files[entry]) return finish("failed", `entry file '${entry}' not found`);
      logLine(`${n} files, ${(bytes / 1024).toFixed(1)} KB; entry ${entry}`);
      let built = files;
      if (Object.keys(deps.resolver.depsOf(files)).length) { logLine("Installing packages from oumua.lock"); built = deps.resolver.attach(files, ctx.user!.id, logLine); }
      db.run("UPDATE deployments SET status = 'starting', files_json = ? WHERE id = ?", JSON.stringify(built), id);
      logLine("Compiling and starting in an isolated process");
      const res = await manager.release(db.get<AppRow>("SELECT * FROM apps WHERE id = ?", a.id)!, { id, version, files: built, entry }, logLine);
      if (!res.ok) { logLine(a.live_deployment_id ? "The previous release keeps serving traffic." : "Nothing is serving traffic for this app yet."); return finish("failed", res.error ?? "failed"); }
      db.tx(() => {
        db.run("UPDATE deployments SET status = 'superseded' WHERE app_id = ? AND status = 'live'", a.id);
        db.run("UPDATE apps SET live_deployment_id = ?, desired_state = 'running', updated_at = ? WHERE id = ?", id, now(), a.id);
      });
      logLine(`✔ v${version} is live at ${urlOf(a)}`);
      app.metric("cloud_deploy", ctx.user!.id);
      return finish("live", null);
    } catch (e) {
      logLine(`✖ ${(e as Error).message}`);
      return finish("failed", (e as Error).message);
    } finally { deploying.delete(a.id); }
  };

  r.post("/api/cloud/apps/:name/deploy", async (ctx) => {
    const a = load(ctx);
    app.requireVerified(ctx);
    app.limiter.check(`deploy:${ctx.user!.id}`, 30, 3600_000);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    let files: Record<string, string>, source: string;
    if (b.files && typeof b.files === "object") {
      files = {};
      for (const [k, v] of Object.entries(b.files as Record<string, unknown>)) {
        if (typeof v !== "string" || !/^[\w./-]{1,200}$/.test(k) || k.includes("..") || k.startsWith("/")) throw new HttpError(400, `invalid file '${k}'`);
        files[k] = v;
      }
      source = typeof b.client === "string" && /^[\w-]{1,30}$/.test(b.client) ? `upload (${b.client})` : "upload";
    } else {
      const pid = typeof b.projectId === "string" ? b.projectId : a.project_id;
      if (!pid) throw new HttpError(400, "choose a project to deploy (or upload files with the CLI: oumua deploy)");
      files = deps.readFiles(ctx, pid).files;
      source = `project ${pid.slice(0, 8)}`;
      if (!a.project_id) db.run("UPDATE apps SET project_id = ? WHERE id = ?", pid, a.id);
    }
    const entry = (typeof b.entry === "string" && b.entry) || /entry\s*=\s*"([^"]+)"/.exec(files["oumua.toml"] ?? "")?.[1] || "src/main.oum";
    const out = await doDeploy(ctx, a, files, entry, source, null);
    app.audit(ctx, "cloud.deploy", `${a.name} v${out.version}`, { status: out.status });
    if (out.status === "live") sendNotice(a, `Deployed ${a.name} v${out.version}`, `Release v${out.version} of ${a.name} is live at ${out.url}.`);
    else sendNotice(a, `Deployment of ${a.name} failed`, `Release v${out.version} of ${a.name} failed: ${out.error}\n\nThe previous release${a.live_deployment_id ? " keeps serving traffic" : " — none is live"}.\n\nLogs: ${app.config.publicUrl}/cloud/#/app/${a.name}`);
    return { created: true, deployment: out };
  });

  r.post("/api/cloud/apps/:name/rollback", async (ctx) => {
    const a = load(ctx);
    const b = (ctx.body ?? {}) as { version?: unknown };
    const target = b.version !== undefined ? db.get<{ version: number; files_json: string; entry: string; status: string }>("SELECT version, files_json, entry, status FROM deployments WHERE app_id = ? AND version = ?", a.id, Number(b.version))
      : db.get<{ version: number; files_json: string; entry: string; status: string }>("SELECT version, files_json, entry, status FROM deployments WHERE app_id = ? AND status = 'superseded' ORDER BY version DESC LIMIT 1", a.id);
    if (!target) throw new HttpError(404, b.version !== undefined ? `version ${b.version} not found` : "there is no previous release to roll back to");
    if (target.status === "failed" || target.status === "building") throw new HttpError(409, `v${target.version} never ran successfully; choose a release that was live before`);
    const files = JSON.parse(target.files_json) as Record<string, string>;
    const out = await doDeploy(ctx, a, files, target.entry, `rollback of v${target.version}`, target.version);
    app.audit(ctx, "cloud.rollback", `${a.name} → v${target.version}`, { status: out.status, newVersion: out.version });
    return { created: true, deployment: out };
  });

  r.get("/api/cloud/apps/:name/deployments", (ctx) => {
    const a = load(ctx);
    return { deployments: db.all("SELECT d.version, d.status, d.source, d.error, d.rollback_of AS rollbackOf, d.created_at AS createdAt, d.finished_at AS finishedAt, u.username AS by FROM deployments d LEFT JOIN users u ON u.id = d.created_by WHERE d.app_id = ? ORDER BY d.version DESC LIMIT 100", a.id) };
  });
  r.get("/api/cloud/apps/:name/deployments/:version", (ctx) => {
    const a = load(ctx);
    const d = db.get<Record<string, unknown> & { files_json: string }>("SELECT version, status, source, entry, log, error, rollback_of AS rollbackOf, created_at AS createdAt, finished_at AS finishedAt, files_json FROM deployments WHERE app_id = ? AND version = ?", a.id, Number(ctx.params.version));
    if (!d) throw new HttpError(404, "deployment not found");
    const { files_json, ...rest } = d;
    return { deployment: { ...rest, files: Object.keys(JSON.parse(files_json)).filter((p) => !p.startsWith("oumua_modules/")) } };
  });

  // ---------- lifecycle ----------
  r.post("/api/cloud/apps/:name/stop", (ctx) => {
    const a = load(ctx);
    db.run("UPDATE apps SET desired_state = 'stopped', updated_at = ? WHERE id = ?", now(), a.id);
    manager.stop(a.id);
    app.audit(ctx, "cloud.app.stop", a.name);
    return { ok: true };
  });
  for (const verb of ["start", "restart"] as const) {
    r.post(`/api/cloud/apps/:name/${verb}`, async (ctx) => {
      const a = load(ctx);
      if (!a.live_deployment_id) throw new HttpError(409, "deploy the app first");
      db.run("UPDATE apps SET desired_state = 'running', updated_at = ? WHERE id = ?", now(), a.id);
      const res = await manager.restartLive(a.id);
      app.audit(ctx, `cloud.app.${verb}`, a.name, { ok: res.ok });
      if (!res.ok) throw new HttpError(502, `the app failed to start: ${res.error}`);
      return { ok: true, app: view(db.get<AppRow>("SELECT * FROM apps WHERE id = ?", a.id)!) };
    });
  }

  // ---------- logs, metrics ----------
  r.get("/api/cloud/apps/:name/logs", (ctx) => {
    const a = load(ctx);
    const after = Number(ctx.query.get("after") ?? 0) || 0;
    const limit = Math.min(Number(ctx.query.get("limit") ?? 200) || 200, 1000);
    const stream = ctx.query.get("stream");
    const rows = after
      ? db.all<{ id: number }>(`SELECT id, version, stream, message, created_at AS createdAt FROM app_logs WHERE app_id = ? AND id > ? ${stream ? "AND stream = ?" : ""} ORDER BY id LIMIT ?`, a.id, after, ...(stream ? [stream] : []), limit)
      : db.all<{ id: number }>(`SELECT * FROM (SELECT id, version, stream, message, created_at AS createdAt FROM app_logs WHERE app_id = ? ${stream ? "AND stream = ?" : ""} ORDER BY id DESC LIMIT ?) ORDER BY id`, a.id, ...(stream ? [stream] : []), limit);
    return { logs: rows, cursor: rows.length ? rows[rows.length - 1].id : after };
  });

  r.get("/api/cloud/apps/:name/metrics", (ctx) => {
    const a = load(ctx);
    manager.flushMetrics();
    const hours = Math.min(Number(ctx.query.get("hours") ?? 24) || 24, 24 * 7);
    const since = new Date(Date.now() - hours * 3600_000).toISOString().slice(0, 16);
    const rows = db.all<{ minute: string; requests: number; errors: number; total_ms: number; max_ms: number; rss_mb: number | null }>("SELECT * FROM app_metrics WHERE app_id = ? AND minute >= ? ORDER BY minute", a.id, since);
    const tot = rows.reduce((s, x) => ({ requests: s.requests + x.requests, errors: s.errors + x.errors, ms: s.ms + x.total_ms }), { requests: 0, errors: 0, ms: 0 });
    return {
      hours, series: rows.map((x) => ({ minute: x.minute, requests: x.requests, errors: x.errors, avgMs: x.requests ? +(x.total_ms / x.requests).toFixed(1) : null, maxMs: +x.max_ms.toFixed(1), rssMb: x.rss_mb })),
      totals: { requests: tot.requests, errors: tot.errors, errorRate: tot.requests ? +(tot.errors / tot.requests).toFixed(4) : 0, avgMs: tot.requests ? +(tot.ms / tot.requests).toFixed(1) : null },
      instance: manager.status(a.id),
    };
  });

  // ---------- configuration: env and secrets ----------
  r.put("/api/cloud/apps/:name/env", (ctx) => {
    const a = load(ctx);
    const vars = (ctx.body as { vars?: unknown })?.vars;
    if (!vars || typeof vars !== "object" || Array.isArray(vars)) throw new HttpError(400, "vars must be an object of NAME: value");
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(vars as Record<string, unknown>)) {
      if (!ENV_NAME.test(k)) throw new HttpError(400, `invalid variable name '${k}' (UPPER_CASE letters, digits, '_')`);
      if (typeof v !== "string" || v.length > 4000) throw new HttpError(400, `${k} must be a string of at most 4000 characters`);
      if (db.get("SELECT 1 FROM app_secrets WHERE app_id = ? AND name = ?", a.id, k)) throw new HttpError(409, `${k} is already a secret`);
      clean[k] = v;
    }
    if (Object.keys(clean).length > 100) throw new HttpError(400, "at most 100 variables");
    db.run("UPDATE apps SET env_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(clean), now(), a.id);
    app.audit(ctx, "cloud.env.update", a.name, { names: Object.keys(clean) });
    return { ok: true, env: clean, note: "Restart or redeploy the app to apply changes." };
  });

  r.put("/api/cloud/apps/:name/secrets/:secret", (ctx) => {
    const a = load(ctx);
    if (!manager.secrets.available) throw new HttpError(503, "secrets are unavailable: the server operator must set OUMUA_SECRETS_KEY (32 random bytes, base64)");
    const name = ctx.params.secret;
    if (!ENV_NAME.test(name)) throw new HttpError(400, "secret names are UPPER_CASE letters, digits and '_'");
    const value = (ctx.body as { value?: unknown })?.value;
    if (typeof value !== "string" || !value || value.length > 16_000) throw new HttpError(400, "value must be a non-empty string (max 16 KB)");
    if (name in JSON.parse(a.env_json)) throw new HttpError(409, `${name} is already a plain environment variable`);
    db.run("INSERT INTO app_secrets (app_id, name, ciphertext, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(app_id, name) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at", a.id, name, manager.secrets.seal(value), now());
    app.audit(ctx, "cloud.secret.set", `${a.name}/${name}`);
    return { ok: true, note: "Restart or redeploy the app to apply changes." };
  });
  r.delete("/api/cloud/apps/:name/secrets/:secret", (ctx) => {
    const a = load(ctx);
    const res = db.run("DELETE FROM app_secrets WHERE app_id = ? AND name = ?", a.id, ctx.params.secret);
    if (!Number(res.changes)) throw new HttpError(404, "secret not found");
    app.audit(ctx, "cloud.secret.delete", `${a.name}/${ctx.params.secret}`);
    return { ok: true };
  });

  // ---------- storage ----------
  r.get("/api/cloud/apps/:name/storage", (ctx) => {
    const a = load(ctx);
    const prefix = ctx.query.get("prefix") ?? "";
    const rows = db.all<{ key: string; value: string; updated_at: string }>("SELECT key, value, updated_at FROM app_kv WHERE app_id = ? AND key LIKE ? ESCAPE '\\' ORDER BY key LIMIT 500", a.id, prefix.replace(/[%_\\]/g, (c) => "\\" + c) + "%");
    const usage = db.get<{ n: number; bytes: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(value)), 0) AS bytes FROM app_kv WHERE app_id = ?", a.id)!;
    return { keys: rows.map((x) => ({ key: x.key, size: x.value.length, preview: x.value.slice(0, 200), updatedAt: x.updated_at })), usage: { keys: Number(usage.n), bytes: Number(usage.bytes), maxKeys: 1000 } };
  });
  r.delete("/api/cloud/apps/:name/storage/:key", (ctx) => {
    const a = load(ctx);
    const res = db.run("DELETE FROM app_kv WHERE app_id = ? AND key = ?", a.id, decodeURIComponent(ctx.params.key));
    if (!Number(res.changes)) throw new HttpError(404, "key not found");
    app.audit(ctx, "cloud.storage.delete", a.name);
    return { ok: true };
  });

  // ---------- domains ----------
  r.post("/api/cloud/apps/:name/domains", (ctx) => {
    const a = load(ctx);
    const host = str(ctx.body, "hostname", { max: 253 }).toLowerCase();
    if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) throw new HttpError(400, "enter a hostname like app.example.com");
    if (deps.appsDomain && (host === deps.appsDomain || host.endsWith("." + deps.appsDomain))) throw new HttpError(400, "that hostname belongs to the platform");
    if (db.get("SELECT 1 FROM app_domains WHERE hostname = ?", host)) throw new HttpError(409, "that hostname is already connected to an app");
    const token = crypto.randomBytes(16).toString("hex");
    db.run("INSERT INTO app_domains (app_id, hostname, verify_token, created_at) VALUES (?, ?, ?, ?)", a.id, host, token, now());
    app.audit(ctx, "cloud.domain.add", `${a.name} ${host}`);
    return { created: true, hostname: host, dns: [
      { type: "TXT", name: `_oumua-verify.${host}`, value: `oumua-verify=${token}`, purpose: "proves you control the domain" },
      deps.domainTarget ? { type: "CNAME", name: host, value: deps.domainTarget, purpose: "sends traffic to OUMUA Cloud" } : { type: "CNAME", name: host, value: "(set OUMUA_CLOUD_DOMAIN_TARGET on the server)", purpose: "sends traffic to OUMUA Cloud" },
    ], note: "TLS certificates for custom domains are issued by your reverse proxy (see docs/DEPLOYMENT.md)." };
  });
  r.post("/api/cloud/apps/:name/domains/:hostname/verify", async (ctx) => {
    const a = load(ctx);
    const d = db.get<{ verify_token: string; verified_at: string | null }>("SELECT verify_token, verified_at FROM app_domains WHERE app_id = ? AND hostname = ?", a.id, ctx.params.hostname);
    if (!d) throw new HttpError(404, "domain not found");
    if (d.verified_at) return { ok: true, verified: true };
    let records: string[][] = [];
    try { records = await dns.resolveTxt(`_oumua-verify.${ctx.params.hostname}`); } catch (e) { return { ok: false, verified: false, reason: `TXT record not found yet (${(e as NodeJS.ErrnoException).code ?? "lookup failed"}). DNS changes can take a while to propagate.` }; }
    if (!records.some((r) => r.join("") === `oumua-verify=${d.verify_token}`)) return { ok: false, verified: false, reason: "a TXT record exists but its value doesn't match" };
    db.run("UPDATE app_domains SET verified_at = ? WHERE app_id = ? AND hostname = ?", now(), a.id, ctx.params.hostname);
    app.audit(ctx, "cloud.domain.verify", `${a.name} ${ctx.params.hostname}`);
    return { ok: true, verified: true };
  });
  r.delete("/api/cloud/apps/:name/domains/:hostname", (ctx) => {
    const a = load(ctx);
    const res = db.run("DELETE FROM app_domains WHERE app_id = ? AND hostname = ?", a.id, ctx.params.hostname);
    if (!Number(res.changes)) throw new HttpError(404, "domain not found");
    app.audit(ctx, "cloud.domain.remove", `${a.name} ${ctx.params.hostname}`);
    return { ok: true };
  });

  // ---------- actions and workflows ----------
  r.post("/api/cloud/apps/:name/actions/:action", async (ctx) => {
    const a = load(ctx);
    app.limiter.check(`action:${a.id}`, 120, 60_000);
    const input = typeof (ctx.body as { input?: unknown })?.input === "string" ? (ctx.body as { input: string }).input : JSON.stringify((ctx.body as { input?: unknown })?.input ?? null);
    const res = await manager.call(a.id, ctx.params.action, input);
    if (res.error) throw new HttpError(502, res.error);
    return res;
  });

  const wfView = (w: { id: string; name: string; definition_json: string; schedule: string | null; enabled: number; notify_on_failure: number; next_run_at: string | null; updated_at: string }) => ({
    name: w.name, definition: JSON.parse(w.definition_json), schedule: w.schedule, enabled: w.enabled === 1, notifyOnFailure: w.notify_on_failure === 1, nextRunAt: w.next_run_at, updatedAt: w.updated_at,
    lastRun: db.get("SELECT id, status, trigger, started_at AS startedAt, finished_at AS finishedAt FROM workflow_runs WHERE workflow_id = ? ORDER BY started_at DESC LIMIT 1", w.id) ?? null,
  });
  r.get("/api/cloud/apps/:name/workflows", (ctx) => {
    const a = load(ctx);
    return { workflows: db.all<Parameters<typeof wfView>[0]>("SELECT * FROM workflows WHERE app_id = ? ORDER BY name", a.id).map(wfView) };
  });
  r.put("/api/cloud/apps/:name/workflows/:wf", (ctx) => {
    const a = load(ctx);
    const name = ctx.params.wf;
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(name)) throw new HttpError(400, "workflow names are lowercase letters, digits and '-'");
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    let def: WorkflowDef, next: string | null = null;
    try {
      def = validateDefinition(b.definition);
      if (b.schedule) next = parseCron(String(b.schedule)).next(new Date()).toISOString();
    } catch (e) { if (e instanceof WorkflowError) throw new HttpError(400, e.message); throw e; }
    const enabled = b.enabled === false ? 0 : 1;
    const notify = b.notifyOnFailure === false ? 0 : 1;
    db.run(`INSERT INTO workflows (id, app_id, name, definition_json, schedule, enabled, notify_on_failure, next_run_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(app_id, name) DO UPDATE SET definition_json = excluded.definition_json, schedule = excluded.schedule, enabled = excluded.enabled, notify_on_failure = excluded.notify_on_failure, next_run_at = excluded.next_run_at, updated_at = excluded.updated_at`,
      crypto.randomUUID(), a.id, name, JSON.stringify(def), b.schedule ? String(b.schedule) : null, enabled, notify, next, now(), now());
    app.audit(ctx, "cloud.workflow.save", `${a.name}/${name}`);
    return { ok: true, workflow: wfView(db.get("SELECT * FROM workflows WHERE app_id = ? AND name = ?", a.id, name)!) };
  });
  r.delete("/api/cloud/apps/:name/workflows/:wf", (ctx) => {
    const a = load(ctx);
    const res = db.run("DELETE FROM workflows WHERE app_id = ? AND name = ?", a.id, ctx.params.wf);
    if (!Number(res.changes)) throw new HttpError(404, "workflow not found");
    app.audit(ctx, "cloud.workflow.delete", `${a.name}/${ctx.params.wf}`);
    return { ok: true };
  });

  async function execute(w: { id: string; app_id: string; name: string; definition_json: string; notify_on_failure: number }, trigger: string, input: unknown) {
    const def = JSON.parse(w.definition_json) as WorkflowDef;
    const runId = crypto.randomUUID();
    db.run("INSERT INTO workflow_runs (id, workflow_id, trigger, status, input, started_at) VALUES (?, ?, ?, 'running', ?, ?)", runId, w.id, trigger, JSON.stringify(input ?? null), now());
    manager.log(w.app_id, null, "workflow", `workflow ${w.name} started (${trigger})`);
    let result;
    try { validateInput(def, input); result = await runWorkflow(def, input, (action, text) => manager.call(w.app_id, action, text)); }
    catch (e) { result = { ok: false, steps: [], error: (e as Error).message }; }
    db.run("UPDATE workflow_runs SET status = ?, output = ?, steps_json = ?, error = ?, finished_at = ? WHERE id = ?", result.ok ? "succeeded" : "failed", result.ok ? JSON.stringify(result.output ?? null) : null, JSON.stringify(result.steps), result.error ?? null, now(), runId);
    manager.log(w.app_id, null, "workflow", `workflow ${w.name} ${result.ok ? "succeeded" : `failed: ${result.error}`}`);
    app.metric("cloud_workflow_run");
    if (!result.ok && w.notify_on_failure) { const a = db.get<AppRow>("SELECT * FROM apps WHERE id = ?", w.app_id); if (a) sendNotice(a, `Workflow ${w.name} failed`, `The workflow ${w.name} of ${a.name} failed (${trigger}): ${result.error}\n\nRun history: ${app.config.publicUrl}/cloud/#/app/${a.name}`); }
    return { runId, ...result };
  }

  r.post("/api/cloud/apps/:name/workflows/:wf/run", async (ctx) => {
    const a = load(ctx);
    app.limiter.check(`wfrun:${a.id}`, 60, 60_000);
    const w = db.get<{ id: string; app_id: string; name: string; definition_json: string; notify_on_failure: number }>("SELECT * FROM workflows WHERE app_id = ? AND name = ?", a.id, ctx.params.wf);
    if (!w) throw new HttpError(404, "workflow not found");
    const out = await execute(w, `manual by ${ctx.user!.username}`, (ctx.body as { input?: unknown })?.input ?? {});
    app.audit(ctx, "cloud.workflow.run", `${a.name}/${w.name}`, { ok: out.ok });
    return out;
  });
  r.get("/api/cloud/apps/:name/workflows/:wf/runs", (ctx) => {
    const a = load(ctx);
    const w = db.get<{ id: string }>("SELECT id FROM workflows WHERE app_id = ? AND name = ?", a.id, ctx.params.wf);
    if (!w) throw new HttpError(404, "workflow not found");
    return { runs: db.all<{ steps: string; input: string; output: string | null }>("SELECT id, trigger, status, input, output, steps_json AS steps, error, started_at AS startedAt, finished_at AS finishedAt FROM workflow_runs WHERE workflow_id = ? ORDER BY started_at DESC LIMIT 50", w.id)
      .map((x) => ({ ...x, steps: JSON.parse(x.steps), input: JSON.parse(x.input), output: x.output === null ? null : JSON.parse(x.output) })) };
  });

  // Scheduler: runs due workflows (one pass every 30 s).
  let ticking = false;
  async function schedulerTick() {
    if (ticking) return;
    ticking = true;
    try {
      const due = db.all<{ id: string; app_id: string; name: string; definition_json: string; notify_on_failure: number; schedule: string }>("SELECT * FROM workflows WHERE enabled = 1 AND schedule IS NOT NULL AND next_run_at <= ?", now());
      for (const w of due) {
        db.run("UPDATE workflows SET next_run_at = ? WHERE id = ?", parseCron(w.schedule).next(new Date()).toISOString(), w.id);
        await execute(w, `schedule ${w.schedule}`, {});
      }
    } finally { ticking = false; }
  }
  const timer = setInterval(() => void schedulerTick().catch((e) => console.error("[oumua-cloud] scheduler", e)), 30_000);
  timer.unref();
  app.closers.push(() => clearInterval(timer));

  // ---------- usage and notices ----------
  r.get("/api/cloud/usage", (ctx) => {
    const u = app.requireUser(ctx);
    const ids = db.all<{ id: string; name: string }>("SELECT id, name FROM apps WHERE owner_user_id = ?", u.id);
    const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 16);
    return {
      limits: deps.limitsFor(u.id), apps: ids.length,
      perApp: ids.map((a) => ({ name: a.name, ...db.get<{ requests: number; errors: number }>("SELECT COALESCE(SUM(requests), 0) AS requests, COALESCE(SUM(errors), 0) AS errors FROM app_metrics WHERE app_id = ? AND minute >= ?", a.id, since)!, storageKeys: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM app_kv WHERE app_id = ?", a.id)!.n), deploys: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM deployments WHERE app_id = ? AND created_at >= ?", a.id, since)!.n) })),
    };
  });

  function sendNotice(a: AppRow, subject: string, body: string) {
    const to = a.owner_user_id ? db.get<{ email: string; notify_json: string }>("SELECT email, notify_json FROM users WHERE id = ?", a.owner_user_id) : undefined;
    if (to) app.sendMail(to.email, subject, body, { kind: "deployment" });
  }

  // ---------- administration ----------
  r.get("/api/admin/cloud", (ctx) => {
    app.requirePermission(ctx, "cloud.manage");
    const day = new Date(Date.now() - 864e5).toISOString();
    return {
      apps: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM apps")!.n), running: manager.runningCount(),
      deploys24h: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM deployments WHERE created_at >= ?", day)!.n),
      failed24h: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM deployments WHERE created_at >= ? AND status = 'failed'", day)!.n),
      instances: db.all<AppRow & { version: number | null }>("SELECT a.*, d.version FROM apps a LEFT JOIN deployments d ON d.id = a.live_deployment_id ORDER BY a.updated_at DESC LIMIT 200").map((a) => {
        const st = manager.status(a.id);
        return { app: a.name, owner: view(a).owner, status: st?.running ? "running" : a.desired_state === "stopped" ? "stopped" : a.live_deployment_id ? "crashed" : "not deployed", version: a.version, restarts: st?.restarts ?? 0, rssMb: st?.rssMb ?? null, updatedAt: a.updated_at };
      }),
    };
  });
  r.post("/api/admin/cloud/apps/:name/stop", (ctx) => {
    app.requirePermission(ctx, "cloud.manage");
    const a = db.get<AppRow>("SELECT * FROM apps WHERE name = ?", ctx.params.name);
    if (!a) throw new HttpError(404, "app not found");
    db.run("UPDATE apps SET desired_state = 'stopped' WHERE id = ?", a.id);
    manager.stop(a.id);
    app.audit(ctx, "admin.cloud.stop", a.name, { reason: str(ctx.body, "reason", { min: 3, max: 500 }) });
    return { ok: true };
  });

  // ---------- traffic: /apps/<name>/... and Host-based routing ----------
  const COOKIE_SAFE = false; // path-based apps share the platform origin: never pass cookies either way
  app.hooks.proxy = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    let appRow: AppRow | undefined, subPath = url.pathname, sameOrigin = false;
    const host = String(req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "");
    const m = /^\/apps\/([a-z][a-z0-9-]{1,38}[a-z0-9])(\/.*)?$/.exec(url.pathname);
    if (deps.appsDomain && host.endsWith("." + deps.appsDomain)) appRow = db.get<AppRow>("SELECT * FROM apps WHERE name = ?", host.slice(0, -deps.appsDomain.length - 1));
    else if (host && db.get("SELECT 1 FROM app_domains WHERE hostname = ? AND verified_at IS NOT NULL", host)) appRow = db.get<AppRow>("SELECT a.* FROM apps a JOIN app_domains d ON d.app_id = a.id WHERE d.hostname = ?", host);
    else if (m) { appRow = db.get<AppRow>("SELECT * FROM apps WHERE name = ?", m[1]); subPath = m[2] ?? "/"; sameOrigin = true; if (!m[2]) { res.writeHead(308, { location: `/apps/${m[1]}/` }); res.end(); return true; } }
    else return false;
    if (!appRow) { send(res, 404, { error: "no such app" }); return true; }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) { size += (c as Buffer).length; if (size > 1024 * 1024) { send(res, 413, { error: "request body too large (1 MB)" }); return true; } chunks.push(c as Buffer); }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && (!sameOrigin || (k !== "cookie" && k !== "authorization")) && !COOKIE_SAFE) headers[k] = Array.isArray(v) ? v.join(", ") : v;
    const query: Record<string, string> = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    const reply = await manager.request(appRow.id, { method: req.method ?? "GET", path: subPath, query, headers, body: Buffer.concat(chunks).toString("utf8") });
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(reply.headers)) {
      const key = k.toLowerCase();
      if (!/^[a-z0-9-]{1,64}$/.test(key) || /[\r\n]/.test(v)) continue;
      if (["content-length", "transfer-encoding", "connection"].includes(key)) continue;
      if (sameOrigin && (key === "set-cookie" || key.startsWith("access-control-"))) continue;
      out[key] = v;
    }
    // Apps served on the platform origin run in a sandboxed document (opaque origin): no access to platform cookies or APIs.
    if (sameOrigin) { out["content-security-policy"] = "sandbox allow-scripts allow-forms allow-popups"; out["x-frame-options"] = "DENY"; }
    else { res.removeHeader("content-security-policy"); }
    out["content-type"] ??= "text/plain; charset=utf-8";
    const body = Buffer.from(reply.body, "utf8");
    res.writeHead(Number.isInteger(reply.status) && reply.status >= 100 && reply.status <= 599 ? reply.status : 500, { ...out, "content-length": String(body.length) });
    res.end(req.method === "HEAD" ? undefined : body);
    return true;
  };

  return { schedulerTick, execute };
}
