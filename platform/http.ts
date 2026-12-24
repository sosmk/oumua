// Minimal, dependency-free HTTP layer: routing, JSON bodies with size limits, cookies, security headers,
// CSRF enforcement, rate limiting and safe static files.
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";

export class HttpError extends Error {
  constructor(public status: number, message: string, public data?: Record<string, unknown>) { super(message); }
}

export interface Ctx {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  method: string;
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  ip: string;
  body: unknown;
  rawBody?: Buffer;
  user?: AuthUser;
  sessionId?: string;
  viaApiKey?: boolean;
}

export interface AuthUser { id: string; email: string; username: string; platform_role: string; email_verified_at: string | null; status: string }

type Handler = (ctx: Ctx) => unknown | Promise<unknown>;
interface Route { method: string; re: RegExp; keys: string[]; handler: Handler; raw?: boolean }

export class Router {
  private routes: Route[] = [];
  add(method: string, pattern: string, handler: Handler, opts: { raw?: boolean } = {}) {
    const keys: string[] = [];
    const re = new RegExp("^" + pattern.replace(/\//g, "\\/").replace(/:(\w+)(\*)?/g, (_, k, star) => { keys.push(k); return star ? "(.+)" : "([^/]+)"; }) + "$");
    this.routes.push({ method, re, keys, handler, raw: opts.raw });
    return this;
  }
  get(p: string, h: Handler) { return this.add("GET", p, h); }
  post(p: string, h: Handler, o?: { raw?: boolean }) { return this.add("POST", p, h, o); }
  put(p: string, h: Handler, o?: { raw?: boolean }) { return this.add("PUT", p, h, o); }
  patch(p: string, h: Handler) { return this.add("PATCH", p, h); }
  delete(p: string, h: Handler) { return this.add("DELETE", p, h); }
  match(method: string, p: string): { route: Route; params: Record<string, string> } | "method" | undefined {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(p);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return pathMatched ? "method" : undefined;
  }
}

export function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  if (res.headersSent) return;
  if (status === 413) { headers = { ...headers, connection: "close" }; res.on("finish", () => { if (!res.req?.complete) res.req?.destroy(); }); }
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf ? body as Buffer : body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "content-type": isBuf ? "application/octet-stream" : "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(payload);
}

export function securityHeaders(res: http.ServerResponse) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("cross-origin-opener-policy", "same-origin");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  // Monaco is loaded from a pinned jsDelivr build; everything else is same-origin.
  res.setHeader("content-security-policy", [
    "default-src 'self'", "script-src 'self' https://cdn.jsdelivr.net", "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "font-src 'self' https://cdn.jsdelivr.net data:", "img-src 'self' data:", "worker-src 'self' blob:", "connect-src 'self'",
    "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
  ].join("; "));
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Reads a request body. One that is too big is thrown away, but still read for up to `drainMs`: hanging up
 *  on a client that is mid-upload resets the connection, and it may never see the 413. */
export function readBody(req: http.IncomingMessage, limit: number, drainMs = 5000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    let timer: NodeJS.Timeout | undefined;
    const tooBig = () => { clearTimeout(timer); reject(new HttpError(413, `request body exceeds ${limit} bytes`)); };
    req.on("data", (c: Buffer) => {
      if (over) return;
      size += c.length;
      if (size > limit) { over = true; chunks.length = 0; timer = setTimeout(tooBig, drainMs); return; }
      chunks.push(c);
    });
    req.on("end", () => { if (over) tooBig(); else resolve(Buffer.concat(chunks)); });
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

/** Fixed-window rate limiter keyed by bucket + client. */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>();
  constructor(private clock: () => number = Date.now) {}
  check(key: string, limit: number, windowMs: number): void {
    const t = this.clock();
    let h = this.hits.get(key);
    if (!h || h.reset <= t) { h = { count: 0, reset: t + windowMs }; this.hits.set(key, h); }
    h.count++;
    if (h.count > limit) throw new HttpError(429, "too many requests; slow down and try again shortly", { retryAfterMs: h.reset - t });
    if (this.hits.size > 50_000) for (const [k, v] of this.hits) if (v.reset <= t) this.hits.delete(k);
  }
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".md": "text/markdown; charset=utf-8",
  ".oum": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8",
};

/** Serves a file from `root` without allowing escapes (.., absolute paths, symlinks out of root). */
export function serveStatic(res: http.ServerResponse, root: string, rel: string): boolean {
  const clean = path.normalize("/" + rel).slice(1);
  const full = path.join(root, clean);
  if (!full.startsWith(path.resolve(root) + path.sep) && full !== path.resolve(root)) return false;
  let target = full;
  try {
    let st = fs.statSync(target);
    if (st.isDirectory()) { target = path.join(target, "index.html"); st = fs.statSync(target); }
    const real = fs.realpathSync(target);
    if (!real.startsWith(fs.realpathSync(root))) return false;
    res.writeHead(200, { "content-type": MIME[path.extname(target)] ?? "application/octet-stream", "content-length": String(st.size), "cache-control": "no-cache" });
    fs.createReadStream(target).pipe(res);
    return true;
  } catch { return false; }
}
