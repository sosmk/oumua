// Process isolation for untrusted OUMUA programs (Playground/Studio runs and Cloud apps).
//
// Layers, from weakest to strongest:
//   1. Node permission model (always on): read-only access to the toolchain, no fs writes, no child
//      processes, no worker threads, no addons, no code generation from strings, empty environment.
//      This is defence in depth, NOT a security boundary on its own (it doesn't restrict sockets).
//   2. "namespaces" (Linux): the worker runs in new user, network, PID, IPC, UTS and mount namespaces
//      (util-linux `unshare`) with resource limits (`prlimit`). No network interfaces except an
//      isolated loopback, no view of host processes, no host privileges.
//   3. "container" (Docker): a container with no network, read-only root, all capabilities dropped,
//      no-new-privileges, a non-root user, and memory/CPU/PID limits.
//
// OUMUA_SANDBOX selects the mode: none | namespaces | container | auto (default: namespaces when the
// kernel allows unprivileged user namespaces, otherwise none with a warning). Choosing a mode is not
// an independent security review; see docs/security/SECURITY_LIMITATIONS.md.
import { spawnSync } from "node:child_process";

export type SandboxMode = "none" | "namespaces" | "container";

export interface SandboxSpec {
  /** Node arguments after the binary (permission flags, script path, …). */
  nodeArgs: string[];
  /** Read-only path the worker needs (the compiled toolchain). */
  readPath: string;
  memoryMb: number;
  /** Allow outbound network (Cloud apps that enabled it). Only meaningful for namespaces/container. */
  network: boolean;
}

let probed: boolean | null = null;
/** True when `unshare` can create user + network + PID namespaces for this user. */
export function namespacesSupported(): boolean {
  if (probed !== null) return probed;
  if (process.platform !== "linux") return (probed = false);
  const r = spawnSync("unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "--ipc", "--uts", "--mount", "--mount-proc", "true"], { timeout: 5000, stdio: "ignore" });
  return (probed = r.status === 0);
}

export function resolveMode(raw: string | undefined, warn: (m: string) => void = (m) => console.warn(m)): SandboxMode {
  const v = (raw ?? "auto").trim().toLowerCase();
  if (v === "none" || v === "container") return v;
  if (v === "namespaces") {
    if (!namespacesSupported()) throw new Error("OUMUA_SANDBOX=namespaces but this system can't create user namespaces (check kernel.unprivileged_userns_clone / user.max_user_namespaces)");
    return "namespaces";
  }
  if (v !== "auto") throw new Error(`unknown OUMUA_SANDBOX '${raw}' (use none, namespaces, container or auto)`);
  if (namespacesSupported()) return "namespaces";
  warn("[oumua] warning: Linux namespaces unavailable; untrusted code runs with the Node permission model only (OUMUA_SANDBOX=none). Don't expose execution to untrusted users.");
  return "none";
}

export const CONTAINER_IMAGE_DEFAULT = "oumua-runner:local";

/** Builds the command line that runs `node <nodeArgs>` inside the chosen sandbox. */
export function sandboxCommand(mode: SandboxMode, spec: SandboxSpec, opts: { image?: string; legacyPrefix?: string[] } = {}): { cmd: string; args: string[] } {
  if (opts.legacyPrefix?.length) { const [cmd, ...pre] = [...opts.legacyPrefix, "node"]; return { cmd, args: [...pre, ...spec.nodeArgs] }; }
  const node = process.execPath;
  switch (mode) {
    case "none":
      return { cmd: node, args: spec.nodeArgs };
    case "namespaces": {
      const ns = ["--user", "--map-root-user", "--pid", "--fork", "--ipc", "--uts", "--mount", "--mount-proc", "--kill-child"];
      if (!spec.network) ns.push("--net");
      // Address-space limit: V8 reserves far more virtual memory than it uses, so cap generously; the
      // real heap cap is --max-old-space-size. No core dumps, few open files, small files only.
      const limits = [`--as=${(spec.memoryMb + 2048) * 1024 * 1024}`, "--core=0", "--nofile=128", `--fsize=${1024 * 1024}`];
      return { cmd: "unshare", args: [...ns, "prlimit", ...limits, "--", node, ...spec.nodeArgs] };
    }
    case "container":
      return {
        cmd: "docker",
        args: ["run", "--rm", "-i", ...(spec.network ? [] : ["--network", "none"]), "--read-only", "--tmpfs", "/tmp:size=1m,noexec",
          "--pids-limit", "64", "--memory", `${spec.memoryMb + 64}m`, "--memory-swap", `${spec.memoryMb + 64}m`, "--cpus", "1",
          "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "10001:10001", "--ulimit", "nofile=128:128",
          "-v", `${spec.readPath}:${spec.readPath}:ro`, opts.image ?? CONTAINER_IMAGE_DEFAULT, "/usr/local/bin/node", ...spec.nodeArgs],
      };
  }
}

/** Describes the effective isolation for status pages (never claims more than is configured). */
export function describeSandbox(mode: SandboxMode): string {
  return {
    none: "Node permission model only — not a security boundary; development use only",
    namespaces: "Linux user/network/PID/IPC/UTS/mount namespaces + resource limits + Node permission model",
    container: "Docker container (no network, read-only, no capabilities, non-root) + Node permission model",
  }[mode];
}
