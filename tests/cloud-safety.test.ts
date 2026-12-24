// Things a hostile or broken Cloud app must not be able to do to the server or to other people.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { isPublicAddress, safeFetch } from "../platform/cloud/safe-fetch.js";
import { namespacesSupported } from "../platform/sandbox.js";
import { Client, signUp, startPlatform, TestServer } from "./platform-helpers.js";

const app = (main: string) => ({ files: { "oumua.toml": '[package]\nname = "x"\nversion = "0.1.0"\nentry = "src/main.oum"\n', "src/main.oum": main } });
const says = (text: string) => app(`function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "${text}") }`);
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); return ok(); };

describe("Cloud safety", () => {
  let s: TestServer, boss: Client;
  const page = async (name: string) => { const r = await fetch(`${s.base}/apps/${name}/`); return { status: r.status, text: await r.text() }; };
  const launch = async (c: Client, name: string, body: unknown) => {
    assert.equal((await c.post("/api/cloud/apps", { name })).status, 201);
    const d = (await c.post(`/api/cloud/apps/${name}/deploy`, body)).data.deployment;
    assert.equal(d.status, "live", d.error);
  };
  const instances = () => (s.platform.cloud as any).instances as Map<string, any>;
  const inst = (name: string) => instances().get((s.platform.app.db.get<{ id: string }>("SELECT id FROM apps WHERE name = ?", name))!.id);

  before(async () => {
    const env: Record<string, string> = { OUMUA_SECRETS_KEY: crypto.randomBytes(32).toString("base64") };
    s = await startPlatform({ bootstrapOwnerEmail: "boss@example.com", env: (n) => env[n] });
    boss = await signUp(s, "boss");
  });
  after(() => s.close());

  it("knows public addresses from private ones", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.100.100.200", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "localhost", ""]) assert.equal(isPublicAddress(ip), false, ip);
    for (const ip of ["1.1.1.1", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(isPublicAddress(ip), true, ip);
  });

  it("refuses this server however the address is written", async () => {
    const port = new URL(s.base).port;
    for (const h of ["127.0.0.1", "localhost", "2130706433", "0x7f000001", "127.1", "0.0.0.0", "[::1]", "[::ffff:127.0.0.1]"]) await assert.rejects(safeFetch(`http://${h}:${port}/api/health`), /private address/, h);
    await assert.rejects(safeFetch("http://8.8.8.8/", {}, ["8.8.8.8"]), /private address/, "the server's own public address");
    await assert.rejects(safeFetch("file:///etc/passwd"), /unsupported protocol/);
  });

  for (const sandbox of ["none", "namespaces"]) it(`an app with networking on runs, but cannot reach the server's private network (sandbox: ${sandbox})`, { skip: sandbox === "namespaces" && !namespacesSupported() }, async () => {
    const own = await startPlatform({ sandbox });
    try {
      const c = await signUp(own, "prober");
      await c.post("/api/cloud/apps", { name: "prober-app" });
      await c.patch("/api/cloud/apps/prober-app", { allowNet: true });
      const d = (await c.post("/api/cloud/apps/prober-app/deploy", app(`async function handle(req: HttpRequest) -> HttpResponse {
    return HttpResponse(200, {}, match await http.get("${own.base}/api/health") { Ok(b) => "REACHED " + b, Err(e) => "blocked: " + e })
}`))).data.deployment;
      assert.equal(d.status, "live", d.error);
      assert.match(await (await fetch(`${own.base}/apps/prober-app/`)).text(), /^blocked: .*private address/);
    } finally { await own.close(); }
  });

  it("an app that dies while being called does not take the server down", async () => {
    const c = await signUp(s, "crasher");
    await launch(c, "crasher-app", says("ok"));
    const i = inst("crasher-app");
    i.child.kill("SIGKILL");
    const replies = await Promise.all(Array.from({ length: 20 }, () => page("crasher-app")));
    assert.ok(replies.every((r) => r.status >= 500), JSON.stringify(replies[0]));
    assert.equal((await fetch(`${s.base}/api/health`)).status, 200);
  });

  it("suspending an account takes its apps offline; restoring brings them back", async () => {
    const c = await signUp(s, "badguy");
    await launch(c, "badguy-app", says("phishing"));
    assert.equal((await page("badguy-app")).text, "phishing");
    const id = s.platform.app.db.get<{ id: string }>("SELECT id FROM users WHERE username = 'badguy'")!.id;
    assert.equal((await boss.post(`/api/admin/users/${id}/suspend`, { reason: "phishing" })).status, 200);
    assert.equal((await page("badguy-app")).status, 503);
    await s.platform.cloud.startAll(); // a server restart must not revive it
    assert.equal((await page("badguy-app")).status, 503);
    assert.equal((await boss.post(`/api/admin/users/${id}/restore`)).status, 200);
    assert.ok(await until(() => !!inst("badguy-app")?.ready));
    assert.equal((await page("badguy-app")).text, "phishing");
  });

  it("deleting an account stops its app processes", async () => {
    const c = await signUp(s, "leaver");
    await launch(c, "leaver-app", says("bye"));
    const child = inst("leaver-app").child;
    assert.equal((await c.del("/api/account", { password: "correct-horse-battery" })).status, 200);
    assert.ok(await until(() => child.exitCode !== null || child.signalCode !== null), "the process is still running");
    assert.equal((await page("leaver-app")).status, 404);
  });
});

describe("client addresses behind a proxy", () => {
  const tryLogin = (base: string, xff: string) => fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": xff }, body: JSON.stringify({ login: `u${Math.random()}`, password: "x" }) }).then((r) => r.status);
  it("limits each visitor separately when the proxy is trusted, and forged entries don't help", async () => {
    const s = await startPlatform({ trustProxy: true });
    try {
      for (let i = 0; i < 20; i++) assert.equal(await tryLogin(s.base, `9.9.9.${i}, 1.1.1.1`), 401);
      assert.equal(await tryLogin(s.base, "5.5.5.5, 1.1.1.1"), 429);
      assert.equal(await tryLogin(s.base, "2.2.2.2"), 401);
    } finally { await s.close(); }
  });
  it("ignores the header otherwise", async () => {
    const s = await startPlatform();
    try {
      for (let i = 0; i < 20; i++) await tryLogin(s.base, `9.9.9.${i}`);
      assert.equal(await tryLogin(s.base, "8.8.4.4"), 429);
    } finally { await s.close(); }
  });
});
