// Project manifest (oumua.toml) parsing and project scaffolding.
import { isValidRange } from "./pkg/semver.js";
// The manifest parser supports the TOML subset OUMUA uses: tables, dotted-free keys,
// strings, integers, booleans, and arrays of strings.

export interface Manifest {
  package: { name: string; version: string; entry: string; description?: string; authors: string[] };
  dependencies: Map<string, string>;
  permissions: { fs: boolean; net: boolean; process: boolean };
  raw: Record<string, Record<string, unknown>>;
}

export class ManifestError extends Error {}

export function parseToml(text: string): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = { "": {} };
  let table = "";
  text.split(/\r?\n/).forEach((rawLine, i) => {
    const line = stripComment(rawLine).trim();
    if (!line) return;
    const err = (m: string) => new ManifestError(`oumua.toml:${i + 1}: ${m}`);
    const th = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (th) { table = th[1]; out[table] ??= {}; return; }
    const kv = /^([A-Za-z0-9_-]+|"[^"]+")\s*=\s*(.+)$/.exec(line);
    if (!kv) throw err(`cannot parse line: ${rawLine.trim()}`);
    const key = kv[1].replace(/^"|"$/g, "");
    out[table][key] = parseValue(kv[2].trim(), err);
  });
  return out;
}

function stripComment(line: string): string {
  let inStr = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"' && line[i - 1] !== "\\") inStr = !inStr;
    if (line[i] === "#" && !inStr) return line.slice(0, i);
  }
  return line;
}

function parseValue(v: string, err: (m: string) => Error): unknown {
  if (v.startsWith('"')) {
    if (!v.endsWith('"') || v.length < 2) throw err("unterminated string");
    return JSON.parse(v);
  }
  if (v === "true" || v === "false") return v === "true";
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d+\.\d+$/.test(v)) return Number(v);
  if (v.startsWith("[")) {
    if (!v.endsWith("]")) throw err("arrays must be written on one line");
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((x) => x.trim()).filter(Boolean).map((x) => parseValue(x, err));
  }
  throw err(`unsupported value: ${v}`);
}

const NAME_RE = /^[a-z][a-z0-9_-]{0,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export function parseManifest(text: string): Manifest {
  const raw = parseToml(text);
  const pkg = raw.package;
  if (!pkg) throw new ManifestError("oumua.toml: missing [package] table");
  const name = pkg.name, version = pkg.version ?? "0.1.0", entry = pkg.entry ?? "src/main.oum";
  if (typeof name !== "string" || !NAME_RE.test(name)) throw new ManifestError("oumua.toml: package.name must be lowercase letters, digits, '-' or '_' and start with a letter");
  if (typeof version !== "string" || !SEMVER_RE.test(version)) throw new ManifestError("oumua.toml: package.version must be a semantic version like 0.1.0");
  if (typeof entry !== "string" || !entry.endsWith(".oum") || entry.startsWith("/") || entry.includes("..")) throw new ManifestError("oumua.toml: package.entry must be a relative .oum path inside the project");
  const deps = new Map<string, string>();
  for (const [k, v] of Object.entries(raw.dependencies ?? {})) {
    if (!NAME_RE.test(k)) throw new ManifestError(`oumua.toml: invalid dependency name '${k}'`);
    if (typeof v !== "string" || !(v.startsWith("path:") ? v.length > 5 : v !== "latest" && v.trim() !== "" && isValidRange(v))) throw new ManifestError(`oumua.toml: dependency '${k}' needs a version requirement like "^1.2.0" (or "path:../local-package")`);
    deps.set(k, v);
  }
  const perms = raw.permissions ?? {};
  const authors = Array.isArray(pkg.authors) ? pkg.authors.map(String) : [];
  return {
    package: { name, version, entry, description: typeof pkg.description === "string" ? pkg.description : undefined, authors },
    dependencies: deps,
    permissions: { fs: perms.fs !== false, net: perms.net !== false, process: perms.process === true },
    raw,
  };
}

export function scaffold(name: string): Record<string, string> {
  return {
    "oumua.toml": `[package]
name = "${name}"
version = "0.1.0"
entry = "src/main.oum"
description = "A new OUMUA project"

[dependencies]
# Package installation arrives with the OUMUA package manager (Phase 4).

[permissions]
fs = true
net = false
process = false
`,
    "src/main.oum": `import { greet } from "./greeting"

-- Entry point: top-level statements run in order.
print(greet("${name}"))
`,
    "src/greeting.oum": `--- Builds a friendly greeting.
export function greet(name: String) -> String {
    return "Hello from ${"${name}"}!"
}
`,
    "tests/greeting_test.oum": `import { greet } from "../src/greeting"

test "greet includes the name" {
    assert(greet("Ada").contains("Ada"), "name missing")
}

test "greet output is exact" {
    assertEqual(greet("Ada"), "Hello from Ada!")
}
`,
    ".gitignore": "build/\n",
    "README.md": `# ${name}

An OUMUA project.

\`\`\`
oumua run      # run src/main.oum
oumua test     # run tests/*.oum
oumua build    # compile to build/${name}.oumb
oumua format   # format all sources
\`\`\`
`,
  };
}
