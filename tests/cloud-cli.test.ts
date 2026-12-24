import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { signUp, startPlatform, TestServer } from "./platform-helpers.js";
import { REPO } from "./helpers.js";

const CLI = path.join(REPO, "dist", "src", "cli.js");

describe("cloud CLI (oumua deploy / apps / logs / env / secrets / rollback / cloud)", () => {
  let s: TestServer, key = "", tmp = "", proj = "";
  const oumua = (args: string[], stdin?: string): Promise<{ code: number | null; out: string }> => new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: proj, env: { ...process.env, NO_COLOR: "1", OUMUA_HOME: path.join(tmp, ".home"), OUMUA_REGISTRY: s.base, OUMUA_TOKEN: key }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.stdin.end(stdin ?? "");
    child.on("close", (code) => resolve({ code, out }));
  });
  const write = (body: string) => fs.writeFileSync(path.join(proj, "src/main.oum"), body);

  before(async () => {
    const env: Record<string, string> = { OUMUA_SECRETS_KEY: crypto.randomBytes(32).toString("base64") };
    s = await startPlatform({ env: (n) => env[n] ?? process.env[n] });
    const dev = await signUp(s, "dev");
    key = (await dev.post("/api/keys", { name: "cli" })).data.key;
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-cloud-cli-"));
    proj = path.join(tmp, "site");
    fs.mkdirSync(path.join(proj, "src"), { recursive: true });
    fs.writeFileSync(path.join(proj, "oumua.toml"), '[package]\nname = "site"\nversion = "0.1.0"\nentry = "src/main.oum"\n\n[cloud]\napp = "cli-site"\n');
    write('print("hello from cli")\nfunction handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "v1 " + (env.get("COLOR") ?? "none") + " " + (env.get("TOKEN") ?? "none")) }\n');
  });
  after(async () => { await s.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

  it("deploy --create creates the app from [cloud] app and goes live", async () => {
    const r = await oumua(["deploy", "--create"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /created app cli-site/);
    assert.match(r.out, /✔ v1 is live: http:\/\/test\.local\/apps\/cli-site\//);
    assert.equal(await (await fetch(`${s.base}/apps/cli-site/`)).text(), "v1 none none");
  });

  it("apps list / info / releases", async () => {
    assert.match((await oumua(["apps"])).out, /cli-site\s+running\s+v1/);
    assert.match((await oumua(["apps", "info", "cli-site"])).out, /network:\s+disabled/);
    assert.match((await oumua(["apps", "releases", "cli-site"])).out, /v1\s+live/);
  });

  it("env set and secrets set (value from stdin, never argv), applied on restart", async () => {
    assert.equal((await oumua(["env", "set", "cli-site", "COLOR=purple"])).code, 0);
    const sec = await oumua(["secrets", "set", "cli-site", "TOKEN"], "tk_live_abc\n");
    assert.equal(sec.code, 0, sec.out);
    assert.ok(!sec.out.includes("tk_live_abc"));
    assert.match((await oumua(["secrets", "list", "cli-site"])).out, /^TOKEN$/m);
    assert.equal((await oumua(["apps", "restart", "cli-site"])).code, 0);
    assert.equal(await (await fetch(`${s.base}/apps/cli-site/`)).text(), "v1 purple tk_live_abc");
  });

  it("a failed deploy exits non-zero and the live release keeps serving", async () => {
    write('function handle(req: HttpRequest) -> HttpResponse { return 1 }\n');
    const r = await oumua(["deploy"]);
    assert.equal(r.code, 1);
    assert.match(r.out, /✖ deployment v2 failed: compilation failed/);
    assert.match(await (await fetch(`${s.base}/apps/cli-site/`)).text(), /^v1/);
  });

  it("deploy v3, then rollback restores v1's code", async () => {
    write('function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "v3") }\n');
    assert.equal((await oumua(["deploy"])).code, 0);
    assert.equal(await (await fetch(`${s.base}/apps/cli-site/`)).text(), "v3");
    const rb = await oumua(["rollback", "cli-site", "v1"]);
    assert.equal(rb.code, 0, rb.out);
    assert.match(rb.out, /rolled back: v4 is live/);
    assert.match(await (await fetch(`${s.base}/apps/cli-site/`)).text(), /^v1 purple/);
  });

  it("logs show app output, requests and releases", async () => {
    const r = await oumua(["logs", "cli-site", "--lines", "200"]);
    assert.match(r.out, /\[stdout\] hello from cli/);
    assert.match(r.out, /\[request\] GET \/ → 200/);
    assert.match(r.out, /\[system\] release v4 is live/);
  });

  it("cloud status, stop, delete with confirmation", async () => {
    assert.match((await oumua(["cloud", "status"])).out, /apps: 1 of 1/);
    assert.equal((await oumua(["apps", "stop", "cli-site"])).code, 0);
    assert.equal((await fetch(`${s.base}/apps/cli-site/`)).status, 503);
    assert.equal((await oumua(["apps", "delete", "cli-site"])).code, 2);
    assert.equal((await oumua(["apps", "delete", "cli-site", "--confirm=cli-site"])).code, 0);
    assert.match((await oumua(["apps"])).out, /no apps yet/);
  });

  it("refuses to run without a login", async () => {
    const child = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const c = spawn(process.execPath, [CLI, "apps"], { cwd: proj, env: { ...process.env, OUMUA_HOME: path.join(tmp, ".nohome"), OUMUA_REGISTRY: s.base, OUMUA_TOKEN: "" }, stdio: ["ignore", "pipe", "pipe"] });
      let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => resolve({ code, out }));
    });
    assert.equal(child.code, 2);
    assert.match(child.out, /not logged in/);
  });
});
