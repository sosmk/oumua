#!/usr/bin/env node
// Smoke test for a packaged (or staged) OUMUA Studio Desktop: finds the bundled resources folder,
// starts its workspace server with Node, signs in with the desktop token, loads Studio, creates a
// project and runs it. Exits non-zero on any failure.
// Usage: node scripts/smoke-desktop.mjs <release-dir | resources/oumua dir>
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import * as crypto from "node:crypto";

const arg = path.resolve(process.argv[2] ?? "desktop/release");
const find = (dir, depth = 0) => {
  if (fs.existsSync(path.join(dir, "dist", "platform", "local", "main.js")) && fs.existsSync(path.join(dir, "web", "studio"))) return dir;
  if (depth > 6 || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  for (const e of fs.readdirSync(dir)) { const r = find(path.join(dir, e), depth + 1); if (r) return r; }
  return null;
};
const res = find(arg);
if (!res) { console.error(`no bundled OUMUA resources found under ${arg}`); process.exit(1); }
console.log(`resources: ${res}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-smoke-"));
const token = crypto.randomBytes(16).toString("hex");
const child = spawn(process.execPath, [path.join(res, "dist", "platform", "local", "main.js"), "--workspace", path.join(tmp, "ws"), "--data", path.join(tmp, "data")], { env: { ...process.env, OUMUA_LOCAL_TOKEN: token, OUMUA_DESKTOP: "1", OUMUA_SANDBOX: "none" }, stdio: ["pipe", "pipe", "inherit"] });
const fail = (m) => { console.error(`SMOKE FAIL: ${m}`); child.kill(); process.exit(1); };
const ready = await new Promise((ok) => { let buf = ""; child.stdout.on("data", (d) => { buf += d; const i = buf.indexOf("\n"); if (i >= 0) ok(JSON.parse(buf.slice(0, i))); }); setTimeout(() => ok(null), 20000); });
if (!ready?.ready) fail("server did not start");
const h = { "x-oumua-local": token, "x-oumua-csrf": "1", "content-type": "application/json" };
const studio = await fetch(`${ready.url}/studio/`, { headers: h });
if (studio.status !== 200 || !/OUMUA Studio/.test(await studio.text())) fail("Studio page not served");
for (const asset of ["/studio/studio.js", "/studio/desktop.js", "/ds/oumua.css", "/ds/brand/icon.svg", "/lib/lsp/service.js"]) { const r = await fetch(ready.url + asset, { headers: h }); if (r.status !== 200) fail(`missing bundled asset ${asset} (${r.status})`); }
const p = await (await fetch(`${ready.url}/api/projects`, { method: "POST", headers: h, body: JSON.stringify({ name: "Smoke", template: "hello" }) })).json();
const run = await (await fetch(`${ready.url}/api/runs`, { method: "POST", headers: h, body: JSON.stringify({ projectId: p.project.id }) })).json();
let output = "";
for (let i = 0; i < 200; i++) { const s = await (await fetch(`${ready.url}/api/runs/${run.runId}`, { headers: h })).json(); if (s.done) { output = s.events.filter((e) => e.t === "out").map((e) => e.s).join(""); break; } await new Promise((r) => setTimeout(r, 50)); }
if (output !== "Hello from Smoke!\n") fail(`unexpected program output: ${JSON.stringify(output)}`);
child.kill(); fs.rmSync(tmp, { recursive: true, force: true });
console.log("SMOKE OK: workspace server started, Studio served, project created and run");
