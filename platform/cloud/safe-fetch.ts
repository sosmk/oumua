// Outbound HTTP for Cloud apps. An app that turns networking on shares the server's network, so every
// connection (redirects included) is checked against the address actually dialled: public internet only,
// never this server, its private network or the hosting provider's metadata service.
import * as dns from "node:dns";
import type * as Http from "node:http";
import * as net from "node:net";

// Not `import`: importing node:http also loads Node's fetch, whose WebAssembly parser can't get memory
// under the sandbox's address-space limit and would kill the app.
const http = process.getBuiltinModule("node:http");
const https = process.getBuiltinModule("node:https");

const blocked = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked.addSubnet(a, n, "ipv4");
const publicV6 = new net.BlockList(); // global unicast; everything else in IPv6 is refused
publicV6.addSubnet("2000::", 3, "ipv6");
const tunnelV6 = new net.BlockList(); // ranges inside 2000::/3 that embed IPv4 or aren't public
for (const [a, n] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) tunnelV6.addSubnet(a, n, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) return publicV6.check(ip, "ipv6") && !tunnelV6.check(ip, "ipv6");
  return false;
}

const refuse = (host: string) => new Error(`'${host}' is a private address; Cloud apps can only reach the public internet`);
const MAX_BODY = 10 * 1024 * 1024;

type Init = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal };

function once(url: URL, init: Init, own: Set<string>): Promise<{ status: number; headers: Http.IncomingHttpHeaders; body: Buffer }> {
  if (url.protocol !== "http:" && url.protocol !== "https:") return Promise.reject(new Error(`unsupported protocol '${url.protocol}'`));
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const allowed = (ip: string) => isPublicAddress(ip) && !own.has(ip);
  if (net.isIP(host) && !allowed(host)) return Promise.reject(refuse(host)); // literals skip `lookup`
  const lookup: net.LookupFunction = (name, opts, cb) => {
    dns.lookup(name, { ...opts, all: true }, (err, list) => {
      if (err) return cb(err, "", 0);
      const ok = list.filter((x) => allowed(x.address));
      if (!ok.length) return cb(refuse(name), "", 0);
      if (opts.all) (cb as unknown as (e: null, l: dns.LookupAddress[]) => void)(null, ok);
      else cb(null, ok[0].address, ok[0].family);
    });
  };
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(url, { method: init.method ?? "GET", headers: { "user-agent": "oumua-cloud", ...init.headers, ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}) }, lookup, signal: init.signal, agent: false }, (res) => {
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BODY) { req.destroy(); reject(new Error("the response is larger than 10 MB")); } else chunks.push(c); });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(init.body);
  });
}

/** `ownAddresses`: this server's own public addresses, refused as well. */
export async function safeFetch(input: string, init: Init = {}, ownAddresses: string[] = []): Promise<{ status: number; ok: boolean; text(): Promise<string> }> {
  const own = new Set(ownAddresses);
  let url = new URL(input), opts = init;
  for (let hop = 0; ; hop++) {
    const r = await once(url, opts, own);
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
      if (hop >= 5) throw new Error("too many redirects");
      const next = new URL(r.headers.location, url);
      if (next.origin !== url.origin) opts = { ...opts, headers: Object.fromEntries(Object.entries(opts.headers ?? {}).filter(([k]) => /^(content-type|accept)$/i.test(k))) }; // never forward keys to another site
      if (r.status === 303 || (r.status < 303 && opts.method === "POST")) opts = { ...opts, method: "GET", body: undefined };
      url = next;
      continue;
    }
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => r.body.toString("utf8") };
  }
}
