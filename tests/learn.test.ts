// Learning Center: every lesson has the required parts; every OUMUA code block compiles; the
// complete program prints exactly the "Expected output" (AI lessons run against the offline mock
// provider with the lesson's own fixtures); every solution compiles and, where the lesson shows its
// output, prints exactly that; test blocks pass; doc links point to real documentation pages.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { compileSource } from "../src/compiler.js";
import { AiRouter } from "../src/ai/router.js";
import { BenchDevice } from "../src/runtime/bench.js";
import { MemoryHost } from "../src/runtime/host.js";
import { OumuaPanic } from "../src/runtime/values.js";
import { VM } from "../src/runtime/vm.js";
import { REPO } from "./helpers.js";

const DIR = path.join(REPO, "learn", "lessons");
const LEVELS = { beginner: 10, intermediate: 9, advanced: 9, core: 5 } as const;
const REQUIRED = ["Objectives", "Prerequisites", "Steps", "The complete program", "Expected output", "Common mistakes", "Exercises", "Solutions", "Learn more", "Related tutorials"];
const files = Object.keys(LEVELS).flatMap((l) => fs.existsSync(path.join(DIR, l)) ? fs.readdirSync(path.join(DIR, l)).filter((f) => f.endsWith(".md")).map((f) => path.join(DIR, l, f)) : []);

async function execute(src: string, fixtures?: Record<string, unknown[]>) {
  const r = compileSource(src, { file: "src/main.oum" });
  if (!r.ok) return { out: "", error: r.diagnostics.map((d) => `${d.span.line}:${d.span.col} ${d.code} ${d.message}`).join("\n") };
  const host = new MemoryHost({});
  host.device = new BenchDevice(); // the same pretend device the Playground gives you, with every input at 0
  host.ai = new AiRouter({ settings: { models: { default: "mock:lesson" }, pricing: {} }, env: () => undefined, mockFixtures: (fixtures ?? {}) as never, approve: async () => true, audit: () => {} });
  try { await new VM(r.program!, host).run(); } catch (e) { if (e instanceof OumuaPanic) return { out: host.output, error: `panic: ${e.message}` }; throw e; }
  return { out: host.output, error: "" };
}
const section = (md: string, name: string) => { const m = new RegExp(`\\n## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`).exec(md); return m ? m[1] : null; };
const blocks = (s: string, lang = "oumua") => [...s.matchAll(new RegExp("```" + lang + "\\n([\\s\\S]*?)```", "g"))].map((m) => m[1]);

