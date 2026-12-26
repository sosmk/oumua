# Release notes

## Next

### Added
- **A living planet**: a new demo. One program makes the ground, the rain and a few simple swimmers with random brains, and evolution does the rest, sometimes all the way to villages, trade and war. Throw rocks, split continents, make your own creature, trace its family tree and share the planet with a link.

### Fixed
- Oumua Core could run out of memory in programs that had been running for a long time, even with plenty of it free.

### Changed
- **Land the rocket** adapts. The program reads gravity, air, wind speed and direction, its own weight and engines, and a pad that can move, and changes its plan as it falls. The demo has sliders for all of it, and a button that cuts an engine.

## v1.2.0 — "Put it in anything"

### Added
- **Oumua Core**: a small engine in C that runs Oumua programs inside other things, from web pages to microcontrollers. It only uses the memory you give it and never blocks. Download it from the website.
- **`device`**: read sensors, move things and exchange messages with whatever a program is built into.
- **A pretend device** in the Playground and Studio: a slider for everything your program reads, and a meter for everything it sets. On the command line, use `oumua run --device`.
- **Demos**: a rocket, a rover, a satellite, a drone show, flyers that learn, and a 3D maze. Each one is run by an Oumua program you can change in your browser.
- **Lessons**: five new ones about Studio, `device` and Core.

### Changed
- Built programs only carry the library functions they use. "Hello, World" went from 5.0 KB to 1.4 KB.

### Fixed
- `time.parseIso` accepted dates that don't exist, such as 30 February.
- `padStart` and `padEnd` counted an emoji as two characters.

## v1.1.0 — 2026-12-24 · "Real AI in Studio"

### Added
- **Connect AI** in Studio Desktop: use a free model on your own computer with Ollama, or your own Anthropic or OpenAI-compatible key. AI tasks, agents and the assistant all use it.
- **Allow or Deny**: when an agent wants a tool that needs approval, Studio pauses the program and asks you.
- Output says which model answered and how many tokens it used, or that the answers were made-up samples.
- The AI assistant works in Studio Desktop without an account.
- Studio tells you when a new version is out.

### Changed
- A cleaner Studio: flat buttons, line icons and less clutter.
- Time spent waiting for a model or for you doesn't count against a program's time limit.

### Fixed
- Code colors in the built-in editor were too dark to read.

### Security
- Your key is encrypted with the system keychain when there is one, is only sent to the address you saved it for, and is never visible to the programs you run.

## v1.0.0 — 2026-12-22 · "Complete ecosystem"

### Added
- **Brand**: the Oumua mascot as a vector library (`assets/brand/`) — full mascot, light/dark/monochrome versions, app icons (incl. maskable), favicon (SVG + multi-size ICO), separate geometric wordmark, lockup, social avatar/banner/Open Graph image, hero/loading/empty/error/success/focus illustrations, PNG exports and desktop icons; used across the site, Studio, onboarding, docs and loading states.
- **Process isolation**: `OUMUA_SANDBOX=namespaces|container|auto|none` for Playground/Studio runs and Cloud apps. Linux user/network/PID/IPC/UTS/mount namespaces with `prlimit`, or Docker with no network, read-only root, no capabilities and a non-root user; local runner image builder (`scripts/build-runner-image.sh`); network probes in the worker self-test. Public execution refuses to start without isolation.
- **OUMUA Studio Desktop**: local workspace server (filesystem projects, sandboxed run/test/debug/profile, project search, integrated line-based terminal, Git, account connection with keychain-encrypted API key, Cloud deploy/logs/env/secrets/workflows/rollback, Marketplace installs, AI assistant pass-through, push/pull sync with conflict detection, update checks); Studio desktop UI (Open folder, onboarding tour, Source control and Cloud views, Terminal tab); Electron main/preload with context isolation and sandboxing; electron-builder config for .dmg/.exe/.AppImage/.deb; CI matrix on macOS/Windows/Linux with signing/notarization hooks and packaged-app smoke tests; `npm run studio:local`.
- **Website**: new navigation (Home, Language, Studio, AI, Marketplace, Playground, Cloud, Documentation, Tutorials, Downloads, Community, Account); new homepage and product pages; downloads center that lists only published files whose SHA-256 still matches (`scripts/publish-release.mjs`, `OUMUA_RELEASES_DIR`); community page with operator-configured links; get-started onboarding with real progress.
- **Documentation**: 78 pages — getting started, language fundamentals, advanced topics, AI, platform, reference (CLI, API, configuration, manifests, error codes, compatibility, upgrade, roadmap, limitations); every sample compiles and complete programs are run, with shown outputs checked; link checking; old addresses redirect.
- **Learning Center**: 28 lessons (10 beginner, 9 intermediate, 9 advanced) with objectives, prerequisites, steps, complete programs, expected output, common mistakes, exercises, solutions and links — all verified by the test suite (AI lessons against the mock provider with fixtures); UI with paths, search, level filters, progress (account or browser), Playground links.
- **Billing**: Pro annual plan ($90/year); switching plans cancels the old subscription at the provider; subscription analytics (MRR, ARR, churn, conversion, past due) in Admin.
- **Email**: welcome email after verification; plan activated/cancellation/ended mails; Cloud alerts for failed deployments and crash-looping apps (opt-out).
- **Security docs**: checklist, threat model, hardening, backup/restore, incident response, limitations (`docs/security/`).
- **Marketing drafts** (`marketing/`).

