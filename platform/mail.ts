// Email delivery: every message is written to the `outbox` table first (durable), then a worker
// sends due messages through the configured provider with retries and exponential backoff.
// Transactional mail (verification, resets, invites, receipts, security notices) always goes out;
// marketing mail (announcements) only to users who opted in, with a signed one-click unsubscribe.
import * as crypto from "node:crypto";
import { App, str } from "./app.js";
import { now } from "./db.js";
import { HttpError } from "./http.js";
import { MailMessage, sendSmtp, SmtpConfig, SmtpError } from "./smtp.js";

export interface MailProvider { name: string; send(m: MailMessage): Promise<{ id: string }> }

export class SmtpProvider implements MailProvider {
  readonly name = "smtp";
  constructor(private cfg: SmtpConfig) {}
  async send(m: MailMessage) { const r = await sendSmtp(this.cfg, m); return { id: r.response.slice(0, 200) }; }
}

export function mailProviderFromEnv(env: (n: string) => string | undefined): { provider: MailProvider | null; from: string; hint: string } {
  const from = env("MAIL_FROM") ?? "";
  const host = env("SMTP_HOST");
  if (!host) return { provider: null, from, hint: "Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM (see docs/SETUP_GUIDE.md → Email)." };
  if (!from) return { provider: null, from, hint: "MAIL_FROM is required (for example: OUMUA <no-reply@your-domain>)." };
  const port = Number(env("SMTP_PORT") ?? 587);
  const secure = env("SMTP_SECURE") ? env("SMTP_SECURE") === "1" : port === 465;
  return {
    provider: new SmtpProvider({ host, port, secure, requireTls: env("SMTP_REQUIRE_TLS") !== "0", user: env("SMTP_USER"), pass: env("SMTP_PASS"), caFile: env("SMTP_CA_FILE"), heloName: env("SMTP_HELO") }),
    from, hint: "",
  };
}

const BACKOFF_MIN = [1, 5, 30, 120, 360];          // minutes between attempts
export const MAX_ATTEMPTS = BACKOFF_MIN.length + 1;

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Responsive, branded HTML version of a plain-text message. Links become buttons/anchors. */
export function renderHtml(subject: string, text: string, footer: string): string {
  let firstLink = true;
  const para = (p: string) => {
    const t = p.trim();
    const only = /^(?:[\w ]+:\s*)?(https?:\/\/\S+)$/.exec(t);
    if (only && firstLink) { firstLink = false; const label = /^([\w ]+):/.exec(t)?.[1] ?? "Open"; return `<p style="margin:24px 0"><a href="${escHtml(only[1])}" style="display:inline-block;background:#7950D8;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">${escHtml(label === "Open" && /verify/.test(only[1]) ? "Verify email" : label)}</a></p><p style="margin:0 0 16px;font-size:12px;color:#A39BAF;word-break:break-all">${escHtml(only[1])}</p>`; }
    return `<p style="margin:0 0 16px">${escHtml(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#A77BFF">${u}</a>`).replace(/\n/g, "<br>")}</p>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#08070D"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#08070D"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#171224;border:1px solid #2A2140;border-radius:14px">
