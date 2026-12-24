import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, runAndWait, signUp, startPlatform, TestServer } from "./platform-helpers.js";

describe("playground API", () => {
  let s: TestServer, alice: Client;
  before(async () => { s = await startPlatform({ bootstrapOwnerEmail: "own@example.com" }); alice = await signUp(s, "alice"); });
  after(() => s.close());

  it("serves the repository examples", async () => {
    const ex = (await new Client(s.base).get("/api/playground/examples")).data.examples;
    const hello = ex.find((x: any) => x.id === "hello");
    assert.ok(hello);
    assert.match(hello.code, /print\(greet\("World"\)\)/);
    assert.equal(ex.find((x: any) => x.id === "ai_support_desk").needsAi, true);
  });

  it("reports that anonymous visitors can't run code by default", async () => {
    assert.deepEqual((await new Client(s.base).get("/api/playground/config")).data, { canRun: false, runRequiresSignIn: true, signedIn: false, playgroundEnabled: true });
    assert.equal((await alice.get("/api/playground/config")).data.canRun, true);
    assert.equal((await new Client(s.base).post("/api/runs", { mode: "run", files: { "main.oum": 'print("x")' }, entry: "main.oum" })).status, 403);
  });

  it("runs an example for a signed-in user in the sandbox with the real compiler", async () => {
    const hello = (await alice.get("/api/playground/examples")).data.examples.find((x: any) => x.id === "hello");
    const r = await runAndWait(alice, { mode: "run", files: { "main.oum": hello.code }, entry: "main.oum" });
    const out = r.events.filter((e) => e.t === "out").map((e) => e.s).join("");
    assert.match(out, /Hello, World/);
    assert.equal(r.events.at(-1).code, 0);
  });

  it("the playground.signed_in flag switches execution off", async () => {
    const owner = await signUp(s, "own");
    await owner.put("/api/admin/flags/playground.signed_in", { enabled: false });
    assert.equal((await alice.post("/api/runs", { mode: "run", files: { "main.oum": 'print("x")' }, entry: "main.oum" })).status, 503);
    await owner.put("/api/admin/flags/playground.signed_in", { enabled: true });
  });

  it("creates share links anyone can open; only the author deletes them", async () => {
    assert.equal((await new Client(s.base).post("/api/playground/shares", { code: "print(1)" })).status, 401);
    const r = await alice.post("/api/playground/shares", { code: 'print("shared")\n', title: "Demo" });
    assert.equal(r.status, 201);
    assert.match(r.data.url, /\/playground\/\?s=[\w-]{12}$/);
    const v = (await new Client(s.base).get(`/api/playground/shares/${r.data.id}`)).data;
    assert.equal(v.code, 'print("shared")\n');
    assert.equal(v.author, "alice");
    assert.equal(v.views, 1);
    const bob = await signUp(s, "bob");
    const fork = await bob.post("/api/playground/shares", { code: 'print("forked")\n', forkedFrom: r.data.id });
    assert.equal((await bob.get(`/api/playground/shares/${fork.data.id}`)).data.forkedFrom, r.data.id);
    assert.equal((await bob.del(`/api/playground/shares/${r.data.id}`)).status, 404);
    assert.equal((await alice.del(`/api/playground/shares/${r.data.id}`)).status, 200);
    assert.equal((await new Client(s.base).get(`/api/playground/shares/${r.data.id}`)).status, 404);
    assert.equal((await alice.post("/api/playground/shares", { code: "x".repeat(100_001) })).status, 413);
  });

  it("saves playground code as a runnable project", async () => {
    const r = await alice.post("/api/playground/save", { code: 'print("from playground")\n', name: "My Experiment" });
    assert.equal(r.status, 201);
    const p = await alice.get(`/api/projects/${r.data.projectId}`);
    assert.equal(p.data.project.name, "My Experiment");
    const run = await runAndWait(alice, { mode: "run", projectId: r.data.projectId });
    assert.match(run.events.filter((e) => e.t === "out").map((e) => e.s).join(""), /from playground/);
    assert.equal((await alice.post("/api/playground/save", { code: "print(2)", name: "My Experiment" })).status, 201, "a free slug is chosen");
  });
});
