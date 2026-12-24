import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, signUp, startPlatform, TestServer } from "./platform-helpers.js";
import { startFakeSmtp, FakeSmtp } from "./fake-smtp.js";
import { sendSmtp, buildMime, SmtpError } from "../platform/smtp.js";
import { renderHtml } from "../platform/mail.js";

const decodeParts = (data: string) => [...data.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)(?:\r\n--|$)/g)].map((m) => Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8"));

describe("SMTP client", () => {
  let smtp: FakeSmtp;
  before(async () => { smtp = await startFakeSmtp({ starttls: true, user: "mailer", pass: "s3cret-pass" }); });
  after(() => smtp.close());

  it("upgrades with STARTTLS, authenticates and delivers a multipart message", async () => {
    await sendSmtp({ host: "127.0.0.1", port: smtp.port, secure: false, requireTls: true, user: "mailer", pass: "s3cret-pass", caFile: smtp.caFile }, { from: "OUMUA <no-reply@oumua.test>", to: "dev@example.com", subject: "Héllo ✓", text: "Line one\n.leading dot", html: "<p>hi</p>" });
    const m = smtp.received.at(-1)!;
    assert.equal(m.tls, true);
    assert.equal(m.authUser, "mailer");
    assert.equal(m.from, "no-reply@oumua.test");
    assert.match(m.data, /Subject: =\?UTF-8\?B\?/);
    assert.match(m.data, /multipart\/alternative/);
    const [text, html] = decodeParts(m.data);
    assert.equal(text, "Line one\n.leading dot");
    assert.equal(html, "<p>hi</p>");
  });

  it("refuses to authenticate over an unverified certificate", async () => {
    await assert.rejects(sendSmtp({ host: "127.0.0.1", port: smtp.port, secure: false, requireTls: true, user: "mailer", pass: "s3cret-pass" }, { from: "a@b.test", to: "c@d.test", subject: "x", text: "x" }), /certificate|self.signed/i);
  });

  it("reports wrong credentials and permanent recipient failures as permanent errors", async () => {
    await assert.rejects(sendSmtp({ host: "127.0.0.1", port: smtp.port, secure: false, requireTls: true, user: "mailer", pass: "nope", caFile: smtp.caFile }, { from: "a@b.test", to: "c@d.test", subject: "x", text: "x" }), (e: SmtpError) => e.code === 535 && e.permanent);
    await assert.rejects(sendSmtp({ host: "127.0.0.1", port: smtp.port, secure: false, requireTls: true, user: "mailer", pass: "s3cret-pass", caFile: smtp.caFile }, { from: "a@b.test", to: "bounce@d.test", subject: "x", text: "x" }), (e: SmtpError) => e.code === 550 && e.permanent);
  });

  it("refuses to send without TLS unless explicitly allowed", async () => {
    const plain = await startFakeSmtp({});
    try {
      await assert.rejects(sendSmtp({ host: "127.0.0.1", port: plain.port, secure: false, requireTls: true }, { from: "a@b.test", to: "c@d.test", subject: "x", text: "x" }), /does not offer TLS/);
      await sendSmtp({ host: "127.0.0.1", port: plain.port, secure: false, requireTls: false }, { from: "a@b.test", to: "c@d.test", subject: "x", text: "x" });
      assert.equal(plain.received.length, 1);
    } finally { await plain.close(); }
  });

  it("rejects header injection", () => {
    assert.throws(() => buildMime({ from: "a@b.test", to: "c@d.test\r\nBcc: x@y.test", subject: "x", text: "x" }, "b.test"));
  });

  it("renders a responsive branded HTML template with escaped content", () => {
    const html = renderHtml("Verify <you>", "Hello <b>\n\nVerify email: https://oumua.test/verify?token=abc", "footer");
    assert.match(html, /max-width:560px/);
    assert.match(html, /Verify &lt;you&gt;/);
    assert.match(html, /href="https:\/\/oumua.test\/verify\?token=abc"[^>]*>Verify email</);
    assert.ok(!html.includes("<b>"));
  });
});

describe("mail delivery service", () => {
  let s: TestServer, smtp: FakeSmtp, owner: Client;
  before(async () => {
    smtp = await startFakeSmtp({ starttls: true, user: "mailer", pass: "s3cret-pass" });
    const env: Record<string, string> = { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_USER: "mailer", SMTP_PASS: "s3cret-pass", SMTP_CA_FILE: smtp.caFile, MAIL_FROM: "OUMUA <no-reply@oumua.test>" };
    s = await startPlatform({ bootstrapOwnerEmail: "own@example.com", env: (n) => env[n] ?? process.env[n], mailWorker: false });
    owner = await signUp(s, "own");
  });
  after(async () => { await s.close(); await smtp.close(); });
  const db = () => s.platform.app.db;

  it("delivers verification email through SMTP and marks it sent", async () => {
    await new Client(s.base).post("/api/auth/register", { email: "new@example.com", username: "newbie", password: "correct-horse-battery" });
    await s.platform.mail.tick();
    const row = db().get<{ status: string; kind: string; attempts: number }>("SELECT status, kind, attempts FROM outbox WHERE to_email = 'new@example.com'")!;
    assert.deepEqual({ ...row }, { status: "sent", kind: "verification", attempts: 1 });
    const m = smtp.received.find((x) => x.to === "new@example.com")!;
    const [text, html] = decodeParts(m.data);
    assert.match(text, /\/verify\?token=/);
    assert.match(html, />Verify email</);
    assert.equal(m.tls, true);
  });

  it("retries temporary failures with backoff, then delivers", async () => {
    smtp.failNext = 1;
    s.platform.app.sendMail("retry@example.com", "Retry me", "body", { kind: "security" });
    await s.platform.mail.tick();
    let row = db().get<{ status: string; attempts: number; next_attempt_at: string; error: string }>("SELECT status, attempts, next_attempt_at, error FROM outbox WHERE to_email = 'retry@example.com'")!;
    assert.equal(row.status, "pending");
    assert.equal(row.attempts, 1);
    assert.match(row.error, /451/);
    assert.ok(Date.parse(row.next_attempt_at) > Date.now() + 30_000);
    await s.platform.mail.tick();
    assert.equal(db().get<{ status: string }>("SELECT status FROM outbox WHERE to_email = 'retry@example.com'")!.status, "pending", "not due yet");
    db().run("UPDATE outbox SET next_attempt_at = ? WHERE to_email = 'retry@example.com'", new Date(Date.now() - 1000).toISOString());
    await s.platform.mail.tick();
    row = db().get("SELECT status, attempts FROM outbox WHERE to_email = 'retry@example.com'") as any;
    assert.equal(row.status, "sent");
    assert.equal(row.attempts, 2);
  });

  it("hard bounces fail immediately and suppress the address", async () => {
    s.platform.app.sendMail("bounce@example.com", "Hello", "body");
    await s.platform.mail.tick();
    assert.equal(db().get<{ status: string }>("SELECT status FROM outbox WHERE to_email = 'bounce@example.com'")!.status, "failed");
    assert.ok(db().get("SELECT 1 FROM mail_suppressions WHERE email = 'bounce@example.com'"));
    s.platform.app.sendMail("bounce@example.com", "Again", "body");
    await s.platform.mail.tick();
    assert.equal(db().get<{ status: string }>("SELECT status FROM outbox WHERE subject = 'Again'")!.status, "suppressed");
    assert.equal((await owner.del("/api/admin/mail/suppressions/bounce@example.com")).status, 200);
  });

  it("sends security notifications for password changes", async () => {
    const c = await signUp(s, "secure");
    assert.equal((await c.post("/api/auth/password", { current: "correct-horse-battery", next: "even-better-horse-42" })).status, 200);
    await s.platform.mail.tick();
    assert.ok(smtp.received.some((m) => m.to === "secure@example.com" && /password was changed/i.test(Buffer.from(/Subject: (.*)/.exec(m.data)![1]).toString())));
  });

  it("announcements reach only opted-in users, need explicit confirmation, and unsubscribe works", async () => {
    const yes = await signUp(s, "optin");
    await signUp(s, "optout");
    assert.equal((await yes.patch("/api/account", { notify: { product: true } })).status, 200);
    const dry = await owner.post("/api/admin/mail/announcement", { subject: "OUMUA 1.0 is here", body: "We shipped a big release. Read the notes." });
    assert.equal(dry.data.sent, false);
    assert.equal(dry.data.recipients, 1);
    assert.equal(db().get<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE kind = 'announcement'")!.n, 0);
    const go = await owner.post("/api/admin/mail/announcement", { subject: "OUMUA 1.0 is here", body: "We shipped a big release. Read the notes.", confirmRecipients: 1 });
    assert.equal(go.data.sent, true);
    await s.platform.mail.tick();
    const m = smtp.received.find((x) => x.to === "optin@example.com" && /List-Unsubscribe:/.test(x.data))!;
    assert.ok(m, "announcement delivered with List-Unsubscribe");
    assert.ok(!smtp.received.some((x) => x.to === "optout@example.com" && /List-Unsubscribe/.test(x.data)));
    const link = /<(http:\/\/test\.local\/unsubscribe\/\?u=[^>]+)>/.exec(m.data)![1];
    const u = new URL(link);
    assert.equal((await new Client(s.base).post("/api/mail/unsubscribe", { u: u.searchParams.get("u"), t: "forged" })).status, 400);
    assert.equal((await new Client(s.base).post("/api/mail/unsubscribe", { u: u.searchParams.get("u"), t: u.searchParams.get("t") })).status, 200);
    assert.equal((await yes.get("/api/auth/me")).data.user.notify.product, false);
    assert.equal((await owner.post("/api/admin/mail/announcement", { subject: "Second", body: "Another announcement body" })).data.recipients, 0);
  });

  it("admin mail overview reflects real delivery state without exposing credentials", async () => {
    const r = (await owner.get("/api/admin/mail")).data;
    assert.equal(r.provider.configured, true);
    assert.ok(r.counts.sent >= 4);
    assert.ok(r.counts.failed >= 1);
    assert.ok(!JSON.stringify(r).includes("s3cret-pass"));
    const sys = (await owner.get("/api/admin/system")).data;
    assert.equal(sys.mail.provider, "smtp");
  });
});
