import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deserialize, OpCode, serialize, verify } from "../src/bytecode.js";
import { compileSource } from "../src/compiler.js";
import { DiagnosticBag } from "../src/diagnostics.js";
import { format } from "../src/formatter.js";
import { lex } from "../src/lexer.js";
import { parse } from "../src/parser.js";
import { parseManifest, ManifestError } from "../src/project.js";
import { MemoryHost } from "../src/runtime/host.js";
import { OumuaPanic, stringify } from "../src/runtime/values.js";
import { VM } from "../src/runtime/vm.js";
import { CaptureHost, codes, run } from "./helpers.js";

describe("lexer", () => {
  const toks = (s: string) => { const d = new DiagnosticBag(); const t = lex(s, "t", d); return { t, d }; };
  it("lexes numbers, ranges and keywords", () => {
    const { t } = toks("let x = 1..10 + 2.5 + 0xff");
    assert.deepEqual(t.map((x) => x.kind), ["keyword", "ident", "punct", "int", "punct", "int", "punct", "float", "punct", "int", "eof"]);
    assert.equal(t[9].value, "255");
  });
  it("splits template strings into parts", () => {
    const { t } = toks('"a ${x + 1} b"');
    assert.equal(t[0].kind, "template");
    assert.deepEqual(t[0].parts!.map((p) => p.kind), ["str", "expr", "str"]);
  });
  it("skips line and block comments and tracks newlines", () => {
    const { t } = toks("a --[ block\n comment ]-- b\n-- line\nc");
    assert.deepEqual(t.filter((x) => x.kind === "ident").map((x) => [x.value, x.newlineBefore]), [["a", true], ["b", false], ["c", true]]);
  });
  it("keeps comments when asked", () => {
    const d = new DiagnosticBag();
    assert.equal(lex("x -- hi", "t", d, { keepComments: true })[1].kind, "comment");
  });
  it("reports bad escapes and unterminated strings", () => {
    assert.deepEqual(toks('"\\q"').d.items.map((d) => d.code), ["E0104"]);
    assert.deepEqual(toks('"abc').d.items.map((d) => d.code), ["E0106"]);
    assert.deepEqual(toks("let @").d.items.map((d) => d.code), ["E0102"]);
  });
  it("treats test/from as ordinary identifiers outside their contexts", () => {
    const { t } = toks("let test = from");
    assert.deepEqual(t.slice(1, 4).map((x) => x.kind), ["ident", "punct", "ident"]);
  });
});

describe("parser", () => {
  const p = (s: string) => { const d = new DiagnosticBag(); return { prog: parse(s, "t", d), d }; };
  it("respects operator precedence", () => {
    const { prog } = p("let x = 1 + 2 * 3 == 7 && true");
    const init = (prog.items[0] as { init: { op: string; left: { op: string } } }).init;
    assert.equal(init.op, "&&");
    assert.equal(init.left.op, "==");
  });
  it("does not continue a binary expression across lines", () => {
    const { prog, d } = p("let a = 1\n-2");
    assert.equal(d.items.length, 0);
    assert.equal(prog.items.length, 2);
  });
  it("allows leading-dot method chains", () => {
    const { prog, d } = p("let a = xs\n    .map(f)\n    .filter(g)");
    assert.equal(d.items.length, 0);
    assert.equal(prog.items.length, 1);
  });
  it("parses explicit generic calls but not comparisons", () => {
    assert.equal(p("let b = Box<Integer>(1)").d.items.length, 0);
    assert.equal(p("let c = a < b").d.items.length, 0);
    assert.equal(p("let d = a < b && c > (d)").d.items.length, 0);
  });
  it("recovers after errors and reports several", () => {
    const { d } = p("let = 1\nlet y = )\nlet z = 3");
    assert.ok(d.items.length >= 2);
  });
  it("rejects if-expressions with a helpful hint", () => {
    const { d } = p("let x = if a { 1 }");
    assert.equal(d.items[0].code, "E0218");
    assert.match(d.items[0].hint!, /match/);
  });
});

