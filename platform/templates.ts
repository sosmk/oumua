// Project templates and project-relative path validation, shared by the platform and Studio Desktop.
import { HttpError } from "./http.js";

export function validPath(p: unknown): string {
  if (typeof p !== "string" || !p) throw new HttpError(400, "file path is required");
  const clean = p.replace(/\\/g, "/").replace(/^\/+/, "");
  if (clean.length > 200 || clean.split("/").some((s) => !s || s === "." || s === ".." || s.startsWith(".") && s !== ".gitignore") || !/^[\w.\-/ ]+$/.test(clean)) {
    throw new HttpError(400, `invalid file path '${p}'`);
  }
  return clean;
}

export const TEMPLATES: Record<string, { description: string; files: Record<string, string> }> = {
  hello: {
    description: "A minimal program with a test",
    files: {
      "oumua.toml": `[package]\nname = "{{slug}}"\nversion = "0.1.0"\nentry = "src/main.oum"\n\n[permissions]\nfs = false\nnet = false\nprocess = false\n`,
      "src/main.oum": `import { greet } from "./greeting"\n\nprint(greet("{{name}}"))\n`,
      "src/greeting.oum": `--- Builds a friendly greeting.\nexport function greet(name: String) -> String {\n    return "Hello from \${name}!"\n}\n`,
      "tests/greeting_test.oum": `import { greet } from "../src/greeting"\n\ntest "greet includes the name" {\n    assert(greet("Ada").contains("Ada"), "name missing")\n}\n`,
    },
  },
  ai: {
    description: "A typed AI task and a tool-using agent (runs offline with the mock provider)",
    files: {
      "oumua.toml": `[package]\nname = "{{slug}}"\nversion = "0.1.0"\nentry = "src/main.oum"\n\n[ai]\ndefault = "mock:demo"\n`,
      "src/main.oum": `class Summary {\n    let headline: String\n    let points: List<String>\n}\n\nai task summarize(text: String) -> Summary {\n    instructions: "Summarize the text as a headline and up to three points."\n}\n\nmatch await summarize("OUMUA is a statically typed language with native AI.") {\n    Ok(s) => print("\${s.headline}: \${s.points}"),\n    Err(e) => print("AI failed (\${e.kind}): \${e.message}"),\n}\n`,
      "tests/ai-fixtures.json": `{ "summarize": [ { "respond": { "headline": "Typed AI", "points": ["native", "typed"] } } ] }\n`,
      "tests/summary_test.oum": `class Summary {\n    let headline: String\n    let points: List<String>\n}\nai task summarize(text: String) -> Summary {\n    instructions: "Summarize"\n}\ntest "summary is typed" {\n    let s = (await summarize("x")).unwrap()\n    assertEqual(s.headline, "Typed AI")\n}\n`,
    },
  },
  library: {
    description: "A reusable package with exported functions",
    files: {
      "oumua.toml": `[package]\nname = "{{slug}}"\nversion = "0.1.0"\nentry = "src/lib.oum"\ndescription = "{{name}}"\n`,
      "src/lib.oum": `--- Clamps a value into [low, high].\nexport function clamp(value: Integer, low: Integer, high: Integer) -> Integer {\n    return value.max(low).min(high)\n}\n`,
      "tests/lib_test.oum": `import { clamp } from "../src/lib"\n\ntest "clamp" {\n    assertEqual(clamp(15, 0, 10), 10)\n}\n`,
      "README.md": `# {{name}}\n\nAn OUMUA library.\n`,
    },
  },
};
