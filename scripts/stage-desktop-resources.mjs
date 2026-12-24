#!/usr/bin/env node
// Copies the files OUMUA Studio Desktop bundles (desktop/package.json → build.extraResources) into a
// folder laid out exactly like the packaged app's resources directory. Used to verify, without
// Electron, that the bundled file set is complete (scripts/smoke-desktop.mjs runs against it).
// Usage: node scripts/stage-desktop-resources.mjs <out-dir>
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DESK = path.join(ROOT, "desktop");
const out = path.resolve(process.argv[2] ?? path.join(DESK, "release", "staged-resources"));
const cfg = JSON.parse(fs.readFileSync(path.join(DESK, "package.json"), "utf8")).build;
const globRe = (g) => new RegExp("^" + g.split("/").map((seg) => seg === "**" ? "(?:.*)" : seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")).join("/").replace(/\/\(\?:\.\*\)$/, "(?:/.*)?").replace(/^\(\?:\.\*\)\//, "(?:.*/)?") + "$");
let n = 0;
for (const r of cfg.extraResources) {
  const from = path.resolve(DESK, r.from), to = path.join(out, r.to);
  if (fs.statSync(from).isFile()) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); n++; continue; }
  const filters = (r.filter ?? ["**"]).map(globRe);
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const abs = path.join(dir, e.name); if (e.isDirectory()) walk(abs); else { const rel = path.relative(from, abs).split(path.sep).join("/"); if (filters.some((f) => f.test(rel))) { const dest = path.join(to, rel); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(abs, dest); n++; } } } };
  walk(from);
}
console.log(`staged ${n} files into ${out}`);
