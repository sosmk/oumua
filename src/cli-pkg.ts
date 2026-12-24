// Package-manager commands for the oumua CLI.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { integrityOf, pack } from "./pkg/archive.js";
import { audit, collectPackageFiles, install, LOCKFILE, MODULES, packageMeta, PkgError, publish, readDeps, readLock, RegistryClient, search, setDependency } from "./pkg/manager.js";
import { compareStr, isValidRange } from "./pkg/semver.js";

export const DEFAULT_REGISTRY = "http://localhost:8787";
const credFile = () => path.join(process.env.OUMUA_HOME ?? path.join(os.homedir(), ".oumua"), "credentials.json");

interface Creds { registry: string; token?: string; username?: string }
function readCreds(): Creds {
  try { return JSON.parse(fs.readFileSync(credFile(), "utf8")) as Creds; } catch { return { registry: DEFAULT_REGISTRY }; }
}
export function registryClient(flagRegistry?: string): RegistryClient {
  const c = readCreds();
  const base = (flagRegistry ?? process.env.OUMUA_REGISTRY ?? c.registry ?? DEFAULT_REGISTRY).replace(/\/$/, "");
  const token = process.env.OUMUA_TOKEN ?? (c.registry === base ? c.token : undefined);
  return { base, token };
}

export function readSecretLine(prompt: string): string {
  process.stderr.write(prompt);
  const buf = Buffer.alloc(1);
  let s = "";
  for (;;) { let n = 0; try { n = fs.readSync(0, buf, 0, 1, null); } catch { break; } if (n === 0 || buf[0] === 10) break; s += String.fromCharCode(buf[0]); }
  return s.trim();
}

type Out = (s: string) => void;

