// Package manager + registry: semver, archives, and end-to-end journeys through the real CLI and server.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { ArchiveError, integrityOf, pack, unpack } from "../src/pkg/archive.js";
import { maxSatisfying, satisfies } from "../src/pkg/semver.js";
import { REPO } from "./helpers.js";
import { Client, signUp, startPlatform, TestServer } from "./platform-helpers.js";

describe("semver", () => {
  it("matches caret, tilde, exact, comparison and wildcard ranges", () => {
    const cases: [string, string, boolean][] = [
      ["1.2.3", "^1.2.0", true], ["1.9.0", "^1.2.0", true], ["2.0.0", "^1.2.0", false], ["1.1.9", "^1.2.0", false],
      ["0.2.5", "^0.2.1", true], ["0.3.0", "^0.2.1", false], ["0.0.3", "^0.0.3", true], ["0.0.4", "^0.0.3", false],
      ["1.2.9", "~1.2.3", true], ["1.3.0", "~1.2.3", false], ["1.2.3", "1.2.3", true], ["1.2.4", "1.2.3", false],
      ["2.5.0", ">=2.0.0 <3.0.0", true], ["3.0.0", ">=2.0.0 <3.0.0", false], ["9.9.9", "*", true],
      ["1.0.0", "^1.0.0 || ^2.0.0", true], ["2.3.0", "^1.0.0 || ^2.0.0", true],
      ["2.0.0-beta.1", "^1.0.0", false], ["2.0.0-beta.2", "^2.0.0-beta.1", true], ["2.0.0", "^2.0.0-beta.1", true],
    ];
    for (const [v, r, want] of cases) assert.equal(satisfies(v, r), want, `${v} ${r}`);
  });
  it("orders versions and picks the highest match", () => {
    assert.equal(maxSatisfying(["1.0.0", "1.4.2", "1.10.0", "2.0.0", "1.10.0-rc.1"], "^1.0.0"), "1.10.0");
    assert.equal(maxSatisfying(["1.0.0"], "^2.0.0"), undefined);
  });
});

describe("package archives", () => {
  it("are deterministic, integrity-addressed, and reject unsafe content", () => {
    const files = { "src/lib.oum": "export let x = 1\n", "oumua.toml": "[package]\nname = \"a\"\n" };
    const a = pack(files), b = pack({ "oumua.toml": files["oumua.toml"], "src/lib.oum": files["src/lib.oum"] });
    assert.deepEqual(a, b);
    assert.match(integrityOf(a), /^sha256-/);
    assert.deepEqual(unpack(a), { "oumua.toml": files["oumua.toml"], "src/lib.oum": files["src/lib.oum"] });
    for (const bad of ["../x.oum", "/abs.oum", "src/.hidden.oum", "install.sh", "bin/tool.js"]) assert.throws(() => pack({ [bad]: "" }), ArchiveError, bad);
    assert.throws(() => unpack(Buffer.from("not gzip")), /corrupt/);
  });
});

