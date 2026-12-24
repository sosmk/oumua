// Platform backend: authentication, sessions, CSRF, rate limits, organizations/RBAC, projects and access control.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { readBody, send } from "../platform/http.js";
import { hashPassword, verifyPassword } from "../platform/auth.js";
import { Db, MIGRATIONS } from "../platform/db.js";
import { Client, mailToken, signUp, startPlatform, TestServer } from "./platform-helpers.js";

let s: TestServer;
before(async () => { s = await startPlatform({ bootstrapOwnerEmail: "root@example.com" }); });
after(() => s.close());

describe("database", () => {
  it("applies migrations once and records the schema version", () => {
    const db = new Db(":memory:");
    assert.equal(db.version(), MIGRATIONS[MIGRATIONS.length - 1].version);
    assert.deepEqual(MIGRATIONS.map((m) => m.version), MIGRATIONS.map((_, i) => i + 1), "migrations are numbered consecutively");
    assert.ok(db.get("SELECT name FROM sqlite_master WHERE name = 'package_versions'"));
    db.close();
  });
  it("enforces constraints (exactly one project owner, valid roles)", () => {
    const db = s.platform.app.db;
    assert.throws(() => db.run("INSERT INTO projects (id, slug, name, created_at, updated_at) VALUES ('x', 'x', 'x', '', '')"), /CHECK constraint/);
    assert.throws(() => db.run("INSERT INTO users (id, email, username, password_hash, platform_role, created_at, updated_at) VALUES ('u', 'a@b.cd', 'u', 'h', 'superuser', '', '')"), /CHECK constraint/);
  });
});

describe("passwords", () => {
  it("hashes with scrypt and verifies", async () => {
    const h = await hashPassword("a long password");
    assert.match(h, /^scrypt\$16384\$8\$1\$/);
    assert.ok(!h.includes("a long password"));
    assert.equal(await verifyPassword("a long password", h), true);
    assert.equal(await verifyPassword("a long passworD", h), false);
  });
});

