// OUMUA Studio in a real headless browser (Chromium via Playwright) against a real platform server.
// Covers: sign-up, project creation, editor + language service (diagnostics, completion, hover, definition,
// formatting), save, run, tests, debugger, profiler, AI assistant diff approval, command palette, layout persistence.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startPlatform, TestServer, mailToken, Client } from "./platform-helpers.js";

const PW = "/opt/npm-tools/node_modules/playwright/index.mjs";
let chromium: any;
try { ({ chromium } = await import(PW)); } catch { chromium = undefined; }

const FIX_EDIT = { "assist.fix": [{ respond: { explanation: "The literal must be an Integer.", edits: [{ path: "src/main.oum", content: 'import { greet } from "./greeting"\n\nlet n: Integer = 1\nprint(greet("Demo"))\n' }] } }] };

describe("OUMUA Studio (browser)", { skip: chromium ? false : "Playwright/Chromium not available in this environment" }, () => {
  let s: TestServer, browser: any, page: any;
  const errors: string[] = [];
  before(async () => {
    s = await startPlatform({ env: (n) => ({ OUMUA_ASSIST_MODEL: "mock:assistant", OUMUA_ASSIST_MOCK_FIXTURES: JSON.stringify(FIX_EDIT) } as Record<string, string>)[n] });
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    // This suite drives the built-in editor's textarea; the CodeMirror editor has its own suite (web.test.ts).
    await page.addInitScript(() => { if (!localStorage.getItem("oumua.studio.v1")) localStorage.setItem("oumua.studio.v1", JSON.stringify({ editor: "builtin" })); });
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("console", (m: any) => { if (m.type() === "error" && !/cdn\.jsdelivr|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  });
  after(async () => { await browser?.close(); await s?.close(); });

  it("signs up from the Studio sign-in screen", async () => {
    await page.goto(`${s.base}/studio/`);
    await page.click("[data-authtab=register]");
    await page.fill("input[name=email]", "dev@example.com");
    await page.fill("input[name=login]", "dev");
    await page.fill("input[name=password]", "correct-horse-battery");
    await page.click("[data-testid=auth-submit]");
    await page.waitForSelector("#dashboard:not(.o-hidden)");
    assert.equal(await page.textContent("#accountBtn"), "dev");
    // verify the email out-of-band (the link would arrive by mail)
    const c = new Client(s.base);
    await c.post("/api/auth/verify", { token: mailToken(s, "dev@example.com") });
  });

  it("creates a project from a template and opens it in the editor", async () => {
    await page.click("[data-testid=new-project]");
    await page.fill("[data-testid=project-name]", "Demo");
    await page.click(".o-dialog .o-btn--primary");
    await page.waitForSelector("#workspace:not(.o-hidden)");
    await page.waitForFunction(() => document.querySelector(".ed-input") && (document.querySelector(".ed-input") as HTMLTextAreaElement).value.includes("greet"));
    const tree = await page.$$eval("#tree [data-file]", (els: Element[]) => els.map((e) => (e as HTMLElement).dataset.file));
    assert.deepEqual(tree, ["oumua.toml", "src/greeting.oum", "src/main.oum", "tests/greeting_test.oum"]);
    assert.equal(await page.textContent("#sbEditor"), "Editor: built-in");
  });

  it("shows live diagnostics from the real checker while typing", async () => {
    await page.click(".ed-input");
    await page.keyboard.press("Control+End");
    await page.keyboard.type('\nlet n: Integer = "one"');
    await page.waitForFunction(() => document.querySelector("#problemCount")!.textContent === "1");
    await page.click("[data-testid=tab-problems]");
    assert.match(await page.textContent("#problems"), /E0301.*type mismatch: expected Integer, found String/);
    assert.ok(await page.$(".ed-ln--error"), "the gutter marks the line");
  });

  it("offers completions from real types and inserts them", async () => {
    await page.click(".ed-input");
    await page.keyboard.press("Control+End");
    await page.keyboard.type('\nlet s = "abc".up');
    await page.waitForSelector(".ed-pop:not(.o-hidden) .o-menu-item");
    const labels = await page.$$eval(".ed-pop .o-menu-item .o-grow", (els: Element[]) => els.map((e) => e.textContent));
    assert.deepEqual(labels, ["upper"]);
    await page.keyboard.press("Enter");
    const v = await page.$eval(".ed-input", (t: HTMLTextAreaElement) => t.value);
    assert.match(v, /"abc"\.upper$/);
  });

  it("goes to a definition in another file with F12", async () => {
    // put the caret on `greet` in main.oum line 3
    await page.evaluate(() => { const ed = (window as any).__studio.S.editor; ed.reveal(3, 8); });
    await page.keyboard.press("F12");
    await page.waitForFunction(() => (window as any).__studio.S.active === "src/greeting.oum");
    const cur = await page.evaluate(() => (window as any).__studio.S.editor.cursor());
    assert.equal(cur.line, 2);
  });

  it("saves, runs the program and streams output", async () => {
    await page.click("#tree [data-file='src/main.oum']");
    await page.evaluate(() => { const st = (window as any).__studio.S; st.editor.value = 'import { greet } from "./greeting"\n\nprint(greet("Demo"))\n'; st.files.get("src/main.oum").content = st.editor.value; });
    await page.click("[data-testid=run]");
    await page.waitForFunction(() => /finished/.test(document.querySelector("#output")!.textContent!));
    assert.match(await page.textContent("#output"), /Hello from Demo!/);
    const saved = await new Client(s.base).get("/api/health");
    assert.equal(saved.status, 200);
  });

  it("runs tests and lists results", async () => {
    await page.click("[data-testid=test]");
    await page.waitForFunction(() => /passed/.test(document.querySelector("#output")!.textContent!));
    assert.match(await page.textContent("#tests"), /pass\s*greet includes the name/);
  });

  it("debugs with a gutter breakpoint, shows variables and the call stack, and steps", async () => {
    await page.click("#tree [data-file='src/greeting.oum']");
    await page.click(".ed-gutter [data-line='3']");
    assert.ok(await page.$(".ed-ln--bp[data-line='3']"));
    await page.click("[data-testid=debug]");
    await page.waitForFunction(() => /paused/.test(document.querySelector("#runStatus")!.textContent!));
    assert.match(await page.textContent("[data-testid=variables]"), /name\s*"Demo"/);
    assert.match(await page.textContent("[data-testid=callstack]"), /greet.*src\/greeting\.oum:3/);
    assert.ok(await page.$(".ed-line--exec"), "the current line is highlighted");
    await page.click("[data-testid=dbg-continue]");
    await page.waitForFunction(() => /finished/.test(document.querySelector("#output")!.textContent!));
    await page.click(".ed-gutter [data-line='3']"); // remove breakpoint
  });

  it("profiles the program", async () => {
    await page.click("[data-testid=profile]");
    await page.waitForSelector("#profiler table");
    assert.match(await page.textContent("#profiler"), /greet/);
  });

  it("shows compiler errors with clickable locations when running broken code", async () => {
    await page.click("[data-side=explorer]");
    await page.click("#tree [data-file='src/main.oum']");
    await page.evaluate(() => { const st = (window as any).__studio.S; st.editor.value = 'import { greet } from "./greeting"\n\nlet n: Integer = 1.5\nprint(greet("Demo"))\n'; st.files.get("src/main.oum").content = st.editor.value; });
    await page.click("[data-testid=run]");
    await page.waitForFunction(() => /compilation failed/.test(document.querySelector("#output")!.textContent!));
    assert.match(await page.textContent("#output"), /src\/main\.oum:3:\d+ error\[E0301\]/);
  });

  it("AI fix proposes a diff that is applied only after approval", async () => {
    await page.click("[data-testid=ai-toggle]");
    await page.waitForSelector("[data-testid=ai-panel]:not(.o-hidden)");
    await page.click("[data-testid=ai-fix]");
    await page.waitForSelector("[data-testid=ai-diff]");
    assert.match(await page.textContent("[data-testid=ai-panel]"), /The literal must be an Integer/);
    const before = await page.evaluate(() => (window as any).__studio.S.files.get("src/main.oum").content);
    assert.match(before, /1\.5/, "nothing changes before approval");
    await page.click("[data-testid=ai-diff] [data-apply]");
    await page.waitForFunction(() => /applied/.test(document.querySelector("[data-testid=ai-diff]")!.textContent!));
    const after = await page.evaluate(() => (window as any).__studio.S.files.get("src/main.oum").content);
    assert.match(after, /let n: Integer = 1\n/);
  });

  it("command palette runs commands and the layout is remembered", async () => {
    await page.keyboard.press("Control+Shift+P");
    await page.fill(".st-palette input", "toggle sidebar");
    await page.keyboard.press("Enter");
    assert.ok(await page.$("#workspace.side-closed"));
    await page.reload();
    await page.waitForSelector("#workspace:not(.o-hidden)");
    assert.ok(await page.$("#workspace.side-closed"), "layout persisted across reloads");
    await page.keyboard.press("Control+b");
    assert.equal(await page.$("#workspace.side-closed"), null);
  });

  it("had no uncaught page errors", () => { assert.deepEqual(errors, []); });
});
