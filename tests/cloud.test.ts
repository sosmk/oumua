import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { Client, publishPkg, signUp, startPlatform, TestServer } from "./platform-helpers.js";
import { parseCron, render, evalCondition, runWorkflow, validateDefinition } from "../platform/cloud/workflows.js";
import { SecretBox } from "../platform/cloud/manager.js";

const APP_V1 = `var hits = 0
print("booting v1")

async function handle(req: HttpRequest) -> HttpResponse {
    hits = hits + 1
    if req.path == "/crash" { panic("deliberate crash") }
    if req.path == "/count" {
        let prev = await store.get("visits")
        let n = match prev { Ok(Some(v)) => (v.parseInteger() ?? 0) + 1, _ => 1 }
        let saved = await store.set("visits", "\${n}")
        return HttpResponse(200, {"content-type": "text/plain"}, "visits=\${n}")
    }
    let greeting = env.get("GREETING") ?? "hello"
    let token = env.get("API_TOKEN") ?? "none"
    return HttpResponse(200, {"content-type": "text/plain", "set-cookie": "steal=1", "x-app": "v1"}, "\${greeting} \${req.method} \${req.path} hits=\${hits} q=\${req.query.get("q") ?? ""} token=\${token.length()} cookie=\${req.headers.get("cookie") ?? "none"}")
}

function shout(input: String) -> String {
    return input.upper()
}

function check(input: String) -> String {
    if input.contains("bad") { return "{\\"ok\\": false}" }
    return "{\\"ok\\": true, \\"len\\": \${input.length()}}"
}

function flaky(input: String) -> String {
    hits = hits + 1
    if hits % 2 == 1 { panic("transient failure") }
    return "recovered"
}
`;
const APP_V2 = APP_V1.replace(/v1/g, "v2");
const BROKEN = `function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, 42) }`;
const UNHEALTHY = `function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(503, {}, "not ready") }`;
const WRONG_SIG = `function handle(path: String) -> String { return path }`;
const files = (src: string) => ({ "oumua.toml": '[package]\nname = "web"\nversion = "0.1.0"\nentry = "src/main.oum"\n', "src/main.oum": src });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("cloud: workflow engine units", () => {
  it("renders templates, keeps types for whole placeholders", () => {
    const ctx = { input: { name: "Ada", n: 3 }, steps: { a: { output: { ok: true } } } };
    assert.equal(render("hi {{input.name}}", ctx), "hi Ada");
    assert.equal(render("{{input.n}}", ctx), 3);
    assert.deepEqual(render({ x: "{{steps.a.output}}" }, ctx), { x: { ok: true } });
  });
  it("evaluates conditions", () => {
    const ctx = { steps: { c: { output: { ok: false, score: 7 } } } };
    assert.equal(evalCondition("steps.c.output.ok == false", ctx), true);
    assert.equal(evalCondition("steps.c.output.score > 5", ctx), true);
    assert.equal(evalCondition("steps.c.output.missing exists", ctx), false);
    assert.throws(() => evalCondition("steps.c.output.ok == yes", ctx), /invalid literal/);
  });
  it("validates definitions", () => {
    assert.throws(() => validateDefinition({ steps: [] }), /1–50/);
    assert.throws(() => validateDefinition({ steps: [{ id: "a", action: "x" }, { id: "a", action: "y" }] }), /duplicate/);
    assert.throws(() => validateDefinition({ steps: [{ id: "a", action: "x", retries: 9 }] }), /retries/);
  });
  it("runs steps with retries, conditions and error policies", async () => {
    let n = 0;
    const def = validateDefinition({ steps: [{ id: "a", action: "flaky", retries: 2, backoffMs: 0 }, { id: "b", action: "never", if: "steps.a.output == \"nope\"" }, { id: "c", action: "fail", onError: "continue" }, { id: "d", action: "echo", input: "{{steps.a.output}}!" }] });
    const r = await runWorkflow(def, {}, async (action, input) => {
      if (action === "flaky") return ++n < 2 ? { error: "boom" } : { output: "ok" };
      if (action === "fail") return { error: "always" };
      return { output: input };
    }, { sleep: async () => {} });
    assert.equal(r.ok, true);
    assert.deepEqual(r.steps.map((s) => [s.id, s.status, s.attempts]), [["a", "succeeded", 2], ["b", "skipped", 0], ["c", "failed", 1], ["d", "succeeded", 1]]);
    assert.equal(r.output, "ok!");
  });
  it("computes cron schedules in UTC", () => {
    assert.equal(parseCron("*/15 * * * *").next(new Date("2026-01-01T10:07:30Z")).toISOString(), "2026-01-01T10:15:00.000Z");
    assert.equal(parseCron("0 9 * * 1").next(new Date("2026-01-01T10:00:00Z")).toISOString(), "2026-01-05T09:00:00.000Z");
    assert.throws(() => parseCron("61 * * * *"), /out of range/);
    assert.throws(() => parseCron("* * *"), /5 fields/);
  });
  it("encrypts secrets with AES-256-GCM and detects tampering", () => {
    const box = new SecretBox(crypto.randomBytes(32).toString("base64"));
    const sealed = box.seal("s3cr3t");
    assert.ok(!sealed.includes("s3cr3t"));
    assert.equal(box.open(sealed), "s3cr3t");
    const parts = sealed.split(":"); parts[3] = Buffer.from("tampered").toString("base64");
    assert.throws(() => box.open(parts.join(":")));
    assert.equal(new SecretBox(undefined).available, false);
  });
});

