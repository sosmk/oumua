// Points the website's Studio downloads at a new release: node scripts/site-release.mjs 1.2.0
// Run it after the release is published on GitHub, then deploy website/ again.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const v = process.argv[2], root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!/^\d+\.\d+\.\d+$/.test(v ?? "")) { console.error("usage: node scripts/site-release.mjs 1.2.0"); process.exit(2); }
for (const f of ["website/index.html", "website/docs/content/getting-started/install.md", "docs/site/getting-started/install.md"]) {
  const p = join(root, f), before = readFileSync(p, "utf8"), after = before.replace(/(releases\/download\/v|OUMUA-Studio-)\d+\.\d+\.\d+/g, `$1${v}`);
  writeFileSync(p, after); console.log(`${before === after ? "no change" : "updated"}: ${f}`);
}
