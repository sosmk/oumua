// OUMUA Studio Desktop front end in a real browser (Chromium via Playwright) against the local
// workspace server — the same pages and server the Electron app loads. Covers first-run onboarding,
// creating a project on disk, running it, the integrated terminal, Git commit, opening a folder,
// connecting to an account and deploying to Cloud. (The Electron shell itself isn't available in
// this environment; see docs/site/guides/studio-desktop.md and desktop/.)
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { startLocalServer } from "../platform/local/server.js";
import { signUp, startPlatform } from "./platform-helpers.js";

const PW = "/opt/npm-tools/node_modules/playwright/index.mjs";
let chromium: any;
try { ({ chromium } = await import(PW)); } catch { chromium = undefined; }

describe("Studio Desktop UI (browser + local server)", { skip: chromium ? false : "Playwright/Chromium not available in this environment" }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-deskui-"));
  let L: Awaited<ReturnType<typeof startLocalServer>>, s: Awaited<ReturnType<typeof startPlatform>>, browser: any, page: any, key = "";
  const errors: string[] = [];
  before(async () => {
    process.env.OUMUA_ACCOUNTS = "1"; // the account screens are hidden unless a server is open
    s = await startPlatform();
    const dev = await signUp(s, "deskui");
    key = (await dev.post("/api/keys", { name: "desktop" })).data.key;
    L = await startLocalServer({ workspace: path.join(tmp, "ws"), dataDir: path.join(tmp, "data"), secretKey: "22".repeat(32), sandbox: "none" });
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => { if (!localStorage.getItem("oumua.studio.v1")) localStorage.setItem("oumua.studio.v1", JSON.stringify({ editor: "builtin" })); });
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("console", (m: any) => { if (m.type() === "error" && !/cdn\.jsdelivr|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  });
  after(async () => { delete process.env.OUMUA_ACCOUNTS; await browser?.close(); await L?.close(); await s?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

  it("shows first-run onboarding and creates the first project on disk", async () => {
    await page.goto(L.authUrl);
    await page.waitForSelector("[data-testid=onboard-0]");
    assert.ok(await page.isVisible("[data-testid=desk-strip]"));
    await page.click(".o-dialog .o-btn--primary"); // Next
    await page.waitForSelector("[data-testid=onboard-1]");
    await page.check("input[name=tpl][value=hello]");
    await page.click(".o-dialog .o-btn--primary"); // Next
    await page.waitForSelector("[data-testid=onboard-2]");
    await page.click(".o-dialog button:has-text('Skip')");
    await page.waitForSelector("[data-testid=onboard-3]");
    await page.click(".o-dialog button:has-text('Skip')"); // no AI yet
    await page.waitForSelector("[data-testid=onboard-4]");
    await page.click(".o-dialog .o-btn--primary"); // Start
    await page.waitForSelector("#workspace:not(.o-hidden)");
    await page.waitForFunction(() => (window as any).__studio.S.active === "src/main.oum");
    assert.ok(fs.existsSync(path.join(tmp, "ws", "hello-oumua", "src", "main.oum")));
    const settings = JSON.parse(fs.readFileSync(path.join(tmp, "data", "settings.json"), "utf8"));
    assert.equal(settings.onboarded, true);
  });

  it("runs the project locally", async () => {
    await page.click("[data-testid=run]");
    await page.waitForFunction(() => /Hello from Hello OUMUA!/.test(document.querySelector("#output")!.textContent!));
  });

  it("uses the integrated terminal in the project folder", async () => {
    await page.click("[data-testid=tab-terminal]");
    await page.click("[data-testid=term-new]");
    await page.fill("[data-testid=term-in]", "echo terminal-works && ls src");
    await page.press("[data-testid=term-in]", "Enter");
    await page.waitForFunction(() => /terminal-works[\s\S]*main\.oum/.test(document.querySelector("[data-testid=term-out]")!.textContent!));
  });

  it("initializes Git and commits from the source control view", async () => {
    await page.click("[data-testid=side-git]");
    await page.click("[data-testid=git-init]");
    await page.waitForSelector("[data-testid=git-changes] .st-item");
    fs.appendFileSync(path.join(tmp, "ws", "hello-oumua", ".git", "config"), "[user]\n\tname = Desk\n\temail = desk@example.com\n");
    await page.fill("[data-testid=git-msg]", "Initial commit from Studio");
    await page.click("[data-testid=git-commit]");
    await page.waitForFunction(() => /No changes/.test(document.querySelector("[data-testid=git-changes]")!.textContent!));
    assert.match(await page.textContent("[data-testid=git-body]"), /Initial commit from Studio/);
  });

  it("connects an account and deploys the project to Cloud", async () => {
    fs.writeFileSync(path.join(tmp, "ws", "hello-oumua", "src", "main.oum"), 'function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "hello from desktop UI") }\n');
    await page.click("[data-testid=side-cloud]");
    await page.click("#cloudBody [data-cmd=connect]");
    await page.fill("[data-testid=conn-url]", s.base);
    await page.fill("[data-testid=conn-key]", key);
    await page.click(".o-dialog .o-btn--primary");
    await page.waitForSelector("[data-testid=cloud-deploy]", { timeout: 15_000 }).catch(async (e: Error) => { throw new Error(`${e.message}\ncloud panel: ${await page.textContent("#cloudBody")}\ntoasts: ${await page.textContent(".o-toasts").catch(() => "")}`); });
    assert.equal(await page.textContent("#accountBtn"), "deskui");
    await page.evaluate(() => (window as any).__studio.runCmd("dashboard"));
    await page.waitForSelector("[data-testid=project-card]");
    await page.click("[data-testid=project-card]");
    await page.waitForSelector("#workspace:not(.o-hidden)");
    await page.evaluate(() => (window as any).__studio.runCmd("cloudPanel")); // the Cloud view stays open from before
    await page.waitForSelector("[data-testid=cloud-deploy]");
    await page.click("[data-testid=cloud-deploy]");
    await page.waitForSelector("[data-testid=deploy-result]", { timeout: 60_000 });
    assert.match(await page.textContent("[data-testid=deploy-result]"), /is live at/);
    assert.equal(await (await fetch(`${s.base}/apps/hello-oumua/`)).text(), "hello from desktop UI");
  });

  it("opens an existing folder from outside the projects folder", async () => {
    const ext = path.join(tmp, "elsewhere");
    fs.mkdirSync(ext);
    fs.writeFileSync(path.join(ext, "oumua.toml"), '[package]\nname = "elsewhere"\nversion = "0.1.0"\nentry = "main.oum"\n');
    fs.writeFileSync(path.join(ext, "main.oum"), 'print("from elsewhere")\n');
    await page.evaluate(() => (window as any).__studio.runCmd("dashboard"));
    await page.click("[data-testid=open-folder]");
    await page.fill("[data-testid=folder-path]", ext);
    await page.click(".o-dialog .o-btn--primary");
    await page.waitForFunction(() => (window as any).__studio.S.project?.name === "elsewhere");
    await page.click("[data-testid=run]");
    await page.waitForFunction(() => /from elsewhere/.test(document.querySelector("#output")!.textContent!));
  });

  it("had no unexpected browser errors", () => { assert.deepEqual(errors, []); });

  it("hides accounts and Cloud until a server is open, offers to connect an AI, and shows Mac shortcuts on a Mac", async () => {
    delete process.env.OUMUA_ACCOUNTS;
    const L2 = await startLocalServer({ workspace: path.join(tmp, "ws2"), dataDir: path.join(tmp, "data2"), secretKey: "33".repeat(32), sandbox: "none" });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    try {
      await p.addInitScript(() => { Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }); localStorage.setItem("oumua.studio.v1", JSON.stringify({ editor: "builtin", aiOpen: true, side: "cloud" })); });
      await p.goto(L2.authUrl);
      await p.waitForSelector("[data-testid=onboard-0]");
      await p.click(".o-dialog .o-btn--primary");
      await p.waitForSelector("[data-testid=onboard-1]");
      assert.match(await p.textContent("[data-testid=onboard-1]"), /Step 2 of 4/);
      await p.click(".o-dialog .o-btn--primary");
      await p.waitForSelector("[data-testid=onboard-2]");
      await p.click(".o-dialog button:has-text('Skip')");
      await p.waitForSelector("[data-testid=onboard-3]");
      assert.match(await p.textContent("[data-testid=onboard-3]"), /⌘Enter to run.*⇧⌘P/);
      await p.click(".o-dialog .o-btn--primary");
      await p.waitForSelector("#workspace:not(.o-hidden)");
      await p.waitForFunction(() => (window as any).__studio.S.active === "src/main.oum");
      for (const sel of ["[data-testid=side-cloud]", "#accountBtn", "#ai", "[data-panel=cloud]"]) assert.equal(await p.isVisible(sel), false, sel);
      assert.equal(await p.isVisible("[data-panel=explorer]"), true);
      await p.click("[data-testid=ai-toggle]"); // nothing connected: the assistant button leads to Connect AI
      await p.waitForSelector("[data-testid=ai-form]");
      await p.keyboard.press("Escape");
      await p.keyboard.press("Meta+Enter");
      await p.waitForFunction(() => /✔ finished/.test(document.querySelector("#output")!.textContent!));
      await p.keyboard.press("Meta+Shift+P");
      await p.waitForSelector(".st-palette .o-menu-item");
      const cmds = await p.textContent(".st-palette");
      assert.ok(!/Cloud|Sync:|Account/.test(cmds!), cmds!);
      if (process.env.SHOT) { await p.keyboard.press("Escape"); await p.screenshot({ path: process.env.SHOT }); }
    } finally { await ctx.close(); await L2.close(); }
  });
});
