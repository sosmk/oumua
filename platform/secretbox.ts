// AES-256-GCM sealing for secrets at rest (Cloud app secrets, the desktop app's stored API key).
import * as crypto from "node:crypto";

export class SecretBox {
  private key: Buffer | null;
  constructor(raw: string | undefined) {
    if (!raw) { this.key = null; return; }
    const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    this.key = k.length === 32 ? k : null;
  }
  get available() { return !!this.key; }
  seal(plain: string): string {
    if (!this.key) throw new Error("OUMUA_SECRETS_KEY is not configured");
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", this.key, iv);
    const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${enc.toString("base64")}`;
  }
  open(sealed: string): string {
    if (!this.key) throw new Error("OUMUA_SECRETS_KEY is not configured");
    const [v, iv, tag, data] = sealed.split(":");
    if (v !== "v1") throw new Error("unknown secret format");
    const d = crypto.createDecipheriv("aes-256-gcm", this.key, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  }
}