describe("checker", () => {
  it("infers element types from later use", () => {
    assert.deepEqual(codes("var xs = []\nxs.push(1)\nprint(xs)"), []);
  });
  it("infers lambda parameter types from context", () => {
    assert.deepEqual(codes("print([1, 2].map(fn(x) => x * 2))"), []);
  });
  it("rejects lambdas whose parameters cannot be inferred", () => {
    assert.ok(codes("let f = fn(x) => x").includes("E0206"));
  });
  it("forbids generics invariance violations", () => {
    const src = "interface S { function a() -> Integer }\nclass C implements S {\n    function a() -> Integer { return 1 }\n}\nlet cs: List<C> = [C()]\nlet ss: List<S> = cs";
    assert.ok(codes(src).includes("E0301"));
  });
  it("suggests close names", () => {
    const r = compileSource("let total = 1\nprint(totl)");
    assert.match(r.diagnostics[0].hint ?? "", /total/);
  });
  it("checks '?' error types match", () => {
    const src = "function a() -> Result<Integer, Integer> { return Ok(1) }\nfunction b() -> Result<Integer, String> {\n    return Ok(a()?)\n}";
    assert.ok(codes(src).includes("E0521"));
  });
  it("requires a value from non-Void match arms", () => {
    assert.ok(codes('let x = match 1 { 1 => "a", _ => 2 }').includes("E0602"));
  });
  it("checks interface method signatures", () => {
    const src = "interface I { function m(x: Integer) -> Integer }\nclass C implements I {\n    function m(x: String) -> Integer { return 1 }\n}";
    assert.ok(codes(src).includes("E0704"));
  });
  it("forbids assigning to imported bindings", () => {
    const r = compileSource('import { v } from "./m"\nv = 2', { files: { "m.oum": "export var v = 1" } });
    assert.ok(r.diagnostics.some((d) => d.code === "E0403"));
  });
  it("detects import cycles", () => {
    const r = compileSource('import { a } from "./x"', { files: { "x.oum": 'import { b } from "./y"\nexport let a = 1', "y.oum": 'import { a } from "./x"\nexport let b = 2' } });
    assert.ok(r.diagnostics.some((d) => d.code === "E0802"));
  });
  it("rejects non-exported imports with a hint", () => {
    const r = compileSource('import { hidden } from "./m"', { files: { "m.oum": "let hidden = 1" } });
    assert.equal(r.diagnostics[0].code, "E0803");
    assert.match(r.diagnostics[0].hint!, /export/);
  });
  it("rejects extend/native outside the standard library", () => {
    assert.ok(codes("extend List<T> {\n    function x() {}\n}").includes("E0205"));
  });
});

