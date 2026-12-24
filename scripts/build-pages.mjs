#!/usr/bin/env node
// Generates the static website pages (home, product pages, downloads, community, get started) into
// web/hub/. Content lives here so every page shares one layout; code samples are embedded as
// <script type="text/oumua"> blocks and tests/site.test.ts compiles each of them with the real compiler.
// Run: node scripts/build-pages.mjs
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HUB = path.join(ROOT, "web", "hub");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let sampleId = 0;
const sample = (code, label = "") => `<figure class="pg-sample">${label ? `<figcaption>${esc(label)}</figcaption>` : ""}<pre class="o-code" data-sample="${++sampleId}"></pre><script type="text/oumua" data-for="${sampleId}">${code.replace(/<\/script/gi, "<\\/script")}</script></figure>`;
const card = (title, body, link) => `<div class="o-card pg-card"><h3>${title}</h3><p>${body}</p>${link ? `<a href="${link[1]}">${link[0]} →</a>` : ""}</div>`;

const CSS = `
.pg-hero { padding: 80px 0 48px; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 48px; align-items: center; }
.pg-hero h1 { font-size: 54px; line-height: 1.04; margin: 0 0 18px; letter-spacing: -.02em; }
.pg-hero h1 em { font-style: normal; background: linear-gradient(90deg, var(--o-lavender), var(--o-accent)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.pg-eyebrow { color: var(--o-accent); font-weight: 600; letter-spacing: .14em; text-transform: uppercase; font-size: 12px; margin-bottom: 14px; }
.pg-lead { font-size: 18px; color: var(--o-muted); line-height: 1.6; max-width: 36em; }
.pg-cta { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 26px; }
.pg-art { width: 100%; height: auto; filter: drop-shadow(0 30px 60px rgba(121,80,216,.25)); }
.pg-section { padding: 60px 0; border-top: 1px solid var(--o-border); }
.pg-section h2 { font-size: 32px; margin: 0 0 10px; letter-spacing: -.01em; }
.pg-section > p { color: var(--o-muted); max-width: 48em; line-height: 1.6; }
.pg-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 16px; margin-top: 28px; }
.pg-card h3 { margin: 0 0 6px; font-size: 16px; } .pg-card p { margin: 0; color: var(--o-muted); font-size: 14px; line-height: 1.6; } .pg-card a { display: inline-block; margin-top: 10px; font-size: 14px; }
.pg-split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; align-items: start; margin-top: 24px; }
.pg-sample { margin: 0; } .pg-sample pre { margin: 0; font-size: 13px; line-height: 1.6; overflow: auto; box-shadow: var(--o-glow); }
.pg-sample figcaption { font-size: 12px; color: var(--o-subtle); margin-bottom: 6px; font-family: var(--o-mono); }
.pg-steps { counter-reset: s; display: grid; gap: 14px; margin-top: 26px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.pg-steps > div { padding: 18px; border: 1px solid var(--o-border); border-radius: var(--o-radius); background: var(--o-bg-2); }
.pg-steps > div::before { counter-increment: s; content: counter(s); display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--o-primary); font-weight: 700; margin-bottom: 8px; }
.pg-steps p { margin: 4px 0 0; color: var(--o-muted); font-size: 14px; }
.pg-list { line-height: 1.9; color: var(--o-muted); } .pg-list b { color: var(--o-text); }
.pg-note { font-size: 14px; color: var(--o-subtle); }
.pg-term { font-family: var(--o-mono); font-size: 13px; background: var(--o-bg-2); border: 1px solid var(--o-border); border-radius: var(--o-radius); padding: 14px 16px; white-space: pre; overflow: auto; color: var(--o-lavender); }
@media (max-width: 900px) { .pg-hero, .pg-split { grid-template-columns: 1fr; } .pg-hero { padding-top: 40px; } .pg-hero h1 { font-size: 40px; } }`;