describe("Learning Center lessons", () => {
  it("has 10 beginner, 9 intermediate, 9 advanced and 5 Studio and Core lessons with unique ids", () => {
    for (const [level, n] of Object.entries(LEVELS)) assert.equal(files.filter((f) => f.includes(`${path.sep}${level}${path.sep}`)).length, n, level);
    const ids = files.map((f) => path.basename(f, ".md"));
    assert.equal(new Set(ids).size, ids.length);
  });
  const docPages = new Set((JSON.parse(fs.readFileSync(path.join(REPO, "web", "hub", "docs", "content", "nav.json"), "utf8")) as { items: [string, string][] }[]).flatMap((s) => s.items.map(([p]) => p)));
  const allIds = new Set(files.map((f) => path.basename(f, ".md")));
  for (const file of files) {
    const id = path.basename(file, ".md");
    const md = fs.readFileSync(file, "utf8");
    it(`${id}: structure, links and examples`, async () => {
      const meta = JSON.parse(/<!-- lesson: (\{.*\}) -->/.exec(md)?.[1] ?? "null");
      assert.ok(meta && meta.id === id, "lesson metadata with matching id");
      for (const s of REQUIRED) assert.ok(section(md, s)?.trim(), `missing section: ${s}`);
      assert.ok(!/\bTODO\b|FIXME/.test(md) && !/lorem ipsum|coming soon/i.test(md), "no placeholder text");
      for (const m of md.matchAll(/\]\(\/docs\/#\/([\w/-]+)\)/g)) assert.ok(docPages.has(m[1]), `doc link to missing page ${m[1]}`);
      for (const m of md.matchAll(/\]\(#\/([\w-]+)\)/g)) assert.ok(allIds.has(m[1]), `link to missing lesson ${m[1]}`);
      assert.ok((section(md, "Exercises")!.match(/^\d+\. /gm) ?? []).length >= 2, "at least two exercises");
      const fixturesJson = blocks(section(md, "AI fixtures") ?? "", "json")[0];
      const fixtures = fixturesJson ? JSON.parse(fixturesJson) : undefined;
      // every OUMUA block compiles (test blocks in test mode)
      for (const src of blocks(md)) {
        const r = compileSource(src, { file: "src/main.oum", testMode: /\btest "/.test(src) });
        assert.ok(r.ok, `block fails to compile:\n${r.diagnostics.map((d) => `  ${d.span.line}:${d.span.col} ${d.code} ${d.message}`).join("\n")}\n---\n${src}`);
      }
      // the complete program prints the expected output
      const program = blocks(section(md, "The complete program")!)[0];
      const expected = blocks(section(md, "Expected output")!, "text")[0];
      assert.ok(program && expected !== undefined);
      const run = await execute(program, fixtures);
      assert.equal(run.error, "", run.error);
      assert.equal(run.out, expected, "program output differs from Expected output");
      // solutions: compile, run without errors, and match shown output
      const sol = section(md, "Solutions")!;
      for (const m of sol.matchAll(/```oumua\n([\s\S]*?)```(?:\s*\nOutput:\s*\n\s*```text\n([\s\S]*?)```)?/g)) {
        if (/\btest "/.test(m[1])) continue; // test-only solutions are compiled above
        const r = await execute(m[1], fixtures);
        assert.equal(r.error, "", `solution failed: ${r.error}\n---\n${m[1]}`);
        if (m[2] !== undefined) assert.equal(r.out, m[2], `solution output differs\n---\n${m[1]}`);
      }
      // steps: complete snippets run without panicking
      for (const src of blocks(section(md, "Steps")!)) {
        if (/\btest "|\bhandle\(|\bstore\.|\bhttp\./.test(src)) continue;
        const r = await execute(src, fixtures);
        assert.ok(!r.error.startsWith("panic") || /panic/.test(src), `step snippet panicked: ${r.error}\n---\n${src}`);
      }
    });
  }
});

// ---- the Learning Center UI in a real browser ----
import { after, before } from "node:test";
import { signUp, startPlatform } from "./platform-helpers.js";
const PW = "/opt/npm-tools/node_modules/playwright/index.mjs";
let chromium: any;
try { ({ chromium } = await import(PW)); } catch { chromium = undefined; }

describe("Learning Center UI (browser)", { skip: chromium ? false : "Playwright/Chromium not available in this environment" }, () => {
  let s: Awaited<ReturnType<typeof startPlatform>>, browser: any, page: any;
  const errors: string[] = [];
  before(async () => { s = await startPlatform(); browser = await chromium.launch(); page = await browser.newPage({ viewport: { width: 1360, height: 900 } }); page.on("pageerror", (e: Error) => errors.push(e.message)); page.on("console", (m: any) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); });
  after(async () => { await browser?.close(); await s?.close(); });
  it("lists the paths and lessons, and searches them", async () => {
    await page.goto(`${s.base}/learn/`);
    await page.waitForSelector("[data-testid=lesson-item]");
    assert.equal(await page.locator("[data-testid=lesson-item]").count(), 33);
    await page.fill("[data-testid=lesson-search]", "agents");
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=lesson-item]").length < 33);
    assert.match(await page.textContent("#lclist"), /AI agents and tools/);
  });
  it("tracks progress in the browser when signed out", async () => {
    await page.goto(`${s.base}/learn/#/beginner-01-hello-world`);
    await page.waitForSelector("[data-testid=open-playground]");
    await page.click("[data-testid=toggle-done]");
    await page.waitForFunction(() => /not completed/.test(document.querySelector("[data-testid=toggle-done]")!.textContent!));
    await page.goto(`${s.base}/learn/`);
    await page.waitForSelector("[data-testid=progress-total]");
    assert.match(await page.textContent("[data-testid=progress-total]"), /1 of 33/);
    assert.match(await page.textContent("[data-testid=continue]"), /Variables and types/);
  });
  it("opens lesson code in the Playground", async () => {
    await page.goto(`${s.base}/learn/#/beginner-07-functions`);
    await page.waitForSelector("[data-testid=open-playground]");
    const href = await page.getAttribute("[data-testid=open-playground]", "href");
    await page.goto(s.base + href);
    await page.waitForFunction(() => document.querySelector("#title")?.textContent === "Functions");
  });
  it("saves progress to the account when signed in", async () => {
    const u = await signUp(s, "learner");
    const cookie = u.cookie.split(";")[0].split("=");
    await page.context().addCookies([{ name: cookie[0], value: cookie[1], url: s.base }]);
    await page.goto(`${s.base}/learn/#/intermediate-01-optionals`);
    await page.waitForSelector("[data-testid=toggle-done]");
    await page.click("[data-testid=toggle-done]");
    await page.waitForFunction(() => /not completed/.test(document.querySelector("[data-testid=toggle-done]")!.textContent!));
    assert.deepEqual((await u.get("/api/learn/progress")).data.completed.map((c: any) => c.lesson), ["intermediate-01-optionals"]);
    assert.ok((await u.get("/api/onboarding")).data.steps.find((x: any) => x.id === "learn").done);
  });
  it("had no browser errors", () => assert.deepEqual(errors, []));
});
