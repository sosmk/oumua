// A small but real SMTP server for tests: speaks SMTP over TCP with optional STARTTLS
// (self-signed certificate made with openssl), AUTH PLAIN/LOGIN, permanent and temporary failures.
import * as net from "node:net";
import * as tls from "node:tls";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

export interface Received { from: string; to: string; data: string; tls: boolean; authUser: string | null }
export interface FakeSmtp { port: number; caFile: string; received: Received[]; failNext: number; close(): Promise<void> }

export async function startFakeSmtp(opts: { starttls?: boolean; user?: string; pass?: string } = {}): Promise<FakeSmtp> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oumua-smtp-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem"), "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
  const key = fs.readFileSync(path.join(dir, "key.pem")), cert = fs.readFileSync(path.join(dir, "cert.pem"));
  const state: FakeSmtp = { port: 0, caFile: path.join(dir, "cert.pem"), received: [], failNext: 0, close: async () => {} };
  const sockets = new Set<net.Socket>();

  const server = net.createServer((raw) => {
    sockets.add(raw); raw.on("close", () => sockets.delete(raw));
    let sock: net.Socket = raw, isTls = false, buf = "", from = "", to = "", inData = false, data = "", authUser: string | null = null, authStage: string | null = null, loginUser = "";
    const w = (l: string) => sock.write(l + "\r\n");
    const onLine = (line: string) => {
      if (inData) {
        if (line === ".") { inData = false; state.received.push({ from, to, data: data.replace(/^\.\./gm, "."), tls: isTls, authUser }); data = ""; w("250 2.0.0 OK queued"); }
        else data += line + "\r\n";
        return;
      }
      if (authStage === "login-user") { loginUser = Buffer.from(line, "base64").toString(); authStage = "login-pass"; return w("334 UGFzc3dvcmQ6"); }
      if (authStage === "login-pass") { authStage = null; const p = Buffer.from(line, "base64").toString(); if (loginUser === opts.user && p === opts.pass) { authUser = loginUser; return w("235 Authenticated"); } return w("535 Authentication failed"); }
      const [verb, ...rest] = line.split(" ");
      const arg = rest.join(" ");
      switch (verb.toUpperCase()) {
        case "EHLO": return sock.write(`250-fake.smtp\r\n${opts.starttls && !isTls ? "250-STARTTLS\r\n" : ""}${opts.user ? "250-AUTH PLAIN LOGIN\r\n" : ""}250 8BITMIME\r\n`);
        case "STARTTLS": {
          w("220 Ready to start TLS");
          raw.removeAllListeners("data");
          const t = new tls.TLSSocket(raw, { isServer: true, key, cert });
          sock = t; isTls = true; buf = "";
          t.setEncoding("utf8"); t.on("data", onData); t.on("error", () => {});
          return;
        }
        case "AUTH": {
          const [mech, init] = arg.split(" ");
          if (mech === "PLAIN") { const [, u, p] = Buffer.from(init ?? "", "base64").toString().split("\0"); if (u === opts.user && p === opts.pass) { authUser = u; return w("235 Authenticated"); } return w("535 Authentication failed"); }
          if (mech === "LOGIN") { authStage = "login-user"; return w("334 VXNlcm5hbWU6"); }
          return w("504 Unrecognized auth type");
        }
        case "MAIL": {
          if (opts.user && !authUser) return w("530 Authentication required");
          if (state.failNext > 0) { state.failNext--; return w("451 4.3.0 Temporary failure, try again later"); }
          from = /<([^>]*)>/.exec(arg)?.[1] ?? ""; return w("250 OK");
        }
        case "RCPT": { to = /<([^>]*)>/.exec(arg)?.[1] ?? ""; return /bounce/.test(to) ? w("550 5.1.1 Mailbox does not exist") : w("250 OK"); }
        case "DATA": inData = true; return w("354 End data with <CR><LF>.<CR><LF>");
        case "QUIT": w("221 Bye"); return sock.end();
        default: return w("502 Command not implemented");
      }
    };
    const onData = (d: string) => { buf += d; let i; while ((i = buf.indexOf("\r\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); onLine(l); } };
    raw.setEncoding("utf8");
    raw.on("data", onData);
    raw.on("error", () => {});
    w("220 fake.smtp ESMTP ready");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  state.port = (server.address() as { port: number }).port;
  state.close = () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => { fs.rmSync(dir, { recursive: true, force: true }); r(); }); });
  return state;
}