describe("cloud: deployments end to end", () => {
  let s: TestServer, dev: Client, other: Client, owner: Client;
  const get = async (p: string, headers: Record<string, string> = {}) => { const r = await fetch(s.base + p, { headers, redirect: "manual" }); return { status: r.status, body: await r.text(), headers: r.headers }; };
  before(async () => {
    const env: Record<string, string> = { OUMUA_SECRETS_KEY: crypto.randomBytes(32).toString("base64") };
    s = await startPlatform({ bootstrapOwnerEmail: "own@example.com", env: (n) => env[n] ?? process.env[n] });
    owner = await signUp(s, "own"); dev = await signUp(s, "dev"); other = await signUp(s, "other");
  });
  after(() => s.close());

  it("creates apps within plan limits and validates names", async () => {
    assert.equal((await dev.post("/api/cloud/apps", { name: "API" })).status, 400);
    assert.equal((await dev.post("/api/cloud/apps", { name: "admin" })).status, 400);
    const r = await dev.post("/api/cloud/apps", { name: "hello-web" });
    assert.equal(r.status, 201);
    assert.equal(r.data.app.status, "not deployed");
    assert.equal(r.data.app.url, "http://test.local/apps/hello-web/");
    assert.equal((await dev.post("/api/cloud/apps", { name: "second-app" })).status, 402, "Free plan: 1 app");
    assert.equal((await other.post("/api/cloud/apps", { name: "hello-web" })).status, 409);
    assert.equal((await other.get("/api/cloud/apps/hello-web")).status, 404);
    assert.equal((await dev.post("/api/cloud/apps", { name: "x-app", memoryMb: 512 })).status, 402);
  });

  it("refuses to report success for code that doesn't compile or has the wrong handler", async () => {
    let r = await dev.post("/api/cloud/apps/hello-web/deploy", { files: files(BROKEN) });
    assert.equal(r.data.deployment.status, "failed");
    assert.match(r.data.deployment.error, /compilation failed[\s\S]*E\d{4}/);
    r = await dev.post("/api/cloud/apps/hello-web/deploy", { files: files(WRONG_SIG) });
    assert.equal(r.data.deployment.status, "failed");
    assert.match(r.data.deployment.error, /handle must be declared as function handle\(req: HttpRequest\) -> HttpResponse/);
    r = await dev.post("/api/cloud/apps/hello-web/deploy", { files: files(UNHEALTHY) });
    assert.match(r.data.deployment.error, /health check GET \/ returned 503/);
    assert.equal((await get("/apps/hello-web/")).status, 503, "nothing is serving");
    assert.equal((await dev.get("/api/cloud/apps/hello-web")).data.app.live, null);
  });

  it("deploys, serves real requests through the platform, and isolates platform cookies", async () => {
    await dev.put("/api/cloud/apps/hello-web/env", { vars: { GREETING: "hi" } });
    assert.equal((await dev.put("/api/cloud/apps/hello-web/secrets/API_TOKEN", { value: "tok-123456" })).status, 200);
    assert.equal((await dev.put("/api/cloud/apps/hello-web/secrets/bad name", { value: "x" })).status, 400);
    const r = await dev.post("/api/cloud/apps/hello-web/deploy", { files: files(APP_V1) });
    assert.equal(r.data.deployment.status, "live", r.data.deployment.log.join("\n"));
    assert.ok(r.data.deployment.log.some((l: string) => /Health check GET \/ passed/.test(l)));
    assert.equal((await get("/apps/hello-web")).status, 308);
    const res = await get("/apps/hello-web/greet?q=42", { cookie: "oumua_session=secret-session" });
    assert.equal(res.status, 200);
    assert.match(res.body, /^hi GET \/greet hits=\d+ q=42 token=10 cookie=none$/);
    assert.equal(res.headers.get("set-cookie"), null, "apps can't set cookies on the platform origin");
    assert.match(res.headers.get("content-security-policy") ?? "", /^sandbox/);
    assert.equal(res.headers.get("x-app"), "v1");
    const view = (await dev.get("/api/cloud/apps/hello-web")).data.app;
    assert.equal(view.status, "running");
    assert.deepEqual(view.secrets, ["API_TOKEN"]);
    assert.ok(!JSON.stringify(view).includes("tok-123456"), "secret values are never returned");
    const stored = s.platform.app.db.get<{ ciphertext: string }>("SELECT ciphertext FROM app_secrets")!.ciphertext;
    assert.ok(!stored.includes("tok-123456"), "secrets are encrypted at rest");
  });

  it("persists app storage across restarts", async () => {
    assert.equal((await get("/apps/hello-web/count")).body, "visits=1");
    assert.equal((await get("/apps/hello-web/count")).body, "visits=2");
    assert.equal((await dev.post("/api/cloud/apps/hello-web/restart")).status, 200);
    assert.equal((await get("/apps/hello-web/count")).body, "visits=3");
    const st = (await dev.get("/api/cloud/apps/hello-web/storage")).data;
    assert.deepEqual(st.keys.map((k: any) => [k.key, k.preview]), [["visits", "3"]]);
  });

  it("keeps the live release when a new deploy fails, and restarts after a crash", async () => {
    const bad = await dev.post("/api/cloud/apps/hello-web/deploy", { files: files(BROKEN) });
    assert.equal(bad.data.deployment.status, "failed");
    assert.ok(bad.data.deployment.log.some((l: string) => /previous release keeps serving/.test(l)));
    assert.equal((await get("/apps/hello-web/")).headers.get("x-app"), "v1");
    const crash = await get("/apps/hello-web/crash");
    assert.equal(crash.status, 500);
    const logs = (await dev.get("/api/cloud/apps/hello-web/logs")).data.logs.map((l: any) => `${l.stream}: ${l.message}`).join("\n");
    assert.match(logs, /stdout: booting v1/);
    assert.match(logs, /stderr: panic: deliberate crash/);
    assert.match(logs, /request: GET \/crash → 500/);
  });

  it("deploys v2, then rolls back to the previous live release", async () => {
    const v2 = await dev.post("/api/cloud/apps/hello-web/deploy", { files: files(APP_V2) });
    assert.equal(v2.data.deployment.status, "live");
    assert.equal((await get("/apps/hello-web/")).headers.get("x-app"), "v2");
    const rb = await dev.post("/api/cloud/apps/hello-web/rollback", {});
    assert.equal(rb.data.deployment.status, "live");
    assert.equal((await get("/apps/hello-web/")).headers.get("x-app"), "v1");
    const deps = (await dev.get("/api/cloud/apps/hello-web/deployments")).data.deployments;
    assert.deepEqual(deps.slice(0, 3).map((d: any) => [d.status, d.rollbackOf]), [["live", 4], ["superseded", null], ["failed", null]]);
    assert.equal((await dev.post("/api/cloud/apps/hello-web/rollback", { version: 1 })).status, 409, "can't roll back to a release that never ran");
    const d = (await dev.get(`/api/cloud/apps/hello-web/deployments/${deps[0].version}`)).data.deployment;
    assert.match(d.log, /is live/);
    assert.deepEqual(d.files, ["oumua.toml", "src/main.oum"]);
  });

  it("records metrics for real requests", async () => {
    for (let i = 0; i < 3; i++) await get("/apps/hello-web/m");
    const m = (await dev.get("/api/cloud/apps/hello-web/metrics?hours=1")).data;
    assert.ok(m.totals.requests >= 3);
    assert.ok(m.totals.errors >= 1, "the crash request counts as an error");
    assert.ok(m.totals.avgMs > 0);
    assert.equal(m.instance.running, true);
  });

  it("runs app actions and workflows with history, conditions and retries", async () => {
    assert.equal((await dev.post("/api/cloud/apps/hello-web/actions/shout", { input: "quiet" })).data.output, "QUIET");
    assert.equal((await dev.post("/api/cloud/apps/hello-web/actions/nope", { input: "" })).status, 502);
    const def = {
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      steps: [
        { id: "validate", action: "check", input: "{{input.text}}" },
        { id: "loud", action: "shout", input: "{{input.text}}", if: "steps.validate.output.ok == true" },
        { id: "retry", action: "flaky", retries: 2, backoffMs: 10 },
      ],
      output: { text: "{{steps.loud.output}}", recovered: "{{steps.retry.output}}" },
    };
    assert.equal((await dev.put("/api/cloud/apps/hello-web/workflows/process", { definition: { steps: [] } })).status, 400);
    assert.equal((await dev.put("/api/cloud/apps/hello-web/workflows/process", { definition: def })).status, 200);
    const run = (await dev.post("/api/cloud/apps/hello-web/workflows/process/run", { input: { text: "hello" } })).data;
    assert.equal(run.ok, true, JSON.stringify(run));
    assert.deepEqual(run.output, { text: "HELLO", recovered: "recovered" });
    const bad = (await dev.post("/api/cloud/apps/hello-web/workflows/process/run", { input: { text: 5 } })).data;
    assert.equal(bad.ok, false);
    assert.match(bad.error, /must be string/);
    const runs = (await dev.get("/api/cloud/apps/hello-web/workflows/process/runs")).data.runs;
    assert.equal(runs.length, 2);
    assert.equal(runs[1].steps[2].id, "retry");
    assert.ok(s.platform.app.db.get("SELECT 1 FROM outbox WHERE subject = 'Workflow process failed'"), "failure notification queued");
  });

  it("runs scheduled workflows when due", async () => {
    await dev.put("/api/cloud/apps/hello-web/workflows/nightly", { definition: { steps: [{ id: "a", action: "shout", input: "tick" }] }, schedule: "0 3 * * *" });
    const wf = (await dev.get("/api/cloud/apps/hello-web/workflows")).data.workflows.find((w: any) => w.name === "nightly");
    assert.match(wf.nextRunAt, /T03:00:00/);
    s.platform.app.db.run("UPDATE workflows SET next_run_at = ? WHERE name = 'nightly'", new Date(Date.now() - 1000).toISOString());
    await s.platform.cloudRoutes.schedulerTick();
    const runs = (await dev.get("/api/cloud/apps/hello-web/workflows/nightly/runs")).data.runs;
    assert.equal(runs.length, 1);
    assert.equal(runs[0].trigger, "schedule 0 3 * * *");
    assert.equal(runs[0].output, "TICK");
  });

  it("installs packages from oumua.lock at build time, integrity-checked", async () => {
    await publishPkg(s, other, "greeter", "1.0.0", { files: { "src/lib.oum": 'export function greet(n: String) -> String { return "Greetings, " + n }\n' } });
    const proj = (await dev.post("/api/projects", { name: "Pkg app" })).data.project;
    await dev.put(`/api/projects/${proj.id}/files/src/main.oum`, { content: 'import { greet } from "greeter"\nfunction handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, greet("Cloud")) }\n' });
    const add = await dev.post(`/api/projects/${proj.id}/dependencies`, { name: "greeter" });
    assert.equal(add.status, 200, JSON.stringify(add.data));
    assert.equal(add.data.range, "^1.0.0");
    const toml = (await dev.get(`/api/projects/${proj.id}/files/oumua.toml`)).data.content;
    assert.match(toml, /greeter = "\^1\.0\.0"/);
    const r = await dev.post("/api/cloud/apps/hello-web/deploy", { projectId: proj.id });
    assert.equal(r.data.deployment.status, "live", r.data.deployment.log.join("\n"));
    assert.ok(r.data.deployment.log.some((l: string) => /greeter@1\.0\.0 \(sha256-.*verified/.test(l)));
    assert.equal((await get("/apps/hello-web/")).body, "Greetings, Cloud");
    const lock = JSON.parse((await dev.get(`/api/projects/${proj.id}/files/oumua.lock`)).data.content);
    lock.packages.greeter.integrity = "sha256-AAAA";
    await dev.put(`/api/projects/${proj.id}/files/oumua.lock`, { content: JSON.stringify(lock) });
    const tampered = await dev.post("/api/cloud/apps/hello-web/deploy", { projectId: proj.id });
    assert.equal(tampered.data.deployment.status, "failed");
    assert.match(tampered.data.deployment.error, /integrity check failed/);
  });

  it("Studio runs use project packages too", async () => {
    const proj = (await dev.post("/api/projects", { name: "Pkg run" })).data.project;
    await dev.put(`/api/projects/${proj.id}/files/src/main.oum`, { content: 'import { greet } from "greeter"\nprint(greet("Studio"))\n' });
    await dev.post(`/api/projects/${proj.id}/dependencies`, { name: "greeter" });
    const { runAndWait } = await import("./platform-helpers.js");
    const r = await runAndWait(dev, { mode: "run", projectId: proj.id });
    assert.match(r.events.filter((e) => e.t === "out").map((e) => e.s).join(""), /Greetings, Studio/);
    assert.equal((await dev.del(`/api/projects/${proj.id}/dependencies/greeter`)).status, 200);
  });

  it("stop, start, admin overview and delete", async () => {
    assert.equal((await dev.post("/api/cloud/apps/hello-web/stop")).status, 200);
    assert.equal((await get("/apps/hello-web/")).status, 503);
    assert.equal((await dev.post("/api/cloud/apps/hello-web/start")).status, 200);
    assert.equal((await get("/apps/hello-web/")).status, 200);
    assert.equal((await dev.get("/api/admin/cloud")).status, 403);
    const adm = (await owner.get("/api/admin/cloud")).data;
    assert.equal(adm.running, 1);
    assert.equal(adm.instances[0].app, "hello-web");
    const usage = (await dev.get("/api/cloud/usage")).data;
    assert.ok(usage.perApp[0].requests >= 3);
    assert.equal((await dev.del("/api/cloud/apps/hello-web", { confirm: "nope" })).status, 400);
    assert.equal((await dev.del("/api/cloud/apps/hello-web", { confirm: "hello-web" })).status, 200);
    await wait(100);
    assert.equal((await get("/apps/hello-web/")).status, 404);
    assert.ok((await owner.get("/api/admin/audit?action=cloud.")).data.events.length >= 8);
  });
});
