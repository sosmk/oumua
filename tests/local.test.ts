// OUMUA Studio Desktop — local workspace server: access control, filesystem projects (incl. escape
// attempts), sandboxed runs/tests/debugging offline, project search, the integrated terminal, Git,
// and — against a real in-process platform — account connection, package install, Cloud deploy,
// AI assistant pass-through, project sync with conflict detection, and the update check.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { startLocalServer, cmpVersion } from "../platform/local/server.js";
import { publishPkg, signUp, startPlatform } from "./platform-helpers.js";

type L = Awaited<ReturnType<typeof startLocalServer>>;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-desktop-"));
const WS = path.join(tmp, "projects"), DATA = path.join(tmp, "data");
let L: L;
const call = async (method: string, p: string, body?: unknown, h: Record<string, string> = {}) => {
  const headers: Record<string, string> = { "x-oumua-local": L.token, accept: "application/json", ...h };
  if (method !== "GET") headers["x-oumua-csrf"] = "1";
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(L.url + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: "manual" });
  const text = await res.text();
  let data: any = text; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, headers: res.headers };
};
const runToEnd = async (body: Record<string, unknown>) => {
  const r = await call("POST", "/api/runs", body);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  for (let i = 0; i < 300; i++) { const p = await call("GET", `/api/runs/${r.data.runId}`); if (p.data.done) return p.data.events as any[]; await new Promise((ok) => setTimeout(ok, 50)); }
  throw new Error("run did not finish");
};
const out = (evs: any[]) => evs.filter((e) => e.t === "out").map((e) => e.s).join("");

