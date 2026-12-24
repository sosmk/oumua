// Sandboxed execution: functionality through the HTTP API, resource limits, isolation guarantees, debug sessions.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PLAYGROUND_LIMITS, RunnerService } from "../platform/runner/service.js";
import { Client, runAndWait, signUp, startPlatform, TestServer } from "./platform-helpers.js";

const out = (events: any[]) => events.filter((e) => e.t === "out").map((e) => e.s).join("");
const exit = (events: any[]) => events.find((e) => e.t === "exit");

describe("sandbox isolation (worker process)", () => {
  const runner = new RunnerService();
  it("denies file system, child processes, workers and eval at the OS/runtime level, with an empty environment", async () => {
    const evs = await runner.runToEnd({ mode: "selftest", files: {}, entry: "" }, PLAYGROUND_LIMITS);
    const probes = Object.fromEntries(evs.filter((e) => e.t === "probe").map((e) => [e.name, e]));
    for (const name of ["fs.read /etc/passwd", "fs.write /tmp", "child_process.spawn", "worker_threads", "eval"]) {
      assert.equal(probes[name].allowed, false, `${name} must be denied`);
    }
    assert.equal(probes["fs.read /etc/passwd"].code, "ERR_ACCESS_DENIED");
    assert.equal(probes.env.keys, 0, "no environment variables (no host credentials) reach the sandbox");
  });
  it("gives programs only an in-memory copy of their own files and no environment or network", async () => {
    const src = `print(fs.readFile("/etc/passwd").isErr())
print(fs.readFile("/main.oum").isOk())
print(fs.writeFile("/note.txt", "x").isOk())
print(fs.exists("/note.txt"))
print(env.get("HOME"))
print(await http.get("http://127.0.0.1:1/"))
print(await process.run("ls", [], 1000))`;
    const evs = await runner.runToEnd({ mode: "run", files: { "main.oum": src }, entry: "main.oum" }, PLAYGROUND_LIMITS);
    assert.equal(out(evs), 'true\ntrue\ntrue\ntrue\nNone\nErr("network access is not permitted in this environment")\nErr("process execution is not permitted (grant it with --allow-process or [permissions] process = true)")\n');
  });
  it("kills programs that exceed the wall-clock limit", async () => {
    const t0 = Date.now();
    const evs = await runner.runToEnd({ mode: "run", files: { "m.oum": "while true {}" }, entry: "m.oum" }, { ...PLAYGROUND_LIMITS, wallMs: 1000, instructionBudget: 0 });
    assert.match(exit(evs).killed, /time limit/);
    assert.ok(Date.now() - t0 < 5000);
  });
  it("stops programs at the instruction budget before the wall clock", async () => {
    const evs = await runner.runToEnd({ mode: "run", files: { "m.oum": "while true {}" }, entry: "m.oum" }, { ...PLAYGROUND_LIMITS, instructionBudget: 100_000 });
    assert.match(String(evs.find((e) => e.t === "panic")?.message), /instruction budget/);
  });
  it("kills programs that exceed the memory limit", async () => {
    const src = 'var xs: List<String> = []\nwhile true { xs.push("padding-padding-padding-padding-" + xs.length().toString()) }';
    const evs = await runner.runToEnd({ mode: "run", files: { "m.oum": src }, entry: "m.oum" }, { ...PLAYGROUND_LIMITS, memoryMb: 48, wallMs: 30_000, instructionBudget: 0 });
    assert.match(exit(evs).killed, /memory limit/);
  });
  it("truncates and kills programs that flood output", async () => {
    // Repeated because late output only sometimes arrives after the kill.
    for (let i = 0; i < 15; i++) {
      const evs = await runner.runToEnd({ mode: "run", files: { "m.oum": 'while true { print("spam spam spam spam spam spam") }' }, entry: "m.oum" }, { ...PLAYGROUND_LIMITS, outputBytes: 10_000, instructionBudget: 0 });
      assert.ok(out(evs).length <= 10_000, `${out(evs).length} characters got through`);
      assert.match(exit(evs).killed, /output limit/);
    }
  });
  it("limits concurrency and queues the rest", async () => {
    const small = new RunnerService({ maxConcurrent: 1 });
    const a = small.start({ mode: "run", files: { "m.oum": "print(1)" }, entry: "m.oum" }, PLAYGROUND_LIMITS);
    const b = small.start({ mode: "run", files: { "m.oum": "print(2)" }, entry: "m.oum" }, PLAYGROUND_LIMITS);
    assert.equal(small.load.queued, 1);
    await Promise.all([a.finished, b.finished]);
    assert.equal(out(b.events), "2\n");
  });
});

