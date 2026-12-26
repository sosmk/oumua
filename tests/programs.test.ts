// Golden tests: every tests/programs/*.oum must produce exactly the matching .out,
// and every tests/programs/fail/*.oum must fail with the diagnostic or panic in its .expect.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { deserialize, serialize } from "../src/bytecode.js";
import { format } from "../src/formatter.js";
import { compileSource } from "../src/compiler.js";
import { compileFile, REPO, runProgram } from "./helpers.js";

const dir = path.join(REPO, "tests/programs");
const programs = fs.readdirSync(dir).filter((f) => f.endsWith(".oum")).sort();

describe("golden programs", () => {
  for (const f of programs) {
    it(f, async () => {
      const file = path.join(dir, f);
      const r = compileFile(file);
      assert.ok(r.ok, `compile failed: ${r.diagnostics.map((d) => `${d.code} ${d.message} @${d.span.line}`).join("; ")}`);
      const expected = fs.readFileSync(file.replace(/\.oum$/, ".out"), "utf8");
      const res = await runProgram(r.program!);
      assert.equal(res.panic, undefined, `unexpected panic: ${res.panic?.message}`);
      assert.equal(res.out, expected);
    });

    it(`${f} survives a bytecode round trip`, async () => {
      const r = compileFile(path.join(dir, f));
      const bytes = serialize(r.program!);
      const back = deserialize(bytes);
      assert.deepEqual(serialize(back), bytes, "serialisation must be stable");
      const a = await runProgram(r.program!);
      const b = await runProgram(back);
      assert.equal(b.out, a.out);
    });
  }
});

describe("expected failures", () => {
  const fdir = path.join(dir, "fail");
  for (const f of fs.readdirSync(fdir).filter((x) => x.endsWith(".oum")).sort()) {
    it(f, async () => {
      const file = path.join(fdir, f);
      const [kind, ...rest] = fs.readFileSync(file.replace(/\.oum$/, ".expect"), "utf8").trim().split(" ");
      const want = rest.join(" ");
      const r = compileFile(file);
      if (kind === "error") {
        assert.equal(r.ok, false, "expected a compile error");
        assert.ok(r.diagnostics.some((d) => d.code === want), `expected ${want}, got ${r.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`);
        for (const d of r.diagnostics) assert.ok(d.span.line >= 1, `diagnostic ${d.code} lacks a source position`);
      } else {
        assert.ok(r.ok, `unexpected compile errors: ${r.diagnostics.map((d) => d.message).join("; ")}`);
        const res = await runProgram(r.program!);
        assert.ok(res.panic, "expected a panic");
        assert.ok(res.panic.message.startsWith(want), `expected panic '${want}', got '${res.panic.message}'`);
        assert.ok(res.panic.trace.length > 0, "panic must carry a stack trace");
      }
    });
  }
});

describe("formatter on real programs", () => {
  for (const f of programs) {
    it(`${f} formats idempotently and keeps its meaning`, async () => {
      const src = fs.readFileSync(path.join(dir, f), "utf8");
      const once = format(src).output;
      assert.equal(format(once).output, once, "formatting must be idempotent");
      const r = compileSource(once, { file: f, files: { "lib/geometry.oum": fs.readFileSync(path.join(dir, "lib/geometry.oum"), "utf8") } });
      assert.ok(r.ok, `formatted output no longer compiles: ${r.diagnostics.map((d) => d.message).join("; ")}`);
      const expected = fs.readFileSync(path.join(dir, f.replace(/\.oum$/, ".out")), "utf8");
      assert.equal((await runProgram(r.program!)).out, expected);
    });
  }
});

describe("examples", () => {
  const edir = path.join(REPO, "examples");
  for (const f of fs.readdirSync(edir).filter((x) => x.endsWith(".oum") && !["rocket_landing", "rover", "orbit", "drones", "flyers", "maze", "planet"].includes(x.slice(0, -4)))) { // these need a world to run in: tests/demos.test.ts
    it(`${f} compiles, runs without panicking, and is formatted`, async () => {
      const file = path.join(edir, f);
      const r = compileFile(file);
      assert.ok(r.ok, r.diagnostics.map((d) => d.message).join("; "));
      const res = await runProgram(r.program!);
      assert.equal(res.panic, undefined, res.panic?.message ?? "");
      assert.ok(res.out.length > 0, "example should print something");
      const src = fs.readFileSync(file, "utf8");
      assert.equal(format(src).output, src, "examples must be canonically formatted");
    });
  }
});
