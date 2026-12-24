// Language service: diagnostics, hover, definition, references, rename, completion, signature help, symbols.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LanguageService } from "../src/lsp/service.js";

const MAIN = `import { Shape, area } from "./shapes"

--- Doubles a number.
function double(n: Integer) -> Integer {
    let twice = n * 2
    return twice
}

class Counter {
    var count: Integer = 0
    function bump(by: Integer) -> Integer {
        self.count += by
        return self.count
    }
}

let c = Counter()
let total = double(21) + c.bump(1)
let names = ["a", "b"]
print(area(Shape(2.0, 3.0)))
print(total)
`;
const SHAPES = `export class Shape {
    let w: Float
    let h: Float
}

--- Area of a rectangle.
export function area(s: Shape) -> Float {
    return s.w * s.h
}
`;

function svc() { return new LanguageService({ "src/main.oum": MAIN, "src/shapes.oum": SHAPES }, "src/main.oum"); }
/** 1-based (line, col) of the n-th occurrence of `needle` in `text`, plus an offset into it. */
function at(text: string, needle: string, n = 1, plus = 0): [number, number] {
  let idx = -1;
  for (let i = 0; i < n; i++) idx = text.indexOf(needle, idx + 1);
  if (idx < 0) throw new Error(`'${needle}' not found`);
  const before = text.slice(0, idx + plus);
  return [before.split("\n").length, idx + plus - before.lastIndexOf("\n")];
}