before(async () => { L = await startLocalServer({ workspace: WS, dataDir: DATA, secretKey: "11".repeat(32), sandbox: "none" }); });
after(async () => { await L.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe("desktop server: access control", () => {
  it("requires the token, the right Host header and the CSRF header", async () => {
    assert.equal((await fetch(`${L.url}/api/projects`)).status, 401);
    assert.equal((await fetch(`${L.url}/studio/`)).status, 403);
    assert.equal((await call("GET", "/api/projects", undefined, { "x-oumua-local": "wrong" })).status, 401);
    const rebind = await new Promise<number>((ok) => { import("node:http").then((http) => http.get({ host: "127.0.0.1", port: L.port, path: "/api/projects", headers: { host: `evil.example:${L.port}`, "x-oumua-local": L.token } }, (res) => { res.resume(); ok(res.statusCode!); })); });
    assert.equal(rebind, 421, "DNS-rebinding hosts are refused");
    const noCsrf = await fetch(`${L.url}/api/projects`, { method: "POST", headers: { "x-oumua-local": L.token, "content-type": "application/json" }, body: "{}" });
    assert.equal(noCsrf.status, 403);
    assert.equal((await fetch(`${L.url}/desktop-auth?token=nope`, { redirect: "manual" })).status, 403);
  });
  it("signs the app in with an HttpOnly SameSite=Strict cookie and serves Studio", async () => {
    const r = await fetch(L.authUrl, { redirect: "manual" });
    assert.equal(r.status, 302);
    const cookie = r.headers.get("set-cookie")!;
    assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
    const page = await fetch(`${L.url}/studio/`, { headers: { cookie: cookie.split(";")[0] } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /OUMUA Studio/);
    assert.ok(!r.headers.get("access-control-allow-origin"));
    const me = (await call("GET", "/api/auth/me")).data.user;
    assert.equal(me.local, true);
    assert.equal(me.connection, null);
  });
});

describe("desktop server: projects on disk", () => {
  let id = "";
  it("creates a project folder from a template", async () => {
    const r = await call("POST", "/api/projects", { name: "Hello Desk", template: "hello" });
    assert.equal(r.status, 201);
    id = r.data.project.id;
    assert.equal(id, "hello-desk");
    assert.ok(fs.existsSync(path.join(WS, id, "src", "main.oum")));
    assert.match(fs.readFileSync(path.join(WS, id, ".gitignore"), "utf8"), /oumua_modules/);
    const p = await call("GET", `/api/projects/${id}`);
    assert.deepEqual(p.data.files.map((f: any) => f.path), [".gitignore", "oumua.toml", "src/greeting.oum", "src/main.oum", "tests/greeting_test.oum"]);
    assert.ok((await call("GET", "/api/projects")).data.projects.some((x: any) => x.id === id));
  });
  it("reads, writes, renames and deletes files", async () => {
    assert.equal((await call("PUT", `/api/projects/${id}/files/src/extra.oum`, { content: "export let N = 41\n" })).status, 200);
    assert.equal(fs.readFileSync(path.join(WS, id, "src", "extra.oum"), "utf8"), "export let N = 41\n");
    assert.equal((await call("GET", `/api/projects/${id}/files/src/extra.oum`)).data.content, "export let N = 41\n");
    assert.equal((await call("POST", `/api/projects/${id}/rename-file`, { from: "src/extra.oum", to: "src/more/extra.oum" })).status, 200);
    assert.ok(fs.existsSync(path.join(WS, id, "src", "more", "extra.oum")));
    assert.equal((await call("DELETE", `/api/projects/${id}/files/src/more`)).data.removed, 1);
    assert.ok(!fs.existsSync(path.join(WS, id, "src", "more")));
  });
  it("refuses paths that escape the project, including through symlinks and dot-folders", async () => {
    for (const bad of ["../outside.txt", "src/../../x", ".git/config", ".oumua/state"]) assert.equal((await call("PUT", `/api/projects/${id}/files/${encodeURIComponent(bad)}`, { content: "x" })).status, 400, bad);
    fs.symlinkSync(os.tmpdir(), path.join(WS, id, "link"));
    assert.equal((await call("PUT", `/api/projects/${id}/files/link/pwned.txt`, { content: "x" })).status, 403);
    assert.equal((await call("GET", `/api/projects/${id}/files/link/pwned.txt`)).status, 403);
    assert.ok(!fs.existsSync(path.join(os.tmpdir(), "pwned.txt")));
    fs.rmSync(path.join(WS, id, "link"));
    assert.equal((await call("GET", "/api/projects/..%2F..%2Fetc")).status, 404);
  });
  it("searches across the project", async () => {
    const r = await call("GET", `/api/projects/${id}/search?q=greet(`);
    assert.ok(r.data.matches.some((m: any) => m.path === "src/main.oum" && m.line === 3));
    assert.equal((await call("GET", `/api/projects/${id}/search?q=${encodeURIComponent("export\\s+function")}&regex=1`)).data.matches.length, 1);
  });
  it("opens an existing folder elsewhere, but never a home folder or a non-project", async () => {
    const ext = fs.mkdtempSync(path.join(tmp, "ext-"));
    assert.equal((await call("POST", "/api/desktop/open-folder", { path: ext })).status, 400, "no oumua.toml");
    fs.writeFileSync(path.join(ext, "oumua.toml"), '[package]\nname = "outside"\nversion = "0.1.0"\nentry = "main.oum"\n');
    fs.writeFileSync(path.join(ext, "main.oum"), 'print("outside")\n');
    const r = await call("POST", "/api/desktop/open-folder", { path: ext });
    assert.match(r.data.project.id, /^ext-[0-9a-f]{12}$/);
    assert.equal(out(await runToEnd({ projectId: r.data.project.id })), "outside\n");
    assert.equal((await call("POST", "/api/desktop/open-folder", { path: os.homedir() })).status, 400);
  });

  it("runs, tests, checks, profiles and debugs offline in sandboxed workers", async () => {
    assert.equal(out(await runToEnd({ projectId: id })), "Hello from Hello Desk!\n");
    const t = await runToEnd({ projectId: id, mode: "test" });
    assert.ok(t.some((e) => e.t === "test" && e.ok === true), JSON.stringify(t).slice(0, 400));
    assert.equal(t.at(-1).failed, 0);
    const prof = await runToEnd({ projectId: id, mode: "profile" });
    assert.ok(prof.some((e) => e.t === "profile"));
    const dbg = await call("POST", "/api/runs", { projectId: id, mode: "debug", breakpoints: [{ file: "src/main.oum", line: 3 }] });
    let paused: any;
    for (let i = 0; i < 200 && !paused; i++) { paused = (await call("GET", `/api/runs/${dbg.data.runId}`)).data.events.find((e: any) => e.t === "pause"); await new Promise((ok) => setTimeout(ok, 25)); }
    assert.equal(paused?.info.frames[0].line, 3);
    assert.equal(paused?.info.frames[0].file, "src/main.oum");
    await call("POST", `/api/runs/${dbg.data.runId}/debug`, { cmd: "resume", mode: "continue" });
    for (let i = 0; i < 200; i++) { const p = await call("GET", `/api/runs/${dbg.data.runId}`); if (p.data.done) { assert.match(out(p.data.events), /Hello from/); break; } await new Promise((ok) => setTimeout(ok, 25)); }
  });

  it("has an integrated terminal in the project folder", async () => {
    const t = await call("POST", "/api/terminal", { projectId: id });
    assert.equal(t.status, 201);
    await call("POST", `/api/terminal/${t.data.id}/input`, { data: "pwd\necho hi-from-shell\nexit 3\n" });
    let st: any;
    for (let i = 0; i < 100; i++) { st = (await call("GET", `/api/terminal/${t.data.id}`)).data; if (st.done) break; await new Promise((ok) => setTimeout(ok, 30)); }
    const text = st.events.filter((e: any) => e.t === "out").map((e: any) => e.s).join("");
    assert.match(text, /hi-from-shell/);
    assert.ok(text.includes(fs.realpathSync(path.join(WS, id))));
    assert.equal(st.code, 3);
  });

  it("works with Git: init, status, diff, commit, log, branches", async () => {
    assert.equal((await call("GET", `/api/projects/${id}/git/status`)).data.repo, false);
    assert.equal((await call("POST", `/api/projects/${id}/git/init`)).status, 200);
    fs.writeFileSync(path.join(WS, id, ".git", "config"), fs.readFileSync(path.join(WS, id, ".git", "config"), "utf8") + "[user]\n\tname = Test\n\temail = test@example.com\n");
    let s = (await call("GET", `/api/projects/${id}/git/status`)).data;
    assert.equal(s.branch, "main");
    assert.ok(s.changes.some((c: any) => c.path === "src/main.oum" && c.worktree === "?"));
    assert.equal((await call("POST", `/api/projects/${id}/git/commit`, { message: "First commit" })).status, 200);
    s = (await call("GET", `/api/projects/${id}/git/status`)).data;
    assert.deepEqual(s.changes, []);
    await call("PUT", `/api/projects/${id}/files/src/main.oum`, { content: 'print("changed")\n' });
    assert.match((await call("GET", `/api/projects/${id}/git/diff?path=src/main.oum`)).data.diff, /\+print\("changed"\)/);
    assert.equal((await call("GET", `/api/projects/${id}/git/log`)).data.commits[0].subject, "First commit");
    assert.equal((await call("POST", `/api/projects/${id}/git/checkout`, { branch: "--upload-pack=evil", create: true })).status, 400);
    assert.equal((await call("POST", `/api/projects/${id}/git/checkout`, { branch: "feature/x", create: true })).status, 200);
    assert.deepEqual((await call("GET", `/api/projects/${id}/git/branches`)).data.branches.sort(), ["feature/x", "main"]);
    assert.equal((await call("POST", `/api/projects/${id}/git/push`)).status, 400, "no remote configured: a clear error, never a prompt");
  });

  it("keeps settings and moves deleted projects to the app's trash folder", async () => {
    assert.equal((await call("PUT", "/api/desktop/settings", { onboarded: true, fontSize: 16, updateManifest: "http://insecure" })).data.settings.updateManifest, null);
    assert.equal((await call("GET", "/api/desktop/settings")).data.settings.fontSize, 16);
    const p = await call("POST", "/api/projects", { name: "Throwaway" });
    const d = await call("DELETE", `/api/projects/${p.data.project.id}`);
    assert.ok(fs.existsSync(path.join(d.data.movedTo, "oumua.toml")));
    assert.ok(!fs.existsSync(path.join(WS, p.data.project.id)));
  });
});

describe("desktop server: connected to an OUMUA account", () => {
  type S = Awaited<ReturnType<typeof startPlatform>>;
  let s: S, key = "";
  before(async () => {
    s = await startPlatform();
    const dev = await signUp(s, "desk");
    key = (await dev.post("/api/keys", { name: "studio-desktop" })).data.key;
    assert.equal((await publishPkg(s, dev, "greetkit", "1.2.0", { files: { "src/lib.oum": 'export function wave() -> String { return "wave from greetkit" }\n' } })).status, 200);
  });
  after(() => s.close());

  it("works offline first: AI says how to connect; Cloud calls explain they need an account", async () => {
    const st = (await call("GET", "/api/assist/status")).data;
    assert.equal(st.connected, false); assert.equal(st.model, null); assert.match(st.problem, /Connect Studio/);
    assert.equal((await call("GET", "/api/remote/cloud")).status, 409);
  });
  it("connects with an API key, stores it encrypted and never returns it", async () => {
    assert.equal((await call("POST", "/api/desktop/connection", { url: s.base, apiKey: "oumua_" + "x".repeat(30) })).status, 401);
    assert.equal((await call("POST", "/api/desktop/connection", { url: "http://example.com", apiKey: key })).status, 400, "plain http only for localhost");
    const c = await call("POST", "/api/desktop/connection", { url: s.base, apiKey: key });
    assert.equal(c.status, 200, JSON.stringify(c.data));
    assert.equal(c.data.username, "desk");
    assert.equal(c.data.encrypted, true);
    const stored = fs.readFileSync(path.join(DATA, "connection.json"), "utf8");
    assert.ok(!stored.includes(key), "API key is encrypted at rest");
    assert.equal((fs.statSync(path.join(DATA, "connection.json")).mode & 0o077), 0, "only the user can read it");
    const all = JSON.stringify([(await call("GET", "/api/desktop/connection")).data, (await call("GET", "/api/auth/me")).data, (await call("GET", "/api/desktop/info")).data]);
    assert.ok(!all.includes(key));
  });
  it("installs a Marketplace package into the project folder with a verified lockfile", async () => {
    const p = (await call("POST", "/api/projects", { name: "Pkg Desk" })).data.project;
    const r = await call("POST", `/api/projects/${p.id}/dependencies`, { name: "greetkit" });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.range, "^1.2.0");
    assert.ok(fs.existsSync(path.join(WS, p.id, "oumua_modules", "greetkit", "src", "lib.oum")));
    assert.match(fs.readFileSync(path.join(WS, p.id, "oumua.lock"), "utf8"), /sha256-/);
    assert.ok(Object.keys((await call("GET", `/api/projects/${p.id}/package-files`)).data.files).includes("oumua_modules/greetkit/src/lib.oum"));
    await call("PUT", `/api/projects/${p.id}/files/src/main.oum`, { content: 'import { wave } from "greetkit"\nprint(wave())\n' });
    assert.equal(out(await runToEnd({ projectId: p.id })), "wave from greetkit\n");
    assert.equal((await call("POST", `/api/projects/${p.id}/dependencies`, { name: "does-not-exist" })).status, 400);
    assert.doesNotMatch(fs.readFileSync(path.join(WS, p.id, "oumua.toml"), "utf8"), /does-not-exist/, "a failed install leaves oumua.toml unchanged");
  });
  it("deploys a project from disk to Cloud and reads it back through the pass-through", async () => {
    const p = (await call("POST", "/api/projects", { name: "Desk App", files: { "oumua.toml": '[package]\nname = "desk-app"\nversion = "0.1.0"\nentry = "main.oum"\n', "main.oum": 'function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "deployed from desktop") }\n' } })).data.project;
    const d = await call("POST", `/api/projects/${p.id}/deploy`, { app: "desk-app" });
    assert.ok(d.status < 300, JSON.stringify(d.data));
    assert.equal(d.data.deployment.status, "live");
    assert.equal(await (await fetch(`${s.base}/apps/desk-app/`)).text(), "deployed from desktop");
    const apps = await call("GET", "/api/remote/cloud");
    assert.ok(apps.data.apps.some((a: any) => a.name === "desk-app"));
    const deps = await call("GET", "/api/remote/cloud/apps/desk-app/deployments");
    assert.equal(deps.data.deployments[0].source, "upload (studio-desktop)");
    assert.equal((await call("GET", "/api/remote/cloud/apps/desk-app/logs")).status, 200);
  });
  it("passes the AI assistant through to the account", async () => {
    const st = await call("GET", "/api/assist/status");
    assert.equal(st.status, 200);
    assert.equal(typeof st.data.dailyTokenLimit, "number");
    assert.equal(st.data.dailyTokenLimit, 20_000, "the account's Free plan limit, from the server");
  });
  it("syncs a project with the account and detects conflicts", async () => {
    const p = (await call("POST", "/api/projects", { name: "Sync Desk" })).data.project;
    const push = await call("POST", `/api/projects/${p.id}/sync/push`);
    assert.equal(push.data.created, true);
    const rid = push.data.remoteId;
    const web = s.platform.app.db.get<{ content: string }>("SELECT content FROM project_files WHERE project_id = ? AND path = 'src/main.oum'", rid);
    assert.ok(web, "project exists in the account");
    // change it on the web, pull it locally
    s.platform.app.db.run("UPDATE project_files SET content = 'print(\"edited on the web\")\n' WHERE project_id = ? AND path = 'src/main.oum'", rid);
    assert.equal((await call("POST", `/api/projects/${p.id}/sync/pull`)).data.written, 1);
    assert.equal(fs.readFileSync(path.join(WS, p.id, "src", "main.oum"), "utf8"), 'print("edited on the web")\n');
    // both sides change the same file → conflict
    s.platform.app.db.run("UPDATE project_files SET content = 'print(\"web 2\")\n' WHERE project_id = ? AND path = 'src/main.oum'", rid);
    fs.writeFileSync(path.join(WS, p.id, "src", "main.oum"), 'print("desk 2")\n');
    const c = await call("POST", `/api/projects/${p.id}/sync/push`);
    assert.equal(c.status, 409);
    assert.deepEqual(c.data.conflicts, ["src/main.oum"]);
    assert.equal((await call("POST", `/api/projects/${p.id}/sync/pull`)).status, 409);
    assert.equal((await call("POST", `/api/projects/${p.id}/sync/push`, { force: true })).data.uploaded, 1);
    assert.equal(s.platform.app.db.get<{ content: string }>("SELECT content FROM project_files WHERE project_id = ? AND path = 'src/main.oum'", rid)!.content, 'print("desk 2")\n');
  });
  it("checks the release manifest for updates", async () => {
    assert.ok(cmpVersion("1.0.1", "1.0.0") > 0 && cmpVersion("1.0.0", "1.0.0") === 0 && cmpVersion("0.9.0", "1.0.0") < 0 && cmpVersion("1.10.0", "1.9.0") > 0);
    const u = await call("GET", "/api/desktop/update");
    assert.equal(u.status, 200);
    assert.equal(typeof u.data.current, "string");
    assert.ok("checked" in u.data);
  });
  it("disconnects", async () => {
    await call("DELETE", "/api/desktop/connection");
    assert.equal((await call("GET", "/api/desktop/connection")).data.connected, false);
    assert.ok(!fs.existsSync(path.join(DATA, "connection.json")));
  });
});