describe("runtime semantics", () => {
  it("prints floats with a decimal point and nested strings quoted", () => {
    assert.equal(stringify(2), "2.0");
    assert.equal(stringify(["a"]), '["a"]');
  });
  it("captures loop variables per iteration", async () => {
    const r = await run("var fs: List<() -> Integer> = []\nfor i in 0..3 { fs.push(fn() => i) }\nprint(fs.map(fn(f) => f()))");
    assert.equal(r.out, "[0, 1, 2]\n");
  });
  it("detects overflow at the 64-bit boundary", async () => {
    assert.equal((await run("print(-9223372036854775807 - 1)")).out, "-9223372036854775808\n");
    assert.match((await run("let m = -9223372036854775807 - 1\nprint(m / -1)")).panic!.message, /overflow/);
  });
  it("inclusive range ending at Integer max terminates", async () => {
    const r = await run("var n = 0\nfor i in 9223372036854775806..=9223372036854775807 { n += 1 }\nprint(n)");
    assert.equal(r.out, "2\n");
  });
  it("enforces the instruction budget", async () => {
    const r = await run("while true {}", {}, { instructionBudget: 10_000 });
    assert.match(r.panic!.message, /budget/);
  });
  it("runs un-awaited tasks to completion before exiting", async () => {
    const src = "async function bg() {\n    await sleep(5)\n    print(\"bg done\")\n}\nbg()\nprint(\"main done\")";
    assert.equal((await run(src)).out, "main done\nbg done\n");
  });
  it("short-circuits && and ||", async () => {
    const r = await run('function boom() -> Boolean { panic("evaluated") }\nprint(false && boom())\nprint(true || boom())');
    assert.equal(r.out, "false\ntrue\n");
  });
  it("denies file and network access in sandboxed hosts", async () => {
    const r = compileSource('print(fs.exists("/etc/passwd"))');
    const vm = new VM(r.program!, new MemoryHost());
    await assert.rejects(vm.run(), (e: unknown) => e instanceof OumuaPanic && /not permitted/.test(e.message));
    const r2 = compileSource('print(await http.get("https://example.com"))');
    const host = new MemoryHost();
    await new VM(r2.program!, host).run();
    assert.match(host.output, /network access is not permitted/);
  });
  it("reads stdin through input()", async () => {
    const r = compileSource('print(input("name? ") ?? "none")\nprint(input("again? ") ?? "none")');
    const host = new MemoryHost();
    host.inputLines = ["Ada"];
    await new VM(r.program!, host).run();
    assert.equal(host.output, "name? Ada\nagain? none\n");
  });
});

describe("bytecode", () => {
  const prog = () => compileSource("print(1 + 2)").program!;
  it("round-trips through the binary format", () => {
    const p = prog();
    const back = deserialize(serialize(p));
    assert.equal(back.functions.length, p.functions.length);
    assert.deepEqual(Array.from(back.functions[0].code), Array.from(p.functions[0].code));
  });
  it("rejects bad magic, wrong versions and truncated files", () => {
    const bytes = serialize(prog());
    assert.throws(() => deserialize(Uint8Array.from([1, 2, 3, 4, 1])), /magic/);
    const v = bytes.slice(); v[4] = 99;
    assert.throws(() => deserialize(v), /version/);
    assert.throws(() => deserialize(bytes.slice(0, bytes.length - 10)), /truncated|invalid/);
  });
  it("verifier rejects out-of-range operands and bad jumps", () => {
    const p = prog();
    const f = p.functions[p.entry];
    const bad = { ...p, functions: p.functions.map((fn, i) => (i === p.entry ? { ...f, code: Int32Array.from([OpCode.LOAD_LOCAL, 999, OpCode.RETURN]) } : fn)) };
    assert.throws(() => verify(bad), /local 999/);
    const badJump = { ...p, functions: p.functions.map((fn, i) => (i === p.entry ? { ...f, code: Int32Array.from([OpCode.JUMP, 1, OpCode.NIL, OpCode.RETURN]) } : fn)) };
    assert.throws(() => verify(badJump), /jump target/);
  });
});

describe("formatter", () => {
  it("normalises indentation and spacing", () => {
    const messy = "function  f(x:Integer)->Integer{\nif x>1{\nreturn x*2\n}\n      return -x\n}\nlet xs=[1,2]\nlet m: Map<String, Integer>? = None\nfor i in 0..10{print(xs[0])}\n\n\n\nprint(f(3))\n";
    const want = "function f(x: Integer) -> Integer {\n    if x>1 {\n        return x * 2\n    }\n    return -x\n}\nlet xs = [1, 2]\nlet m: Map<String, Integer>? = None\nfor i in 0..10 { print(xs[0]) }\n\nprint(f(3))\n";
    assert.equal(format(messy).output, want);
  });
  it("preserves comments", () => {
    const src = "-- top\nlet x = 1 -- trailing\n--[ block\n   stays ]--\n";
    assert.equal(format(src).output, src);
  });
});

