// End-to-end tests of the `oumua` CLI in a temporary directory.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { REPO } from "./helpers.js";

const CLI = path.join(REPO, "dist/src/cli.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-cli-"));

function oumua(args: string[], cwd = tmp, input?: string) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", input, env: { ...process.env, NO_COLOR: "1" } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe("oumua CLI", () => {
  const proj = path.join(tmp, "hello-app");

  it("new creates a project", () => {
    const r = oumua(["new", "hello-app"]);
    assert.equal(r.code, 0, r.err);
    for (const f of ["oumua.toml", "src/main.oum", "src/greeting.oum", "tests/greeting_test.oum"]) assert.ok(fs.existsSync(path.join(proj, f)), f);
    assert.equal(oumua(["new", "hello-app"]).code, 2, "refuses to overwrite");
    assert.equal(oumua(["new", "Bad Name"]).code, 2);
  });

  it("run executes the project entry", () => {
    const r = oumua(["run"], proj);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, "Hello from hello-app!\n");
  });

  it("test runs test blocks and reports failures", () => {
    let r = oumua(["test"], proj);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /2 passed, 0 failed/);
    fs.appendFileSync(path.join(proj, "tests/greeting_test.oum"), '\ntest "deliberately failing" {\n    assertEqual(1, 2)\n}\n');
    r = oumua(["test"], proj);
    assert.equal(r.code, 1);
    assert.match(r.out, /2 passed, 1 failed/);
    assert.match(r.out, /expected 2, got 1/);
  });

  it("build writes bytecode that runs on its own", () => {
    const r = oumua(["build"], proj);
    assert.equal(r.code, 0, r.err);
    const out = path.join(proj, "build/hello-app.oumb");
    assert.ok(fs.existsSync(out));
    const run = oumua(["run", out], tmp);
    assert.equal(run.out, "Hello from hello-app!\n");
  });

  it("build --emit ir/asm dumps intermediate forms", () => {
    assert.match(oumua(["build", "--emit", "ir"], proj).out, /function greet/);
    assert.match(oumua(["build", "--emit=asm"], proj).out, /CALL_NATIVE/);
  });

  it("check reports diagnostics with exit code 1", () => {
    const bad = path.join(tmp, "bad.oum");
    fs.writeFileSync(bad, "let x: Integer = \"no\"\n");
    const r = oumua(["check", bad]);
    assert.equal(r.code, 1);
    assert.match(r.err, /error\[E0301\]/);
    assert.match(r.err, /bad\.oum:1:18/);
  });

  it("run reports panics with a trace and exit code 101", () => {
    const f = path.join(tmp, "panic.oum");
    fs.writeFileSync(f, "function f() -> Integer {\n    return [1][4]\n}\nprint(f())\n");
    const r = oumua(["run", f]);
    assert.equal(r.code, 101);
    assert.match(r.err, /panic: list index 4 out of bounds/);
    assert.match(r.err, /at f \(panic\.oum:2\)/);
  });

  it("passes program arguments and stdin", () => {
    const f = path.join(tmp, "args.oum");
    fs.writeFileSync(f, 'print(env.args())\nprint(input("> ") ?? "eof")\n');
    const r = oumua(["run", f, "--", "a", "b"], tmp, "typed\n");
    assert.equal(r.out, '["a", "b"]\n> typed\n');
  });

  it("--deny-fs blocks file access", () => {
    const f = path.join(tmp, "fs.oum");
    fs.writeFileSync(f, 'print(fs.exists("/"))\n');
    assert.equal(oumua(["run", f]).out, "true\n");
    const r = oumua(["run", f, "--deny-fs"]);
    assert.equal(r.code, 101);
    assert.match(r.err, /not permitted/);
  });

  it("format rewrites files and --check detects drift", () => {
    const f = path.join(tmp, "fmt.oum");
    fs.writeFileSync(f, "let   x=1\n");
    assert.equal(oumua(["format", "--check", f]).code, 1);
    assert.equal(oumua(["format", f]).code, 0);
    assert.equal(fs.readFileSync(f, "utf8"), "let x = 1\n");
    assert.equal(oumua(["format", "--check", f]).code, 0);
  });

  it("gives usage errors outside a project", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-empty-"));
    const r = oumua(["run"], empty);
    assert.equal(r.code, 2);
    assert.match(r.err, /no oumua.toml/);
    assert.equal(oumua(["bogus"], empty).code, 2);
    assert.match(oumua(["version"]).out, /oumua 1\.0\.0/);
  });

  it("debug runs an interactive session from piped commands", () => {
    const f = path.join(tmp, "dbg.oum");
    fs.writeFileSync(f, "function sq(n: Integer) -> Integer {\n    let r = n * n\n    return r\n}\nprint(sq(4))\n");
    const r = oumua(["debug", f, "--break", "3", "--no-stop"], tmp, "p r\nbt\nc\n");
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /breakpoint at dbg\.oum:3/);
    assert.match(r.out, /r = 16/);
    assert.match(r.out, /#0 sq \(dbg\.oum:3\)/);
    assert.match(r.out, /16\n/);
    assert.match(r.out, /program finished/);
  });

  it("profile reports functions as JSON", () => {
    const f = path.join(tmp, "prof.oum");
    fs.writeFileSync(f, "function f(n: Integer) -> Integer {\n    return n + 1\n}\nvar x = 0\nfor i in 0..50 { x = f(x) }\nprint(x)\n");
    const r = oumua(["profile", f, "--json"]);
    assert.equal(r.code, 0, r.err);
    const report = JSON.parse(r.out.slice(r.out.indexOf("{")));
    assert.equal(report.functions.find((x: { name: string }) => x.name === "f").calls, 50);
  });

  it("run --trace prints executed lines to stderr", () => {
    const f = path.join(tmp, "trace.oum");
    fs.writeFileSync(f, "let a = 1\nprint(a)\n");
    const r = oumua(["run", f, "--trace"]);
    assert.equal(r.out, "1\n");
    assert.match(r.err, /\[trace\] trace\.oum:1/);
    assert.match(r.err, /\[trace\] trace\.oum:2/);
  });

  it("build --release strips debug info and still runs", () => {
    const f = path.join(tmp, "rel.oum");
    fs.writeFileSync(f, "let a = [1, 2]\nprint(a.map(fn(x) => x * 3))\n");
    const dbg = path.join(tmp, "rel-debug.oumb"), rel = path.join(tmp, "rel-release.oumb");
    assert.equal(oumua(["build", f, "-o", dbg]).code, 0);
    assert.equal(oumua(["build", f, "--release", "-o", rel]).code, 0);
    assert.ok(fs.statSync(rel).size < fs.statSync(dbg).size);
    assert.equal(oumua(["run", rel]).out, "[3, 6]\n");
  });

  it("doctor checks the installation without printing secrets", () => {
    const r = spawnSync(process.execPath, [CLI, "doctor"], { cwd: tmp, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", OPENAI_API_KEY: "sk-test-SECRET-VALUE" } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /compiler and VM self-test/);
    assert.match(r.stdout, /OPENAI_API_KEY is set/);
    assert.doesNotMatch(r.stdout, /SECRET-VALUE/);
  });

  it("oumua test runs AI code offline against scripted fixtures", () => {
    const proj = path.join(tmp, "ai-proj");
    fs.mkdirSync(path.join(proj, "tests"), { recursive: true });
    fs.mkdirSync(path.join(proj, "src"), { recursive: true });
    fs.writeFileSync(path.join(proj, "oumua.toml"), '[package]\nname = "ai-proj"\n\n[ai]\ndefault = "anthropic:some-model"\n');
    fs.writeFileSync(path.join(proj, "src/main.oum"), "print(1)\n");
    fs.writeFileSync(path.join(proj, "tests/sentiment_test.oum"), [
      "ai task sentiment(text: String) -> Integer {",
      '    instructions: "Score sentiment from -1 to 1"',
      "}",
      'test "positive text scores 1" {',
      '    assertEqual(await sentiment("great"), Ok(1))',
      "}",
      'test "unscripted calls get a schema-valid default" {',
      '    assertEqual(await sentiment("meh"), Ok(0))',
      "}",
    ].join("\n") + "\n");
    fs.writeFileSync(path.join(proj, "tests/ai-fixtures.json"), JSON.stringify({ sentiment: [{ respond: 1 }] }));
    const r = oumua(["test"], proj);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /2 passed, 0 failed/);
  });

  it("run reports AI usage and honours --no-ai", () => {
    const f = path.join(REPO, "examples/ai_support_desk.oum");
    const r = oumua(["run", f, "--ai-model=mock:demo", "--ai-report"]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /AI usage: 2 call\(s\)/);
    const off = oumua(["run", f, "--no-ai"]);
    assert.match(off.out, /could not classify \(disabled\)/);
  });

  it("writes an AI audit log without secrets", () => {
    const f = path.join(tmp, "audit.oum");
    fs.writeFileSync(f, 'ai task t(x: String) -> Integer {\n    instructions: "i"\n}\nprint(await t("a"))\n');
    const log = path.join(tmp, "audit.jsonl");
    const r = oumua(["run", f, "--ai-model=mock:demo", `--ai-audit=${log}`]);
    assert.equal(r.code, 0, r.err);
    const lines = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => l.type), ["call", "result"]);
  });
});