const footer = `<footer class="o-footer"><img src="/ds/brand/icon.svg" alt="" width="20" height="20"><span>© OUMUA</span><a href="/product/language/">Language</a><a href="/downloads/">Downloads</a><a href="/docs/">Documentation</a><a href="/learn/">Tutorials</a><a href="/community/">Community</a><a href="/docs/#/changelog">Changelog</a><a href="/docs/#/legal/terms">Terms</a><a href="/docs/#/legal/privacy">Privacy</a></footer>`;
const layout = ({ title, description, active, body, script = "" }) => (lastScript = script, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="/ds/brand/og-image-1200x630.png"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/ds/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/ds/brand/apple-touch-icon.png"><meta name="theme-color" content="#08070D">
<link rel="stylesheet" href="/ds/oumua.css">
<style>${CSS}</style>
</head>
<body data-active="${esc(active)}">
<header id="shell"></header>
<main class="o-container">
${body}
</main>
${footer}
<script type="module" src="/site.js"></script>${script ? `\n<script type="module" src="page.js"></script>` : ""}
</body>
</html>
`);
const hero = ({ eyebrow, title, lead, cta, art = "/ds/brand/illustration-hero.svg", side }) => `<section class="pg-hero"><div><div class="pg-eyebrow">${eyebrow}</div><h1>${title}</h1><p class="pg-lead">${lead}</p><div class="pg-cta">${cta}</div></div>${side ?? `<img class="pg-art" src="${art}" alt="Oumua, the OUMUA mascot, flying through space">`}</section>`;

// ------------------------------------------------------------------ pages
const pages = {};
const scripts = {};
let lastScript = "";
const page = (key, o) => { const html = layout(o); if (o.script) scripts[key] = o.script; return html; };

pages["index.html"] = page("index.html", {
  title: "OUMUA — a programming language with AI built in", active: "home",
  description: "OUMUA is a statically typed programming language with typed AI tasks and agents in the language itself, plus Studio, packages, a Playground and one-command Cloud deploys.",
  body: hero({
    eyebrow: "The OUMUA language",
    title: "One language.<br><em>Infinite possibilities.</em>",
    lead: "OUMUA is a statically typed programming language where AI is part of the language: typed <code>ai task</code>s and tool-using <code>ai agent</code>s with validated output, budgets, permissions and offline tests. It comes with a desktop and web Studio, packages, a Playground and Cloud hosting.",
    cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/get-started/">Get started</a><a class="o-btn o-btn--lg" href="/downloads/">Download Studio</a><a class="o-btn o-btn--ghost o-btn--lg" href="/playground/">Try it in the browser</a>`,
  }) + `
<section class="pg-section"><h2>Write it. Run it. Ship it.</h2>
<p>A complete OUMUA program: a typed data class, a tool the model is allowed to call, an agent with a budget, and exhaustive handling of the result. It runs offline with the built-in mock provider, and with a real model once you configure one.</p>
<div class="pg-split">${sample(`class Ticket {
    let title: String
    let priority: Integer
}

--- Looks up an order. The agent may only call listed tools.
tool function findOrder(id: String) -> String {
    return "order \${id}: shipped yesterday"
}

ai agent support(message: String) -> Ticket {
    instructions: "Triage this customer message: \${message}"
    tools: [findOrder]
    maxSteps: 4
    budgetUsd: 0.02
}

match await support("Order 1042 never arrived") {
    Ok(t) => print("[P\${t.priority}] \${t.title}"),
    Err(e) => print("failed (\${e.kind}): \${e.message}"),
}`, "src/main.oum")}
<div class="o-stack"><div class="o-card pg-card"><h3>Typed results</h3><p>The agent's answer is validated against <code>Ticket</code> and retried if it doesn't fit. Failures come back as <code>Result</code> values you must handle.</p></div>
<div class="o-card pg-card"><h3>Explicit permissions</h3><p>The model can only call the <code>tool function</code>s you list, and sensitive tools can require human approval.</p></div>
<div class="o-card pg-card"><h3>Budgets and limits</h3><p>Spending limits, timeouts and step limits are part of the declaration and enforced by the runtime.</p></div></div></div></section>

<section class="pg-section"><h2>Everything in one place</h2><p>The language ships with the tools to write, share and run it.</p>
<div class="pg-cards">
${card("Language", "Classes, interfaces, generics, pattern matching, optionals and results, async tasks, modules and tests as a language feature.", ["The language", "/product/language/"])}
${card("Studio", "A desktop app for macOS, Windows and Linux and a web IDE: completion, diagnostics, debugger, profiler, terminal, Git and an AI assistant with reviewable diffs.", ["OUMUA Studio", "/product/studio/"])}
${card("AI", "Typed tasks, agents and tools, provider configuration, retries, timeouts, spending limits, usage records and an audit log.", ["AI in OUMUA", "/product/ai/"])}
${card("Packages & Marketplace", "Semantic versions, lockfiles with integrity hashes, and installs that never run code. Discover libraries, agents and templates.", ["Package manager", "/product/packages/"])}
${card("Playground", "Write and run OUMUA in your browser, then share a link or save it as a project.", ["Playground", "/product/playground/"])}
${card("Cloud", "Deploy with one command or one click: health-checked releases, rollbacks, logs, metrics, secrets, storage, workflows and schedules.", ["OUMUA Cloud", "/product/cloud/"])}
</div></section>

<section class="pg-section"><h2>From zero to deployed</h2>
<div class="pg-steps">
<div><b>Create an account</b><p>Free. It unlocks Studio projects, sharing and Cloud.</p></div>
<div><b>Get Studio</b><p><a href="/downloads/">Download</a> the desktop app or open <a href="/studio/">Web Studio</a>.</p></div>
<div><b>Build and run</b><p>Start from a template, run it, debug it, add packages.</p></div>
<div><b>Learn as you go</b><p>28 lessons in the <a href="/learn/">Learning Center</a>, from first program to agents.</p></div>
<div><b>Deploy</b><p>Connect Cloud and deploy. It goes live only after it passes a health check.</p></div>
</div>
<div class="pg-cta"><a class="o-btn o-btn--primary" href="/signin/?mode=register&next=/get-started/">Create a free account</a><a class="o-btn" href="/learn/">Start the first lesson</a></div></section>

<section class="pg-section"><h2>Honest status</h2><p>OUMUA is young. The compiler, VM, standard library, AI runtime, Studio, packages and Cloud are implemented and covered by automated tests, but the ecosystem is small, there are no third-party editor plugins yet, and we haven't published performance benchmarks. <a href="/docs/#/faq">Read the FAQ</a> · <a href="/docs/#/reference/limitations">Known limitations</a></p></section>`,
});

