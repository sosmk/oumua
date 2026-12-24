// OUMUA Studio Desktop packaging, verified without Electron (not installable in this environment):
// the electron-builder config targets every required installer and bundles a complete, SQLite-free
// file set; the launcher module starts the bundled workspace server; navigation guards behave; the
// Electron main/preload follow the security baseline. Installers themselves are built by
// .github/workflows/desktop.yml on macOS, Windows and Linux runners.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { REPO } from "./helpers.js";

const require = createRequire(import.meta.url);
const DESK = path.join(REPO, "desktop");
const pkg = JSON.parse(fs.readFileSync(path.join(DESK, "package.json"), "utf8"));

describe("desktop packaging config", () => {
  it("builds .dmg, .exe (NSIS), .AppImage and .deb with signing/notarization hooks", () => {
    const b = pkg.build;
    assert.equal(pkg.version, JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).version, "desktop and toolchain versions match");
    assert.deepEqual(b.mac.target.map((t: any) => t.target), ["dmg"]);
    assert.deepEqual(b.mac.target[0].arch.sort(), ["arm64", "x64"]);
    assert.equal(b.mac.hardenedRuntime, true);
    assert.equal(b.mac.notarize, true);
    assert.ok(fs.existsSync(path.join(DESK, b.mac.entitlements)));
    assert.deepEqual(b.win.target.map((t: any) => t.target), ["nsis"]);
    assert.deepEqual(b.linux.target.sort(), ["AppImage", "deb"]);
    for (const f of b.files.filter((x: string) => !x.includes("*"))) assert.ok(fs.existsSync(path.join(DESK, f)), f);
    const ent = fs.readFileSync(path.join(DESK, b.mac.entitlements), "utf8");
    const keys = [...ent.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]);
    assert.deepEqual(keys, ["com.apple.security.cs.allow-jit", "com.apple.security.cs.allow-unsigned-executable-memory"], "only the JIT entitlements V8 needs");
  });
  it("CI builds on macOS, Windows and Linux and smoke-tests each package", () => {
    const wf = fs.readFileSync(path.join(REPO, ".github", "workflows", "desktop.yml"), "utf8");
    for (const s of ["macos-", "windows-latest", "ubuntu-", "--mac", "--win", "--linux", "smoke-desktop.mjs", "APPLE_ID", "CSC_LINK", "SHA256SUMS"]) assert.ok(wf.includes(s), s);
  });
});

describe("bundled file set", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-stage-"));
  it("stages exactly the extraResources and passes the packaged-app smoke test", () => {
    execFileSync(process.execPath, [path.join(REPO, "scripts", "stage-desktop-resources.mjs"), out], { stdio: "pipe" });
    const res = path.join(out, "oumua");
    assert.ok(fs.existsSync(path.join(res, "dist", "platform", "local", "main.js")));
    assert.ok(!fs.existsSync(path.join(res, "dist", "tests")), "tests are not bundled");
    assert.ok(!fs.existsSync(path.join(res, "web", "admin")), "admin UI is not bundled");
    const smoke = execFileSync(process.execPath, [path.join(REPO, "scripts", "smoke-desktop.mjs"), out], { stdio: "pipe", timeout: 60_000 }).toString();
    assert.match(smoke, /SMOKE OK/);
  });
  it("the desktop server never loads SQLite or the platform database", () => {
    const seen = new Set<string>(), stack = [path.join(REPO, "dist", "platform", "local", "main.js")];
    while (stack.length) {
      const f = stack.pop()!; if (seen.has(f)) continue; seen.add(f);
      for (const m of fs.readFileSync(f, "utf8").matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)) { if (m[1] === "node:sqlite") assert.fail(`${f} imports node:sqlite`); if (m[1].startsWith(".")) stack.push(path.resolve(path.dirname(f), m[1])); }
    }
    assert.ok(![...seen].some((f) => /platform[\\/](db|app|auth)\.js$/.test(f)));
  });
  it("the Electron launcher starts the bundled server and returns a sign-in URL", async () => {
    const { startServer } = require(path.join(DESK, "lib", "server.js"));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-launch-"));
    const s = await startServer({ nodePath: process.execPath, serverScript: path.join(out, "oumua", "dist", "platform", "local", "main.js"), workspace: path.join(tmp, "ws"), dataDir: path.join(tmp, "data"), secretKey: "33".repeat(32) });
    try {
      assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+$/);
      const r = await fetch(s.authUrl, { redirect: "manual" });
      assert.equal(r.status, 302);
      assert.equal((await fetch(`${s.url}/api/projects`)).status, 401, "nothing works without the token");
    } finally { s.stop(); fs.rmSync(tmp, { recursive: true, force: true }); }
    fs.rmSync(out, { recursive: true, force: true });
  });
});

describe("Electron security baseline", () => {
  const { isAppUrl, isSafeExternal } = require(path.join(DESK, "lib", "server.js"));
  it("keeps the window on the local server and only opens https links externally", () => {
    assert.equal(isAppUrl("http://127.0.0.1:5000/studio/", "http://127.0.0.1:5000"), true);
    assert.equal(isAppUrl("http://127.0.0.1:5001/", "http://127.0.0.1:5000"), false);
    assert.equal(isAppUrl("https://evil.example/", "http://127.0.0.1:5000"), false);
    assert.equal(isSafeExternal("https://oumua-lang.vercel.app/docs/"), true);
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "http://plain.example"]) assert.equal(isSafeExternal(bad), false, bad);
  });
  it("main.js and preload.js use context isolation, the renderer sandbox and a minimal bridge", () => {
    const main = fs.readFileSync(path.join(DESK, "main.js"), "utf8"), pre = fs.readFileSync(path.join(DESK, "preload.js"), "utf8");
    for (const s of ["contextIsolation: true", "sandbox: true", "nodeIntegration: false", "webSecurity: true", "setWindowOpenHandler", "will-navigate", "setPermissionRequestHandler", "requestSingleInstanceLock", "safeStorage"]) assert.ok(main.includes(s), s);
    assert.ok(!/remote|webviewTag: true|allowRunningInsecureContent: true/.test(main));
    assert.match(pre, /contextBridge\.exposeInMainWorld\("oumuaDesktop"/);
    assert.ok(!/require\("(fs|child_process)"\)|node:fs/.test(pre), "the preload exposes no Node APIs");
  });
});
