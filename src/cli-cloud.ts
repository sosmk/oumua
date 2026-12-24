// OUMUA Cloud commands for the CLI: deploy, apps, logs, secrets, env, rollback, cloud.
// They use the same credentials as the package manager (oumua login → API key).
import * as fs from "node:fs";
import * as path from "node:path";
import { PkgError } from "./pkg/manager.js";
import { registryClient } from "./cli-pkg.js";

type Out = (s: string) => void;
export const CLOUD_COMMANDS = ["deploy", "apps", "logs", "secrets", "env", "rollback", "cloud"];

const SKIP = new Set(["oumua_modules", "build", "node_modules", ".git"]);
/** Project files to upload: sources, manifest and lockfile (packages are installed from the lockfile on the server). */
export function collectDeployFiles(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  let total = 0;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const full = path.join(d, e.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && /\.(oum|toml|json|md|txt|lock)$/.test(e.name)) {
        const c = fs.readFileSync(full, "utf8");
        total += c.length;
        if (total > 8 * 1024 * 1024) throw new PkgError("the project is larger than the 8 MB deployment limit");
        out[rel] = c;
      }
    }
  };
  walk(root);
  return out;
}

export async function cloudCommand(cmd: string, positional: string[], flags: Map<string, string | true>, root: string | undefined, out: Out, readSecret: (prompt: string) => string): Promise<number> {
  const client = registryClient(typeof flags.get("registry") === "string" ? String(flags.get("registry")) : undefined);
  if (!client.token) throw new PkgError(`not logged in: run 'oumua login' first (server: ${client.base})`);
  const call = async (method: string, p: string, body?: unknown) => {
    let res: Response;
    try { res = await fetch(client.base + p, { method, headers: { authorization: `Bearer ${client.token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch (e) { throw new PkgError(`cannot reach ${client.base}: ${(e as Error).message}`); }
    const data = await res.json().catch(() => ({})) as any;
    if (!res.ok) throw new PkgError(data.error ?? `request failed (${res.status})`);
    return data;
  };
  const appName = (i = 0) => {
    const n = positional[i] ?? (typeof flags.get("app") === "string" ? String(flags.get("app")) : undefined) ?? (root ? appFromManifest(root) : undefined);
    if (!n) throw new PkgError("which app? pass its name or set [cloud] app = \"name\" in oumua.toml");
    return n;
  };

  switch (cmd) {
    case "deploy": {
      if (!root) throw new PkgError("no oumua.toml found in this directory or its parents");
      const name = appName();
      const files = collectDeployFiles(root);
      if (flags.has("create")) {
        try { await call("GET", `/api/cloud/apps/${name}`); }
        catch { await call("POST", "/api/cloud/apps", { name }); out(`created app ${name}\n`); }
      }
      out(`deploying ${Object.keys(files).length} files to ${name}…\n`);
      const r = await call("POST", `/api/cloud/apps/${name}/deploy`, { files });
      for (const l of r.deployment.log) out(`  ${l}\n`);
      if (r.deployment.status !== "live") { out(`\n✖ deployment v${r.deployment.version} failed: ${r.deployment.error}\n`); return 1; }
      out(`\n✔ v${r.deployment.version} is live: ${r.deployment.url}\n`);
      return 0;
    }
    case "apps": {
      const sub = positional[0] ?? "list";
      if (sub === "list" || sub === "ls") {
        const r = await call("GET", "/api/cloud/apps");
        if (!r.apps.length) { out("no apps yet: oumua apps create <name>, then oumua deploy\n"); return 0; }
        for (const a of r.apps) out(`${a.name.padEnd(28)} ${a.status.padEnd(13)} ${a.live ? `v${a.live.version}` : "—"}  ${a.url}\n`);
        out(`\n${r.apps.length} of ${r.limits.cloudApps} apps on your plan\n`);
        return 0;
      }
      const name = positional[1];
      if (!name) throw new PkgError(`usage: oumua apps ${sub} <name>`);
      switch (sub) {
        case "create": { const r = await call("POST", "/api/cloud/apps", { name, ...(flags.get("memory") ? { memoryMb: Number(flags.get("memory")) } : {}) }); out(`created ${r.app.name}: ${r.app.url}\nnext: oumua deploy ${name}\n`); return 0; }
        case "info": {
          const a = (await call("GET", `/api/cloud/apps/${name}`)).app;
          out(`${a.name}  ${a.status}\n  url:       ${a.url}\n  release:   ${a.live ? `v${a.live.version} (${a.live.deployedAt})` : "none"}\n  memory:    ${a.memoryMb} MB\n  network:   ${a.allowNet ? "allowed" : "disabled"}\n  env:       ${Object.keys(a.env).join(", ") || "—"}\n  secrets:   ${a.secrets.join(", ") || "—"}\n  domains:   ${a.domains.map((d: any) => `${d.hostname}${d.verifiedAt ? "" : " (unverified)"}`).join(", ") || "—"}\n`);
          return 0;
        }
        case "stop": await call("POST", `/api/cloud/apps/${name}/stop`); out(`stopped ${name}\n`); return 0;
        case "start": await call("POST", `/api/cloud/apps/${name}/start`); out(`started ${name}\n`); return 0;
        case "restart": await call("POST", `/api/cloud/apps/${name}/restart`); out(`restarted ${name}\n`); return 0;
        case "delete": {
          if (flags.get("confirm") !== name) throw new PkgError(`this deletes ${name}, its releases, logs, secrets and storage; repeat with --confirm=${name}`);
          await call("DELETE", `/api/cloud/apps/${name}`, { confirm: name }); out(`deleted ${name}\n`); return 0;
        }
        case "releases": {
          const r = await call("GET", `/api/cloud/apps/${name}/deployments`);
          for (const d of r.deployments) out(`v${String(d.version).padEnd(4)} ${d.status.padEnd(11)} ${d.createdAt}  ${d.source}${d.error ? `  — ${d.error.split("\n")[0]}` : ""}\n`);
          return 0;
        }
      }
      throw new PkgError("usage: oumua apps [list|create|info|releases|stop|start|restart|delete] <name>");
    }
    case "logs": {
      const name = appName();
      let r = await call("GET", `/api/cloud/apps/${name}/logs?limit=${Number(flags.get("lines") ?? 100)}`);
      const print = (logs: any[]) => { for (const l of logs) out(`${l.createdAt.slice(0, 19).replace("T", " ")} [${l.stream}] ${l.message}\n`); };
      print(r.logs);
      if (!flags.has("follow") && !flags.has("f")) return 0;
      for (;;) {
        await new Promise((res) => setTimeout(res, 2000));
        r = await call("GET", `/api/cloud/apps/${name}/logs?after=${r.cursor}`);
        print(r.logs);
      }
    }
    case "secrets": {
      const sub = positional[0] ?? "list";
      const name = positional[1] ?? appName(9);
      if (sub === "list") { const a = (await call("GET", `/api/cloud/apps/${name}`)).app; out(a.secrets.length ? a.secrets.join("\n") + "\n" : "no secrets\n"); return 0; }
      const key = positional[2];
      if (!key) throw new PkgError(`usage: oumua secrets ${sub} <app> <NAME>`);
      if (sub === "set") {
        // The value is read from stdin (never from the command line, where it would end up in shell history).
        const value = readSecret(`value for ${key} (input is not echoed to your shell history): `);
        if (!value) throw new PkgError("empty value");
        await call("PUT", `/api/cloud/apps/${name}/secrets/${key}`, { value });
        out(`set ${key} on ${name}; restart or redeploy to apply\n`);
        return 0;
      }
      if (sub === "unset" || sub === "delete") { await call("DELETE", `/api/cloud/apps/${name}/secrets/${key}`); out(`removed ${key}\n`); return 0; }
      throw new PkgError("usage: oumua secrets [list|set|unset] <app> [NAME]");
    }
    case "env": {
      const sub = positional[0] ?? "list";
      const name = positional[1] ?? appName(9);
      const a = (await call("GET", `/api/cloud/apps/${name}`)).app;
      if (sub === "list") { for (const [k, v] of Object.entries(a.env)) out(`${k}=${v}\n`); return 0; }
      const env = { ...a.env } as Record<string, string>;
      for (const kv of positional.slice(2)) {
        if (sub === "set") { const i = kv.indexOf("="); if (i < 1) throw new PkgError(`expected NAME=value, got '${kv}'`); env[kv.slice(0, i)] = kv.slice(i + 1); }
        else if (sub === "unset") delete env[kv];
      }
      await call("PUT", `/api/cloud/apps/${name}/env`, { vars: env });
      out(`updated environment of ${name}; restart or redeploy to apply\n`);
      return 0;
    }
    case "rollback": {
      const name = appName();
      const version = positional[1] ?? (typeof flags.get("to") === "string" ? String(flags.get("to")) : undefined);
      const r = await call("POST", `/api/cloud/apps/${name}/rollback`, version ? { version: Number(version.replace(/^v/, "")) } : {});
      for (const l of r.deployment.log) out(`  ${l}\n`);
      out(r.deployment.status === "live" ? `\n✔ rolled back: v${r.deployment.version} is live\n` : `\n✖ rollback failed: ${r.deployment.error}\n`);
      return r.deployment.status === "live" ? 0 : 1;
    }
    case "cloud": {
      const sub = positional[0] ?? "status";
      if (sub === "status" || sub === "usage") {
        const u = await call("GET", "/api/cloud/usage");
        out(`apps: ${u.apps} of ${u.limits.cloudApps} · memory up to ${u.limits.cloudMemoryMb} MB per app\n`);
        for (const a of u.perApp) out(`  ${a.name.padEnd(28)} ${a.requests} requests (${a.errors} errors), ${a.deploys} deploys, ${a.storageKeys} storage keys — last 30 days\n`);
        return 0;
      }
      if (sub === "run") {
        const [, name, wf] = positional;
        if (!name || !wf) throw new PkgError("usage: oumua cloud run <app> <workflow> [--input='{\"json\": true}']");
        const input = typeof flags.get("input") === "string" ? JSON.parse(String(flags.get("input"))) : {};
        const r = await call("POST", `/api/cloud/apps/${name}/workflows/${wf}/run`, { input });
        for (const s of r.steps) out(`  ${s.status.padEnd(9)} ${s.id} (${s.action}, ${s.attempts} attempt${s.attempts === 1 ? "" : "s"}, ${s.ms} ms)${s.error ? ` — ${s.error}` : ""}\n`);
        out(r.ok ? `✔ output: ${JSON.stringify(r.output)}\n` : `✖ ${r.error}\n`);
        return r.ok ? 0 : 1;
      }
      throw new PkgError("usage: oumua cloud [status|run]");
    }
  }
  throw new PkgError(`unknown cloud command ${cmd}`);
}

function appFromManifest(root: string): string | undefined {
  try {
    const t = fs.readFileSync(path.join(root, "oumua.toml"), "utf8");
    const m = /\[cloud\][^[]*?\bapp\s*=\s*"([^"]+)"/s.exec(t);
    return m?.[1];
  } catch { return undefined; }
}
