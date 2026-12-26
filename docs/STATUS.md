# OUMUA status board — v1.0.0 (updated 2026-12-22)

Labels: **Complete and verified** (automated tests exercise it end to end in this environment) · **Implemented but not verified** · **Requires external credentials** · **Requires manual configuration** · **Not completed**.

Test suite: `npm test` → **530 tests, 530 passed, 0 failed, 0 skipped** (including Studio, Studio Desktop, Learning Center, site and end-to-end journey tests in real Chromium, and Linux namespace + Docker sandbox tests). "Verified" below means covered by that suite here; it does not mean independently security-audited.

## Language and toolchain

| Component | Status | Notes |
|---|---|---|
| Lexer, parser, checker, IR, bytecode v2, VM | Complete and verified | v1 bytecode still loads |
| Standard library (strings, collections, math, fs, env, http client, time, log, crypto, encoding, JSON, process) | Complete and verified | process off by default |
| `store.*` (Cloud app storage) | Complete and verified | Err outside Cloud |
| `HttpRequest` / `HttpResponse` (Cloud app contract) | Complete and verified | text bodies only |
| Native AI (`ai task`, `ai agent`, `tool function`, budgets, approvals, mock provider) | Complete and verified | |
| Anthropic / OpenAI / Ollama adapters | Requires external credentials | emulator-tested only |
| Debugger, profiler, formatter, CLI | Complete and verified | formatter doesn't reflow long lines |
| Package manager CLI | Complete and verified | |
| Cloud CLI (`deploy`, `apps`, `logs`, `env`, `secrets`, `rollback`, `cloud`) | Complete and verified | |
| Database stdlib, agent memory, AI streaming | Not completed | |

## Products

| Product | Status | Notes |
|---|---|---|
| Design system and brand assets | Complete and verified | |
| Website: homepage, product pages, downloads center, community, get started; docs site (78 pages, search, aliases); account pages | Complete and verified | docs samples compiled and run; links checked |
| Learning Center (28 lessons, progress, search, Playground links) | Complete and verified | every lesson's code compiled and run by the suite |
| Brand library (mascot, icons, wordmark, illustrations, PNG/ICO) | Complete and verified | vector recreation of the supplied concept |
| Studio Desktop: local workspace server, desktop UI, terminal, Git, Cloud, sync, updates | Complete and verified | via Node + Chromium against the same server the app uses |
| Studio Desktop: Electron shell and installers (.dmg/.exe/.AppImage/.deb) | Implemented but not verified | Electron unavailable here; CI workflow builds and smoke-tests on each OS; bundled file set smoke-tested here |
| Desktop code signing and notarization | Requires external credentials | Apple Developer ID + notarization, Windows code-signing certificate |
| Studio (projects, editor, LS features, run/test/debug/profile, AI diffs, packages, settings) | Complete and verified | CodeMirror (bundled) is tested in Chromium; built-in editor tested |
| Studio with Monaco | Implemented but not verified | loads from cdn.jsdelivr.net, which is blocked here |
| Studio integrated terminal (desktop) | Complete and verified | line-based (no pty); not offered in Web Studio by design |
| Studio AI assistant with a real model | Requires external credentials | mock-tested; real provider needs a key |
| Playground (examples, live diagnostics, run, share, save, fork) | Complete and verified | runs for signed-in users |
| Anonymous Playground execution | Requires manual configuration | off by default; enable only after container isolation is independently verified |
| Package registry | Complete and verified | |
| Marketplace (home, search, categories, filters, trending, featured, item pages, versions, stats, reviews, reports, publisher profiles and dashboard, templates → projects, listing editing) | Complete and verified | |
| Marketplace purchases and paid package access | Requires external credentials | verified against a local payment-provider stand-in; real Stripe account not connected |
| Creator payouts | Not completed | balances and eligibility tracked; no payout transfers |
| Billing (Free, Pro monthly, Pro annual, checkout, portal, webhooks, subscriptions, invoices, entitlements, refunds, disputes, plan limits, receipts, analytics) | Requires external credentials | verified against a local Stripe stand-in only; real test mode needs the account holder's keys |
| Email delivery (SMTP, STARTTLS/TLS, AUTH, templates, retries, bounces, unsubscribe) | Requires external credentials | verified against a real local SMTP server; needs a provider account |
| Admin (overview, analytics, growth funnel, users, orgs, projects, packages, reviews, reports, billing, cloud, email, flags, audit, security, system) | Complete and verified | |
| Cloud: apps, health-checked deploys, rollbacks, logs, metrics, env, encrypted secrets, storage, actions, workflows, schedules | Complete and verified | apps run as sandboxed processes on the platform host |
| Cloud: custom domains | Implemented but not verified | DNS TXT verification code is real; not exercised against public DNS here; TLS needs reverse-proxy setup |
| Cloud: per-app hostnames (`OUMUA_APPS_DOMAIN`) | Implemented but not verified | needs wildcard DNS + TLS |
| Sandbox isolation (`OUMUA_SANDBOX` namespaces / container) | Complete and verified (not independently reviewed) | tested here with real namespaces and Docker; independent review is a release blocker for anonymous execution |
| Docker image / compose for the platform | Implemented but not verified | never built here |
| Setup, run, backup, health, release scripts | Complete and verified | exercised manually in this session |
| Oumua Core (C engine), native and WebAssembly | Complete and verified | Same output as the main VM on the test programs; damaged-file tests with memory checking. Not yet run on a physical microcontroller |
| CI workflows (tests, desktop installers) | Implemented but not verified | GitHub Actions files; not run here |

## End-to-end journeys (v1.0 directive A–L)

| Journey | Result | Evidence |
|---|---|---|
| A. Register → get Studio → project → run | Passed (web + desktop UI); installer step not runnable | `web` Journey A, `desktop-ui` |
| B. CLI, debugger, profiler | Passed | `cli`, `debug`, `runner` |
| C. Install a package | Passed | `pkg`, `local` (desktop install), `web` Journey A |
| D. Publish a package | Passed | `pkg`, `web` Journey B |
| E. AI with real credentials | **Not runnable here** (no provider keys); mock and emulator paths pass | `ai`, `learn` |
| F. Cloud deploy | Passed | `cloud`, `cloud-cli`, `web` Journey D, `local` |
| G. Docs and a tutorial | Passed | `web` Journey A, `docs`, `learn` UI |
| H. Admin moderation | Passed | `admin`, `web` Journey E |
| I. Real Stripe test-mode purchase and cancellation | **Not runnable here** (needs the account holder's test keys and network); stand-in flow passes | `marketplace`, `web` Journey C |
| J. Download and open the desktop app | **Not runnable here** (no Electron, no macOS/Windows); bundle smoke test and desktop UI pass | `desktop-shell`, `desktop-ui` |
| K. Desktop → Cloud | Passed (desktop server + UI against a real platform) | `local`, `desktop-ui` |
| L. Update the app | Update check passes; installing an update **not runnable here** | `local` |

## Not production-ready yet

See OUMUA_LAUNCH_CHECKLIST.md: independent sandbox review, real Stripe test-mode verification, email provider, signed desktop builds, legal review. SQLite limits the platform to one server.
