// OUMUA package archives: deterministic, gzip-compressed JSON of text files. No scripts, no binaries,
// no symlinks — packages cannot execute anything when installed.
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

export const ARCHIVE_FORMAT = "oumua-pkg@1";
export const MAX_ARCHIVE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 500;
const ALLOWED = /^(?:[\w-]+\/)*[\w.-]+\.(oum|md|toml|json|txt)$|^LICENSE(?:\.\w+)?$|^README(?:\.\w+)?$/;

export class ArchiveError extends Error {}

export function safePackagePath(p: string): boolean {
  return p.length <= 200 && !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === "" || s === "." || s === ".." || s.startsWith(".")) && ALLOWED.test(p);
}

export function pack(files: Record<string, string>): Buffer {
  const entries = Object.keys(files).sort();
  if (entries.length > MAX_FILES) throw new ArchiveError(`packages are limited to ${MAX_FILES} files`);
  for (const p of entries) if (!safePackagePath(p)) throw new ArchiveError(`file '${p}' cannot be published (only .oum, .md, .toml, .json, .txt, README and LICENSE files)`);
  const sorted: Record<string, string> = {};
  for (const p of entries) sorted[p] = files[p];
  const buf = gzipSync(Buffer.from(JSON.stringify({ format: ARCHIVE_FORMAT, files: sorted }), "utf8"), { level: 9, mtime: 0 } as never);
  if (buf.length > MAX_ARCHIVE_BYTES) throw new ArchiveError(`package archive exceeds ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB`);
  return buf;
}

export function unpack(buf: Buffer): Record<string, string> {
  if (buf.length > MAX_ARCHIVE_BYTES) throw new ArchiveError("archive too large");
  let json: unknown;
  try { json = JSON.parse(gunzipSync(buf, { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8")); } catch { throw new ArchiveError("archive is corrupt or not an OUMUA package"); }
  const j = json as { format?: unknown; files?: unknown };
  if (j.format !== ARCHIVE_FORMAT || !j.files || typeof j.files !== "object") throw new ArchiveError("unsupported archive format");
  const files = j.files as Record<string, unknown>;
  if (Object.keys(files).length > MAX_FILES) throw new ArchiveError("too many files in archive");
  for (const [p, c] of Object.entries(files)) {
    if (!safePackagePath(p)) throw new ArchiveError(`unsafe path in archive: '${p}'`);
    if (typeof c !== "string") throw new ArchiveError(`file '${p}' is not text`);
    if (c.includes("\u0000")) throw new ArchiveError(`file '${p}' contains binary data`);
  }
  return files as Record<string, string>;
}

/** Subresource-integrity style digest. */
export function integrityOf(buf: Buffer): string { return "sha256-" + createHash("sha256").update(buf).digest("base64"); }