pages["product/language/index.html"] = page("product/language/index.html", {
  title: "The OUMUA language", active: "language",
  description: "A statically typed, compiled language with type inference, classes, interfaces, generics, pattern matching, async tasks, tests and AI built in.",
  body: hero({ eyebrow: "Language", title: "Typed, readable, <em>built for AI-era software.</em>", lead: "OUMUA compiles to bytecode and runs on its own VM. It has static types with inference, no null (optionals instead), errors as values, exhaustive pattern matching, cooperative async tasks and tests in the language.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/learn/">Learn OUMUA</a><a class="o-btn o-btn--lg" href="/docs/#/language/syntax">Syntax reference</a>` }) + `
<section class="pg-section"><h2>The essentials</h2>
<div class="pg-split">${sample(`interface Shape {
    function area() -> Float
}

class Rect implements Shape {
    let w: Float
    let h: Float
    function area() -> Float { return self.w * self.h }
}

class Circle implements Shape {
    let r: Float
    function area() -> Float { return math.pi * self.r * self.r }
}

function describe(s: Shape) -> String {
    let a = s.area()
    return match a > 10.0 {
        true => "large (\${a})",
        false => "small (\${a})",
    }
}

let shapes: List<Shape> = [Rect(2.0, 3.0), Circle(2.0)]
for s in shapes { print(describe(s)) }`, "shapes.oum")}
${sample(`function parsePort(text: String) -> Result<Integer, String> {
    let n = text.parseInteger() ?? -1
    if n <= 0 || n > 65535 { return Err("invalid port: \${text}") }
    return Ok(n)
}

async function fetchCount(n: Integer) -> Integer {
    await sleep(5)
    return n * 2
}

match parsePort("8080") {
    Ok(p) => print("listening on \${p}"),
    Err(e) => print(e),
}
let a = fetchCount(1)
let b = fetchCount(2)
print((await a) + (await b))

test "ports are validated" {
    assert(parsePort("0").isErr(), "0 is not a port")
}`, "errors-and-async.oum")}</div></section>
<section class="pg-section"><h2>What's in the box</h2><div class="pg-cards">
${card("Type system", "Integer, Float, String, Boolean, List, Map, Set, optionals (T?), Result&lt;T, E&gt;, Task&lt;T&gt;, classes, interfaces, generics and function types. Types are inferred where obvious.", ["Types", "/docs/#/language/types"])}
${card("Safety", "Checked integer arithmetic, bounds-checked indexing, no implicit conversions, exhaustive match, immutable bindings by default.", ["Errors and optionals", "/docs/#/language/errors"])}
${card("Standard library", "Strings, collections, math, time, JSON, HTTP, files, environment and testing helpers — with permissions declared in oumua.toml.", ["Standard library", "/docs/#/reference/stdlib"])}
${card("Toolchain", "One CLI: new, run, check, test, fmt, debug, profile, add, install, publish and deploy. A language server powers Studio.", ["CLI reference", "/docs/#/reference/cli"])}
${card("Tests built in", "<code>test \"name\" { … }</code> blocks live next to your code and run with <code>oumua test</code> or the Test button.", ["Testing", "/docs/#/advanced/testing"])}
${card("Specification", "The language specification, compiler and runtime architecture, compatibility policy and error codes are documented.", ["Specification", "/docs/#/reference/spec"])}
</div></section>`,
});

pages["product/studio/index.html"] = page("product/studio/index.html", {
  title: "OUMUA Studio — desktop and web IDE", active: "studio-product",
  description: "OUMUA Studio for macOS, Windows and Linux, and in the browser: editor, completion, diagnostics, debugger, profiler, terminal, Git, packages, Cloud and an AI assistant.",
  body: hero({ eyebrow: "Studio", title: "An IDE that <em>knows your language.</em>", lead: "OUMUA Studio runs the real OUMUA compiler for every keystroke. Use the desktop app — your projects are folders on your computer and everything works offline — or Web Studio in any modern browser.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/downloads/">Download Studio</a><a class="o-btn o-btn--lg" href="/studio/">Open Web Studio</a>`, art: "/ds/brand/illustration-focus.svg" }) + `
<section class="pg-section"><h2>Editor and language intelligence</h2><div class="pg-cards">
${card("Completion and hover", "Context-aware completion, signature help and hover documentation from the same language service the compiler uses.", null)}
${card("Diagnostics as you type", "Type errors and warnings appear inline and in the Problems panel with error codes you can look up.", ["Error codes", "/docs/#/reference/errors"])}
${card("Navigate and refactor", "Go to definition, find references, rename across files, document outline, formatting and project-wide search and replace.", null)}
${card("Tabs, explorer and palette", "File tree with create, rename and delete, editor tabs, keyboard shortcuts and a command palette for everything.", ["Shortcuts", "/docs/#/platform/studio"])}
</div></section>
<section class="pg-section"><h2>Run, debug, profile</h2><div class="pg-cards">
${card("Run and test", "Run programs and test suites in isolated processes with time and memory limits. Output streams live.", null)}
${card("Debugger", "Breakpoints, step over/into/out, call stack and variables, on real bytecode.", ["Debugging", "/docs/#/advanced/debugging"])}
${card("Profiler", "Per-function time and call counts so you can see where a program spends its time.", ["Profiling", "/docs/#/advanced/profiling"])}
${card("Integrated terminal (desktop)", "A shell in your project folder for the oumua CLI, git and your own tools. Line-based: full-screen terminal programs aren't supported yet.", null)}
</div></section>
<section class="pg-section"><h2>Connected when you want it</h2><div class="pg-cards">
${card("AI assistant", "Explain, fix, write tests, document, refactor and review. Every edit is shown as a diff you approve before it touches a file.", ["AI assistant", "/docs/#/ai/overview"])}
${card("Packages", "Add Marketplace packages; Studio updates oumua.toml and a verified oumua.lock.", ["Package manager", "/product/packages/"])}
${card("Cloud", "Deploy, read logs, manage environment variables, secrets and workflows, and roll back — from the editor.", ["Cloud", "/product/cloud/"])}
${card("Git and sync (desktop)", "Status, diffs, commit, branches, pull and push with your existing git setup, and explicit push/pull sync with your OUMUA account with conflict detection.", null)}
</div></section>
<section class="pg-section"><h2>Desktop or web?</h2><p>Both use the same editor and compiler. The desktop app keeps projects on your disk and works offline; Web Studio keeps projects in your account and needs no install. You can move a project between them with sync or export/import.</p><p class="pg-note">Installer availability for each operating system is listed on the <a href="/downloads/">downloads page</a>; only builds that have been published appear there.</p></section>`,
});

