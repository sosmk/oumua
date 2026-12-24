// Consistent online backup of the platform database (safe while the server runs).
// Usage: npm run backup [-- <destination folder>]     Restore: stop the server, copy the backup over OUMUA_DB_PATH.
import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = process.env.OUMUA_DB_PATH ?? path.join(ROOT, "data", "oumua.db");
if (!fs.existsSync(db)) { console.error(`no database at ${db} (set OUMUA_DB_PATH)`); process.exit(1); }
const dir = process.argv[2] ?? path.join(ROOT, "backups");
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `oumua-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
const conn = new DatabaseSync(db);
conn.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
conn.close();
const check = new DatabaseSync(out);
const integrity = check.prepare("PRAGMA integrity_check").get();
const version = check.prepare("SELECT MAX(version) AS v FROM schema_migrations").get();
check.close();
if (integrity.integrity_check !== "ok") { console.error(`backup failed the integrity check: ${JSON.stringify(integrity)}`); process.exit(1); }
console.log(`backup written: ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB, schema v${version.v}, integrity ok)`);
// keep the newest 14 backups in this folder
const old = fs.readdirSync(dir).filter((f) => /^oumua-.*\.db$/.test(f)).sort().slice(0, -14);
for (const f of old) fs.rmSync(path.join(dir, f));
if (old.length) console.log(`removed ${old.length} older backup(s)`);