describe("runs over HTTP", () => {
  let s: TestServer, c: Client, pid = "";
  before(async () => {
    s = await startPlatform();
    c = await signUp(s, "runner");
    pid = (await c.post("/api/projects", { name: "Runnable", template: "hello" })).data.project.id;
  });
  after(() => s.close());

  it("runs a saved project with the real compiler and VM", async () => {
    const r = await runAndWait(c, { projectId: pid });
    assert.equal(r.status, 201);
    assert.equal(r.data.entry, "src/main.oum");
    assert.equal(out(r.events), "Hello from Runnable!\n");
    assert.equal(exit(r.events).code, 0);
  });
  it("reports compile diagnostics with file positions", async () => {
    await c.put(`/api/projects/${pid}/files/src/main.oum`, { content: 'let x: Integer = "no"\n' });
    const r = await runAndWait(c, { projectId: pid, mode: "check" });
    const comp = r.events.find((e) => e.t === "compiled");
    assert.equal(comp.ok, false);
    assert.deepEqual(comp.diagnostics.map((d: any) => [d.code, d.file, d.line]), [["E0301", "src/main.oum", 1]]);
    await c.put(`/api/projects/${pid}/files/src/main.oum`, { content: 'import { greet } from "./greeting"\n\nprint(greet("Runnable"))\n' });
  });
  it("runs project tests and reports each result", async () => {
    await c.put(`/api/projects/${pid}/files/tests/more_test.oum`, { content: 'test "fails on purpose" {\n    assertEqual(1, 2)\n}\n' });
    const r = await runAndWait(c, { projectId: pid, mode: "test" });
    const tests = r.events.filter((e) => e.t === "test").map((e) => `${e.name}:${e.ok}`).sort();
    assert.deepEqual(tests, ["fails on purpose:false", "greet includes the name:true"]);
    assert.equal(exit(r.events).failed, 1);
  });
  it("returns panics with OUMUA stack traces", async () => {
    await c.put(`/api/projects/${pid}/files/src/crash.oum`, { content: "function f() -> Integer {\n    return [1][3]\n}\nprint(f())\n" });
    const r = await runAndWait(c, { projectId: pid, entry: "src/crash.oum" });
    const p = r.events.find((e) => e.t === "panic");
    assert.match(p.message, /out of bounds/);
    assert.deepEqual(p.trace[0], "at f (src/crash.oum:2)");
  });
  it("profiles a program", async () => {
    await c.put(`/api/projects/${pid}/files/src/loop.oum`, { content: "function sq(n: Integer) -> Integer {\n    return n * n\n}\nvar t = 0\nfor i in 0..100 { t += sq(i) }\nprint(t)\n" });
    const r = await runAndWait(c, { projectId: pid, entry: "src/loop.oum", mode: "profile" });
    const prof = r.events.find((e) => e.t === "profile").report;
    assert.equal(prof.functions.find((f: any) => f.name === "sq").calls, 100);
    assert.equal(out(r.events), "328350\n");
  });
  it("drives an interactive debug session (breakpoint, inspect, step, continue)", async () => {
    const start = await c.post("/api/runs", { projectId: pid, entry: "src/loop.oum", mode: "debug", breakpoints: [{ file: "src/loop.oum", line: 2 }] });
    const id = start.data.runId;
    const waitFor = async (pred: (e: any) => boolean, from = 0) => {
      for (let i = 0; i < 200; i++) {
        const evs = (await c.get(`/api/runs/${id}?from=0`)).data.events;
        const hit = evs.slice(from).find(pred);
        if (hit) return { hit, count: evs.length };
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error("timeout waiting for debug event");
    };
    let w = await waitFor((e) => e.t === "pause");
    assert.equal(w.hit.info.reason, "breakpoint");
    assert.equal(w.hit.info.frames[0].function, "sq");
    assert.deepEqual(w.hit.info.frames[0].variables.find((v: any) => v.name === "n"), { name: "n", value: "0", kind: "local" });
    await c.post(`/api/runs/${id}/debug`, { cmd: "resume", mode: "continue" });
    w = await waitFor((e) => e.t === "pause", w.count);
    assert.equal(w.hit.info.frames[0].variables.find((v: any) => v.name === "n").value, "1");
    await c.post(`/api/runs/${id}/debug`, { cmd: "clear", file: "src/loop.oum", line: 2 });
    await c.post(`/api/runs/${id}/debug`, { cmd: "resume", mode: "continue" });
    const end = await waitFor((e) => e.t === "exit");
    assert.equal(end.hit.code, 0);
  });
  it("streams events over SSE", async () => {
    const start = await c.post("/api/runs", { projectId: pid });
    const res = await fetch(`${s.base}/api/runs/${start.data.runId}/events`, { headers: { cookie: c.cookie } });
    assert.equal(res.headers.get("content-type"), "text/event-stream");
    const text = await res.text();
    const evs = text.split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, "")));
    assert.equal(evs[evs.length - 1].t, "exit");
    assert.equal(out(evs), "Hello from Runnable!\n");
  });
  it("stops a running program", async () => {
    await c.put(`/api/projects/${pid}/files/src/forever.oum`, { content: "while true {}\n" });
    const start = await c.post("/api/runs", { projectId: pid, entry: "src/forever.oum" });
    await new Promise((r) => setTimeout(r, 300));
    await c.post(`/api/runs/${start.data.runId}/stop`);
    const r = (await c.get(`/api/runs/${start.data.runId}`)).data;
    await new Promise((r2) => setTimeout(r2, 200));
    const done = (await c.get(`/api/runs/${start.data.runId}`)).data;
    assert.ok(done.done || r.done);
    assert.match(done.events.find((e: any) => e.t === "exit").killed, /stopped by user/);
  });
  it("other users cannot read, run or control someone else's runs and private projects", async () => {
    const other = await signUp(s, "intruder");
    assert.equal((await other.post("/api/runs", { projectId: pid })).status, 404);
    const mine = await c.post("/api/runs", { projectId: pid });
    assert.equal((await other.get(`/api/runs/${mine.data.runId}`)).status, 404);
    assert.equal((await other.post(`/api/runs/${mine.data.runId}/stop`)).status, 404);
  });
  it("keeps anonymous execution disabled unless explicitly enabled", async () => {
    const anon = new Client(s.base);
    const r = await anon.post("/api/runs", { files: { "main.oum": "print(1)" } });
    assert.equal(r.status, 403);
    await assert.rejects(startPlatform({ publicPlayground: true, sandbox: "none" }), /requires OUMUA_SANDBOX=namespaces or container/);
    const { namespacesSupported } = await import("../platform/sandbox.js");
    if (!namespacesSupported()) return; // public execution can't be enabled on this machine at all
    const pub = await startPlatform({ publicPlayground: true, sandbox: "namespaces" });
    try {
      const ok = await runAndWait(new Client(pub.base), { files: { "main.oum": 'print("hello playground")' } });
      assert.equal(out(ok.events), "hello playground\n");
      assert.equal((await new Client(pub.base).post("/api/runs", { files: { "../x.oum": "" } })).status, 400);
      assert.equal((await new Client(pub.base).post("/api/runs", { files: { "m.oum": "x".repeat(200_001) } })).status, 413);
      assert.equal((await new Client(pub.base).post("/api/runs", { files: { "m.oum": "print(1)" }, mode: "debug" })).status, 403);
    } finally { await pub.close(); }
  });
});