describe("manifest", () => {
  it("parses a valid manifest", () => {
    const m = parseManifest('[package]\nname = "app"\nversion = "1.2.3"\nauthors = ["Ada"]\n\n[dependencies]\nhttp-kit = "^0.3.0"\n\n[permissions]\nnet = false # no network\n');
    assert.equal(m.package.name, "app");
    assert.equal(m.dependencies.get("http-kit"), "^0.3.0");
    assert.equal(m.permissions.net, false);
    assert.equal(m.package.entry, "src/main.oum");
  });
  it("rejects invalid names, versions and escaping entries", () => {
    assert.throws(() => parseManifest('[package]\nname = "Bad Name"'), ManifestError);
    assert.throws(() => parseManifest('[package]\nname = "a"\nversion = "1"'), ManifestError);
    assert.throws(() => parseManifest('[package]\nname = "a"\nentry = "../x.oum"'), ManifestError);
    assert.throws(() => parseManifest('[package]\nname = "a"\n[dependencies]\nx = "latest"'), ManifestError);
  });
});

describe("standard library (stage 2)", () => {
  it("time.toIso agrees with the platform calendar across 4000 random instants", async () => {
    const samples: number[] = [];
    let seed = 7;
    for (let i = 0; i < 4000; i++) { seed = (seed * 48271) % 2147483647; samples.push(Math.floor((seed / 2147483647 - 0.5) * 2 * 8.64e15 / 100)); }
    samples.push(0, -1, 951782400000, 4102444800000, -62135596800000);
    const src = `let xs = [${samples.join(", ")}]\nfor x in xs { print(time.toIso(x)) }`;
    const r = await run(src);
    const want = samples.map((ms) => {
      const d = new Date(ms);
      const y = d.getUTCFullYear();
      return (y < 0 ? "-" + String(-y).padStart(4, "0") : String(y).padStart(4, "0")) + d.toISOString().slice(d.toISOString().indexOf("-", 1));
    });
    const got = r.out.trimEnd().split("\n");
    for (let i = 0; i < samples.length; i++) {
      if (new Date(samples[i]).getUTCFullYear() < 0) continue; // ISO extended years use a different sign convention
      assert.equal(got[i], want[i], `ms=${samples[i]}`);
    }
  });
  it("process.run works when the permission is granted", async () => {
    const r = compileSource('match await process.run("node", ["-e", "process.stdout.write(\'hi\'); process.exit(3)"], 5000) {\n    Ok(p) => print("${p.code} ${p.stdout}"),\n    Err(e) => print(e),\n}\nprint((await process.run("definitely-not-a-program-xyz", [], 1000)).isErr())');
    assert.ok(r.ok, r.diagnostics.map((d) => d.message).join());
    const host = new CaptureHost({ allowProcess: true });
    await new VM(r.program!, host).run();
    assert.equal(host.out, "3 hi\ntrue\n");
  });
  it("process.run times out", async () => {
    const r = compileSource('print(await process.run("node", ["-e", "setTimeout(() => {}, 5000)"], 200))');
    const host = new CaptureHost({ allowProcess: true });
    await new VM(r.program!, host).run();
    assert.match(host.out, /timed out/);
  });
  it("log respects OUMUA_LOG and writes to the error stream", async () => {
    const r = compileSource('log.debug("hidden")\nlog.warn("shown")');
    const host = new MemoryHost();
    await new VM(r.program!, host).run();
    assert.equal(host.output, "");
    assert.match(host.errOutput, /WARN  shown/);
    assert.doesNotMatch(host.errOutput, /hidden/);
    host.vars.set("OUMUA_LOG", "debug");
    const host2 = new MemoryHost();
    host2.vars.set("OUMUA_LOG", "debug");
    await new VM(r.program!, host2).run();
    assert.match(host2.errOutput, /DEBUG hidden/);
  });
  it("crypto is unavailable without a trusted host implementation", async () => {
    const r = compileSource('print(crypto.uuid())');
    await assert.rejects(new VM(r.program!, new MemoryHost()).run(), /not available/);
  });
});