export async function pkgCommand(cmd: string, positional: string[], flags: Map<string, string | true>, root: string | undefined, out: Out): Promise<number> {
  const registry = typeof flags.get("registry") === "string" ? String(flags.get("registry")) : undefined;
  const client = registryClient(registry);
  const needRoot = () => { if (!root) throw new PkgError("no oumua.toml found in this directory or its parents"); return root; };
  switch (cmd) {
    case "login": {
      const token = process.env.OUMUA_TOKEN ?? readSecretLine(`Create an API key at ${client.base}/studio/ (Account → API keys), then paste it here: `);
      if (!token.startsWith("oumua_")) throw new PkgError("that does not look like an OUMUA API key (they start with oumua_)");
      const res = await fetch(`${client.base}/api/auth/me`, { headers: { authorization: `Bearer ${token}` } }).catch((e) => { throw new PkgError(`cannot reach ${client.base}: ${e.message}`); });
      const me = (await res.json()) as { user?: { username: string } };
      if (!res.ok || !me.user) throw new PkgError("the registry rejected this API key");
      fs.mkdirSync(path.dirname(credFile()), { recursive: true, mode: 0o700 });
      fs.writeFileSync(credFile(), JSON.stringify({ registry: client.base, token, username: me.user.username }, null, 2), { mode: 0o600 });
      out(`logged in to ${client.base} as ${me.user.username} (credentials saved to ${credFile()} with owner-only permissions)\n`);
      return 0;
    }
    case "logout": fs.rmSync(credFile(), { force: true }); out("logged out\n"); return 0;
    case "whoami": {
      if (!client.token) { out("not logged in\n"); return 1; }
      const res = await fetch(`${client.base}/api/auth/me`, { headers: { authorization: `Bearer ${client.token}` } });
      const me = (await res.json()) as { user?: { username: string } };
      out(me.user ? `${me.user.username} @ ${client.base}\n` : "not logged in (key revoked?)\n");
      return me.user ? 0 : 1;
    }
    case "install": case "i": {
      const r = await install(needRoot(), client, { frozen: flags.has("frozen") });
      report(r, out);
      return 0;
    }
    case "add": {
      const dir = needRoot();
      if (!positional.length) throw new PkgError("usage: oumua add <package>[@range] | oumua add <name> --path ../dir");
      for (const spec of positional) {
        const at = spec.lastIndexOf("@");
        const name = at > 0 ? spec.slice(0, at) : spec;
        let range = at > 0 ? spec.slice(at + 1) : "";
        if (typeof flags.get("path") === "string") range = `path:${flags.get("path")}`;
        else if (!range) {
          const meta = await packageMeta(client, name);
          if (!meta.latest) throw new PkgError(`'${name}' has no published versions`);
          range = `^${meta.latest}`;
        } else if (!isValidRange(range)) throw new PkgError(`invalid version range '${range}'`);
        const before = fs.readFileSync(path.join(dir, "oumua.toml"), "utf8");
        setDependency(dir, name, range);
        try { report(await install(dir, client), out); }
        catch (e) { fs.writeFileSync(path.join(dir, "oumua.toml"), before); throw e; } // roll back on failure
        out(`added ${name} ${range}\n`);
      }
      return 0;
    }
    case "remove": case "rm": {
      const dir = needRoot();
      for (const name of positional) {
        if (!(name in readDeps(dir))) throw new PkgError(`'${name}' is not a dependency`);
        setDependency(dir, name, null);
      }
      report(await install(dir, client), out);
      return 0;
    }
    case "update": case "up": {
      const r = await install(needRoot(), client, { update: positional.length ? new Set(positional) : "all" });
      report(r, out);
      return 0;
    }
    case "publish": {
      const dir = needRoot();
      if (flags.has("dry-run")) {
        const files = collectPackageFiles(dir);
        const buf = pack(files);
        out(`would publish ${Object.keys(files).length} files (${buf.length} bytes, ${integrityOf(buf)}):\n${Object.keys(files).map((f) => `  ${f}`).join("\n")}\n`);
        return 0;
      }
      const r = await publish(dir, client);
      out(`published ${r.name}@${r.version} (${r.files} files, ${r.size} bytes)\nintegrity ${r.integrity}\n`);
      return 0;
    }
    case "search": {
      const results = await search(client, positional.join(" "));
      out(results.length ? results.map((p) => `${p.name.padEnd(28)} ${String(p.latest ?? "-").padEnd(10)} ${p.description}`).join("\n") + "\n" : "no packages found\n");
      return 0;
    }
    case "info": {
      if (!positional[0]) throw new PkgError("usage: oumua info <package>");
      const m = await packageMeta(client, positional[0]);
      const vs = Object.keys(m.versions).sort(compareStr).reverse();
      out(`${m.name}${m.latest ? `@${m.latest}` : ""}  ${m.status === "active" ? "" : `[${m.status}]`}\n${m.description}\n\nmaintainers: ${m.maintainers.join(", ")}\ndownloads: ${m.downloads}\nversions:\n${vs.map((v) => `  ${v}${m.versions[v].yanked ? "  (yanked)" : ""}${m.versions[v].deprecated ? `  (deprecated: ${m.versions[v].deprecated})` : ""}  deps: ${Object.entries(m.versions[v].dependencies).map(([k, r]) => `${k} ${r}`).join(", ") || "none"}`).join("\n")}\n`);
      return 0;
    }
    case "list": case "ls": {
      const dir = needRoot();
      const lock = readLock(dir);
      const deps = readDeps(dir);
      if (!lock) { out(`no ${LOCKFILE}; run 'oumua install'\n`); return Object.keys(deps).length ? 1 : 0; }
      const missing = (n: string) => (fs.existsSync(path.join(dir, MODULES, n, "oumua.toml")) ? "" : "  MISSING");
      const printTree = (name: string, depth: number, seen: Set<string>) => {
        const e = lock.packages[name];
        if (!e) return;
        out(`${depth ? "  ".repeat(depth - 1) + "  └ " : ""}${name}@${e.version}${depth === 0 ? `  (${deps[name]})` : ""}${missing(name)}${seen.has(name) ? "  (see above)" : ""}\n`);
        if (seen.has(name)) return;
        seen.add(name);
        for (const d of Object.keys(e.dependencies).sort()) printTree(d, depth + 1, seen);
      };
      const seen = new Set<string>();
      for (const name of Object.keys(deps).sort()) printTree(name, 0, seen);
      return 0;
    }
    case "audit": {
      const findings = await audit(needRoot(), client);
      if (!findings.length) { out("no problems found\n"); return 0; }
      for (const f of findings) out(`${f.severity.toUpperCase().padEnd(9)} ${f.package}: ${f.message}\n`);
      return findings.some((f) => f.severity === "high") ? 1 : 0;
    }
  }
  return 2;
}

function report(r: { installed: string[]; removed: string[]; unchanged: string[]; warnings: string[] }, out: Out) {
  for (const w of r.warnings) out(`warning: ${w}\n`);
  if (r.installed.length) out(`installed ${r.installed.join(", ")}\n`);
  if (r.removed.length) out(`removed ${r.removed.join(", ")}\n`);
  out(`${r.installed.length + r.unchanged.length} package(s) up to date (no install scripts are ever run)\n`);
}

export const PKG_COMMANDS = ["login", "logout", "whoami", "install", "i", "add", "remove", "rm", "update", "up", "publish", "search", "info", "list", "ls", "audit"];
