import type { AiHost } from "../ai/types.js";

// The host interface isolates the VM from the platform (Node, browser worker, cloud sandbox).
// The VM and compiler never import Node modules directly; only host implementations do.

export interface HostFs {
  readFile(path: string): string;
  writeFile(path: string, content: string): void;
  appendFile(path: string, content: string): void;
  exists(path: string): boolean;
  listDir(path: string): string[];
  remove(path: string): void;
  mkdir(path: string): void;
}

export interface HostDevice {
  read?(name: string): number | undefined;
  write?(name: string, value: number): boolean;
  send?(name: string, text: string): boolean;
  receive?(name: string): string | null | undefined;
}

export interface HostCrypto {
  sha256(text: string): string;
  hmacSha256(key: string, text: string): string;
  randomBytes(n: number): Uint8Array;
}

export interface Host {
  write(text: string): void;
  readLine(prompt: string): string | null;
  args: string[];
  env(name: string): string | undefined;
  fs?: HostFs; // absent => file access denied
  httpRequest?: (method: "GET" | "POST", url: string, body?: string) => Promise<string>; // absent => network denied
  /** Diagnostic output (logging). Defaults to `write` when absent. */
  writeErr?(text: string): void;
  /** Trusted cryptographic primitives. Absent => crypto functions panic. */
  crypto?: HostCrypto;
  /** Run an external program without a shell. Absent => process access denied. */
  runProcess?: (program: string, args: string[], timeoutMs: number) => Promise<{ code: number; stdout: string; stderr: string }>;
  cwd?(): string;
  /** AI providers, keys, approvals and auditing. Absent => AI calls return Err(kind "disabled"). */
  ai?: AiHost;
  /** Persistent per-app key-value storage (OUMUA Cloud). Absent => store.* returns Err. */
  store?: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void>; keys(prefix: string): Promise<string[]> };
  /** What the program is built into (device.*). Each returns undefined/false when there is nothing with that name; `receive` returns null when nothing has arrived. */
  device?: HostDevice;
  now(): number;
  monotonic(): number;
  random(): number;
  setTimer(ms: number, cb: () => void): void;
}

/** In-memory host used by tests and sandboxed environments: no fs, no network, captured output. */
export class MemoryHost implements Host {
  output = "";
  errOutput = "";
  inputLines: string[] = [];
  args: string[] = [];
  vars = new Map<string, string>();
  files?: Map<string, string>;
  fs?: HostFs;
  httpRequest?: Host["httpRequest"];
  ai?: AiHost;
  store?: Host["store"];
  device?: Host["device"];
  private seed = 42;

  constructor(opts: { files?: boolean } = {}) {
    if (opts.files) {
      const files = new Map<string, string>();
      this.files = files;
      this.fs = {
        readFile: (p) => { const c = files.get(p); if (c === undefined) throw new Error(`no such file: ${p}`); return c; },
        writeFile: (p, c) => { files.set(p, c); },
        appendFile: (p, c) => { files.set(p, (files.get(p) ?? "") + c); },
        exists: (p) => files.has(p),
        listDir: (p) => [...files.keys()].filter((k) => k.startsWith(p.endsWith("/") ? p : p + "/")).map((k) => k.slice(p.length + (p.endsWith("/") ? 0 : 1))),
        remove: (p) => { if (!files.delete(p)) throw new Error(`no such file: ${p}`); },
        mkdir: () => {},
      };
    }
  }
  write(text: string) { this.output += text; }
  writeErr(text: string) { this.errOutput += text; }
  readLine(prompt: string) { this.output += prompt; return this.inputLines.length ? this.inputLines.shift()! : null; }
  env(name: string) { return this.vars.get(name); }
  now() { return 1_700_000_000_000; }
  monotonic() { return performance.now(); }
  random() { this.seed = (this.seed * 1103515245 + 12345) % 2147483648; return this.seed / 2147483648; }
  setTimer(ms: number, cb: () => void) { setTimeout(cb, ms); }
}
