// Isolation tests for the three sandbox modes. A mode that this machine can't provide is reported as
// SKIPPED with the reason (never as passed).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import { spawnSync } from "node:child_process";
import { RunnerService, PLAYGROUND_LIMITS } from "../platform/runner/service.js";
import { namespacesSupported, resolveMode, sandboxCommand } from "../platform/sandbox.js";
import { Client, signUp, startPlatform } from "./platform-helpers.js";

const dockerReady = (() => {
  const r = spawnSync("docker", ["image", "inspect", "oumua-runner:local"], { stdio: "ignore", timeout: 10_000 });
  return r.status === 0;
})();

let server: http.Server, port = 0;
before(async () => { server = http.createServer((_q, s) => s.end("host service")); await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r())); port = (server.address() as { port: number }).port; });
after(() => new Promise<void>((r) => server.close(() => r())));

async function probes(runner: RunnerService) {
  const evs = await runner.runToEnd({ mode: "selftest", files: {}, entry: "", args: [String(port)] }, PLAYGROUND_LIMITS);
  return Object.fromEntries(evs.filter((e: any) => e.t === "probe").map((e: any) => [e.name, e]));
}
async function hello(runner: RunnerService) {
  const evs = await runner.runToEnd({ mode: "run", files: { "main.oum": 'print("hello from the sandbox")\nprint(1 + 2)' }, entry: "main.oum" }, PLAYGROUND_LIMITS);
  return evs.filter((e: any) => e.t === "out").map((e: any) => e.s).join("");
}

describe("sandbox command construction", () => {
  it("builds namespace and container command lines with network off by default", () => {
    const spec = { nodeArgs: ["--permission", "w.js"], readPath: "/opt/oumua/dist", memoryMb: 96, network: false };
    const ns = sandboxCommand("namespaces", spec);
    assert.equal(ns.cmd, "unshare");
    for (const f of ["--user", "--net", "--pid", "--ipc", "--uts", "--mount"]) assert.ok(ns.args.includes(f), f);
    assert.ok(ns.args.includes("prlimit") && ns.args.includes("--core=0"));
    assert.ok(!sandboxCommand("namespaces", { ...spec, network: true }).args.includes("--net"), "Cloud apps that enable network keep it");
    const c = sandboxCommand("container", spec);
    assert.equal(c.cmd, "docker");
    for (const f of ["--network", "none", "--read-only", "--cap-drop", "ALL", "no-new-privileges", "10001:10001", "/opt/oumua/dist:/opt/oumua/dist:ro"]) assert.ok(c.args.includes(f), f);
    assert.throws(() => resolveMode("bogus"), /unknown OUMUA_SANDBOX/);
  });
});

describe("sandbox mode: none (Node permission model only)", () => {
  it("blocks fs/process/eval but NOT the network — which is why it isn't a security boundary", async () => {
    const p = await probes(new RunnerService({ sandbox: "none" }));
    assert.equal(p["fs.write /tmp"].allowed, false);
    assert.equal(p["child_process.spawn"].allowed, false);
    assert.equal(p["eval"].allowed, false);
    assert.equal(p["net.connect host port"].allowed, true, "the permission model alone lets sandboxed code reach host services");
  });
});

describe("sandbox mode: namespaces", { skip: namespacesSupported() ? false : "unprivileged user namespaces are not available on this machine" }, () => {
  const runner = new RunnerService({ sandbox: "namespaces" });
  it("has no network, no host processes, and the permission model still applies", async () => {
    const p = await probes(runner);
    assert.equal(p["net.connect host port"].allowed, false, "cannot reach a service on the host");
    assert.ok(p["network interfaces"].interfaces.every((n: string) => n === "lo"), String(p["network interfaces"].interfaces));
    assert.equal(p["network interfaces"].allowed, false);
    assert.ok(p["host pid visible"].pid < 10, `runs in its own PID namespace (pid ${p["host pid visible"].pid})`);
    assert.equal(p["fs.write /tmp"].allowed, false);
    assert.equal(p["child_process.spawn"].allowed, false);
    assert.equal(p["env"].keys, 0);
  });
  it("still runs OUMUA programs", async () => {
    assert.equal(await hello(runner), "hello from the sandbox\n3\n");
  });
  it("Cloud apps deploy and serve requests inside namespaces", async () => {
    const s = await startPlatform({ sandbox: "namespaces" });
    try {
      const dev = await signUp(s, "nsdev");
      await dev.post("/api/cloud/apps", { name: "ns-app" });
      const r = await dev.post("/api/cloud/apps/ns-app/deploy", { files: { "oumua.toml": '[package]\nname = "x"\nversion = "0.1.0"\nentry = "main.oum"\n', "main.oum": 'function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "isolated") }' } });
      assert.equal(r.data.deployment.status, "live", r.data.deployment.log.join("\n"));
      assert.equal(await (await fetch(`${s.base}/apps/ns-app/`)).text(), "isolated");
      assert.match((await (await signUpOwner(s)).get("/api/admin/system")).data.cloud.isolation, /namespaces/);
    } finally { await s.close(); }
  });
});

async function signUpOwner(s: Awaited<ReturnType<typeof startPlatform>>): Promise<Client> {
  s.platform.app.db.run("UPDATE users SET platform_role = 'owner' WHERE username = 'nsdev'");
  const c = new Client(s.base);
  await c.post("/api/auth/login", { login: "nsdev", password: "correct-horse-battery" });
  return c;
}

describe("sandbox mode: container (Docker)", { skip: dockerReady ? false : "Docker daemon or the oumua-runner:local image is not available (sh scripts/build-runner-image.sh)" }, () => {
  const runner = new RunnerService({ sandbox: "container" });
  it("has no network and runs as an unprivileged user in a read-only container", async () => {
    const p = await probes(runner);
    assert.equal(p["net.connect host port"].allowed, false);
    assert.ok(p["network interfaces"].interfaces.every((n: string) => n === "lo"), String(p["network interfaces"].interfaces));
    assert.equal(p["fs.write /tmp"].allowed, false);
    assert.equal(p["child_process.spawn"].allowed, false);
  });
  it("still runs OUMUA programs", async () => {
    assert.equal(await hello(runner), "hello from the sandbox\n3\n");
  });
});