// ------------------------------------------------------------------------------------------------
describe("registry + CLI end to end", () => {
  let s: TestServer, alice: Client, bob: Client, aliceKey = "", bobKey = "";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-pkg-"));
  const CLI = path.join(REPO, "dist/src/cli.js");
  // Async: the registry server runs in this process, so the CLI must not block the event loop.
  const oumua = (cwd: string, args: string[], key = aliceKey): Promise<{ code: number | null; out: string }> => new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, NO_COLOR: "1", OUMUA_HOME: path.join(tmp, ".home-" + (key === bobKey ? "bob" : "alice")), OUMUA_REGISTRY: s.base, OUMUA_TOKEN: key }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code) => resolve({ code, out }));
  });
  const mkpkg = (name: string, version: string, opts: { deps?: Record<string, string>; lib?: string; extra?: string } = {}) => {
    const dir = path.join(tmp, `${name}-${version}`);
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "oumua.toml"), `[package]\nname = "${name}"\nversion = "${version}"\nentry = "src/lib.oum"\ndescription = "${name} package"\n${opts.extra ?? ""}\n[dependencies]\n${Object.entries(opts.deps ?? {}).map(([k, v]) => `${k} = "${v}"`).join("\n")}\n`);
    fs.writeFileSync(path.join(dir, "src/lib.oum"), opts.lib ?? "export function answer() -> Integer {\n    return 42\n}\n");
    fs.writeFileSync(path.join(dir, "README.md"), `# ${name}\n`);
    return dir;
  };

  before(async () => {
    s = await startPlatform();
    alice = await signUp(s, "alice");
    bob = await signUp(s, "bob");
    aliceKey = (await alice.post("/api/keys", { name: "cli" })).data.key;
    bobKey = (await bob.post("/api/keys", { name: "cli" })).data.key;
  });
  after(() => s.close());

  it("logs in with an API key and stores it with owner-only permissions", async () => {
    const r = await oumua(tmp, ["login"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /logged in .* as alice/);
    const cred = path.join(tmp, ".home-alice", "credentials.json");
    assert.equal(fs.statSync(cred).mode & 0o777, 0o600);
    assert.match((await oumua(tmp, ["whoami"])).out, /alice/);
  });

  it("publishes packages (Journey B: create, test, build, authenticate, publish)", async () => {
    const lib = mkpkg("mathx", "1.0.0", { lib: "--- Doubles a number.\nexport function double(n: Integer) -> Integer {\n    return n * 2\n}\n" });
    fs.mkdirSync(path.join(lib, "tests"));
    fs.writeFileSync(path.join(lib, "tests/lib_test.oum"), 'import { double } from "../src/lib"\ntest "double" {\n    assertEqual(double(2), 4)\n}\n');
    assert.equal((await oumua(lib, ["test"])).code, 0);
    const dry = await oumua(lib, ["publish", "--dry-run"]);
    assert.match(dry.out, /would publish 3 files/);
    assert.doesNotMatch(dry.out, /tests\//, "tests are not published");
    const pub = await oumua(lib, ["publish"]);
    assert.equal(pub.code, 0, pub.out);
    assert.match(pub.out, /published mathx@1.0.0/);
    assert.equal((await oumua(mkpkg("mathx", "1.1.0", { lib: "export function double(n: Integer) -> Integer {\n    return n + n\n}\nexport function triple(n: Integer) -> Integer {\n    return n * 3\n}\n" }), ["publish"])).code, 0);
    assert.equal((await oumua(mkpkg("mathx", "2.0.0", { lib: "export function double(n: Float) -> Float {\n    return n * 2.0\n}\n" }), ["publish"])).code, 0);
    const strkit = mkpkg("strkit", "0.3.0", { deps: { mathx: "^1.1.0" }, lib: 'import { triple } from "mathx"\nexport function shout(s: String) -> String {\n    return s.upper() + "!".repeat(triple(1))\n}\n' });
    const r = await oumua(strkit, ["publish"]);
    assert.equal(r.code, 0, r.out);
  });

  it("rejects republishing a version, foreign publishes, and secrets in packages", async () => {
    assert.match((await oumua(path.join(tmp, "mathx-1.0.0"), ["publish"])).out, /already exists; versions are immutable/);
    const r = await oumua(mkpkg("mathx", "1.2.0"), ["publish"], bobKey);
    assert.equal(r.code, 2);
    assert.match(r.out, /only package maintainers/);
    const leaky = mkpkg("leaky", "1.0.0", { lib: '-- key: sk-abcdefghijklmnopqrstuvwxyz123456\nexport let x = 1\n' });
    const l = await oumua(leaky, ["publish"]);
    assert.match(l.out, /content checks[\s\S]*appears to contain an API key/);
  });

  it("finds packages by search and info", async () => {
    assert.match((await oumua(tmp, ["search", "math"])).out, /mathx\s+2\.0\.0\s+mathx package/);
    const info = (await oumua(tmp, ["info", "strkit"])).out;
    assert.match(info, /strkit@0\.3\.0/);
    assert.match(info, /deps: mathx \^1\.1\.0/);
  });

  it("installs a package with transitive dependencies, locks versions, and runs code that uses them", async () => {
    const app = path.join(tmp, "app");
    fs.mkdirSync(path.join(app, "src"), { recursive: true });
    fs.writeFileSync(path.join(app, "oumua.toml"), '[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\n');
    fs.writeFileSync(path.join(app, "src/main.oum"), 'import { shout } from "strkit"\nimport { double } from "mathx"\nprint(shout("hi"))\nprint(double(21))\n');
    const add = await oumua(app, ["add", "strkit"]);
    assert.equal(add.code, 0, add.out);
    assert.match(fs.readFileSync(path.join(app, "oumua.toml"), "utf8"), /strkit = "\^0\.3\.0"/);
    const lock = JSON.parse(fs.readFileSync(path.join(app, "oumua.lock"), "utf8"));
    assert.equal(lock.packages.strkit.version, "0.3.0");
    assert.equal(lock.packages.mathx.version, "1.1.0", "the transitive dependency resolves to the newest ^1 version");
    assert.match(lock.packages.mathx.integrity, /^sha256-/);
    const run = await oumua(app, ["run"]);
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out, "HI!!!\n42\n");
    assert.match((await oumua(app, ["list"])).out, /strkit@0\.3\.0  \(\^0\.3\.0\)\n  └ mathx@1\.1\.0/);
    assert.equal((await oumua(app, ["audit"])).code, 0);
  });

  it("detects version conflicts with a clear explanation", async () => {
    const app = path.join(tmp, "app");
    const r = await oumua(app, ["add", "mathx@^2.0.0"]);
    assert.equal(r.code, 2);
    assert.match(r.out, /cannot find a version of 'mathx' that satisfies every requirement/);
    assert.match(r.out, /your project requires mathx \^2\.0\.0/);
    assert.match(r.out, /strkit@0\.3\.0 requires mathx \^1\.1\.0/);
    assert.doesNotMatch(fs.readFileSync(path.join(app, "oumua.toml"), "utf8"), /mathx/, "a failed add leaves oumua.toml unchanged");
  });

  it("audit detects tampered installed packages; install repairs them", async () => {
    const app = path.join(tmp, "app");
    fs.appendFileSync(path.join(app, "oumua_modules/mathx/src/lib.oum"), "-- injected\n");
    const r = await oumua(app, ["audit"]);
    assert.equal(r.code, 1);
    assert.match(r.out, /HIGH\s+mathx: installed files were modified/);
    await oumua(app, ["install"]);
    assert.equal((await oumua(app, ["audit"])).code, 0);
  });

  it("frozen installs fail when the lockfile is stale", async () => {
    const app = path.join(tmp, "app");
    fs.appendFileSync(path.join(app, "oumua.toml"), 'mathx = "^1.0.0"\n');
    assert.equal((await oumua(app, ["install", "--frozen"])).code, 0, "still consistent");
    fs.writeFileSync(path.join(app, "oumua.lock"), JSON.stringify({ lockfileVersion: 1, packages: { strkit: JSON.parse(fs.readFileSync(path.join(app, "oumua.lock"), "utf8")).packages.strkit } }));
    assert.match((await oumua(app, ["install", "--frozen"])).out, /out of date/);
    await oumua(app, ["install"]);
  });

  it("yanked versions stay usable when locked, are flagged by audit, and are never newly selected", async () => {
    await alice.post("/api/registry/packages/mathx/1.1.0/yank");
    const app = path.join(tmp, "app");
    assert.match((await oumua(app, ["audit"])).out, /yanked by its maintainers/);
    const inst = await oumua(app, ["install"]);
    assert.equal(inst.code, 0, inst.out);
    assert.match(inst.out, /mathx@1\.1\.0 has been yanked .*kept because it is locked/);
    assert.equal((await oumua(app, ["run"])).out, "HI!!!\n42\n");
    const up = await oumua(app, ["update", "mathx"]);
    assert.equal(up.code, 2);
    assert.match(up.out, /cannot find a version of 'mathx'[\s\S]*strkit@0\.3\.0 requires mathx \^1\.1\.0[\s\S]*available: 1\.0\.0, 2\.0\.0/);
    await alice.post("/api/registry/packages/mathx/1.1.0/unyank");
  });

  it("removes dependencies and prunes oumua_modules", async () => {
    const app = path.join(tmp, "app");
    fs.writeFileSync(path.join(app, "src/main.oum"), 'print("no deps")\n');
    assert.equal((await oumua(app, ["remove", "strkit", "mathx"])).code, 0);
    assert.deepEqual(fs.readdirSync(path.join(app, "oumua_modules")), []);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app, "oumua.lock"), "utf8")).packages, {});
  });

  it("supports local path dependencies for development", async () => {
    const app = path.join(tmp, "app");
    const r = await oumua(app, ["add", "localmath", "--path", "../localmath"]);
    assert.match(r.out, /no oumua\.toml/);
    mkpkg("localmath", "0.0.1");
    fs.renameSync(path.join(tmp, "localmath-0.0.1"), path.join(tmp, "localmath"));
    const ok = await oumua(app, ["add", "localmath", "--path", "../localmath"]);
    assert.equal(ok.code, 0, ok.out);
    fs.writeFileSync(path.join(app, "src/main.oum"), 'import { answer } from "localmath"\nprint(answer())\n');
    assert.equal((await oumua(app, ["run"])).out, "42\n");
    assert.match((await oumua(path.join(tmp, "localmath"), ["publish", "--dry-run"])).out, /would publish/);
  });

  it("reports a clear error when importing a package that is not installed", async () => {
    const app = path.join(tmp, "app");
    fs.writeFileSync(path.join(app, "src/main.oum"), 'import { x } from "nothere"\n');
    const r = await oumua(app, ["check"]);
    assert.match(r.out, /error\[E0805\]: package 'nothere' is not installed/);
  });

  it("keeps private packages private", async () => {
    const priv = mkpkg("secretlib", "1.0.0", { extra: "private = true" });
    assert.equal((await oumua(priv, ["publish"])).code, 0);
    assert.equal((await alice.get("/api/registry/packages/secretlib")).status, 200);
    assert.equal((await bob.get("/api/registry/packages/secretlib")).status, 404);
    assert.equal((await new Client(s.base).get("/api/registry/packages/secretlib/1.0.0/archive")).status, 404);
    assert.doesNotMatch((await oumua(tmp, ["search", "secret"])).out, /secretlib/);
  });

  it("supports reports, moderator suspension and maintainer management", async () => {
    assert.equal((await bob.post("/api/registry/packages/strkit/report", { reason: "x" })).status, 400);
    assert.equal((await bob.post("/api/registry/packages/strkit/report", { reason: "This package does something malicious." })).status, 201);
    assert.equal((await bob.get("/api/moderation/reports")).status, 403, "ordinary users cannot moderate");
    s.platform.app.db.run("UPDATE users SET platform_role = 'moderator' WHERE username = 'bob'");
    const reports = (await bob.get("/api/moderation/reports")).data.reports;
    assert.equal(reports[0].target, "strkit");
    assert.equal((await bob.post("/api/moderation/packages/strkit/suspend", { reason: "confirmed malicious" })).status, 200);
    const carol = await signUp(s, "carol");
    assert.equal((await carol.get("/api/registry/packages/strkit")).status, 404, "suspended packages disappear for the public");
    assert.equal((await alice.get("/api/registry/packages/strkit")).status, 200, "maintainers can still see it");
    assert.match((await oumua(mkpkg("strkit", "0.3.1", { deps: { mathx: "^1.0.0" } }), ["publish"])).out, /suspended/);
    await bob.post(`/api/moderation/reports/${reports[0].id}/resolve`, { status: "resolved", resolution: "suspended" });
    await bob.post("/api/moderation/packages/strkit/unsuspend");
    assert.equal((await alice.post("/api/registry/packages/mathx/maintainers", { username: "carol" })).status, 200);
    assert.deepEqual((await alice.get("/api/registry/packages/mathx")).data.maintainers.sort(), ["alice", "carol"]);
    const acts = s.platform.app.db.all<{ action: string }>("SELECT action FROM activity WHERE action LIKE 'moderation.%' OR action LIKE 'package.%'").map((a) => a.action);
    for (const a of ["package.publish", "package.report", "moderation.suspend", "moderation.resolve", "package.yank"]) assert.ok(acts.includes(a), `${a} is audited`);
  });
});
