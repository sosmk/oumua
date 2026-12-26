// Node.js host: real stdout/stdin, file system and network for `oumua run`.
import { execFile } from "node:child_process";
import * as nodeCrypto from "node:crypto";
import * as fs from "node:fs";
import type { Host } from "../runtime/host.js";

export interface NodeHostOptions {
  args?: string[];
  allowFs?: boolean;
  allowNet?: boolean;
  allowProcess?: boolean;
  ai?: Host["ai"];
}

export class NodeHost implements Host {
  args: string[];
  fs?: Host["fs"];
  httpRequest?: Host["httpRequest"];
  runProcess?: Host["runProcess"];
  ai?: Host["ai"];
  device?: Host["device"];
  crypto: Host["crypto"] = {
    sha256: (t) => nodeCrypto.createHash("sha256").update(t, "utf8").digest("hex"),
    hmacSha256: (k, t) => nodeCrypto.createHmac("sha256", k).update(t, "utf8").digest("hex"),
    randomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
  };
  private buf: string[] = [];
  private bufLen = 0;

  constructor(opts: NodeHostOptions = {}) {
    this.args = opts.args ?? [];
    this.ai = opts.ai;
    if (opts.allowFs !== false) {
      this.fs = {
        readFile: (p) => fs.readFileSync(p, "utf8"),
        writeFile: (p, c) => fs.writeFileSync(p, c),
        appendFile: (p, c) => fs.appendFileSync(p, c),
        exists: (p) => fs.existsSync(p),
        listDir: (p) => fs.readdirSync(p).sort(),
        remove: (p) => fs.rmSync(p),
        mkdir: (p) => { fs.mkdirSync(p, { recursive: true }); },
      };
    }
    if (opts.allowProcess === true) {
      this.runProcess = (program, args, timeoutMs) => new Promise((resolve, reject) => {
        execFile(program, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, shell: false, windowsHide: true }, (err, stdout, stderr) => {
          const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
          if (e && (e.code === "ENOENT" || e.code === "EACCES")) return reject(new Error(`cannot start '${program}': ${e.code}`));
          if (e && e.killed) return reject(new Error(`'${program}' timed out after ${timeoutMs}ms`));
          resolve({ code: typeof e?.code === "number" ? e.code : e ? 1 : 0, stdout: String(stdout), stderr: String(stderr) });
        });
      });
    }
    if (opts.allowNet !== false) {
      this.httpRequest = async (method, url, body) => {
        if (!/^https?:\/\//.test(url)) throw new Error(`unsupported URL scheme: ${url}`);
        const res = await fetch(url, { method, body, headers: body ? { "content-type": "application/json" } : undefined });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
        return text;
      };
    }
  }

  write(text: string) {
    this.buf.push(text);
    this.bufLen += text.length;
    if (this.bufLen > 1 << 16) this.flush();
  }

  flush() {
    if (!this.buf.length) return;
    const s = this.buf.join("");
    this.buf = []; this.bufLen = 0;
    fs.writeSync(1, s);
  }

  readLine(prompt: string): string | null {
    this.write(prompt);
    this.flush();
    const bytes: number[] = [];
    const one = Buffer.alloc(1);
    for (;;) {
      let n = 0;
      try { n = fs.readSync(0, one, 0, 1, null); } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EAGAIN") continue;
        if ((e as NodeJS.ErrnoException).code === "EOF") break;
        throw e;
      }
      if (n === 0) break;
      if (one[0] === 10) return Buffer.from(bytes).toString("utf8").replace(/\r$/, "");
      bytes.push(one[0]);
    }
    return bytes.length ? Buffer.from(bytes).toString("utf8") : null;
  }

  writeErr(text: string) { this.flush(); fs.writeSync(2, text); }
  cwd() { return process.cwd(); }
  env(name: string) { return process.env[name]; }
  now() { return Date.now(); }
  monotonic() { return performance.now(); }
  random() { return Math.random(); }
  setTimer(ms: number, cb: () => void) { setTimeout(() => { this.flush(); cb(); }, ms); }
}