describe("authentication", () => {
  it("registers, signs in via cookie, and never returns the password hash", async () => {
    const c = new Client(s.base);
    const r = await c.post("/api/auth/register", { email: "Ada@Example.com", username: "ada", password: "correct-horse-battery" });
    assert.equal(r.status, 201);
    assert.equal(r.data.user.email, "ada@example.com");
    assert.equal(r.data.user.emailVerifiedAt, null);
    assert.ok(!JSON.stringify(r.data).includes("scrypt"));
    const cookie = r.headers.get("set-cookie")!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.equal((await c.get("/api/auth/me")).data.user.username, "ada");
  });
  it("rejects weak passwords, duplicates and malformed input", async () => {
    const c = new Client(s.base);
    assert.equal((await c.post("/api/auth/register", { email: "b@example.com", username: "bob", password: "short" })).status, 400);
    assert.equal((await c.post("/api/auth/register", { email: "ada@example.com", username: "other", password: "correct-horse-battery" })).status, 409);
    assert.equal((await c.post("/api/auth/register", { email: "not-an-email", username: "x1", password: "correct-horse-battery" })).status, 400);
    assert.equal((await c.post("/api/auth/register", { email: "c@example.com", username: "Bad Name!", password: "correct-horse-battery" })).status, 400);
    assert.equal((await c.req("POST", "/api/auth/login", undefined)).status, 400);
  });
  it("verifies email with a single-use token", async () => {
    const c = await signUp(s, "vera", { verify: false });
    const token = mailToken(s, "vera@example.com");
    assert.equal((await c.post("/api/auth/verify", { token })).status, 200);
    assert.ok((await c.get("/api/auth/me")).data.user.emailVerifiedAt);
    assert.equal((await c.post("/api/auth/verify", { token })).status, 400, "tokens are single-use");
    assert.equal((await c.post("/api/auth/verify", { token: "forged" })).status, 400);
  });
  it("logs in by email or username with a generic error message", async () => {
    const c = new Client(s.base);
    assert.equal((await c.post("/api/auth/login", { login: "ada", password: "correct-horse-battery" })).status, 200);
    const bad = await new Client(s.base).post("/api/auth/login", { login: "ada", password: "wrong-password-123" });
    const missing = await new Client(s.base).post("/api/auth/login", { login: "nobody", password: "wrong-password-123" });
    assert.equal(bad.status, 401);
    assert.equal(bad.data.error, missing.data.error, "no account enumeration");
  });
  it("logs out and invalidates the session server-side", async () => {
    const c = await signUp(s, "leo");
    const cookie = c.cookie;
    await c.post("/api/auth/logout");
    const stale = new Client(s.base); stale.cookie = cookie;
    assert.equal((await stale.get("/api/auth/me")).data.user, null);
  });
  it("resets a password, revoking all sessions, without revealing which emails exist", async () => {
    const c = await signUp(s, "rita");
    assert.equal((await new Client(s.base).post("/api/auth/forgot", { email: "nobody@example.com" })).status, 200);
    assert.equal((await new Client(s.base).post("/api/auth/forgot", { email: "rita@example.com" })).status, 200);
    const token = mailToken(s, "rita@example.com");
    assert.equal((await new Client(s.base).post("/api/auth/reset", { token, password: "short" })).status, 400);
    assert.equal((await new Client(s.base).post("/api/auth/reset", { token, password: "a-brand-new-password" })).status, 400, "a failed attempt consumes the token");
    await new Client(s.base).post("/api/auth/forgot", { email: "rita@example.com" });
    assert.equal((await new Client(s.base).post("/api/auth/reset", { token: mailToken(s, "rita@example.com"), password: "a-brand-new-password" })).status, 200);
    assert.equal((await c.get("/api/auth/me")).data.user, null, "old sessions are revoked");
    assert.equal((await new Client(s.base).post("/api/auth/login", { login: "rita", password: "a-brand-new-password" })).status, 200);
  });
  it("requires the CSRF header for cookie-authenticated writes", async () => {
    const c = await signUp(s, "csrf");
    const r = await c.post("/api/keys", { name: "x" }, { csrf: false });
    assert.equal(r.status, 403);
    assert.match(r.data.error, /CSRF/);
  });
  it("rate-limits registrations per IP with the default limit", async () => {
    const strict = await startPlatform({ registerLimitPerHour: 10 });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) codes.push((await new Client(strict.base).post("/api/auth/register", { email: `r${i}@example.com`, username: `r${i}`, password: "correct-horse-battery" })).status);
      assert.deepEqual(codes.slice(0, 10), Array(10).fill(201));
      assert.equal(codes[10], 429);
    } finally { await strict.close(); }
  });
  it("rate-limits login attempts per account", async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await new Client(s.base).post("/api/auth/login", { login: "target-acct", password: "wrong-password-1" })).status;
    assert.equal(last, 429);
  });
  it("lists and revokes sessions", async () => {
    const c = await signUp(s, "sam");
    const other = new Client(s.base);
    await other.post("/api/auth/login", { login: "sam", password: "correct-horse-battery" });
    const list = (await c.get("/api/auth/sessions")).data.sessions;
    assert.equal(list.length, 2);
    const foreign = list.find((x: any) => !x.current);
    assert.equal((await c.del(`/api/auth/sessions/${foreign.id}`)).status, 200);
    assert.equal((await other.get("/api/auth/me")).data.user, null);
  });
  it("makes the bootstrap email the platform owner", async () => {
    const c = await signUp(s, "root");
    assert.equal((await c.get("/api/auth/me")).data.user.platformRole, "owner");
  });
});

describe("API keys", () => {
  it("creates a key shown once, authenticates with it, and revokes it", async () => {
    const c = await signUp(s, "kim");
    const k = (await c.post("/api/keys", { name: "laptop" })).data;
    assert.match(k.key, /^oumua_/);
    const listed = (await c.get("/api/keys")).data.keys;
    assert.equal(listed.length, 1);
    assert.ok(!JSON.stringify(listed).includes(k.key), "full key is never listed again");
    const bot = new Client(s.base, k.key);
    assert.equal((await bot.get("/api/auth/me")).data.user.username, "kim");
    assert.equal((await bot.post("/api/keys", { name: "escalate" })).status, 403, "keys cannot mint keys");
    await c.del(`/api/keys/${k.id}`);
    assert.equal((await bot.get("/api/auth/me")).status, 401);
  });
});

describe("account", () => {
  it("updates profile and notification preferences (security mail cannot be disabled)", async () => {
    const c = await signUp(s, "pat");
    const r = await c.patch("/api/account", { displayName: "Pat Q", notify: { security: false, product: true } });
    assert.equal(r.data.user.displayName, "Pat Q");
    assert.deepEqual(r.data.user.notify, { security: true, product: true, packages: true, deploys: true });
  });
  it("exports all personal data and deletes the account", async () => {
    const c = await signUp(s, "del");
    await c.post("/api/projects", { name: "Mine" });
    const ex = (await c.get("/api/account/export")).data;
    assert.equal(ex.user.username, "del");
    assert.equal(ex.projects.length, 1);
    assert.ok(ex.projects[0].files.length > 0);
    assert.equal((await c.del("/api/account", { password: "wrong-password-123" })).status, 403);
    assert.equal((await c.del("/api/account", { password: "correct-horse-battery" })).status, 200);
    assert.equal((await new Client(s.base).post("/api/auth/login", { login: "del", password: "correct-horse-battery" })).status, 401);
    assert.equal(s.platform.app.db.get("SELECT 1 FROM projects WHERE slug = 'mine'"), undefined, "personal projects are deleted");
  });
});