pages["product/ai/index.html"] = page("product/ai/index.html", {
  title: "AI in OUMUA — typed tasks, agents and tools", active: "ai",
  description: "OUMUA makes AI calls language constructs: typed outputs, tool permissions, approvals, budgets, retries, timeouts, usage records and offline tests.",
  body: hero({ eyebrow: "AI", title: "AI calls you can <em>type-check, test and trust.</em>", lead: "In OUMUA, an AI call is a declaration with a typed result, explicit tools, limits and a provider. The runtime validates every response, enforces budgets and permissions, records usage and keeps an audit log.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/learn/">AI lessons</a><a class="o-btn o-btn--lg" href="/docs/#/ai/overview">AI documentation</a>` }) + `
<section class="pg-section"><h2>Tasks, agents and tools</h2><div class="pg-split">${sample(`class Review {
    let sentiment: String
    let score: Integer
    let summary: String
}

ai task classify(text: String) -> Review {
    instructions: "Classify this product review: \${text}"
    retries: 2
    timeoutMs: 20000
}

match await classify("Arrived quickly and works perfectly.") {
    Ok(r) => print("\${r.sentiment} (\${r.score}): \${r.summary}"),
    Err(e) => print("AI error \${e.kind}: \${e.message}"),
}`, "task.oum")}
${sample(`tool function weather(city: String) -> String {
    return "\${city}: 18°C, light rain"
}

ai agent planner(goal: String) -> List<String> {
    instructions: "Plan the day for: \${goal}"
    tools: [weather]
    maxSteps: 5
    budgetUsd: 0.05
}

match await planner("a walking tour of Lisbon") {
    Ok(steps) => print("plan: \${steps}"),
    Err(e) => print("planner failed: \${e.kind}"),
}`, "agent.oum")}</div></section>
<section class="pg-section"><h2>Built for production concerns</h2><div class="pg-cards">
${card("Structured output", "Responses are validated against the declared type and retried when they don't fit.", ["Structured outputs", "/docs/#/ai/structured-outputs"])}
${card("Permissions and approval", "Agents can only use listed tools; tools can require a human to approve each call.", ["Permissions", "/docs/#/ai/permissions"])}
${card("Providers", "Anthropic, OpenAI, Ollama (local models) and an offline mock. Keys stay in environment variables, never in code.", ["Providers", "/docs/#/ai/providers"])}
${card("Retries, timeouts, budgets", "Per-declaration retries and timeouts, per-call and per-run spending limits.", ["Limits", "/docs/#/ai/limits"])}
${card("Usage and audit", "Token and cost records for every call and an audit trail of tool use.", ["Usage and audit", "/docs/#/ai/usage-audit"])}
${card("Offline tests", "Fixtures script model responses so AI code runs in tests and CI without a network.", ["Testing AI", "/docs/#/ai/testing"])}
</div></section>`,
});

pages["product/marketplace/index.html"] = page("product/marketplace/index.html", {
  title: "OUMUA Marketplace", active: "marketplace",
  description: "Discover OUMUA libraries, AI agents, tools and templates, with ratings, reviews and verified creators.",
  body: hero({ eyebrow: "Marketplace", title: "Libraries, agents and templates, <em>ready to add.</em>", lead: "The Marketplace is where OUMUA packages are published and discovered. Every listing shows its versions, dependencies, license, downloads and reviews, and installs come with integrity hashes.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/marketplace/">Browse the Marketplace</a><a class="o-btn o-btn--lg" href="/docs/#/platform/marketplace">Publishing guide</a>` }) + `
<section class="pg-section"><h2>For users and creators</h2><div class="pg-cards">
${card("Search and categories", "Find libraries, AI agents, tools, templates and integrations by keyword, category and popularity.", null)}
${card("Trust signals", "Version history, deprecation and yank status, verified creator badges, ratings and moderated reviews.", null)}
${card("One-step install", "Add a package from Studio or with <code>oumua add</code>. Installing never runs package code.", ["Package manager", "/product/packages/"])}
${card("Publish", "Publish with <code>oumua publish</code> after verifying your email. Packages are checked for size, structure and manifest problems.", ["Publishing", "/docs/#/platform/marketplace"])}
</div><p class="pg-note">Paid listings and creator payouts are not enabled. They will only be switched on once payout infrastructure, eligibility checks, accounting and compliance are in place; see the <a href="/docs/#/platform/billing">billing documentation</a>.</p></section>`,
});

