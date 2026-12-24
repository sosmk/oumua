// Website: every page is served, every code sample on it compiles, navigation has the required
// sections, the downloads center lists only artifacts that exist with matching checksums, community
// links appear only when configured, and onboarding / Learning Center progress reflect real activity.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { compileSource } from "../src/compiler.js";
import { REPO } from "./helpers.js";
import { Client, signUp, startPlatform } from "./platform-helpers.js";

const PAGES = ["index.html", "product/language/index.html", "product/studio/index.html", "product/ai/index.html", "product/marketplace/index.html", "product/playground/index.html", "product/cloud/index.html", "product/packages/index.html", "downloads/index.html", "community/index.html", "get-started/index.html"];
const GREETING = 'export function greet(name: String) -> String { return "Hello, ${name}" }\n';

describe("site pages", () => {
  for (const p of PAGES) {
    it(`${p}: code samples compile; no invented social proof`, () => {
      const html = fs.readFileSync(path.join(REPO, "web", "hub", p), "utf8");
      for (const m of html.matchAll(/<script type="text\/oumua"([^>]*)>([\s\S]*?)<\/script>/g)) {
        const src = m[2].replace(/^\n/, "");
        const r = compileSource(src, { file: "src/main.oum", testMode: /\btest "/.test(src), files: m[1].includes("data-with-greeting") ? { "src/greeting.oum": GREETING } : undefined });
        assert.ok(r.ok, `${p}: sample fails to compile:\n${r.diagnostics.map((d) => `  ${d.span.line}:${d.span.col} ${d.message}`).join("\n")}\n---\n${src}`);
      }
      assert.doesNotMatch(html, /testimonial|trusted by|customers love|\d[\d,]*\+? (developers|users|companies)|\d+x faster/i, "no testimonials, user counts or performance claims");
      assert.match(html, /\/ds\/brand\//, "uses the brand assets");
      for (const m of html.matchAll(/<script\b([^>]*)>/g)) assert.ok(/\bsrc=/.test(m[1]) || /type="text\/oumua"/.test(m[1]), `inline script would be blocked by the CSP: <script${m[1]}>`);
    });
  }
  it("no page in web/ relies on inline scripts (blocked by the Content-Security-Policy)", () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "vendor" || e.name === "content" ? [] : walk(path.join(d, e.name))) : e.name.endsWith(".html") ? [path.join(d, e.name)] : []);
    for (const f of walk(path.join(REPO, "web"))) for (const m of fs.readFileSync(f, "utf8").matchAll(/<script\b([^>]*)>/g)) assert.ok(/\bsrc=/.test(m[1]) || /type="text\/oumua"/.test(m[1]), `${path.relative(REPO, f)}: inline <script${m[1]}>`);
  });
  it("the shared navigation has every required section", () => {
    const shell = fs.readFileSync(path.join(REPO, "web", "design-system", "shell.js"), "utf8");
    for (const label of ["Home", "Language", "Studio", "AI", "Marketplace", "Playground", "Cloud", "Documentation", "Tutorials", "Downloads", "Community", "Account"]) assert.ok(shell.includes(`"${label}"`) || shell.includes(`>${label}`) || shell.includes(`Account ·`), label);
  });
});

const PW = "/opt/npm-tools/node_modules/playwright/index.mjs";
let chromium: any;
try { ({ chromium } = await import(PW)); } catch { chromium = undefined; }