describe("organizations and roles", () => {
  let owner: Client, alice: Client, eve: Client;
  before(async () => {
    owner = await signUp(s, "olga");
    alice = await signUp(s, "alice");
    eve = await signUp(s, "eve");
  });
  it("requires a verified email to create an organization", async () => {
    const u = await signUp(s, "unverified", { verify: false });
    assert.equal((await u.post("/api/orgs", { slug: "nope", name: "Nope" })).status, 403);
  });
  it("creates an org, invites by email, and the invitee joins with the given role", async () => {
    assert.equal((await owner.post("/api/orgs", { slug: "acme", name: "Acme" })).status, 201);
    assert.equal((await owner.post("/api/orgs", { slug: "acme", name: "Again" })).status, 409);
    assert.equal((await owner.post("/api/orgs/acme/invites", { email: "alice@example.com", role: "member" })).status, 201);
    const token = mailToken(s, "alice@example.com");
    assert.equal((await eve.post("/api/invites/accept", { token })).status, 403, "only the invited email can accept");
    assert.equal((await alice.post("/api/invites/accept", { token })).data.role, "member");
    const org = (await alice.get("/api/orgs/acme")).data;
    assert.deepEqual(org.members.map((m: any) => `${m.username}:${m.role}`).sort(), ["alice:member", "olga:owner"]);
    assert.deepEqual(org.invites, [], "members cannot see pending invites");
  });
  it("hides orgs from non-members and enforces role checks on the server", async () => {
    assert.equal((await eve.get("/api/orgs/acme")).status, 404);
    assert.equal((await alice.post("/api/orgs/acme/invites", { email: "x@example.com" })).status, 403);
    const aliceId = (await alice.get("/api/auth/me")).data.user.id;
    assert.equal((await alice.patch(`/api/orgs/acme/members/${aliceId}`, { role: "owner" })).status, 403, "no self-promotion");
  });
  it("keeps at least one owner", async () => {
    const ownerId = (await owner.get("/api/auth/me")).data.user.id;
    assert.equal((await owner.patch(`/api/orgs/acme/members/${ownerId}`, { role: "member" })).status, 409);
    assert.equal((await owner.del(`/api/orgs/acme/members/${ownerId}`)).status, 409);
    assert.equal((await owner.del("/api/account", { password: "correct-horse-battery" })).status, 409, "sole owner cannot delete their account");
  });
  it("records org activity visible to members", async () => {
    const acts = (await alice.get("/api/orgs/acme/activity")).data.activity.map((a: any) => a.action);
    assert.ok(acts.includes("org.create") && acts.includes("org.invite") && acts.includes("org.join"));
  });
});