pages["product/playground/index.html"] = page("product/playground/index.html", {
  title: "OUMUA Playground", active: "playground",
  description: "Write and run OUMUA in your browser, with examples, sharing links and one-click save to a Studio project.",
  body: hero({ eyebrow: "Playground", title: "OUMUA in your browser, <em>in seconds.</em>", lead: "Pick an example or write your own program, run it, and share a link. When it grows, save it as a Studio project.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/playground/">Open the Playground</a><a class="o-btn o-btn--lg" href="/docs/#/platform/playground">How it works</a>` }) + `
<section class="pg-section"><h2>What you can do</h2><div class="pg-cards">
${card("Examples", "Start from curated examples covering the language, collections, errors, async and AI.", null)}
${card("Real compiler", "Diagnostics come from the same compiler the CLI uses, and programs run in an isolated process with time and memory limits.", null)}
${card("Share", "Create a link to a snapshot of your program; anyone with the link can open and fork it.", null)}
${card("Save to Studio", "Turn a Playground program into a project with files, tests and packages.", null)}
</div><p class="pg-note">Running code requires a free account. Anonymous execution stays switched off until the sandbox has had an independent security review.</p></section>`,
});

pages["product/cloud/index.html"] = page("product/cloud/index.html", {
  title: "OUMUA Cloud", active: "cloud-product",
  description: "Deploy OUMUA apps with one command: health-checked releases, rollbacks, logs, metrics, secrets, storage, domains, workflows and schedules.",
  body: hero({ eyebrow: "Cloud", title: "Deploy with <em>one command.</em>", lead: "An OUMUA Cloud app is a program with a <code>handle(req)</code> function. Deploy it from the CLI or Studio; a new release only receives traffic after it starts and passes a health check.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/cloud/">Open Cloud</a><a class="o-btn o-btn--lg" href="/docs/#/platform/cloud">Cloud documentation</a>` }) + `
<section class="pg-section"><h2>An app is a function</h2><div class="pg-split">${sample(`async function handle(req: HttpRequest) -> HttpResponse {
    let previous = await store.get("visits")
    let n = match previous {
        Ok(Some(v)) => (v.parseInteger() ?? 0) + 1,
        _ => 1,
    }
    let saved = await store.set("visits", "\${n}")
    return HttpResponse(200, {"content-type": "text/plain"}, "Hello from \${req.path} (visit \${n})")
}`, "src/main.oum")}
<div class="pg-term">$ oumua deploy hello-cloud
Deploying hello-cloud v1 from upload
Compiling and starting in an isolated process
Health check passed
✔ v1 is live</div></div></section>
<section class="pg-section"><h2>Operations included</h2><div class="pg-cards">
${card("Releases and rollbacks", "Every deploy is a numbered release with a build log. Roll back to any release that ran successfully.", ["Deployments", "/docs/#/platform/deployments"])}
${card("Logs and metrics", "Request counts, latency, errors and memory per minute, and searchable logs.", ["Monitoring", "/docs/#/platform/monitoring"])}
${card("Secrets and environment", "Environment variables and encrypted secrets, available to your app at runtime.", ["Secrets", "/docs/#/platform/secrets"])}
${card("Storage", "A key-value store per app through the <code>store</code> API.", ["Storage", "/docs/#/platform/storage"])}
${card("Workflows and schedules", "Multi-step workflows with conditions and retries, triggered manually, by API or on a cron schedule.", ["Workflows", "/docs/#/platform/workflows"])}
${card("Custom domains", "Point a domain at your app after verifying ownership with a DNS record.", null)}
</div><p class="pg-note">Each app runs in its own sandboxed process. The operator of an OUMUA Cloud server chooses the isolation level (Linux namespaces or containers); see <a href="/docs/#/reference/security">security</a>.</p></section>`,
});

