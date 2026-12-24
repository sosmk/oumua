// Passwords, tokens, sessions and API keys.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Db, now } from "./db.js";
import { AuthUser, HttpError } from "./http.js";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scryptAsync(pw: string, salt: Buffer, N: number, r: number, p: number, len: number): Promise<Buffer> {
  return new Promise((res, rej) => scrypt(pw, salt, len, { N, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scryptAsync(pw, Buffer.from(salt, "base64"), Number(N), Number(r), Number(p), expected.length);
  return timingSafeEqual(actual, expected);
}

/** A fixed dummy hash so login timing does not reveal whether an email exists. */
let dummyHash: Promise<string> | undefined;
export function dummyVerify(pw: string) { dummyHash ??= hashPassword("not-a-real-password"); return dummyHash.then((h) => verifyPassword(pw, h)); }

export function validatePassword(pw: unknown, email?: string): string {
  if (typeof pw !== "string" || pw.length < 10) throw new HttpError(400, "password must be at least 10 characters");
  if (pw.length > 256) throw new HttpError(400, "password is too long");
  if (email && pw.toLowerCase() === email.toLowerCase()) throw new HttpError(400, "password must not be your email address");
  return pw;
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export const SESSION_COOKIE = "oumua_session";
const SESSION_DAYS = 30;

export function createSession(db: Db, userId: string, ua: string, ip: string): string {
  const token = newToken();
  const t = now();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.run("INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?, ?)", sha256(token), userId, t, expires, t, ua.slice(0, 200), ip);
  return token;
}

const USER_COLS = "u.id, u.email, u.username, u.platform_role, u.email_verified_at, u.status";

export function userFromSession(db: Db, token: string): { user: AuthUser; sessionId: string } | undefined {
  const id = sha256(token);
  const row = db.get<AuthUser & { expires_at: string; sid: string }>(`SELECT ${USER_COLS}, s.expires_at, s.id AS sid FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`, id);
  if (!row) return undefined;
  if (row.expires_at < now()) { db.run("DELETE FROM sessions WHERE id = ?", id); return undefined; }
  db.run("UPDATE sessions SET last_seen_at = ? WHERE id = ?", now(), id);
  const { expires_at: _e, sid, ...user } = row;
  return { user, sessionId: sid };
}

export function userFromApiKey(db: Db, key: string): AuthUser | undefined {
  if (!key.startsWith("oumua_")) return undefined;
  const row = db.get<AuthUser & { kid: string }>(`SELECT ${USER_COLS}, k.id AS kid FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ? AND k.revoked_at IS NULL`, sha256(key));
  if (!row) return undefined;
  db.run("UPDATE api_keys SET last_used_at = ? WHERE id = ?", now(), row.kid);
  const { kid: _k, ...user } = row;
  return user;
}

export function createApiKey(db: Db, userId: string, name: string): { id: string; key: string; prefix: string } {
  const key = `oumua_${newToken(30)}`;
  const id = crypto.randomUUID();
  const prefix = key.slice(0, 12);
  db.run("INSERT INTO api_keys (id, user_id, name, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, userId, name, prefix, sha256(key), now());
  return { id, key, prefix };
}

/** Single-use emailed token (verification, password reset). Returns the plaintext token to email. */
export function issueAuthToken(db: Db, userId: string, kind: "verify_email" | "reset_password", ttlMs: number): string {
  const token = newToken();
  db.run("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL", now(), userId, kind);
  db.run("INSERT INTO auth_tokens (id, user_id, kind, expires_at) VALUES (?, ?, ?, ?)", sha256(token), userId, kind, new Date(Date.now() + ttlMs).toISOString());
  return token;
}

export function consumeAuthToken(db: Db, token: unknown, kind: "verify_email" | "reset_password"): string {
  if (typeof token !== "string" || !token) throw new HttpError(400, "missing token");
  const row = db.get<{ user_id: string; expires_at: string; used_at: string | null }>("SELECT user_id, expires_at, used_at FROM auth_tokens WHERE id = ? AND kind = ?", sha256(token), kind);
  if (!row || row.used_at || row.expires_at < now()) throw new HttpError(400, "this link is invalid or has expired");
  db.run("UPDATE auth_tokens SET used_at = ? WHERE id = ?", now(), sha256(token));
  return row.user_id;
}