### Fixed
- Pages with inline scripts were blocked by the Content-Security-Policy (the v0.9 homepage navigation didn't mount); all page scripts are now external and a test forbids inline scripts.
- A replaced plan subscription was marked cancelled locally but not at the payment provider (risk of double billing).

### Changed
- Version 1.0.0. Tests: 374 → 530. Database schema v10 (Learning Center progress). Release archives no longer contain `.git` history.

## v0.9.0 — 2026-12-18 · "Ecosystem complete" (release candidate for v1.0)

### Added
- **Admin**: role-based permission matrix (owner, admin, moderator, support, finance, developer) enforced on the server; overview, usage analytics, growth funnel (activation, WAU/MAU, cohort retention, referrals, sources, cookie-free page views), users (search, suspend/restore, roles, support tools), orgs, projects, packages, reviews, reports, billing, Cloud, email, feature flags, audit log, security events, system health.
- **Marketplace**: categories, keywords and links from `oumua.toml`; home (featured, trending, top rated, new), search with filters and sorting, item pages (README, versions, dependencies, dependents, downloads, install), ratings and reviews with reporting and moderation, publisher profiles, publisher dashboard, listing editing, templates/starters → projects, private-package plan limits.
- **Billing**: provider abstraction with a Stripe REST adapter; plans (Free, Pro), hosted checkout, signed and idempotent webhooks, orders, receipts, subscriptions, invoices, entitlements, paid package access, refund requests and refunds, disputes, creator ledger with refund-window holds and payout eligibility, fraud controls, plan limits for the assistant, Cloud and private packages. Inert until keys exist and the owner enables checkout.
- **Email**: dependency-free SMTP client (STARTTLS/TLS, AUTH PLAIN/LOGIN, MIME), durable outbox with retry/backoff, bounce suppression, branded responsive templates, security notifications, receipts and deployment notices, opt-in announcements with signed one-click unsubscribe.
- **Playground**: browser editor with live diagnostics from the real compiler, examples, sandboxed runs for signed-in users, share links, save as project.
- **Cloud**: `HttpRequest`/`HttpResponse` app contract and `store.*` storage in the language; one sandboxed worker per release; health-checked releases that never replace a working release with a broken one; rollbacks; crash restarts with backoff; per-minute metrics; logs; env vars; AES-256-GCM secrets; custom domains with DNS verification; actions; workflow engine (typed inputs, templates, conditions, retries, error policies, history, notifications) with cron schedules; usage; admin controls; dashboard; CLI (`deploy`, `apps`, `logs`, `env`, `secrets`, `rollback`, `cloud`).
- **Packages on the platform**: server-side resolution from `oumua.lock` for Studio runs and Cloud builds; Studio commands to add/remove packages; the language service sees package sources.
- **Studio**: bundled CodeMirror 5 editor (MIT) used when Monaco's CDN is unreachable, with completion, hover, diagnostics, breakpoints and execution highlighting.
- **Developer Hub**: landing page, docs site (guides, references, search) whose code samples are compiled by the test suite; sign-in, verify, reset, invite, unsubscribe and account pages (profile, email preferences, API keys, sessions, plan and billing, purchases, refunds, data export, deletion, invite link).
- **Operations**: `npm run setup`, `platform:dev`, `backup`, `health`, `release`, `model`; systemd unit, Caddyfile, runner Dockerfile, cron example, CI workflow.
- **Business documents**: competitive research (cited), business model, financial model (scripted), marketing plan with 90-day calendar, launch plan with ready-to-use copy, operations handbook, beginner setup guide.

### Fixed
- Emailed `/verify`, `/reset` and `/invite` links had no pages (v0.3).
- Package report dialog reasons were rejected by an over-strict length check.
- VM: host calls after initialisation (`VM.invoke`) now drive the scheduler.

### Changed
- Version 0.9.0. Tests: 280 → 374. Database schema v9 (migrations run automatically).

## v0.3.0 — 2026-12-17 · "Platform, Studio and packages" (checkpoint toward v1.0)

### Added
- **Design system**: tokens, components, wordmark, symbol, app icon, favicon (`web/design-system`, `/ds/`).
- **Platform server** (`platform/`): SQLite with versioned migrations; registration, email verification,
  login/logout, password reset and change, session management, account export and deletion; scrypt
  passwords; hashed session tokens; CSRF protection; rate limits; security headers; organizations with
  invites and roles; API keys; projects with files, templates, import/export, fork; audit log.
- **Sandboxed runner**: each run in a separate permission-restricted Node process with time, memory,
  output and instruction limits; run/test/check/profile/debug over HTTP with Server-Sent Events.
- **Language service**: diagnostics, hover, go to definition, references, rename, completion, signature
  help, symbols and formatting, tolerant of syntax errors.
- **OUMUA Studio** (`/studio/`): project dashboard, explorer, tabs, editor (built-in; Monaco when
  reachable), problems, run output, debugger with breakpoints and stepping, profiler, test results,
  search/replace, command palette, account and API keys, AI assistant whose edits are shown as diffs and
  applied only on approval.
- **Package manager**: `oumua login/logout/whoami/install/add/remove/update/publish/search/info/list/audit`,
  semver ranges, `oumua.lock` with integrity, frozen installs, local `path:` dependencies, package imports
  in the compiler. No install scripts.
- **Registry**: publish (immutable versions), yank/unyank, deprecate, maintainers, private and org-scoped
  packages, secret/size scanning, reports and moderation (suspend/unsuspend).
- Landing page, `platform/.env.example`, Dockerfile and compose file (unverified), docs: API, DEPLOYMENT,
  TESTING, KNOWN_LIMITATIONS; updated STATUS, ARCHITECTURE, SECURITY.

### Changed
- `compile()` is split into `analyze()` + code generation so the language service reuses the front end.
- Doc comments attached to `export` declarations are preserved.
- `oumua.toml` dependency values are validated as semver ranges or `path:`.
- Version 0.3.0. Tests: 190 → 280.

## v0.2.0 — 2026-12-17 · "Language platform + native AI"

### Added
- **Native AI**: `ai task`, `ai agent`, `tool function`; structured outputs validated against OUMUA types;
  agent tool loop with argument validation, human approval, per-agent capability scopes, max steps;
  retries, timeouts, per-declaration and run-wide budgets; usage ledger (`ai.usage()`), audit log;
  providers: Anthropic, OpenAI (and compatible), Ollama, Mock; offline testing with fixtures.
- **Typed JSON**: `json.decode<T>` with exact 64-bit integers and path-precise errors; `json.stringifyPretty`, `json.isValid`.
- **Debugger**: `oumua debug` with breakpoints, step into/over/out, locals/captured/globals, call stack,
  tracing, post-mortem panic inspection. Engine (`DebugSession`) is shared with the future Studio.
- **Profiler**: `oumua profile` (instructions per function/line, calls, inclusive time; `--json`).
- **CLI**: `debug`, `profile`, `doctor`, `run --trace`, `build --release`, AI flags, `--allow-process`.
- **Stdlib**: `time.utc/toIso/parseIso` (calendar math written in OUMUA), `log`, `crypto` (SHA-256, HMAC,
  secure random, UUID, constant-time compare), `encoding` (base64, hex, URL), `process.run` (permissioned),
  string `padStart/padEnd/trimStart/trimEnd/count/isBlank`, list `distinct/take/drop/flatMap`.
- Explicit type arguments on member calls (`json.decode<Order>(text)`), `---` doc comments on declarations.

### Changed
- Bytecode format v2 (class field types, variable debug info). **v1 files still load.**
- `ai`, `from`, `test`, `tool` are contextual keywords (usable as identifiers elsewhere).
- Fixed: display paths when the project root is `/`; profiler no longer double-counts recursion.

### Compatibility
- All Phase 1 programs compile and behave identically; the Phase 1 test that asserted AI syntax was
  *unimplemented* now asserts a helpful error for the old draft syntax.

## v0.1.0 — Phase 1 · "Language foundation"
Compiler, VM, standard library, CLI (`new run build check test format`), 114 tests.
