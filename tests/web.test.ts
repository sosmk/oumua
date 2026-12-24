// End-to-end journeys through the real web UI in Chromium (Playwright) against a real platform server.
// Payment checkout uses a local stand-in for the payment provider (tests/fake-stripe.ts): it proves the
// integration, not that a real provider account is configured.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as crypto from "node:crypto";
import { startPlatform, TestServer, mailToken, Client, signUp, publishPkg } from "./platform-helpers.js";
import { startFakeStripe, FakeStripe } from "./fake-stripe.js";

const PW = "/opt/npm-tools/node_modules/playwright/index.mjs";
let chromium: any;
try { ({ chromium } = await import(PW)); } catch { chromium = undefined; }

describe("web journeys (browser)", { skip: chromium ? false : "Playwright/Chromium not available in this environment" }, () => {
  let s: TestServer, stripe: FakeStripe, browser: any, page: any, ctx: any;
  const errors: string[] = [];
  const goto = async (p: string) => { await page.goto(s.base + p); };
  before(async () => {
    stripe = await startFakeStripe();
    const env: Record<string, string> = { OUMUA_SECRETS_KEY: crypto.randomBytes(32).toString("base64"), STRIPE_SECRET_KEY: stripe.secret, STRIPE_WEBHOOK_SECRET: stripe.webhookSecret, STRIPE_API_BASE: stripe.base };
    s = await startPlatform({ bootstrapOwnerEmail: "owner@example.com", env: (n) => env[n] ?? process.env[n] });
    browser = await chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    page = await ctx.newPage();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("console", (m: any) => { if (m.type() === "error" && !/cdn\.jsdelivr|ERR_|Failed to load resource|status of 40[0-9]|status of 50[0-9]/.test(m.text())) errors.push(m.text()); });
  });
  after(async () => { await browser?.close(); await s?.close(); await stripe?.close(); });

  describe("Journey A — new developer", () => {
    it("visits the site and reads the documentation", async () => {
      await goto("/");
      assert.match(await page.textContent("h1"), /One language\.\s*Infinite possibilities\./);
      await page.click('.o-navlinks a:has-text("Documentation")');
      await page.waitForSelector("#doc h1");
      assert.equal(await page.textContent("#doc h1"), "What is OUMUA?");
      await page.click('#nav a[data-p="language/tour"]');
      await page.waitForFunction(() => document.querySelector("#doc h1")?.textContent === "Language tour");
      assert.ok(await page.$("#doc pre.md-code .tk-kw"), "code is highlighted");
      await page.fill("#q", "health check");
      await page.waitForSelector("#results a[data-hit]");
      assert.match(await page.textContent("#results"), /Cloud/);
    });

    it("opens the Playground, sees live diagnostics, and is asked to sign in before running", async () => {
      await goto("/playground/?example=hello");
      await page.waitForFunction(() => document.querySelector("#diagSummary")?.textContent === "✓ no problems");
      await page.click(".ed-input");
      await page.keyboard.press("Control+End");
      await page.keyboard.type('\nlet broken: Integer = "x"');
      await page.waitForFunction(() => /1 problem/.test(document.querySelector("#diagSummary")?.textContent ?? ""));
      await page.click("#run");
      assert.match(await page.textContent("#output"), /requires an account/);
    });

    it("registers, verifies the email from the mailed link, and runs an example", async () => {
      await goto("/signin/?mode=register&next=/playground/?example=hello");
      await page.fill("#f-email", "ada@example.com");
      await page.fill("#f-username", "ada");
      await page.fill("#f-password", "correct-horse-battery");
      await page.click("button[type=submit]");
      await page.waitForSelector("text=Check your email");
      const token = mailToken(s, "ada@example.com");
      await goto(`/verify?token=${token}`);
      await page.waitForSelector("text=Email verified");
      await goto("/playground/?example=hello");
      await page.waitForFunction(() => document.querySelector("#diagSummary")?.textContent === "✓ no problems");
      await page.click("#run");
      await page.waitForFunction(() => /✔ finished/.test(document.querySelector("#output")?.textContent ?? ""), null, { timeout: 30_000 });
      assert.match(await page.textContent("#output"), /Hello, World/);
    });

    it("shares a program and saves it to a project that opens in Studio", async () => {
      await page.click("#share");
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector("text=Link created");
      const link = await page.textContent(".o-dialog pre");
      assert.match(link, /\/playground\/\?s=/);
      await page.click(".o-dialog .o-btn--primary");
      await page.click("#save");
      await page.fill(".o-dialog input", "From Playground");
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForURL(/\/studio\/\?project=/);
      await page.waitForSelector("#workspace:not(.o-hidden)");
      await page.waitForFunction(() => /Editor: /.test(document.querySelector("#sbEditor")?.textContent ?? ""), null, { timeout: 15_000 });
      assert.match(await page.textContent("#sbEditor"), /CodeMirror/, "Studio uses the bundled CodeMirror editor offline");
    });

    it("edits in the CodeMirror editor with completion and diagnostics, then runs and debugs", async () => {
      await page.waitForSelector(".cmx .CodeMirror");
      await page.click(".cmx .CodeMirror-code");
      await page.keyboard.press("Control+End");
      await page.keyboard.type('\nlet s = "abc".up');
      await page.waitForSelector(".cmx-pop:has-text('upper')");
      assert.match(await page.textContent(".cmx-pop"), /upper/);
      await page.keyboard.press("Enter");
      await page.keyboard.type("()\nprint(s)");
      await page.waitForFunction(() => document.querySelector(".CodeMirror")!.textContent!.includes('"abc".upper()'));
      await page.keyboard.type('\nlet bad: Integer = "no"');
      await page.waitForSelector(".cmx-err");
      for (let i = 0; i < 1; i++) { await page.keyboard.down("Shift"); await page.keyboard.press("Home"); await page.keyboard.up("Shift"); await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace"); }
      await page.waitForFunction(() => !document.querySelector(".cmx-err"));
      await page.keyboard.press("Control+Enter");
      await page.waitForFunction(() => /✔ finished/.test(document.querySelector("#output")?.textContent ?? ""), null, { timeout: 30_000 });
      assert.match(await page.textContent("#output"), /\nABC\n/);
      await page.click(".cmx .CodeMirror-gutter-wrapper >> nth=0").catch(() => {});
      await page.click('.CodeMirror-linenumber:text("1")');
      await page.waitForSelector(".cmx-bpdot");
      await page.keyboard.press("F5");
      await page.waitForFunction(() => /paused/.test(document.querySelector("#runStatus")?.textContent ?? ""), null, { timeout: 30_000 });
      assert.ok(await page.$(".cmx-exec"), "execution line highlighted");
      await page.keyboard.press("F5").catch(() => {});
      await page.evaluate(() => (document.querySelector("[data-cmd=dbgContinue]") as HTMLElement | null)?.click());
    });

    it("installs a package into the project from the command palette", async () => {
      const pub = await signUp(s, "pubby");
      assert.equal((await publishPkg(s, pub, "texttools", "1.0.0", { manifest: 'description = "Text helpers"', files: { "src/lib.oum": 'export function shout(s: String) -> String { return s.upper() + "!" }\n' } })).status, 200);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+Shift+P");
      await page.fill(".st-palette input, .o-dialog input, [data-testid=palette-input]", "add package").catch(async () => { await page.keyboard.type("add package"); });
      await page.keyboard.press("Enter");
      await page.fill("[data-testid=pkg-name]", "texttools");
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector("text=Added texttools ^1.0.0");
      const lock = await page.evaluate(async () => (await (await fetch(`/api/projects/${new URLSearchParams(location.search).get("project")}/files/oumua.lock`)).json()).content);
      assert.match(lock, /"texttools"/);
    });
  });

  describe("Journey B — package publisher", () => {
    it("sees a published package on the Marketplace, reviews flow, and a new version appears", async () => {
      const pub = new Client(s.base);
      await pub.post("/api/auth/login", { login: "pubby", password: "correct-horse-battery" });
      await goto("/marketplace/");
      await page.waitForSelector("text=texttools");
      await page.click("a.mk-card:has-text('texttools')");
      await page.waitForSelector("h1:has-text('texttools')");
      assert.match(await page.textContent("#cli"), /oumua add texttools/);
      await page.click("[data-tab='2']");
      await page.fill("#rf input[name=title]", "Handy");
      await page.fill("#rf textarea", "Does what it says.");
      await page.click("#rf .o-btn--primary");
      await page.waitForSelector(".mk-review:has-text('Does what it says.')");
      assert.equal((await publishPkg(s, pub, "texttools", "1.1.0", { manifest: 'description = "Text helpers"' })).status, 200);
      await page.reload();
      await page.waitForSelector("h1:has-text('v1.1.0')");
    });
  });

  describe("Journey C — marketplace customer (payment provider stand-in)", () => {
    it("buys a paid item through hosted checkout; access is granted only by the signed webhook; refund request", async () => {
      const owner = await signUp(s, "owner");
      await owner.put("/api/admin/flags/billing.checkout", { enabled: true });
      const pub = new Client(s.base);
      await pub.post("/api/auth/login", { login: "pubby", password: "correct-horse-battery" });
      assert.equal((await pub.put("/api/billing/products/package/texttools", { priceCents: 500 })).status, 200);
      await goto("/marketplace/#/item/texttools");
      await page.reload();
      await page.waitForSelector("#buy");
      await page.route("https://checkout.example.test/**", (r: any) => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>Hosted checkout (stand-in)</h1>" }));
      await page.click("#buy");
      await page.waitForSelector("text=Hosted checkout (stand-in)");
      const call = stripe.calls.filter((c) => c.path === "/v1/checkout/sessions").at(-1)!;
      const orderId = call.params.get("metadata[order_id]")!;
      const payload = JSON.stringify({ id: "evt_ui_paid", type: "checkout.session.completed", data: { object: { metadata: { order_id: orderId }, payment_status: "paid", amount_total: 500, currency: "usd", payment_intent: "pi_ui" } } });
      const hook = await fetch(`${s.base}/api/billing/webhook`, { method: "POST", headers: { "stripe-signature": stripe.sign(payload) }, body: payload });
      assert.equal(hook.status, 200);
      await goto("/account/");
      await page.waitForSelector("#billing");
      assert.match(await page.textContent("#billing"), /texttools/);
      await page.click("[data-receipt]");
      await page.waitForSelector(".o-dialog:has-text('Receipt OU-')");
      await page.click(".o-dialog button:has-text('Close')");
      await page.click("[data-refund]");
      await page.fill(".o-dialog textarea", "Bought by mistake");
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector("text=refund open");
    });
  });

  describe("Journey D — cloud developer", () => {
    it("creates an app, sets an env var, deploys from a project, sees logs and monitoring, and rolls back", async () => {
      const ada = new Client(s.base);
      await ada.post("/api/auth/login", { login: "ada", password: "correct-horse-battery" });
      const proj = (await ada.post("/api/projects", { name: "Web App" })).data.project;
      const putMain = (body: string) => ada.put(`/api/projects/${proj.id}/files/src/main.oum`, { content: body });
      await putMain('function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {"content-type": "text/plain"}, "v1 " + (env.get("COLOR") ?? "none")) }\n');
      await goto("/cloud/");
      await page.click("#new");
      await page.fill(".o-dialog [name=name]", "web-app");
      await page.selectOption(".o-dialog [name=project]", proj.id);
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector("h1:has-text('web-app')");
      await page.click("a.o-tab:has-text('Settings')");
      await page.fill("#env", "COLOR=purple");
      await page.click("#saveEnv");
      await page.waitForSelector("text=restart the app to apply");
      await page.click("#deploy");
      await page.selectOption(".o-dialog select", proj.id);
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector(".o-dialog pre:has-text('is live')", { timeout: 40_000 });
      await page.click(".o-dialog button:has-text('Close')");
      assert.equal(await (await fetch(`${s.base}/apps/web-app/`)).text(), "v1 purple");
      await putMain('function handle(req: HttpRequest) -> HttpResponse { return HttpResponse(200, {}, "v2") }\n');
      await page.click("#deploy");
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector(".o-dialog pre:has-text('v2 is live')", { timeout: 40_000 });
      await page.click(".o-dialog button:has-text('Close')");
      assert.equal(await (await fetch(`${s.base}/apps/web-app/`)).text(), "v2");
      await page.click("a.o-tab:has-text('Logs')");
      await page.waitForSelector("#log:has-text('release v2 is live')");
      await page.click("a.o-tab:has-text('Monitoring')");
      await page.waitForSelector("text=Average response time");
      await page.click("a.o-tab:has-text('Deployments')");
      await page.click("[data-rb='1']");
      await page.click(".o-dialog .o-btn--primary");
      await page.waitForSelector("text=v3 is live", { timeout: 40_000 });
      assert.equal(await (await fetch(`${s.base}/apps/web-app/`)).text(), "v1 purple");
    });
  });

  describe("Journey E — administrator", () => {
    it("reviews users, reports and a package, inspects health and the audit log", async () => {
      const reporter = new Client(s.base);
      await reporter.post("/api/auth/login", { login: "ada", password: "correct-horse-battery" });
      await reporter.post("/api/registry/packages/texttools/report", { reason: "spam", details: "test report" });
      const page2 = await ctx.newPage();
      await page2.goto(`${s.base}/signin/?next=/admin/`);
      await page2.context().clearCookies();
      await page2.goto(`${s.base}/signin/?next=/admin/`);
      await page2.fill("#f-login", "owner");
      await page2.fill("#f-password", "correct-horse-battery");
      await page2.click("button[type=submit]");
      await page2.waitForURL(/\/admin\//);
      await page2.waitForSelector("h1:has-text('Overview')");
      assert.match(await page2.textContent("#adm-main"), /Users/);
      await page2.click("#adm-nav a[data-k=users]");
      await page2.waitForSelector("td:has-text('ada@example.com')");
      await page2.click("#adm-nav a[data-k=reports]");
      await page2.waitForSelector("td:has-text('texttools')");
      await page2.click("#adm-nav a[data-k=packages]");
      await page2.click("[data-s='texttools']");
      await page2.fill(".o-dialog input", "violates the content policy");
      await page2.click(".o-dialog .o-btn--danger");
      await page2.waitForSelector("text=Package suspended");
      await page2.click("#adm-nav a[data-k=system]");
      await page2.waitForSelector("h3:has-text('runner')");
      await page2.click("#adm-nav a[data-k=audit]");
      await page2.waitForSelector("td:has-text('moderation.suspend')");
      await page2.close();
    });
  });

  it("no unexpected browser errors across the journeys", () => {
    assert.deepEqual(errors, [], errors.join("\n"));
  });
});
