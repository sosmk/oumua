// Packages a release ZIP from a clean git checkout of the current commit (no node_modules, dist, data, .env).
// Usage: npm run release -- <version>      → releases/oumua-<version>.zip (refuses to overwrite)
import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+/.test(version)) { console.error("usage: npm run release -- <version>"); process.exit(1); }
if (execSync("git status --porcelain", { cwd: ROOT }).toString().trim()) { console.error("commit your changes first (the release is built from the last commit)"); process.exit(1); }
const outDir = path.join(ROOT, "releases"); fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `oumua-${version}.zip`);
if (fs.existsSync(out)) { console.error(`${out} already exists; releases are never overwritten`); process.exit(1); }
// `git archive` exports exactly the committed files: no .git history, no node_modules, dist, data,
// .env files, local databases, caches or build output (all of which are untracked/ignored).
const src = path.join(outDir, `oumua-${version}-src.tar.gz`);
if (fs.existsSync(src)) { console.error(`${src} already exists; releases are never overwritten`); process.exit(1); }
execSync(`git archive --format=zip --prefix=oumua/ -o "${out}" HEAD`, { cwd: ROOT });
execSync(`git archive --format=tar.gz --prefix=oumua/ -o "${src}" HEAD`, { cwd: ROOT });
const listing = execSync(`unzip -Z1 "${out}"`).toString();
for (const bad of [/(^|\/)\.git\//, /(^|\/)node_modules\//, /\.env$/, /\.db(-wal|-shm)?$/, /(^|\/)data\//, /credentials\.json$/]) if (listing.split("\n").some((l) => bad.test(l))) { console.error(`release contains a forbidden path matching ${bad}`); process.exit(1); }
const sums = [out, src].map((f) => `${execSync(`sha256sum "${f}" 2>/dev/null || shasum -a 256 "${f}"`).toString().split(/\s+/)[0]}  ${path.basename(f)}`).join("\n") + "\n";
fs.writeFileSync(path.join(outDir, `oumua-${version}-SHA256SUMS.txt`), sums);
console.log(sums);
