// Documentation must match the implementation: every ```oumua block in the published guides compiles.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { compileSource } from "../src/compiler.js";
import { REPO, run } from "./helpers.js";

function mdFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? mdFiles(path.join(dir, e.name)) : e.name.endsWith(".md") ? [path.join(dir, e.name)] : []);
}

describe("documentation code samples", () => {
  for (const file of mdFiles(path.join(REPO, "docs", "site"))) {
    const md = fs.readFileSync(file, "utf8");
    const blocks = [...md.matchAll(/```oumua\n([\s\S]*?)```/g)].map((m) => m[1]);
    if (!blocks.length) continue;
    it(`${path.relative(REPO, file)}: ${blocks.length} sample(s) compile`, () => {
      blocks.forEach((src, i) => {
        const r = compileSource(src, { file: "sample.oum", testMode: /\btest "/.test(src) });
        assert.ok(r.ok, `sample #${i + 1} in ${path.relative(REPO, file)} fails to compile:\n${r.diagnostics.map((d) => `  ${d.span.line}:${d.span.col} ${d.code} ${d.message}`).join("\n")}\n---\n${src}`);
      });
    });
  }
});

// Samples that are complete programs also run: no unexpected panic, and when the page shows the
// output ("Output:" / "Expected output:" followed by a text block), the program prints exactly that.
describe("documentation samples run", () => {
  for (const file of mdFiles(path.join(REPO, "docs", "site"))) {
    const md = fs.readFileSync(file, "utf8");
    const blocks = [...md.matchAll(/```oumua\n([\s\S]*?)```((?:\s*\n){0,2}(?:[^\n`]*\n){0,2}?\s*```text\n([\s\S]*?)```)?/g)];
    const runnable = blocks.filter((m) => !/\bai (task|agent)\b|\btest "|\bhandle\(|\binput\(|\bhttp\.|\bfs\.|\bprocess\.|\bstore\.|\.\.\. *}/.test(m[1]));
    if (!runnable.length) continue;
    it(`${path.relative(REPO, file)}: ${runnable.length} sample(s) run`, async () => {
      for (const m of runnable) {
        const r = await run(m[1]);
        const intentional = /panic/.test(m[1]);
        assert.ok(!r.panic || intentional, `sample panicked in ${path.relative(REPO, file)}: ${r.panic?.message}\n---\n${m[1]}`);
        const between = m[2] ?? "";
        if (m[3] !== undefined && /output/i.test(between.split("```text")[0])) assert.equal(r.out, m[3], `output differs in ${path.relative(REPO, file)}\n---\n${m[1]}`);
      }
    });
  }
});

describe("documentation links", () => {
  it("every #/page link in the docs and the web apps points to an existing page or alias", () => {
    const content = path.join(REPO, "web", "hub", "docs", "content");
    const nav = JSON.parse(fs.readFileSync(path.join(content, "nav.json"), "utf8")) as { items: [string, string][] }[];
    const aliases = JSON.parse(fs.readFileSync(path.join(content, "aliases.json"), "utf8")) as Record<string, string>;
    const pages = new Set(nav.flatMap((s) => s.items.map(([p]) => p)));
    const files = [...mdFiles(path.join(REPO, "docs", "site")), ...["SPEC", "STDLIB", "AI", "API", "SECURITY", "DEPLOYMENT", "ROADMAP", "KNOWN_LIMITATIONS"].map((n) => path.join(REPO, "docs", `${n}.md`))];
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (["vendor", "content"].includes(e.name) ? [] : walk(path.join(d, e.name))) : /\.(js|html)$/.test(e.name) ? [path.join(d, e.name)] : []);
    files.push(...walk(path.join(REPO, "web")), path.join(REPO, "scripts", "build-pages.mjs"), path.join(REPO, "platform", "notify.ts"), path.join(REPO, "platform", "site.ts"));
    const bad: string[] = [];
    for (const f of files) {
      const re = f.endsWith(".md") ? /\]\(#\/([a-z][\w/-]*)/g : /\/docs\/#\/([a-z][\w/-]*)/g; // web apps have their own #/ routes
      for (const m of fs.readFileSync(f, "utf8").matchAll(re)) if (!pages.has(m[1]) && !aliases[m[1]]) bad.push(`${path.relative(REPO, f)} → #/${m[1]}`);
    }
    assert.deepEqual(bad, []);
  });
});