<tr><td style="padding:28px 32px 8px;font:700 15px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;letter-spacing:.32em;color:#F7F4FC">OUMUA</td></tr>
<tr><td style="padding:12px 32px 28px;font:15px/1.6 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#F7F4FC">
<h1 style="font-size:20px;line-height:1.3;margin:0 0 18px">${escHtml(subject)}</h1>${text.split(/\n{2,}/).map(para).join("")}</td></tr></table>
<p style="max-width:560px;font:12px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#6E6680;margin:16px auto 0">${footer}</p>
</td></tr></table></body></html>`;
}

export function registerMail(app: App, env: (n: string) => string | undefined) {
  const { router: r, db } = app;
  const { provider, from, hint } = mailProviderFromEnv(env);

  // Server secret for unsubscribe links, generated once and kept in the DB.
  let secret = db.get<{ value: string }>("SELECT value FROM server_kv WHERE key = 'mail_secret'")?.value;
  if (!secret) { secret = crypto.randomBytes(32).toString("hex"); db.run("INSERT INTO server_kv (key, value) VALUES ('mail_secret', ?)", secret); }
  const unsubToken = (userId: string) => crypto.createHmac("sha256", secret!).update(`unsub:${userId}`).digest("base64url");

  let running = false;
  /** Sends every due message once. Returns how many were attempted. */
  async function tick(): Promise<number> {
    if (!provider || running) return 0;
    running = true;
    try {
      const due = db.all<{ id: string; to_email: string; subject: string; body: string; category: string; attempts: number; user_id: string | null }>(
        "SELECT id, to_email, subject, body, category, attempts, user_id FROM outbox WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY created_at LIMIT 20", now());
      for (const m of due) {
        if (db.get("SELECT 1 FROM mail_suppressions WHERE email = ?", m.to_email)) { db.run("UPDATE outbox SET status = 'suppressed', error = 'address suppressed after a permanent failure' WHERE id = ?", m.id); continue; }
        const marketing = m.category === "marketing";
        const unsub = marketing && m.user_id ? `${app.config.publicUrl}/unsubscribe/?u=${m.user_id}&t=${unsubToken(m.user_id)}` : "";
        const footer = marketing ? `You receive OUMUA product news because you opted in. <a href="${unsub}" style="color:#A77BFF">Unsubscribe</a>.` : "This is a service message about your OUMUA account.";
        const headers: Record<string, string> = marketing && unsub ? { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {};
        try {
          const res = await provider.send({ from, to: m.to_email, subject: m.subject, text: marketing ? `${m.body}\n\nUnsubscribe: ${unsub}` : m.body, html: renderHtml(m.subject, m.body, footer), headers });
          db.run("UPDATE outbox SET status = 'sent', sent_at = ?, attempts = attempts + 1, provider_id = ?, error = NULL WHERE id = ?", now(), res.id, m.id);
        } catch (e) {
          const attempts = m.attempts + 1;
          const permanent = e instanceof SmtpError && e.permanent;
          const msg = (e as Error).message.slice(0, 500);
          if (permanent && /RCPT TO/.test(msg) && /\b55[0-3]\b/.test(msg)) db.run("INSERT OR IGNORE INTO mail_suppressions (email, reason, created_at) VALUES (?, ?, ?)", m.to_email, msg, now());
          if (permanent || attempts >= MAX_ATTEMPTS) db.run("UPDATE outbox SET status = 'failed', attempts = ?, error = ? WHERE id = ?", attempts, msg, m.id);
          else db.run("UPDATE outbox SET attempts = ?, error = ?, next_attempt_at = ? WHERE id = ?", attempts, msg, new Date(Date.now() + BACKOFF_MIN[attempts - 1] * 60_000).toISOString(), m.id);
        }
      }
      return due.length;
    } finally { running = false; }
  }

  let timer: NodeJS.Timeout | undefined;
  const start = (everyMs = 5000) => { if (provider && !timer) { timer = setInterval(() => { void tick().catch((e) => console.error("[oumua-mail]", e)); }, everyMs); timer.unref(); } };
  const stop = () => { if (timer) clearInterval(timer); timer = undefined; };

  // ----- unsubscribe (marketing only; transactional mail can't be turned off) -----
  r.post("/api/mail/unsubscribe", (ctx) => {
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const u = String(b.u ?? ctx.query.get("u") ?? ""), t = String(b.t ?? ctx.query.get("t") ?? "");
    const expected = unsubToken(u);
    if (!u || t.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(expected))) throw new HttpError(400, "this unsubscribe link is invalid");
    const row = db.get<{ notify_json: string }>("SELECT notify_json FROM users WHERE id = ?", u);
    if (!row) throw new HttpError(404, "account not found");
    db.run("UPDATE users SET notify_json = ? WHERE id = ?", JSON.stringify({ ...JSON.parse(row.notify_json), product: false }), u);
    db.run("INSERT INTO activity (actor_id, action, target, meta_json, ip, created_at) VALUES (?, 'mail.unsubscribe', 'product', '{}', ?, ?)", u, ctx.ip, now());
    return { ok: true };
  });

  // ----- administration -----
  r.get("/api/admin/mail", (ctx) => {
    app.requirePermission(ctx, "system.view");
    const c = (st: string) => Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE status = ?", st)!.n);
    return {
      provider: { name: provider?.name ?? "none", configured: !!provider, from: provider ? from : null, hint },
      counts: { pending: c("pending"), sent: c("sent"), failed: c("failed"), suppressedMessages: c("suppressed"), suppressed: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM mail_suppressions")!.n) },
      recent: db.all("SELECT to_email AS \"to\", subject, kind, category, status, attempts, error, created_at AS createdAt, sent_at AS sentAt FROM outbox ORDER BY created_at DESC LIMIT 100"),
    };
  });

  r.post("/api/admin/mail/retry", (ctx) => {
    app.requirePermission(ctx, "system.view");
    const res = db.run("UPDATE outbox SET status = 'pending', attempts = 0, next_attempt_at = NULL WHERE status = 'failed'");
    app.audit(ctx, "admin.mail.retry", "", { count: Number(res.changes) });
    return { ok: true, requeued: Number(res.changes) };
  });

  r.delete("/api/admin/mail/suppressions/:email", (ctx) => {
    app.requirePermission(ctx, "users.support");
    const res = db.run("DELETE FROM mail_suppressions WHERE email = ?", ctx.params.email);
    if (!Number(res.changes)) throw new HttpError(404, "address is not suppressed");
    app.audit(ctx, "admin.mail.unsuppress", ctx.params.email);
    return { ok: true };
  });

  /** Product announcements: opted-in users only; requires explicit confirmation of the recipient count. */
  r.post("/api/admin/mail/announcement", (ctx) => {
    app.requirePermission(ctx, "flags.manage");
    const subject = str(ctx.body, "subject", { min: 3, max: 150 });
    const body = str(ctx.body, "body", { min: 10, max: 20_000 });
    const recipients = db.all<{ id: string; email: string }>("SELECT id, email FROM users WHERE status = 'active' AND email_verified_at IS NOT NULL AND json_extract(notify_json, '$.product') = 1");
    const confirm = (ctx.body as { confirmRecipients?: unknown }).confirmRecipients;
    if (confirm !== recipients.length) return { sent: false, recipients: recipients.length, note: "Nothing was sent. Repeat the request with confirmRecipients set to this number to send." };
    db.tx(() => { for (const u of recipients) app.sendMail(u.email, subject, body, { kind: "announcement", category: "marketing", userId: u.id }); });
    app.audit(ctx, "admin.mail.announcement", subject, { recipients: recipients.length });
    return { sent: true, recipients: recipients.length };
  });

  return { tick, start, stop, configured: !!provider, health: () => ({ provider: provider?.name ?? "none", pending: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending'")!.n), failed: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE status = 'failed'")!.n) }) };
}
