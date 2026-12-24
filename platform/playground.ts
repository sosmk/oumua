// Playground support: examples (from examples/), share links, saving to a project and forking.
// Code execution itself goes through /api/runs (runner/routes.ts), which keeps anonymous execution
// off unless OUMUA_PLAYGROUND_PUBLIC=1.
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { App, REPO_ROOT, str } from "./app.js";
import { now } from "./db.js";
import { Ctx, HttpError } from "./http.js";

const MAX_CODE = 100_000;
const shareId = () => crypto.randomBytes(9).toString("base64url");

export function loadExamples(dir = path.join(REPO_ROOT, "examples")) {
  const out: { id: string; title: string; description: string; code: string; needsAi: boolean }[] = [];
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".oum")).sort(); } catch { return out; }
  for (const f of files) {
    const code = fs.readFileSync(path.join(dir, f), "utf8");
    const id = f.replace(/\.oum$/, "");
    const doc = code.split("\n").filter((l) => l.startsWith("---")).map((l) => l.replace(/^---\s?/, ""))[0] ?? "";
    out.push({ id, title: id.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()), description: doc, code, needsAi: /\bai\s+(task|agent)\b/.test(code) });
  }
  return out;
}

export function registerPlaygroundRoutes(app: App, deps: { createProject: (ctx: Ctx, name: string, files: Record<string, string>) => { id: string }; publicExecution: boolean }) {
  const { router: r, db } = app;
  const examples = loadExamples();

  r.get("/api/playground/config", (ctx) => ({
    canRun: !!ctx.user || deps.publicExecution,
    runRequiresSignIn: !deps.publicExecution,
    signedIn: !!ctx.user,
    playgroundEnabled: app.flag("playground.signed_in", true),
  }));

  r.get("/api/playground/examples", () => ({ examples }));

  r.post("/api/playground/shares", (ctx) => {
    const u = app.requireUser(ctx);
    app.limiter.check(`share:${u.id}`, 60, 3600_000);
    const code = (ctx.body as { code?: unknown })?.code;
    if (typeof code !== "string" || !code.trim()) throw new HttpError(400, "code is required");
    if (code.length > MAX_CODE) throw new HttpError(413, "shared programs are limited to 100 KB");
    const title = str(ctx.body, "title", { optional: true, max: 120 });
    const forkedFrom = str(ctx.body, "forkedFrom", { optional: true, max: 40 }) || null;
    const id = shareId();
    db.run("INSERT INTO playground_shares (id, user_id, title, code, forked_from, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, u.id, title, code, forkedFrom, now());
    app.audit(ctx, "playground.share", id);
    app.metric("playground_share", u.id);
    return { created: true, id, url: `${app.config.publicUrl}/playground/?s=${id}` };
  });

  r.get("/api/playground/shares/:id", (ctx) => {
    const s = db.get<{ id: string; title: string; code: string; created_at: string; views: number; forked_from: string | null; author: string | null; user_id: string | null }>(
      "SELECT s.*, u.username AS author FROM playground_shares s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?", ctx.params.id);
    if (!s) throw new HttpError(404, "shared program not found");
    db.run("UPDATE playground_shares SET views = views + 1 WHERE id = ?", s.id);
    return { id: s.id, title: s.title, code: s.code, author: s.author, createdAt: s.created_at, views: s.views + 1, forkedFrom: s.forked_from, mine: !!ctx.user && ctx.user.id === s.user_id };
  });

  r.get("/api/playground/mine", (ctx) => {
    const u = app.requireUser(ctx);
    return { shares: db.all("SELECT id, title, views, created_at AS createdAt FROM playground_shares WHERE user_id = ? ORDER BY created_at DESC LIMIT 100", u.id) };
  });

  r.delete("/api/playground/shares/:id", (ctx) => {
    const u = app.requireUser(ctx);
    const res = db.run("DELETE FROM playground_shares WHERE id = ? AND user_id = ?", ctx.params.id, u.id);
    if (!Number(res.changes)) throw new HttpError(404, "shared program not found");
    app.audit(ctx, "playground.share_delete", ctx.params.id);
    return { ok: true };
  });

  /** Saves Playground code as a new private project the user can keep working on in Studio. */
  r.post("/api/playground/save", (ctx) => {
    app.requireUser(ctx);
    const code = (ctx.body as { code?: unknown })?.code;
    if (typeof code !== "string") throw new HttpError(400, "code is required");
    if (code.length > MAX_CODE) throw new HttpError(413, "programs are limited to 100 KB");
    const name = str(ctx.body, "name", { optional: true, max: 80 }) || "Playground program";
    const pkg = (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "playground").replace(/^[^a-z]+/, "p-").slice(0, 40);
    const p = deps.createProject(ctx, name, { "oumua.toml": `[package]\nname = "${pkg}"\nversion = "0.1.0"\nentry = "src/main.oum"\n`, "src/main.oum": code });
    app.metric("playground_save", ctx.user!.id);
    return { created: true, projectId: p.id };
  });
}
