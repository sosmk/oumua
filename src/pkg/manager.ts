// OUMUA package manager (client side): resolution, lockfile, installation, integrity auditing.
// Packages are plain OUMUA source; installing never executes anything.
import * as fs from "node:fs";
import * as path from "node:path";
import { parseManifest, parseToml } from "../project.js";
import { ArchiveError, integrityOf, pack, safePackagePath, unpack } from "./archive.js";
import { compareStr, maxSatisfying, satisfies } from "./semver.js";

export const LOCKFILE = "oumua.lock";
export const MODULES = "oumua_modules";

export class PkgError extends Error {}

export interface RegistryClient { base: string; token?: string }
export interface VersionMeta { integrity: string; dependencies: Record<string, string>; yanked: boolean; deprecated: string | null; entry?: string }
export interface PackageMeta { name: string; description: string; latest: string | null; versions: Record<string, VersionMeta>; status: string; maintainers: string[]; downloads: number; readme: string }
export interface LockEntry { version: string; integrity: string; resolved: string; dependencies: Record<string, string> }
export interface Lockfile { lockfileVersion: 1; packages: Record<string, LockEntry> }

async function http(client: RegistryClient, p: string, init: { method?: string; body?: Buffer; headers?: Record<string, string> } = {}): Promise<Response> {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (client.token) headers.authorization = `Bearer ${client.token}`;
  let res: Response;
  try { res = await fetch(client.base.replace(/\/$/, "") + p, { method: init.method ?? "GET", headers, body: init.body ? new Uint8Array(init.body) : undefined }); }
  catch (e) { throw new PkgError(`cannot reach the registry at ${client.base} (${(e as Error).message})`); }
  return res;
}
async function json<T>(res: Response, what: string): Promise<T> {
  const text = await res.text();
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new PkgError(`${what}: unexpected response from registry (${res.status})`); }
  if (!res.ok) {
    const d = data as { error?: string; findings?: string[] };
    throw new PkgError(`${what}: ${d.error ?? res.statusText}${d.findings ? "\n  - " + d.findings.join("\n  - ") : ""}`);
  }
  return data as T;
}

const metaCache = new Map<string, PackageMeta>();
export async function packageMeta(client: RegistryClient, name: string): Promise<PackageMeta> {
  const key = `${client.base}|${name}`;
  const hit = metaCache.get(key);
  if (hit) return hit;
  const res = await http(client, `/api/registry/packages/${encodeURIComponent(name)}`);
  if (res.status === 404) throw new PkgError(`package '${name}' was not found in the registry (it may be private or suspended)`);
  const m = await json<PackageMeta>(res, `fetching '${name}'`);
  metaCache.set(key, m);
  return m;
}
export function clearMetaCache() { metaCache.clear(); }

export async function search(client: RegistryClient, q: string) {
  return (await json<{ packages: { name: string; description: string; latest: string | null; downloads: number }[] }>(await http(client, `/api/registry/search?q=${encodeURIComponent(q)}`), "searching")).packages;
}

// ---------------------------------------------------------------- manifest + lockfile
export function readDeps(root: string): Record<string, string> {
  const m = parseManifest(fs.readFileSync(path.join(root, "oumua.toml"), "utf8"));
  return Object.fromEntries(m.dependencies);
}
export function readLock(root: string): Lockfile | undefined {
  const p = path.join(root, LOCKFILE);
  if (!fs.existsSync(p)) return undefined;
  const l = JSON.parse(fs.readFileSync(p, "utf8")) as Lockfile;
  if (l.lockfileVersion !== 1) throw new PkgError(`unsupported ${LOCKFILE} version ${l.lockfileVersion}`);
  return l;
}
function writeLock(root: string, lock: Lockfile) {
  const sorted: Record<string, LockEntry> = {};
  for (const k of Object.keys(lock.packages).sort()) sorted[k] = lock.packages[k];
  fs.writeFileSync(path.join(root, LOCKFILE), JSON.stringify({ lockfileVersion: 1, packages: sorted }, null, 2) + "\n");
}

