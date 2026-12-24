// Product notifications: welcome mail on first verification, Cloud deployment-failure alerts with a
// per-user opt-out, and the annual plan's presence in the public plan list.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { signUp, startPlatform, mailToken, Client } from "./platform-helpers.js";

type S = Awaited<ReturnType<typeof startPlatform>>;
let s: S;
before(async () => { s = await startPlatform(); });
after(() => s.close());
const mails = (to: string) => s.platform.app.db.all<{ subject: string; kind: string; body: string }>("SELECT subject, kind, body FROM outbox WHERE to_email = ? ORDER BY rowid", to);

describe("welcome email", () => {
  it("is sent once, after the first email verification, with onboarding links", async () => {
    const c = new Client(s.base);
    await c.post("/api/auth/register", { email: "wendy@example.com", username: "wendy", password: "correct-horse-battery" });
    assert.deepEqual(mails("wendy@example.com").map((m) => m.kind), ["verification"], "no welcome before verification");
    await c.post("/api/auth/verify", { token: mailToken(s, "wendy@example.com") });
    let m = mails("wendy@example.com");
    assert.deepEqual(m.map((x) => x.kind), ["verification", "welcome"]);
    assert.match(m[1].body, /\/downloads\//);
    assert.match(m[1].body, /\/learn\//);
    assert.match(m[1].body, /Hi wendy/);
    // A second verification token (issued before the first was used) doesn't send another welcome.
    const { issueAuthToken } = await import("../platform/auth.js");
    const id = s.platform.app.db.get<{ id: string }>("SELECT id FROM users WHERE username = 'wendy'")!.id;
    await c.post("/api/auth/verify", { token: issueAuthToken(s.platform.app.db, id, "verify_email", 60_000) });
    m = mails("wendy@example.com");
    assert.equal(m.filter((x) => x.kind === "welcome").length, 1, "re-verifying doesn't send a second welcome");
  });
});

describe("Cloud alerts", () => {
  const BAD = { "oumua.toml": '[package]\nname = "x"\nversion = "0.1.0"\nentry = "main.oum"\n', "main.oum": "function handle(req: HttpRequest) -> HttpResponse { return 42 }" };
  it("emails the owner when a deployment fails, unless they turned Cloud alerts off", async () => {
    const dev = await signUp(s, "dora");
    await dev.post("/api/cloud/apps", { name: "dora-app" });
    const r = await dev.post("/api/cloud/apps/dora-app/deploy", { files: BAD });
    assert.equal(r.data.deployment.status, "failed");
    const alert = mails("dora@example.com").find((m) => m.kind === "deploy");
    assert.ok(alert, "deploy alert queued");
    assert.match(alert!.subject, /Deployment of dora-app v1 failed/);
    assert.match(alert!.body, /Nothing is serving traffic/);
    assert.match(alert!.body, /\/cloud\/#\/app\/dora-app/);
    const me = await dev.patch("/api/account", { notify: { deploys: false } });
    assert.equal(me.data.user.notify.deploys, false);
    await dev.post("/api/cloud/apps/dora-app/deploy", { files: BAD });
    assert.equal(mails("dora@example.com").filter((m) => m.kind === "deploy").length, 1, "opted out");
  });
});

describe("plans", () => {
  it("lists Free, Pro monthly ($9) and Pro annual ($90)", async () => {
    const plans = (await new Client(s.base).get("/api/billing/status")).data.plans;
    assert.deepEqual(plans.map((p: any) => `${p.id}:${p.priceCents}:${p.interval}:${p.tier}`), ["free:0:null:free", "pro:900:month:pro", "pro_annual:9000:year:pro"]);
  });
});
