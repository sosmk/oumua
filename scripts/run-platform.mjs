// Starts the platform with variables from platform/.env (if present). Usage: npm run platform:dev
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(ROOT, "platform", ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*(?:#.*)?$/.exec(line);
    if (m && m[2] !== "" && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
} else console.warn("platform/.env not found — using defaults (run `npm run setup` first)");
process.env.OUMUA_DB_PATH ??= path.join(ROOT, "data", "oumua.db");
await import(path.join(ROOT, "dist", "platform", "main.js"));
