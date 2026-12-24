import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, signUp, startPlatform, TestServer } from "./platform-helpers.js";

describe("admin API", () => {
  let s: TestServer, owner: Client, admin: Client, mod: Client, support: Client, finance: Client, dev: Client;
  const idOf = async (c: Client) => (await c.get("/api/auth/me")).data.user.id as string;
  const setRole = (u: string, role: string) => s.platform.app.db.run("UPDATE users SET platform_role = ? WHERE username = ?", role, u);

  before(async () => {
    s = await startPlatform({ bootstrapOwnerEmail: "boss@example.com" });
    owner = await signUp(s, "boss");
    admin = await signUp(s, "ada"); mod = await signUp(s, "mo"); support = await signUp(s, "sue"); finance = await signUp(s, "fin"); dev = await signUp(s, "dev");
    const r = await owner.post(`/api/admin/users/${await idOf(admin)}/role`, { role: "admin" });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    setRole("mo", "moderator"); setRole("sue", "support"); setRole("fin", "finance");
  });
  after(() => s.close());

  it("denies developers and anonymous users on every admin endpoint", async () => {
    for (const p of ["/api/admin/me", "/api/admin/overview", "/api/admin/users", "/api/admin/audit", "/api/admin/system", "/api/admin/flags", "/api/admin/analytics"]) {
      assert.equal((await dev.get(p)).status, 403, p);
      assert.equal((await new Client(s.base).get(p)).status, 401, p);
    }
  });

  it("reports each role's permissions and enforces them server-side", async () => {
    const perms = async (c: Client) => (await c.get("/api/admin/me")).data.permissions as string[];
    assert.ok((await perms(owner)).includes("billing.refund"));
    assert.ok(!(await perms(admin)).includes("billing.refund"));
    assert.deepEqual((await perms(finance)).sort(), ["admin.view", "billing.refund", "billing.view"]);
    assert.equal((await finance.get("/api/admin/users")).status, 403);
    assert.equal((await support.get("/api/admin/audit")).status, 403);
    assert.equal((await mod.get("/api/admin/system")).status, 403);
    assert.equal((await support.get("/api/admin/system")).status, 200);
    assert.equal((await mod.get("/api/admin/packages")).status, 200);
  });

  it("lists and searches users with pagination", async () => {
    const all = await admin.get("/api/admin/users?limit=2");
    assert.equal(all.data.total, 6);
    assert.equal(all.data.users.length, 2);
    const q = await support.get("/api/admin/users?q=sue");
    assert.equal(q.data.users.length, 1);
    assert.equal(q.data.users[0].role, "support");
    const detail = await support.get("/api/admin/users/dev");
    assert.equal(detail.data.user.username, "dev");
    assert.ok(Array.isArray(detail.data.sessions));
    assert.equal(detail.data.user.password_hash, undefined);
  });

  it("suspends and restores accounts, revoking sessions; protects privileged accounts", async () => {
    const victim = await signUp(s, "spammer");
    assert.equal((await support.post("/api/admin/users/spammer/suspend", { reason: "spam" })).status, 403);
    assert.equal((await mod.post("/api/admin/users/spammer/suspend", { reason: "posting spam packages" })).status, 200);
    assert.equal((await victim.get("/api/auth/me")).data.user, null, "session revoked");
    const login = await new Client(s.base).post("/api/auth/login", { login: "spammer", password: "correct-horse-battery" });
    assert.equal(login.status, 403);
    assert.equal((await mod.post("/api/admin/users/ada/suspend", { reason: "nope" })).status, 403);
    assert.equal((await admin.post("/api/admin/users/boss/suspend", { reason: "nope" })).status, 403);
    assert.equal((await mod.post("/api/admin/users/spammer/restore")).status, 200);
    assert.equal((await new Client(s.base).post("/api/auth/login", { login: "spammer", password: "correct-horse-battery" })).status, 200);
  });

  it("only the owner can grant or remove admin/owner; the last owner stays", async () => {
    assert.equal((await admin.post("/api/admin/users/dev/role", { role: "moderator" })).status, 200);
    assert.equal((await admin.post("/api/admin/users/dev/role", { role: "admin" })).status, 403);
    assert.equal((await admin.post("/api/admin/users/boss/role", { role: "developer" })).status, 403);
    assert.equal((await owner.post("/api/admin/users/boss/role", { role: "developer" })).status, 400, "cannot change own role");
    assert.equal((await admin.post("/api/admin/users/dev/role", { role: "wizard" })).status, 400);
    assert.equal((await admin.post("/api/admin/users/dev/role", { role: "developer" })).status, 200);
  });

  it("support tools send real emails without exposing secrets", async () => {
    const unverified = await signUp(s, "newbie", { verify: false });
    void unverified;
    assert.equal((await support.post("/api/admin/users/newbie/resend-verification")).status, 200);
    const mail = s.platform.app.db.get<{ body: string }>("SELECT body FROM outbox WHERE to_email = 'newbie@example.com' ORDER BY rowid DESC LIMIT 1")!;
    assert.match(mail.body, /\/verify\?token=/);
    assert.equal((await support.post("/api/admin/users/dev/resend-verification")).status, 409);
    const r = await support.post("/api/admin/users/dev/revoke-sessions");
    assert.equal(r.status, 200);
    assert.ok(r.data.revoked >= 1);
    assert.equal((await dev.get("/api/auth/me")).data.user, null);
    dev = new Client(s.base);
    await dev.post("/api/auth/login", { login: "dev", password: "correct-horse-battery" });
  });

  it("writes every admin action to the audit log, visible to admins only", async () => {
    const audit = await admin.get("/api/admin/audit?action=admin.user");
    const actions = audit.data.events.map((e: any) => e.action);
    for (const a of ["admin.user.suspend", "admin.user.restore", "admin.user.role", "admin.user.revoke_sessions", "admin.user.resend_verification"]) assert.ok(actions.includes(a), a);
    const byMo = await admin.get("/api/admin/audit?actor=mo");
    assert.ok(byMo.data.events.every((e: any) => e.actor === "mo"));
  });

  it("records failed logins as security events without logging passwords", async () => {
    await new Client(s.base).post("/api/auth/login", { login: "dev@example.com", password: "wrong-password-123" });
    await new Client(s.base).post("/api/auth/login", { login: "ghost", password: "wrong-password-123" });
    const ev = (await admin.get("/api/admin/security")).data.events;
    assert.ok(ev.length >= 2);
    assert.ok(ev.every((e: any) => e.action.startsWith("security.")));
    const blob = JSON.stringify(ev);
    assert.ok(!blob.includes("wrong-password-123"));
    assert.ok(!blob.includes("dev@example.com"), "emails are masked");
    assert.ok(ev.some((e: any) => e.meta.knownAccount === false));
  });

  it("feature flags change behaviour and are audited", async () => {
    assert.equal((await mod.put("/api/admin/flags/registrations.open", { enabled: false })).status, 403);
    assert.equal((await admin.put("/api/admin/flags/registrations.open", { enabled: false })).status, 200);
    const reg = await new Client(s.base).post("/api/auth/register", { email: "late@example.com", username: "late", password: "correct-horse-battery" });
    assert.equal(reg.status, 503);
    const flags = (await mod.get("/api/admin/flags")).data.flags;
    const f = flags.find((x: any) => x.key === "registrations.open");
    assert.equal(f.enabled, false);
    assert.equal(f.updatedBy, "ada");
    assert.equal((await admin.put("/api/admin/flags/registrations.open", { enabled: true })).status, 200);
    assert.equal((await admin.put("/api/admin/flags/nope", { enabled: true })).status, 404);
    assert.equal((await admin.put("/api/admin/flags/registrations.open", { enabled: "yes" })).status, 400);
  });

  it("overview, analytics and system health report real counts", async () => {
    const proj = await dev.post("/api/projects", { name: "Metrics" });
    assert.equal(proj.status, 201);
    const o = (await finance.get("/api/admin/overview")).data;
    assert.ok(o.users.total >= 8);
    assert.ok(o.active.d1 >= 5);
    assert.equal(o.projects, 1);
    const a = (await admin.get("/api/admin/analytics?days=7")).data;
    assert.ok(a.series.some((x: any) => x.kind === "active" && x.users >= 5));
    assert.ok(a.signups.reduce((n: number, x: any) => n + x.n, 0) >= 8);
    const sys = (await admin.get("/api/admin/system")).data;
    assert.equal(sys.database.schema >= 3, true);
    assert.equal(sys.runner.publicPlayground, false);
    assert.equal(sys.ai.mock, true);
    assert.equal(typeof sys.ai.keysPresent.anthropic, "boolean");
  });

  it("growth analytics: page views, funnel, referrals and sources without personal data", async () => {
    const anon = new Client(s.base);
    assert.equal((await anon.post("/api/metrics/pageview", { path: "/docs/", source: "reddit" })).status, 200);
    await anon.post("/api/metrics/pageview", { path: "/" });
    assert.equal((await anon.post("/api/metrics/pageview", { path: "javascript:x" })).status, 400);
    const ref = await new Client(s.base).post("/api/auth/register", { email: "friend@example.com", username: "friend", password: "correct-horse-battery", ref: "dev", source: "hn" });
    assert.equal(ref.status, 201);
    const g = (await admin.get("/api/admin/analytics/growth?days=7")).data;
    assert.equal(g.funnel.pageViews, 2);
    assert.ok(g.funnel.signups >= 9);
    assert.ok(g.funnel.verified >= 7);
    assert.deepEqual(g.referrals.map((x: any) => [x.referrer, x.signups]), [["dev", 1]]);
    assert.ok(g.sources.some((x: any) => x.source === "hn" && x.signups === 1));
    assert.ok(g.pageSources.some((x: any) => x.source === "reddit"));
    assert.ok(g.wau >= 5 && g.mau >= g.wau);
    assert.ok(Array.isArray(g.cohorts) && g.cohorts.length >= 1);
    assert.equal((await dev.get("/api/admin/analytics/growth")).status, 403);
    assert.ok(!JSON.stringify(s.platform.app.db.all("SELECT * FROM page_views")).includes("127.0.0.1"), "no IPs stored");
  });

  it("manages projects and orgs with confirmation", async () => {
    const list = (await mod.get("/api/admin/projects?q=metrics")).data.projects;
    assert.equal(list.length, 1);
    const id = list[0].id;
    assert.equal((await mod.del(`/api/admin/projects/${id}`, { confirm: "wrong" })).status, 400);
    assert.equal((await mod.del(`/api/admin/projects/${id}`, { confirm: list[0].slug })).status, 200);
    assert.equal((await dev.get(`/api/projects/${id}`)).status, 404);
    await dev.post("/api/orgs", { slug: "acme", name: "Acme" });
    assert.equal((await mod.del("/api/admin/orgs/acme", { confirm: "acme" })).status, 403);
    assert.equal((await admin.del("/api/admin/orgs/acme", { confirm: "acme" })).status, 200);
    assert.equal((await dev.get("/api/orgs/acme")).status, 404);
  });
});