/** Rewrites only the [dependencies] table of oumua.toml, preserving everything else. */
/** Returns oumua.toml text with `name` set to `range` (or removed when range is null) in [dependencies]. */
export function withDependency(toml: string, name: string, range: string | null): string {
  const lines = toml.split("\n");
  let start = lines.findIndex((l) => l.trim() === "[dependencies]");
  if (start < 0) { if (range === null) return toml; lines.push("", "[dependencies]"); start = lines.length - 1; }
  let end = start + 1;
  while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
  const idx = lines.slice(start + 1, end).findIndex((l) => new RegExp(`^\\s*"?${name}"?\\s*=`).test(l));
  if (idx >= 0) { if (range === null) lines.splice(start + 1 + idx, 1); else lines[start + 1 + idx] = `${name} = "${range}"`; }
  else if (range !== null) {
    let insert = end;
    while (insert > start + 1 && lines[insert - 1].trim() === "") insert--;
    lines.splice(insert, 0, `${name} = "${range}"`);
  }
  const out = lines.join("\n");
  parseManifest(out); // validate
  return out;
}

export function setDependency(root: string, name: string, range: string | null) {
  const file = path.join(root, "oumua.toml");
  fs.writeFileSync(file, withDependency(fs.readFileSync(file, "utf8"), name, range));
}

// ---------------------------------------------------------------- resolution
interface Pick { version: string; integrity: string; resolved: string; dependencies: Record<string, string>; localDir?: string }

/**
 * Resolves the full dependency graph to one version per package (flat), preferring locked versions.
 * Iterates to a fixed point; reports conflicts with every constraint and who imposed it.
 */
export async function resolve(root: string, client: RegistryClient, opts: { lock?: Lockfile; update?: Set<string> | "all" } = {}): Promise<Map<string, Pick>> {
  const rootDeps = readDeps(root);
  let picks = new Map<string, Pick>();
  for (let round = 0; round < 25; round++) {
    // constraints from the root and from the currently picked versions
    const constraints = new Map<string, { range: string; by: string }[]>();
    const add = (name: string, range: string, by: string) => { const l = constraints.get(name) ?? []; l.push({ range, by }); constraints.set(name, l); };
    for (const [n, r] of Object.entries(rootDeps)) add(n, r, "your project");
    for (const [n, p] of picks) for (const [d, r] of Object.entries(p.dependencies)) add(d, r, `${n}@${p.version}`);
    const next = new Map<string, Pick>();
    for (const [name, cs] of constraints) {
      const local = cs.find((c) => c.range.startsWith("path:"));
      if (local) { next.set(name, readLocal(root, name, local.range.slice(5))); continue; }
      const meta = await packageMeta(client, name);
      const all = Object.keys(meta.versions);
      const live = all.filter((v) => !meta.versions[v].yanked);
      const ok = (v: string) => cs.every((c) => satisfies(v, c.range));
      const locked = opts.lock?.packages[name];
      const wantsUpdate = opts.update === "all" || opts.update?.has(name);
      let version: string | undefined;
      if (locked && !wantsUpdate && all.includes(locked.version) && ok(locked.version)) version = locked.version; // locked versions stay, even if yanked later
      else version = live.filter(ok).sort(compareStr).pop();
      if (!version) {
        const detail = cs.map((c) => `  - ${c.by} requires ${name} ${c.range}`).join("\n");
        throw new PkgError(`cannot find a version of '${name}' that satisfies every requirement:\n${detail}\n  available: ${live.sort(compareStr).join(", ") || "(none)"}`);
      }
      const vm = meta.versions[version];
      next.set(name, { version, integrity: vm.integrity, resolved: `${client.base.replace(/\/$/, "")}/api/registry/packages/${name}/${version}/archive`, dependencies: vm.dependencies });
    }
    const same = next.size === picks.size && [...next].every(([n, p]) => picks.get(n)?.version === p.version);
    picks = next;
    if (same) return picks;
  }
  throw new PkgError("dependency resolution did not converge (circular version constraints)");
}