describe("language service", () => {
  it("reports diagnostics per file with positions", () => {
    const s = svc();
    assert.deepEqual(s.diagnostics(), { "src/main.oum": [], "src/shapes.oum": [] });
    s.setFile("src/main.oum", MAIN + 'let bad: Integer = "x"\nprint(totl)\n');
    const d = s.diagnostics()["src/main.oum"];
    assert.deepEqual(d.map((x) => x.code), ["E0301", "E0401"]);
    assert.equal(d[0].range.line, 22);
    assert.match(d[1].hint ?? "", /did you mean/i);
  });

  it("hovers show declared types, signatures and doc comments", () => {
    const s = svc();
    assert.match(s.hover("src/main.oum", ...at(MAIN, "twice", 2))!.contents, /let twice: Integer/);
    const h = s.hover("src/main.oum", ...at(MAIN, "double(21)"))!.contents;
    assert.match(h, /function double\(n: Integer\) -> Integer/);
    assert.match(h, /Doubles a number\./);
    assert.match(s.hover("src/main.oum", ...at(MAIN, "bump(1)"))!.contents, /Counter\.function bump\(by: Integer\) -> Integer/);
    assert.match(s.hover("src/main.oum", ...at(MAIN, "count", 2))!.contents, /var count: Integer/);
    assert.match(s.hover("src/main.oum", ...at(MAIN, "names", 1))!.contents, /let names: List<String>/);
    assert.match(s.hover("src/main.oum", ...at(MAIN, "area(Shape"))!.contents, /Area of a rectangle/);
  });

  it("goes to definitions across files", () => {
    const s = svc();
    assert.deepEqual(s.definition("src/main.oum", ...at(MAIN, "twice", 2)), { file: "src/main.oum", range: { line: 5, col: 9, endLine: 5, endCol: 14 } });
    const d = s.definition("src/main.oum", ...at(MAIN, "area(Shape"))!;
    assert.equal(d.file, "src/shapes.oum");
    assert.equal(d.range.line, 7);
    assert.equal(s.definition("src/main.oum", ...at(MAIN, "Shape(2.0"))!.range.line, 1);
    assert.equal(s.definition("src/shapes.oum", ...at(SHAPES, "s.w", 1, 2))!.range.line, 2, "field access resolves to the field");
  });

  it("finds references, including the declaration and other files", () => {
    const s = svc();
    const refs = s.references("src/shapes.oum", ...at(SHAPES, "area"));
    assert.deepEqual(refs.map((r) => `${r.file}:${r.range.line}`), ["src/main.oum:1", "src/main.oum:20", "src/shapes.oum:7"]);
    assert.equal(s.references("src/main.oum", ...at(MAIN, "count", 1)).length, 3);
  });

  it("renames a symbol everywhere and refuses invalid names", () => {
    const s = svc();
    const r = s.rename("src/main.oum", ...at(MAIN, "twice"), "doubled");
    assert.ok("edits" in r);
    assert.equal(r.edits["src/main.oum"].length, 2);
    assert.deepEqual(s.rename("src/main.oum", ...at(MAIN, "twice"), "let"), { error: "'let' is not a valid name" });
    assert.ok("error" in s.rename("src/main.oum", ...at(MAIN, "print(total)"), "show"), "std symbols cannot be renamed");
  });

  it("completes members from the receiver's real type", () => {
    const s = svc();
    const text = MAIN + "c.\n";
    s.setFile("src/main.oum", text);
    const items = s.completions("src/main.oum", 22, 3).map((i) => i.label);
    assert.deepEqual(items, ["count", "bump"]);
    s.setFile("src/main.oum", MAIN + "names.ma\n");
    assert.deepEqual(s.completions("src/main.oum", 22, 9).map((i) => i.label), ["map"]);
    s.setFile("src/main.oum", MAIN + 'let up = "x".up\n');
    assert.deepEqual(s.completions("src/main.oum", 22, 16).map((i) => i.label), ["upper"]);
    s.setFile("src/main.oum", MAIN + "math.sq\n");
    assert.deepEqual(s.completions("src/main.oum", 22, 8).map((i) => i.label), ["sqrt"]);
  });

  it("completes names in scope (locals only after their declaration)", () => {
    const s = svc();
    const inFn = s.completions("src/main.oum", ...at(MAIN, "return twice", 1, 7)).map((i) => i.label);
    assert.ok(inFn.includes("twice") && inFn.includes("n") && inFn.includes("double") && inFn.includes("Counter"));
    const before = s.completions("src/main.oum", ...at(MAIN, "let twice", 1, 4)).map((i) => i.label);
    assert.ok(!before.includes("twice"), "not yet declared");
    const top = s.completions("src/main.oum", 21, 1).map((i) => i.label);
    assert.ok(!top.includes("twice"), "function locals are not visible outside");
    assert.ok(top.includes("total") && top.includes("print") && top.includes("match"));
  });

  it("gives signature help with the active parameter", () => {
    const s = svc();
    s.setFile("src/main.oum", MAIN + "let z = double(\n");
    const h = s.signatureHelp("src/main.oum", 22, 16)!;
    assert.equal(h.label, "double(n: Integer) -> Integer");
    assert.equal(h.doc, "Doubles a number.");
    s.setFile("src/main.oum", MAIN + 'let parts = "a,b".replace("a", \n');
    const h2 = s.signatureHelp("src/main.oum", 22, 32)!;
    assert.equal(h2.label, "replace(target: String, replacement: String) -> String");
    assert.equal(h2.activeParameter, 1);
    s.setFile("src/main.oum", MAIN + "let sh = Shape(1.0, \n");
    assert.equal(s.signatureHelp("src/main.oum", 22, 21)!.label, "Shape(w: Float, h: Float)");
  });

  it("lists document symbols and formats files", () => {
    const s = svc();
    assert.deepEqual(s.symbols("src/main.oum").map((x) => `${x.kind} ${x.name}`), ["function double", "class Counter", "constant c", "constant total", "constant names"]);
    s.setFile("src/x.oum", "let   a=1\n");
    assert.deepEqual(s.format("src/x.oum"), { ok: true, text: "let a = 1\n" });
  });

  it("understands AI declarations and tools", () => {
    const src = `--- Looks up an order.\ntool function lookup(id: Integer) -> String { return "x" }\nai agent helper(q: String) -> String {\n    instructions: "Answer \${q}"\n    tools: [lookup]\n}\nlet t = helper("hi")\n`;
    const s = new LanguageService({ "main.oum": src }, "main.oum");
    assert.deepEqual(s.diagnostics()["main.oum"], []);
    assert.match(s.hover("main.oum", ...at(src, "helper(\"hi"))!.contents, /ai agent helper\(q: String\) -> String/);
    assert.match(s.hover("main.oum", ...at(src, "t ="))!.contents, /Task<Result<String, AiError>>/);
    assert.match(s.hover("main.oum", ...at(src, "lookup]"))!.contents, /Looks up an order/);
    assert.equal(s.definition("main.oum", ...at(src, "q}"))!.range.line, 3);
  });

  it("keeps working while the file has syntax errors elsewhere", () => {
    const s = svc();
    s.setFile("src/main.oum", MAIN + "let broken = (\n");
    assert.ok(s.diagnostics()["src/main.oum"].length > 0);
    assert.ok(s.completions("src/main.oum", 21, 1).length > 10);
  });
});
