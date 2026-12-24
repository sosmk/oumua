// Minimal, dependency-free SMTP client (RFC 5321) with STARTTLS (RFC 3207), implicit TLS,
// AUTH PLAIN/LOGIN (RFC 4954) and multipart/alternative MIME messages. Used by mail.ts.
import * as net from "node:net";
import * as tls from "node:tls";
import * as fs from "node:fs";
import * as crypto from "node:crypto";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;            // implicit TLS (usually port 465)
  requireTls: boolean;        // refuse to send credentials or mail without TLS (STARTTLS or implicit)
  user?: string;
  pass?: string;
  caFile?: string;            // extra trusted CA (self-hosted relays)
  heloName?: string;
  timeoutMs?: number;
}
export interface MailMessage { from: string; to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }

/** An SMTP reply with a code. `permanent` (5xx) means retrying won't help. */
export class SmtpError extends Error {
  constructor(message: string, readonly code: number) { super(message); }
  get permanent() { return this.code >= 500 && this.code < 600; }
}

const encodeHeader = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`);
const b64lines = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n");

export function buildMime(m: MailMessage, domain: string): string {
  const boundary = `oumua_${crypto.randomBytes(12).toString("hex")}`;
  const headers: Record<string, string> = {
    From: m.from, To: m.to, Subject: encodeHeader(m.subject), Date: new Date().toUTCString(),
    "Message-ID": `<${crypto.randomUUID()}@${domain}>`, "MIME-Version": "1.0", ...(m.headers ?? {}),
  };
  for (const [k, v] of Object.entries(headers)) if (/[\r\n]/.test(k) || /[\r\n]/.test(v)) throw new Error(`invalid header ${k}`);
  const head = Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join("\r\n");
  if (!m.html) return `${head}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64lines(m.text)}`;
  return `${head}\r\nContent-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n` +
    `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64lines(m.text)}` +
    `--${boundary}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64lines(m.html)}` +
    `--${boundary}--\r\n`;
}

const addr = (s: string) => { const m = /<([^>]+)>/.exec(s); const a = (m ? m[1] : s).trim(); if (!/^[^\s<>@]+@[^\s<>@]+$/.test(a)) throw new Error(`invalid address ${s}`); return a; };

export async function sendSmtp(cfg: SmtpConfig, m: MailMessage): Promise<{ response: string }> {
  const timeout = cfg.timeoutMs ?? 20_000;
  const ca = cfg.caFile ? [fs.readFileSync(cfg.caFile)] : undefined;
  let sock: net.Socket = cfg.secure
    ? tls.connect({ host: cfg.host, port: cfg.port, servername: net.isIP(cfg.host) ? undefined : cfg.host, ca: ca ? [...tls.rootCertificates, ...ca] : undefined })
    : net.connect({ host: cfg.host, port: cfg.port });
  let tlsActive = cfg.secure;
  let buf = "";
  let waiter: ((line: { code: number; text: string } | Error) => void) | null = null;
  const pending: ({ code: number; text: string } | Error)[] = [];
  let lines: string[] = [];
  const deliver = (v: { code: number; text: string } | Error) => { if (waiter) { const w = waiter; waiter = null; w(v); } else pending.push(v); };
  const attach = (s: net.Socket) => {
    s.setEncoding("utf8");
    s.setTimeout(timeout, () => { deliver(new SmtpError("SMTP connection timed out", 421)); s.destroy(); });
    s.on("data", (d: string) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        lines.push(line);
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) { deliver({ code: Number(line.slice(0, 3)), text: lines.map((l) => l.slice(4)).join("\n") }); lines = []; }
      }
    });
    s.on("error", (e) => deliver(new SmtpError(`SMTP connection error: ${e.message}`, 421)));
    s.on("close", () => deliver(new SmtpError("SMTP connection closed", 421)));
  };
  attach(sock);
  const reply = () => new Promise<{ code: number; text: string }>((res, rej) => {
    const take = (v: { code: number; text: string } | Error) => (v instanceof Error ? rej(v) : res(v));
    if (pending.length) take(pending.shift()!); else waiter = take;
  });
  const expect = async (ok: number[], what: string) => {
    const r = await reply();
    if (!ok.includes(r.code)) throw new SmtpError(`${what} failed: ${r.code} ${r.text}`, r.code);
    return r;
  };
  const cmd = async (line: string, ok: number[], what = line.split(" ")[0]) => { sock.write(line + "\r\n"); return expect(ok, what); };

  try {
    await expect([220], "greeting");
    const helo = cfg.heloName ?? "oumua.local";
    let ehlo = await cmd(`EHLO ${helo}`, [250], "EHLO");
    if (!tlsActive && /\bSTARTTLS\b/i.test(ehlo.text)) {
      await cmd("STARTTLS", [220]);
      sock.removeAllListeners("data"); sock.removeAllListeners("error"); sock.removeAllListeners("close"); sock.setTimeout(0);
      sock = await new Promise<tls.TLSSocket>((res, rej) => {
        const t = tls.connect({ socket: sock, host: cfg.host, servername: net.isIP(cfg.host) ? undefined : cfg.host, ca: ca ? [...tls.rootCertificates, ...ca] : undefined }, () => res(t));
        t.once("error", rej);
      });
      tlsActive = true;
      buf = ""; lines = [];
      attach(sock);
      ehlo = await cmd(`EHLO ${helo}`, [250], "EHLO");
    }
    if (!tlsActive && cfg.requireTls) throw new SmtpError("the SMTP server does not offer TLS; refusing to send (set SMTP_REQUIRE_TLS=0 only for a trusted local relay)", 530);
    if (cfg.user) {
      if (/AUTH[ =][^\n]*\bPLAIN\b/i.test(ehlo.text)) await cmd(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass ?? ""}`).toString("base64")}`, [235], "AUTH");
      else if (/AUTH[ =][^\n]*\bLOGIN\b/i.test(ehlo.text)) {
        await cmd("AUTH LOGIN", [334], "AUTH");
        await cmd(Buffer.from(cfg.user).toString("base64"), [334], "AUTH");
        await cmd(Buffer.from(cfg.pass ?? "").toString("base64"), [235], "AUTH");
      } else throw new SmtpError("the SMTP server offers no supported AUTH method", 504);
    }
    await cmd(`MAIL FROM:<${addr(m.from)}>`, [250], "MAIL FROM");
    await cmd(`RCPT TO:<${addr(m.to)}>`, [250, 251], "RCPT TO");
    await cmd("DATA", [354]);
    const body = buildMime(m, addr(m.from).split("@")[1]).replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    sock.write(body + (body.endsWith("\r\n") ? "" : "\r\n") + ".\r\n");
    const done = await expect([250], "message");
    sock.write("QUIT\r\n");
    return { response: done.text };
  } finally {
    setTimeout(() => sock.destroy(), 50).unref();
  }
}