pages["product/packages/index.html"] = page("product/packages/index.html", {
  title: "OUMUA package manager", active: "marketplace",
  description: "Semantic versioning, lockfiles with SHA-256 integrity, private packages, audits and installs that never run code.",
  body: hero({ eyebrow: "Package manager", title: "Dependencies <em>without surprises.</em>", lead: "The <code>oumua</code> CLI and Studio resolve semantic-version ranges to exactly one version per package, write a lockfile with SHA-256 integrity hashes, and verify every archive on install. Packages contain source and docs only — there are no install scripts.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/marketplace/">Find packages</a><a class="o-btn o-btn--lg" href="/docs/#/platform/packages">Package documentation</a>` }) + `
<section class="pg-section"><h2>Everyday commands</h2><div class="pg-split"><div class="pg-term">$ oumua add jsonkit
added jsonkit ^1.1.0 (locked 1.1.0)
$ oumua install --frozen
verified 3 packages from oumua.lock
$ oumua audit
no known problems
$ oumua publish
published my-lib@0.2.0</div>
${sample(`import { greet } from "./greeting"

-- Installed packages are imported by name, e.g.
-- import { parse } from "jsonkit"
print(greet("packages"))`, "src/main.oum")}</div></section>
<section class="pg-section"><h2>Design choices</h2><div class="pg-cards">
${card("Reproducible", "oumua.lock pins exact versions and hashes; <code>--frozen</code> fails instead of changing it.", null)}
${card("Safe installs", "No scripts run during install. Archives are size-limited and checked for unsafe paths.", null)}
${card("Private packages", "Publish packages visible only to you or your organization.", null)}
${card("Yank and deprecate", "Maintainers can yank broken versions and deprecate packages with a message.", null)}
</div></section>`,
});
// samples that reference ./greeting compile as part of a project; mark them so the test supplies the module
pages["product/packages/index.html"] = pages["product/packages/index.html"].replace('<script type="text/oumua"', '<script type="text/oumua" data-with-greeting');

pages["downloads/index.html"] = page("downloads/index.html", {
  title: "Download OUMUA Studio", active: "downloads",
  description: "Download OUMUA Studio for macOS, Windows and Linux, with checksums, release notes and system requirements.",
  body: `<section class="pg-hero" style="padding-bottom:24px"><div><div class="pg-eyebrow">Downloads</div><h1>Get <em>OUMUA Studio.</em></h1><p class="pg-lead">The desktop app bundles the OUMUA compiler and toolchain. Projects stay on your computer and everything except Cloud, Marketplace installs and the AI assistant works offline.</p><div class="pg-cta" id="dlPrimary"><div class="o-loading" role="status">Checking published releases…</div></div></div><img class="pg-art" src="/ds/brand/illustration-success.svg" alt=""></section>
<section class="pg-section" id="dlAll"></section>
<section class="pg-section"><h2>Other ways to use OUMUA</h2><div class="pg-cards">
${card("Web Studio", "The same editor in your browser; projects are stored in your account.", ["Open Web Studio", "/studio/"])}
${card("Command line", "Build the toolchain from source with Node.js 22 or later: <code>npm install &amp;&amp; npm run build</code>, then use <code>bin/oumua</code>.", ["Installation guide", "/docs/#/getting-started/install"])}
${card("Playground", "Run small programs in the browser without installing anything.", ["Open the Playground", "/playground/"])}
</div></section>
<section class="pg-section"><h2>System requirements</h2><div id="dlReq" class="pg-list"></div>
<h2 style="margin-top:32px">Verifying a download</h2><p>Compare the SHA-256 checksum shown next to each file with the one you compute:</p>
<div class="pg-term">macOS / Linux:  shasum -a 256 &lt;file&gt;
Windows:        Get-FileHash &lt;file&gt; -Algorithm SHA256</div>
<p class="pg-note">Unsigned builds are labelled as such. macOS will block an unsigned or un-notarized app and Windows SmartScreen will warn about an unsigned installer; see <a href="/docs/#/getting-started/install">installation</a> for what to expect.</p></section>`,
  script: `
import { esc } from "/ds/oumua-ui.js";
import { renderMarkdown } from "/ds/markdown.js";
const OS_NAME = { mac: "macOS", windows: "Windows", linux: "Linux", any: "All platforms" };
const ua = navigator.userAgent;
const myOs = /Mac/i.test(ua) ? "mac" : /Win/i.test(ua) ? "windows" : /Linux|X11/i.test(ua) ? "linux" : null;
const size = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? (n / 1024).toFixed(0) + " KB" : n + " bytes";
const label = (a) => \`\${OS_NAME[a.os]} \${a.arch !== "any" ? a.arch : ""} · .\${a.format}\`;
const badges = (a) => (a.os === "mac" ? (a.signed && a.notarized ? '<span class="o-badge o-badge--success">signed & notarized</span>' : '<span class="o-badge o-badge--warning">unsigned</span>') : a.os === "windows" ? (a.signed ? '<span class="o-badge o-badge--success">signed</span>' : '<span class="o-badge o-badge--warning">unsigned</span>') : "");
const row = (a) => \`<tr data-testid="artifact"><td><a href="\${esc(a.download)}" download>\${esc(a.file)}</a> \${badges(a)}</td><td>\${esc(label(a))}</td><td>\${size(a.size)}</td><td><code class="dl-sha" title="SHA-256">\${esc(a.sha256)}</code></td></tr>\`;
try {
  const m = await (await fetch("/api/downloads/manifest")).json();
  document.getElementById("dlReq").innerHTML = Object.entries(m.requirements).map(([k, v]) => \`<div><b>\${k === "cli" ? "Command-line toolchain" : OS_NAME[k]}:</b> \${esc(v)}</div>\`).join("");
  const latest = m.releases.find((r) => r.version === m.latest);
  const prim = document.getElementById("dlPrimary");
  if (!latest) {
    prim.innerHTML = '<div class="o-alert o-alert--info" data-testid="no-releases">No desktop installers have been published yet. Use Web Studio or build the toolchain from source in the meantime.</div><a class="o-btn o-btn--primary o-btn--lg" href="/studio/">Open Web Studio</a>';
    document.getElementById("dlAll").innerHTML = "";
  } else {
    const installers = latest.artifacts.filter((a) => a.kind === "installer");
    const mine = installers.filter((a) => a.os === myOs);
    prim.innerHTML = (mine.length ? mine.map((a) => \`<a class="o-btn o-btn--primary o-btn--lg" href="\${esc(a.download)}" download data-testid="primary-download">Download for \${esc(label(a))}</a>\`).join("") : \`<a class="o-btn o-btn--primary o-btn--lg" href="#dlAll">Choose a download</a>\`) + \`<p class="o-help" style="width:100%">Version \${esc(latest.version)} · released \${esc(latest.date)}\${myOs && !mine.length ? \` · no installer for \${OS_NAME[myOs]} in this release yet\` : ""}</p>\`;
    document.getElementById("dlAll").innerHTML = m.releases.map((r, i) => \`<\${i ? "details" : "div"} class="dl-rel"\${i ? "" : ' data-testid="latest-release"'}>\${i ? \`<summary><b>\${esc(r.version)}</b> · \${esc(r.date)}\${r.channel === "beta" ? ' <span class="o-badge">beta</span>' : ""}</summary>\` : \`<h2>OUMUA \${esc(r.version)} <span class="o-muted" style="font-size:16px">\${esc(r.date)}</span></h2>\`}
      <table class="o-table"><thead><tr><th>File</th><th>Platform</th><th>Size</th><th>SHA-256</th></tr></thead><tbody>\${r.artifacts.map(row).join("")}</tbody></table>
      \${r.notes ? \`<div class="md" style="margin-top:12px">\${renderMarkdown(r.notes).html}</div>\` : ""}</\${i ? "details" : "div"}>\`).join("") + (m.releases.length > 1 ? "" : "");
  }
} catch (e) { document.getElementById("dlPrimary").innerHTML = \`<div class="o-alert o-alert--error">Couldn't load the release list: \${esc(e.message)}</div>\`; }
`,
}).replace("</style>", ".dl-sha{font-size:11px;word-break:break-all}.dl-rel{margin-bottom:28px}.dl-rel summary{cursor:pointer;padding:8px 0}</style>");

pages["community/index.html"] = page("community/index.html", {
  title: "OUMUA community", active: "community",
  description: "Get help, report problems, contribute and share what you build with OUMUA.",
  body: hero({ eyebrow: "Community", title: "Build OUMUA <em>together.</em>", lead: "Ask questions, report bugs, suggest features, publish packages and help others learn.", cta: `<a class="o-btn o-btn--primary o-btn--lg" href="/docs/#/community/contributing">Contributing guide</a><a class="o-btn o-btn--lg" href="/marketplace/">Share a package</a>`, art: "/ds/brand/illustration-success.svg" }) + `
<section class="pg-section"><h2>Where to find us</h2><div id="cmLinks" class="pg-cards"><div class="o-loading" role="status">Loading…</div></div></section>
<section class="pg-section"><h2>Ways to help</h2><div class="pg-cards">
${card("Report a bug", "Include the OUMUA version (<code>oumua version</code>), a minimal program that shows the problem and what you expected.", ["How to report", "/docs/#/community/contributing"])}
${card("Improve the docs", "Every documentation page is Markdown in the repository; examples are compiled by the test suite, so fixes are verified.", null)}
${card("Publish a package", "Libraries, agents, tools and templates help everyone. Start with the publishing guide.", ["Publishing guide", "/docs/#/platform/marketplace"])}
${card("Teach", "Wrote a tutorial or recorded a video? Share it with the community.", null)}
</div></section>
<section class="pg-section"><h2>Code of conduct</h2><p>Be kind, assume good intent, and keep discussions about ideas, not people. Harassment, discrimination and spam aren't tolerated anywhere OUMUA is discussed, including package listings and reviews. Report problems through the report buttons on the Marketplace or the contact address below.</p><p id="cmContact" class="pg-note"></p></section>`,
  script: `
import { esc } from "/ds/oumua-ui.js";
const c = await (await fetch("/api/site/config")).json();
document.getElementById("cmLinks").innerHTML = c.links.length ? c.links.map((l) => \`<div class="o-card pg-card"><h3>\${esc(l.label)}</h3><p><a href="\${esc(l.url)}" rel="noopener" target="_blank">\${esc(l.url.replace(/^https:\\/\\//, ""))}</a></p></div>\`).join("")
  : '<div class="o-card o-empty" style="grid-column:1/-1"><h3>Community channels are being set up</h3><p>Until then, use the documentation, the Marketplace and the contact address below.</p></div>';
document.getElementById("cmContact").innerHTML = c.contactEmail ? \`Contact: <a href="mailto:\${esc(c.contactEmail)}">\${esc(c.contactEmail)}</a>\` : "";
`,
});

pages["get-started/index.html"] = page("get-started/index.html", {
  title: "Get started with OUMUA", active: "",
  description: "From discovering OUMUA to deploying your first app: create an account, get Studio, build, learn and deploy.",
  body: `<section class="pg-hero" style="padding-bottom:20px"><div><div class="pg-eyebrow">Get started</div><h1>Your first OUMUA app, <em>step by step.</em></h1><p class="pg-lead">This checklist follows your real progress once you're signed in.</p></div><img class="pg-art" src="/ds/brand/illustration-hero.svg" alt=""></section>
<section class="pg-section"><div id="gsProgress" class="o-help"></div><div class="pg-steps" id="gsSteps">
<div data-step="account"><b>Create your account</b><p>It's free. <a href="/signin/?mode=register&next=/get-started/">Create an account</a></p></div>
<div data-step="verify"><b>Confirm your email</b><p>Click the link we send you.</p></div>
<div data-step="studio"><b>Get Studio</b><p><a href="/downloads/">Download the desktop app</a> or open <a href="/studio/">Web Studio</a>.</p></div>
<div data-step="project"><b>Create a project</b><p>Pick the Hello template.</p></div>
<div data-step="run"><b>Run it</b><p>Press Run (Ctrl+Enter).</p></div>
<div data-step="learn"><b>Learn</b><p>Finish a lesson in the <a href="/learn/">Learning Center</a> or browse the <a href="/docs/">docs</a>.</p></div>
<div data-step="connect"><b>Connect Cloud</b><p>Create an API key for the CLI or Studio Desktop.</p></div>
<div data-step="deploy"><b>Deploy</b><p>Deploy your app and open its URL.</p></div>
</div></section>`,
  script: `
import { api } from "/ds/oumua-ui.js";
import { currentUser } from "/ds/shell.js";
if (await currentUser()) {
  const o = await api("/api/onboarding");
  document.getElementById("gsProgress").textContent = \`\${o.completed} of \${o.total} steps done\`;
  for (const s of o.steps) { const el = document.querySelector(\`[data-step="\${s.id}"]\`); if (el && s.done) { el.style.borderColor = "var(--o-success)"; el.querySelector("b").insertAdjacentHTML("beforeend", ' <span class="o-badge o-badge--success" data-testid="step-done">done</span>'); } }
}
`,
});

for (const [rel, html] of Object.entries(pages)) {
  const f = path.join(HUB, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
  if (scripts[rel]) fs.writeFileSync(path.join(path.dirname(f), "page.js"), `// Generated by scripts/build-pages.mjs\n${scripts[rel].trim()}\n`);
  else fs.rmSync(path.join(path.dirname(f), "page.js"), { force: true });
}
// Shared page bootstrap (external so the Content-Security-Policy can forbid inline scripts).
fs.writeFileSync(path.join(HUB, "site.js"), `// Generated by scripts/build-pages.mjs — mounts the site navigation and highlights code samples.
import { highlight } from "/ds/oumua-ui.js";
import { mountShell } from "/ds/shell.js";
mountShell(document.body.dataset.active || "");
for (const s of document.querySelectorAll('script[type="text/oumua"]')) document.querySelector(\`[data-sample="\${s.dataset.for}"]\`).innerHTML = highlight(s.textContent.replace(/^\\n/, ""));
`);
console.log(`wrote ${Object.keys(pages).length} pages to web/hub/`);