function readLocal(root: string, name: string, rel: string): Pick {
  const dir = path.resolve(root, rel);
  const tomlPath = path.join(dir, "oumua.toml");
  if (!fs.existsSync(tomlPath)) throw new PkgError(`local dependency '${name}' (${rel}) has no oumua.toml`);
  const m = parseManifest(fs.readFileSync(tomlPath, "utf8"));
  if (m.package.name !== name) throw new PkgError(`local dependency at ${rel} is named '${m.package.name}', not '${name}'`);
  return { version: m.package.version, integrity: "local", resolved: `path:${rel}`, dependencies: Object.fromEntries(m.dependencies), localDir: dir };
}

/** Collects the publishable files of a package directory (same filter as the registry). */
export function collectPackageFiles(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name === MODULES || e.name === "build" || e.name === "node_modules") continue;
      const full = path.join(d, e.name);
      const rel = path.relative(dir, full).split(path.sep).join("/");
      if (e.isDirectory()) { if (rel !== "tests") walk(full); }
      else if (e.isFile() && safePackagePath(rel) && rel !== LOCKFILE) out[rel] = fs.readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return out;
}

// ---------------------------------------------------------------- install
export interface InstallReport { installed: string[]; removed: string[]; unchanged: string[]; warnings: string[] }

export async function install(root: string, client: RegistryClient, opts: { update?: Set<string> | "all"; frozen?: boolean } = {}): Promise<InstallReport> {
  const lock = readLock(root);
  if (opts.frozen && !lock) throw new PkgError(`--frozen requires ${LOCKFILE}; run 'oumua install' first`);
  const picks = await resolve(root, client, { lock, update: opts.update });
  if (opts.frozen) {
    for (const [n, p] of picks) if (lock!.packages[n]?.version !== p.version) throw new PkgError(`${LOCKFILE} is out of date (${n}); run 'oumua install' and commit the lockfile`);
    if (Object.keys(lock!.packages).some((n) => !picks.has(n))) throw new PkgError(`${LOCKFILE} lists packages that are no longer needed; run 'oumua install'`);
  }
  const modDir = path.join(root, MODULES);
  fs.mkdirSync(modDir, { recursive: true });
  const report: InstallReport = { installed: [], removed: [], unchanged: [], warnings: [] };
  const newLock: Lockfile = { lockfileVersion: 1, packages: {} };
  for (const [name, p] of picks) {
    const target = path.join(modDir, name);
    newLock.packages[name] = { version: p.version, integrity: p.integrity, resolved: p.resolved, dependencies: p.dependencies };
    let files: Record<string, string>;
    if (p.localDir) {
      files = collectPackageFiles(p.localDir);
    } else {
      const meta = await packageMeta(client, name);
      if (meta.versions[p.version]?.deprecated) report.warnings.push(`${name}@${p.version} is deprecated: ${meta.versions[p.version].deprecated}`);
      if (meta.versions[p.version]?.yanked) report.warnings.push(`${name}@${p.version} has been yanked by its maintainers (kept because it is locked)`);
      const current = installedIntegrity(target);
      if (current === p.integrity) { report.unchanged.push(`${name}@${p.version}`); continue; }
      const res = await http(client, `/api/registry/packages/${encodeURIComponent(name)}/${encodeURIComponent(p.version)}/archive`);
      if (!res.ok) throw new PkgError(`downloading ${name}@${p.version} failed (${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      const actual = integrityOf(buf);
      if (actual !== p.integrity) throw new PkgError(`integrity check failed for ${name}@${p.version}: expected ${p.integrity}, got ${actual}. The download was corrupted or the registry content changed; installation aborted.`);
      try { files = unpack(buf); } catch (e) { throw new PkgError(`${name}@${p.version}: ${(e as ArchiveError).message}`); }
    }
    fs.rmSync(target, { recursive: true, force: true });
    for (const [rel, content] of Object.entries(files)) {
      if (!safePackagePath(rel)) throw new PkgError(`refusing unsafe path '${rel}' in ${name}`);
      const dest = path.join(target, rel);
      if (!dest.startsWith(target + path.sep)) throw new PkgError(`refusing path escape in ${name}`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content);
    }
    report.installed.push(`${name}@${p.version}`);
  }
  for (const e of fs.readdirSync(modDir)) if (!picks.has(e)) { fs.rmSync(path.join(modDir, e), { recursive: true, force: true }); report.removed.push(e); }
  writeLock(root, newLock);
  return report;
}

/** Integrity of an installed package, recomputed from its files (archives are deterministic). */
export function installedIntegrity(dir: string): string | undefined {
  if (!fs.existsSync(path.join(dir, "oumua.toml"))) return undefined;
  try { return integrityOf(pack(collectAll(dir))); } catch { return undefined; }
}
function collectAll(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(dir, f).split(path.sep).join("/")] = fs.readFileSync(f, "utf8"); } };
  walk(dir);
  return out;
}

// ---------------------------------------------------------------- audit, list, publish
export interface AuditFinding { severity: "high" | "moderate" | "info"; package: string; message: string }

export async function audit(root: string, client: RegistryClient): Promise<AuditFinding[]> {
  const lock = readLock(root);
  if (!lock) return [{ severity: "moderate", package: "(project)", message: `no ${LOCKFILE}; run 'oumua install' to pin dependency versions` }];
  const findings: AuditFinding[] = [];
  const deps = readDeps(root);
  for (const [name, range] of Object.entries(deps)) {
    if (!lock.packages[name]) findings.push({ severity: "moderate", package: name, message: `declared in oumua.toml but not in ${LOCKFILE}` });
    else if (!range.startsWith("path:") && !satisfies(lock.packages[name].version, range)) findings.push({ severity: "moderate", package: name, message: `locked ${lock.packages[name].version} does not satisfy ${range}` });
  }
  for (const [name, e] of Object.entries(lock.packages)) {
    const dir = path.join(root, MODULES, name);
    if (e.integrity !== "local") {
      const actual = installedIntegrity(dir);
      if (!actual) findings.push({ severity: "moderate", package: name, message: "not installed; run 'oumua install'" });
      else if (actual !== e.integrity) findings.push({ severity: "high", package: name, message: `installed files were modified (integrity ${actual} does not match locked ${e.integrity})` });
      try {
        const meta = await packageMeta(client, name);
        const v = meta.versions[e.version];
        if (!v) findings.push({ severity: "high", package: name, message: `version ${e.version} no longer exists in the registry` });
        else {
          if (v.integrity !== e.integrity) findings.push({ severity: "high", package: name, message: "registry integrity differs from the lockfile" });
          if (v.yanked) findings.push({ severity: "moderate", package: name, message: `${e.version} was yanked by its maintainers; upgrade with 'oumua update ${name}'` });
          if (v.deprecated) findings.push({ severity: "info", package: name, message: `${e.version} is deprecated: ${v.deprecated}` });
          const newest = Object.keys(meta.versions).filter((x) => !meta.versions[x].yanked).sort(compareStr).pop();
          if (newest && compareStr(newest, e.version) > 0) findings.push({ severity: "info", package: name, message: `newer version available: ${newest}` });
        }
      } catch (err) {
        findings.push({ severity: "high", package: name, message: (err as Error).message });
      }
    }
  }
  return findings;
}

export async function publish(root: string, client: RegistryClient): Promise<{ name: string; version: string; integrity: string; files: number; size: number }> {
  if (!client.token) throw new PkgError("you are not logged in to the registry; run 'oumua login'");
  const raw = parseToml(fs.readFileSync(path.join(root, "oumua.toml"), "utf8"));
  const m = parseManifest(fs.readFileSync(path.join(root, "oumua.toml"), "utf8"));
  for (const [d, r] of m.dependencies) if (r.startsWith("path:")) throw new PkgError(`cannot publish with local path dependency '${d}'; publish it first and depend on a version range`);
  const files = collectPackageFiles(root);
  const entry = typeof raw.package?.entry === "string" ? raw.package.entry : "src/lib.oum";
  if (!files[entry]) throw new PkgError(`package entry '${entry}' not found`);
  const buf = pack(files);
  const integrity = integrityOf(buf);
  const res = await http(client, `/api/registry/packages/${m.package.name}/${m.package.version}`, { method: "PUT", body: buf, headers: { "content-type": "application/gzip", "x-oumua-integrity": integrity } });
  await json(res, `publishing ${m.package.name}@${m.package.version}`);
  return { name: m.package.name, version: m.package.version, integrity, files: Object.keys(files).length, size: buf.length };
}

export { maxSatisfying };