describe("projects and access control", () => {
  let a: Client, b: Client;
  let pid = "";
  before(async () => { a = await signUp(s, "pa"); b = await signUp(s, "pb"); });

  it("creates a project from a template and reads/writes files", async () => {
    const r = await a.post("/api/projects", { name: "Hello World", template: "hello" });
    assert.equal(r.status, 201);
    pid = r.data.project.id;
    assert.equal(r.data.project.slug, "hello-world");
    const files = (await a.get(`/api/projects/${pid}`)).data.files.map((f: any) => f.path);
    assert.deepEqual(files, ["oumua.toml", "src/greeting.oum", "src/main.oum", "tests/greeting_test.oum"]);
    assert.match((await a.get(`/api/projects/${pid}/files/src/main.oum`)).data.content, /greet\("Hello World"\)/);
    assert.equal((await a.put(`/api/projects/${pid}/files/src/util.oum`, { content: "export let x = 1\n" })).status, 200);
    assert.equal((await a.get(`/api/projects/${pid}/files/src/util.oum`)).data.content, "export let x = 1\n");
  });
  it("hides private projects from other users (404, not 403)", async () => {
    assert.equal((await b.get(`/api/projects/${pid}`)).status, 404);
    assert.equal((await b.put(`/api/projects/${pid}/files/x.oum`, { content: "" })).status, 404);
    assert.equal((await new Client(s.base).get(`/api/projects/${pid}`)).status, 404);
  });
  it("public projects are readable but not writable by others, and can be forked", async () => {
    await a.patch(`/api/projects/${pid}`, { visibility: "public" });
    assert.equal((await new Client(s.base).get(`/api/projects/${pid}/files/src/main.oum`)).status, 200);
    assert.equal((await b.put(`/api/projects/${pid}/files/src/main.oum`, { content: "hacked" })).status, 403);
    assert.equal((await b.del(`/api/projects/${pid}`)).status, 403);
    const fork = await b.post(`/api/projects/${pid}/fork`, {});
    assert.equal(fork.status, 201);
    assert.equal(fork.data.project.forkedFrom, pid);
    assert.equal(fork.data.project.visibility, "private");
  });
  it("rejects path traversal and oversized files", async () => {
    for (const bad of ["../etc/passwd", "a/../../b", ".env", "src/.secret"]) {
      assert.equal((await a.put(`/api/projects/${pid}/files/${encodeURIComponent(bad)}`, { content: "x" })).status, 400, bad);
    }
    assert.equal((await a.put(`/api/projects/${pid}/files/big.oum`, { content: "x".repeat(1_000_001) })).status, 413);
  });
  it("deletes folders recursively and renames files", async () => {
    await a.put(`/api/projects/${pid}/files/lib/a.oum`, { content: "" });
    await a.put(`/api/projects/${pid}/files/lib/b.oum`, { content: "" });
    assert.equal((await a.del(`/api/projects/${pid}/files/lib`)).data.removed, 2);
    assert.equal((await a.post(`/api/projects/${pid}/rename-file`, { from: "src/util.oum", to: "src/helpers.oum" })).status, 200);
    assert.equal((await a.get(`/api/projects/${pid}/files/src/helpers.oum`)).status, 200);
  });
  it("exports and re-imports a project", async () => {
    const ex = (await a.get(`/api/projects/${pid}/export`)).data;
    const im = await b.post("/api/projects/import", { ...ex, slug: "imported" });
    assert.equal(im.status, 201);
    assert.equal((await b.get(`/api/projects/${im.data.project.id}`)).data.files.length, Object.keys(ex.files).length);
  });
  it("org projects follow org roles (viewer reads, member writes, outsider sees nothing)", async () => {
    const o = await signUp(s, "orgo");
    const viewer = await signUp(s, "viewy");
    await o.post("/api/orgs", { slug: "team-x", name: "Team X" });
    await o.post("/api/orgs/team-x/invites", { email: "viewy@example.com", role: "viewer" });
    await viewer.post("/api/invites/accept", { token: mailToken(s, "viewy@example.com") });
    const p = (await o.post("/api/projects", { name: "Shared", org: "team-x" })).data.project;
    assert.equal(p.owner.kind, "org");
    assert.equal((await viewer.get(`/api/projects/${p.id}`)).data.project.access, "read");
    assert.equal((await viewer.put(`/api/projects/${p.id}/files/x.oum`, { content: "" })).status, 403);
    assert.equal((await b.get(`/api/projects/${p.id}`)).status, 404);
    assert.ok((await viewer.get("/api/projects")).data.projects.some((x: any) => x.id === p.id), "shared projects appear in the member's list");
  });
});

describe("HTTP hardening", () => {
  it("sends security headers and serves the design system statically without traversal", async () => {
    const r = await fetch(`${s.base}/ds/oumua.css`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal((await fetch(`${s.base}/ds/..%2f..%2fpackage.json`)).status, 404);
    assert.equal((await fetch(`${s.base}/ds/../../package.json`)).status, 404);
  });
  it("returns JSON errors for unknown endpoints, wrong methods and bad JSON", async () => {
    assert.equal((await fetch(`${s.base}/api/nope`)).status, 404);
    assert.equal((await fetch(`${s.base}/api/health`, { method: "DELETE" })).status, 405);
    const bad = await fetch(`${s.base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
    assert.equal(bad.status, 400);
  });
  it("limits request body size", async () => {
    const r = await fetch(`${s.base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: "x".repeat(6_000_000) }) });
    assert.equal(r.status, 413);
  });

  it("tells a client that is still uploading that the body is too big, and hangs up on one that never stops", async () => {
    const srv = http.createServer((req, res) => { readBody(req, 1000, 400).then(() => send(res, 200, {}), (e) => send(res, e.status, { error: e.message })); });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const port = (srv.address() as AddressInfo).port;
    const upload = (parts: number) => new Promise<{ status: number; ms: number; sent: number }>((ok, no) => {
      const t0 = Date.now(); let sent = 0, status = 0;
      const q = http.request({ port, host: "127.0.0.1", method: "POST" }, (r) => { status = r.statusCode!; r.resume(); });
      const t = setInterval(() => { if (sent < parts) { q.write("x".repeat(800)); sent++; } else { clearInterval(t); q.end(); } }, 20);
      q.on("error", (e) => { if (!status) { clearInterval(t); no(e); } });
      q.on("close", () => { clearInterval(t); ok({ status, ms: Date.now() - t0, sent }); });
    });
    try {
      const slow = await upload(8);
      assert.deepEqual([slow.status, slow.sent], [413, 8]);
      const endless = await upload(Infinity);
      assert.equal(endless.status, 413);
      assert.ok(endless.ms < 3000, `${endless.ms} ms`);
    } finally { srv.closeAllConnections(); srv.close(); }
  });
});
