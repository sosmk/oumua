// Builds the Developer Hub content: copies the guides (docs/site) and the reference docs into
// web/hub/docs/content and writes nav.json and search.json. Run by `npm run build`.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "web", "hub", "docs", "content");
const NAV = [
  { section: "Getting started", items: [["getting-started/what-is-oumua", "What is OUMUA?"], ["getting-started/install", "Install"], ["getting-started/first-program", "Your first program"], ["getting-started/project-structure", "Project structure"], ["getting-started/running", "Running programs"], ["getting-started/studio", "Using Studio"], ["getting-started/cli", "Using the CLI"], ["getting-started/troubleshooting", "Troubleshooting"], ["getting-started/example-projects", "Example projects"], ["examples", "Examples"]] },
  { section: "Language", items: [["language/tour", "Language tour"], ["language/syntax", "Syntax"], ["language/variables", "Variables"], ["language/types", "Types and inference"], ["language/operators", "Operators"], ["language/control-flow", "Conditions and loops"], ["language/functions", "Functions and lambdas"], ["language/collections", "Collections"], ["language/errors", "Errors and optionals"], ["language/pattern-matching", "Pattern matching"]] },
  { section: "Advanced", items: [["advanced/classes", "Classes and interfaces"], ["advanced/generics", "Generics"], ["advanced/modules", "Modules"], ["advanced/async", "Async and tasks"], ["advanced/stdlib", "Standard library tour"], ["advanced/json", "JSON"], ["advanced/http", "HTTP"], ["advanced/filesystem", "Files"], ["advanced/testing", "Testing"], ["advanced/debugging", "Debugging"], ["advanced/profiling", "Profiling"], ["advanced/core", "Put Oumua in anything"], ["advanced/demos", "How the demos work"]] },
  { section: "AI", items: [["ai/overview", "Architecture"], ["ai/tasks", "Tasks"], ["ai/agents", "Agents"], ["ai/tools", "Tools"], ["ai/permissions", "Permissions and approval"], ["ai/structured-outputs", "Structured outputs"], ["ai/providers", "Providers and configuration"], ["ai/limits", "Retries, timeouts, spending limits"], ["ai/usage-audit", "Usage and audit"], ["ai/security", "AI security"], ["ai/testing", "Testing AI code"], ["reference/ai", "AI guide (practical)"]] },
  { section: "Platform", items: [["platform/studio", "Studio"], ["platform/studio-desktop", "Studio Desktop"], ["platform/packages", "Package manager"], ["platform/marketplace", "Marketplace"], ["platform/playground", "Playground"], ["platform/cloud", "Cloud"], ["platform/deployments", "Deployments"], ["platform/workflows", "Workflows and scheduling"], ["platform/secrets", "Secrets and environment"], ["platform/storage", "Storage"], ["platform/monitoring", "Monitoring"], ["platform/accounts", "Accounts, orgs and API keys"], ["platform/billing", "Plans and billing"]] },
  { section: "Reference", items: [["reference/cli", "CLI"], ["reference/api", "HTTP API"], ["reference/config", "Configuration and environment"], ["reference/manifest", "Project and package manifests"], ["reference/errors", "Error codes"], ["reference/diagnostics", "Diagnostic codes (full list)"], ["reference/spec", "Language specification"], ["reference/stdlib", "Standard library"], ["reference/compiler", "Compiler and runtime"], ["reference/deployment", "Deployment configuration"], ["reference/security", "Security"], ["reference/compatibility", "Compatibility"], ["reference/upgrade", "Upgrade guide"], ["reference/roadmap", "Roadmap"], ["reference/limitations", "Known limitations"]] },
  { section: "Project", items: [["changelog", "Changelog"], ["downloads", "Downloads"], ["faq", "FAQ"], ["community", "Community and contact"], ["community/contributing", "Contributing"], ["legal/terms", "Terms (draft)"], ["legal/privacy", "Privacy (draft)"]] },
];
const SOURCES = { "reference/spec": "docs/SPEC.md", "reference/stdlib": "docs/STDLIB.md", "reference/diagnostics": "docs/DIAGNOSTICS.md", "reference/ai": "docs/AI.md", "reference/api": "docs/API.md", "reference/security": "docs/SECURITY.md", "reference/deployment": "docs/DEPLOYMENT.md", "reference/roadmap": "docs/ROADMAP.md", "reference/limitations": "docs/KNOWN_LIMITATIONS.md", community: "docs/site/community/index.md", changelog: "CHANGELOG.md" };
// Old addresses keep working (links in emails, other sites and earlier releases).
const ALIASES = { "getting-started": "getting-started/what-is-oumua", installation: "getting-started/install", "guides/language-tour": "language/tour", "guides/studio": "platform/studio", "guides/playground": "platform/playground", "guides/packages": "platform/packages", "guides/cloud": "platform/cloud", "guides/compiler-runtime": "reference/compiler", "guides/tutorials": "getting-started/example-projects" };

fs.rmSync(OUT, { recursive: true, force: true });
const search = [];
for (const { items } of NAV) for (const [p, title] of items) {
  const src = path.join(ROOT, SOURCES[p] ?? `docs/site/${p}.md`);
  if (!fs.existsSync(src)) throw new Error(`missing doc source ${src}`);
  const md = fs.readFileSync(src, "utf8");
  fs.mkdirSync(path.dirname(path.join(OUT, `${p}.md`)), { recursive: true });
  fs.writeFileSync(path.join(OUT, `${p}.md`), md);
  search.push({ path: p, title, headings: [...md.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1].replace(/`/g, "")), text: md.replace(/```[\s\S]*?```/g, " ").replace(/[#*`|>\[\]()_-]+/g, " ").replace(/\s+/g, " ").toLowerCase().slice(0, 40_000) });
}
fs.writeFileSync(path.join(OUT, "nav.json"), JSON.stringify(NAV));
fs.writeFileSync(path.join(OUT, "aliases.json"), JSON.stringify(ALIASES));
for (const [from, to] of Object.entries(ALIASES)) if (!search.some((x) => x.path === to)) throw new Error(`alias ${from} points to missing page ${to}`);
fs.writeFileSync(path.join(OUT, "search.json"), JSON.stringify(search));
console.log(`built ${search.length} doc pages into web/hub/docs/content`);