describe("site in a browser", { skip: chromium ? false : "Playwright/Chromium not available in this environment" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-rel-ui-"));
  let s: Awaited<ReturnType<typeof startPlatform>>, browser: any, page: any;
  const errors: string[] = [];
  before(async () => { s = await startPlatform({ releasesDir: dir }); browser = await chromium.launch(); page = await browser.newPage({ viewport: { width: 1360, height: 900 } }); page.on("pageerror", (e: Error) => errors.push(e.message)); page.on("console", (m: any) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); });
  after(async () => { await browser?.close(); await s?.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  it("renders the homepage with navigation, mascot and highlighted code", async () => {
    await page.goto(s.base + "/");
    await page.waitForSelector(".o-navlinks a");
    const nav = await page.$$eval(".o-navlinks a", (as: any[]) => as.map((a) => a.textContent));
    assert.deepEqual(nav, ["Home", "Language", "Studio", "AI", "Marketplace", "Playground", "Cloud", "Documentation", "Tutorials", "Downloads", "Community"]);
    assert.match(await page.textContent("#shell"), /Sign in/);
    await page.waitForSelector("[data-sample] span");
    assert.ok(await page.isVisible("img.pg-art"));
  });
  it("downloads: honest empty state, then real artifacts with checksums", async () => {
    await page.goto(s.base + "/downloads/");
    await page.waitForSelector("[data-testid=no-releases]");
    const f = path.join(dir, "OUMUA-Studio-9.9.9-linux-amd64.deb");
    fs.writeFileSync(f, "test fixture");
    execFileSync(process.execPath, [path.join(REPO, "scripts", "publish-release.mjs"), "--dir", path.join(dir, "store"), "--version", "9.9.9", f], { stdio: "pipe" });
    await s.close();
    s = await startPlatform({ releasesDir: path.join(dir, "store") });
    await page.goto(s.base + "/downloads/");
    await page.waitForSelector("[data-testid=artifact]");
    assert.match(await page.textContent("[data-testid=latest-release]"), new RegExp(crypto.createHash("sha256").update("test fixture").digest("hex")));
  });
  it("had no browser errors", () => assert.deepEqual(errors, []));
});

describe("site server", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-releases-"));
  type S = Awaited<ReturnType<typeof startPlatform>>;
  let s: S;
  before(async () => { s = await startPlatform({ releasesDir: dir, env: (n) => ({ OUMUA_COMMUNITY_GITHUB: "https://github.com/example/oumua", OUMUA_COMMUNITY_DISCORD: "http://insecure.example", OUMUA_CONTACT_EMAIL: "hello@example.com" } as Record<string, string>)[n] }); });
  after(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  it("serves every page", async () => {
    for (const p of ["/", "/product/language/", "/product/studio/", "/product/ai/", "/product/marketplace/", "/product/playground/", "/product/cloud/", "/product/packages/", "/downloads/", "/community/", "/get-started/"]) {
      const r = await fetch(s.base + p);
      assert.equal(r.status, 200, p);
      assert.match(await r.text(), /<header id="shell">/, p);
    }
  });

  it("shows no downloads until real artifacts are published", async () => {
    const m = await (await fetch(`${s.base}/api/downloads/manifest`)).json() as any;
    assert.equal(m.latest, null);
    assert.deepEqual(m.releases, []);
    assert.ok(m.requirements.mac && m.requirements.windows && m.requirements.linux);
  });

  it("lists published artifacts with checksums, and hides missing or tampered ones", async () => {
    // Clearly-labelled test fixtures standing in for installers (this suite never ships them).
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-artifacts-"));
    const files = { "OUMUA-Studio-9.9.9-linux-x86_64.AppImage": "test fixture: appimage", "OUMUA-Studio-9.9.9-linux-amd64.deb": "test fixture: deb", "OUMUA-Studio-9.9.9-mac-arm64.dmg": "test fixture: dmg" };
    for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(work, n), c);
    execFileSync(process.execPath, [path.join(REPO, "scripts", "publish-release.mjs"), "--dir", dir, "--version", "9.9.9", "--notes", "Test release notes", ...Object.keys(files).map((n) => path.join(work, n))], { stdio: "pipe" });
    let m = await (await fetch(`${s.base}/api/downloads/manifest`)).json() as any;
    assert.equal(m.latest, "9.9.9");
    const arts = m.releases[0].artifacts;
    assert.deepEqual(arts.map((a: any) => `${a.os}/${a.arch}/${a.format}`).sort(), ["linux/x64/AppImage", "linux/x64/deb", "mac/arm64/dmg"]);
    const deb = arts.find((a: any) => a.format === "deb");
    assert.equal(deb.sha256, crypto.createHash("sha256").update("test fixture: deb").digest("hex"));
    assert.equal(arts.find((a: any) => a.format === "dmg").signed, false, "not marked signed unless it is");
    const dl = await fetch(s.base + deb.download);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get("x-checksum-sha256"), deb.sha256);
    assert.equal(await dl.text(), "test fixture: deb");
    // tamper with one file, delete another: both disappear from the page and can't be downloaded
    fs.writeFileSync(path.join(dir, "files", "OUMUA-Studio-9.9.9-mac-arm64.dmg"), "modified");
    fs.rmSync(path.join(dir, "files", "OUMUA-Studio-9.9.9-linux-x86_64.AppImage"));
    m = await (await fetch(`${s.base}/api/downloads/manifest`)).json() as any;
    assert.deepEqual(m.releases[0].artifacts.map((a: any) => a.format), ["deb"]);
    assert.equal((await fetch(`${s.base}/api/downloads/files/OUMUA-Studio-9.9.9-mac-arm64.dmg`)).status, 404);
    assert.equal((await fetch(`${s.base}/api/downloads/files/..%2Fmanifest.json`)).status, 404);
    // an external URL that isn't reachable isn't listed
    execFileSync(process.execPath, [path.join(REPO, "scripts", "publish-release.mjs"), "--dir", dir, "--version", "9.9.9", "--url", "https://127.0.0.1:1/nothing.exe", "--sha256", "a".repeat(64), "--size", "10", "--file", "OUMUA-Studio-9.9.9-win-x64.exe"], { stdio: "pipe" });
    m = await (await fetch(`${s.base}/api/downloads/manifest`)).json() as any;
    assert.ok(!m.releases[0].artifacts.some((a: any) => a.os === "windows"));
    fs.rmSync(work, { recursive: true, force: true });
  });

  it("shows only configured https community links", async () => {
    const c = await (await fetch(`${s.base}/api/site/config`)).json() as any;
    assert.deepEqual(c.links.map((l: any) => l.id), ["github"]);
    assert.equal(c.contactEmail, "hello@example.com");
  });

  it("tracks onboarding and lesson progress from real activity", async () => {
    const u = await signUp(s, "newbie");
    let o = (await u.get("/api/onboarding")).data;
    assert.deepEqual(o.steps.filter((x: any) => x.done).map((x: any) => x.id), ["account", "verify"]);
    assert.equal(o.total, 8);
    const p = (await u.post("/api/projects", { name: "First", template: "hello" })).data.project;
    await u.post("/api/runs", { projectId: p.id });
    assert.equal((await u.put("/api/learn/progress/beginner-01-hello-world", {})).status, 200);
    assert.equal((await u.put("/api/learn/progress/not-a-lesson", {})).status, 400);
    o = (await u.get("/api/onboarding")).data;
    assert.deepEqual(o.steps.filter((x: any) => x.done).map((x: any) => x.id), ["account", "verify", "studio", "project", "run", "learn"]);
    assert.deepEqual((await u.get("/api/learn/progress")).data.completed.map((x: any) => x.lesson), ["beginner-01-hello-world"]);
    await u.put("/api/learn/progress/beginner-01-hello-world", { completed: false });
    assert.deepEqual((await u.get("/api/learn/progress")).data.completed, []);
    assert.equal((await new Client(s.base).get("/api/onboarding")).status, 401);
  });
});
