// One-time local setup: checks Node, builds, creates platform/.env with freshly generated secrets.
// Usage: npm run setup        (safe to re-run; never overwrites an existing platform/.env)
import { execSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ok = (m) => console.log(`  ✔ ${m}`), step = (m) => console.log(`\n▸ ${m}`), fail = (m) => { console.error(`\n✖ ${m}`); process.exit(1); };

step("Checking Node.js");
const [maj, min] = process.versions.node.split(".").map(Number);
if (maj < 22 || (maj === 22 && min < 5)) fail(`Node.js 22.5 or newer is required (you have ${process.versions.node}). Download the LTS version from https://nodejs.org`);
ok(`Node.js ${process.versions.node}`);

step("Installing build tools (TypeScript)");
if (!fs.existsSync(path.join(ROOT, "node_modules", "typescript")) && !process.env.OUMUA_SKIP_INSTALL) execSync("npm install --no-audit --no-fund", { cwd: ROOT, stdio: "inherit" });
ok("dependencies present");

step("Building");
execSync("npm run build", { cwd: ROOT, stdio: "inherit" });
ok("build finished");

step("Creating platform/.env");
const envFile = path.join(ROOT, "platform", ".env");
if (fs.existsSync(envFile)) ok("platform/.env already exists — left unchanged");
else {
  let text = fs.readFileSync(path.join(ROOT, "platform", ".env.example"), "utf8");
  text = text.replace(/^OUMUA_SECRETS_KEY=.*$/m, `OUMUA_SECRETS_KEY=${crypto.randomBytes(32).toString("base64")}`);
  fs.writeFileSync(envFile, text, { mode: 0o600 });
  ok("platform/.env created with a new random OUMUA_SECRETS_KEY (keep this file private and backed up)");
}
fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
ok("data/ folder ready");

console.log(`\nDone. Start the platform with:\n\n    npm run platform:dev\n\nthen open http://localhost:8787\n`);
