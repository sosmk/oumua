#!/usr/bin/env node
// Adds release artifacts to the downloads center storage (OUMUA_RELEASES_DIR, default data/releases).
// Copies each file into <dir>/files/, records its size and SHA-256 in <dir>/manifest.json, and infers
// OS/architecture/format from the file name. The website only lists artifacts whose file exists and
// matches the recorded checksum, so a deleted or corrupted file disappears from the page.
//
//   node scripts/publish-release.mjs --version 1.0.0 --notes-file notes.md [--channel stable|beta]
//        [--signed] [--notarized] [--dir data/releases] FILE...
//   node scripts/publish-release.mjs --version 1.0.0 --url https://cdn.example.com/x.dmg --sha256 <hex> --size <bytes> --file x.dmg
//
// Only publish files you built and tested. Mark installers --signed/--notarized only when they are.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return false; args.splice(i, 1); return true; };
const dir = path.resolve(opt("dir") ?? process.env.OUMUA_RELEASES_DIR ?? path.join(ROOT, "data", "releases"));
const version = opt("version"), channel = opt("channel") ?? "stable";
const notesFile = opt("notes-file"), notesText = opt("notes");
const url = opt("url"), sha = opt("sha256"), size = opt("size"), extFile = opt("file");
const signed = flag("signed"), notarized = flag("notarized");
if (!version || !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) { console.error("--version X.Y.Z is required"); process.exit(2); }
if (!["stable", "beta"].includes(channel)) { console.error("--channel must be stable or beta"); process.exit(2); }

export function classify(name) {
  const n = name.toLowerCase();
  const os = /\.dmg$|mac|darwin/.test(n) ? "mac" : /\.exe$|\.msi$|win/.test(n) ? "windows" : /\.appimage$|\.deb$|\.rpm$|linux/.test(n) ? "linux" : "any";
  const arch = /arm64|aarch64/.test(n) ? "arm64" : /x64|amd64|x86_64/.test(n) ? "x64" : os === "any" ? "any" : "x64";
  const format = n.endsWith(".tar.gz") ? "tar.gz" : path.extname(name).slice(1);
  const kind = /sha256sums|checksums/.test(n) ? "checksums" : /src|source/.test(n) ? "source" : ["dmg", "exe", "msi", "appimage", "deb", "rpm"].includes(format.toLowerCase()) ? "installer" : "archive";
  return { os, arch, format, kind };
}

fs.mkdirSync(path.join(dir, "files"), { recursive: true });
const manifestPath = path.join(dir, "manifest.json");
const m = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : { product: "oumua", releases: [] };
let rel = m.releases.find((r) => r.version === version);
if (!rel) { rel = { version, date: new Date().toISOString().slice(0, 10), channel, notes: "", artifacts: [] }; m.releases.push(rel); }
if (notesFile) rel.notes = fs.readFileSync(notesFile, "utf8").trim();
if (notesText) rel.notes = notesText;
rel.channel = channel;
const add = (a) => { rel.artifacts = rel.artifacts.filter((x) => x.file !== a.file); rel.artifacts.push(a); console.log(`  ${a.file}  ${a.os}/${a.arch}  ${a.size} bytes  sha256 ${a.sha256}`); };
if (url) {
  if (!/^https:\/\//.test(url) || !/^[0-9a-f]{64}$/.test(sha ?? "") || !Number(size) || !extFile) { console.error("--url needs https, --sha256 <64 hex>, --size <bytes> and --file <name>"); process.exit(2); }
  add({ file: extFile, ...classify(extFile), size: Number(size), sha256: sha, url, signed, notarized });
}
for (const f of args) {
  const name = path.basename(f);
  if (!/^[\w][\w.+-]{0,150}$/.test(name)) { console.error(`unsupported file name: ${name}`); process.exit(2); }
  const buf = fs.readFileSync(f);
  fs.copyFileSync(f, path.join(dir, "files", name));
  add({ file: name, ...classify(name), size: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex"), signed, notarized });
}
m.releases.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
fs.writeFileSync(manifestPath + ".tmp", JSON.stringify(m, null, 2) + "\n");
fs.renameSync(manifestPath + ".tmp", manifestPath);
console.log(`manifest: ${manifestPath} (${rel.artifacts.length} artifact(s) in ${version})`);
