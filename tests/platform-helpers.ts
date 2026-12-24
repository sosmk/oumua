import { createPlatform, Platform } from "../platform/index.js";
import * as path from "node:path";
import { REPO } from "./helpers.js";

export interface TestServer { base: string; platform: Platform; close(): Promise<void> }

export async function startPlatform(extra: { bootstrapOwnerEmail?: string; registerLimitPerHour?: number; trustProxy?: boolean; publicPlayground?: boolean; env?: (n: string) => string | undefined; mailWorker?: boolean; sandbox?: string; releasesDir?: string } = {}): Promise<TestServer> {
  const platform = createPlatform({ dbPath: ":memory:", publicUrl: "http://test.local", secureCookies: false, webRoot: path.join(REPO, "web"), logMail: false, registerLimitPerHour: 10_000, releasesDir: path.join(REPO, "dist", ".no-releases"), ...extra });
  const port = await platform.app.listen(0);
  return { base: `http://127.0.0.1:${port}`, platform, close: () => platform.app.close() };
}

/** A browser-like client: keeps cookies, sends the CSRF header on writes. */
export class Client {
  cookie = "";
  constructor(public base: string, public apiKey?: string) {}
  async req(method: string, p: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookie) headers.cookie = this.cookie;
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    if (method !== "GET" && opts.csrf !== false) headers["x-oumua-csrf"] = "1";
    const res = await fetch(this.base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  get(p: string) { return this.req("GET", p); }
  post(p: string, b?: unknown, o?: { csrf?: boolean }) { return this.req("POST", p, b ?? {}, o); }
  put(p: string, b?: unknown) { return this.req("PUT", p, b ?? {}); }
  patch(p: string, b?: unknown) { return this.req("PATCH", p, b ?? {}); }
  del(p: string, b?: unknown) { return this.req("DELETE", p, b); }
}

/** Reads the most recent email to `to` from the outbox and extracts its token. */
export function mailToken(s: TestServer, to: string): string {
  const row = s.platform.app.db.get<{ body: string }>("SELECT body FROM outbox WHERE to_email = ? ORDER BY rowid DESC LIMIT 1", to.toLowerCase());
  const m = /token=([\w-]+)/.exec(row?.body ?? "");
  if (!m) throw new Error(`no token mailed to ${to}`);
  return m[1];
}

export async function signUp(s: TestServer, username: string, opts: { verify?: boolean } = {}): Promise<Client> {
  const c = new Client(s.base);
  const r = await c.post("/api/auth/register", { email: `${username}@example.com`, username, password: "correct-horse-battery" });
  if (r.status !== 201) throw new Error(`register failed: ${JSON.stringify(r.data)}`);
  if (opts.verify !== false) await c.post("/api/auth/verify", { token: mailToken(s, `${username}@example.com`) });
  return c;
}

/** Starts a run and polls until it finishes; returns all events. */
export async function runAndWait(c: Client, body: Record<string, unknown>, timeoutMs = 30_000): Promise<{ status: number; data: any; events: any[] }> {
  const start = await c.post("/api/runs", body);
  if (start.status !== 201) return { status: start.status, data: start.data, events: [] };
  const events: any[] = [];
  const t0 = Date.now();
  for (;;) {
    const r = await c.get(`/api/runs/${start.data.runId}?from=${events.length}`);
    events.push(...r.data.events);
    if (r.data.done) return { status: 201, data: start.data, events };
    if (Date.now() - t0 > timeoutMs) throw new Error("run did not finish");
    await new Promise((res) => setTimeout(res, 40));
  }
}

/** Publishes a package straight through the registry HTTP API (bypassing the CLI). */
export async function publishPkg(s: TestServer, c: Client, name: string, version: string, opts: { manifest?: string; files?: Record<string, string>; deps?: Record<string, string> } = {}) {
  const { pack } = await import("../src/pkg/archive.js");
  const deps = Object.entries(opts.deps ?? {}).map(([k, v]) => `${k} = "${v}"`).join("\n");
  const files = { "oumua.toml": `[package]\nname = "${name}"\nversion = "${version}"\nentry = "src/lib.oum"\n${opts.manifest ?? ""}\n[dependencies]\n${deps}\n`, "src/lib.oum": `export function hello() -> String { return "hi from ${name}" }\n`, "README.md": `# ${name}\n\nA test package.`, ...(opts.files ?? {}) };
  const headers: Record<string, string> = { "content-type": "application/octet-stream", "x-oumua-csrf": "1" };
  if (c.cookie) headers.cookie = c.cookie;
  if (c.apiKey) headers.authorization = `Bearer ${c.apiKey}`;
  const res = await fetch(`${s.base}/api/registry/packages/${name}/${version}`, { method: "PUT", headers, body: new Uint8Array(pack(files)) });
  return { status: res.status, data: await res.json() as any };
}
