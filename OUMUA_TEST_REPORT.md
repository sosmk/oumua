# OUMUA v1.0.0 — test report

Environment: Linux x86-64, Node.js 22.23.5, Chromium (Playwright), Docker daemon (local images only; registry pulls blocked), unprivileged user namespaces available. Date: 2026-12-22.

## Baseline

A clean extract of `oumua-v0.9.0.zip` reproduced the previous baseline: **374 tests, 374 passed, 0 failed, 0 skipped**.

## v1.0.0 full suite (`npm test`)

**530 tests · 530 passed · 0 failed · 0 cancelled · 0 skipped** (77 suites, ~124 s).

| Suite | Tests | Suite | Tests |
|---|---|---|---|
| unit | 45 | programs | 72 |
| cli | 19 | debug | 12 |
| ai | 42 | lsp | 11 |
| platform | 32 | runner | 17 |
| pkg | 17 | admin | 12 |
| marketplace | 24 | mail | 12 |
| playground | 6 | cloud | 18 |
| cloud-cli | 8 | docs | 56 |
| studio (browser) | 13 | web journeys (browser) | 11 |
| **new:** sandbox | 7 | **new:** brand | 5 |
| **new:** notify | 3 | **new:** local (desktop server) | 19 |
| **new:** desktop-ui (browser) | 7 | **new:** desktop-shell | 7 |
| **new:** site (incl. browser) | 21 | **new:** learn (incl. browser) | 34 |

Notes:
- One intermittent failure was seen once in `runner` when that suite was run alone directly after the browser suites; it did not reproduce in 13 further runs or in the full suite. Likely a timing bound under load; tracked as a follow-up.
- No test was removed, skipped or weakened. Three existing assertions were updated for intended changes (new `deploys` notification key, CLI version 1.0.0, the homepage's new navigation in Journey A).

## Coverage by area

| Area | How it is tested |
|---|---|
| Language, compiler, VM, stdlib | unit + golden programs + CLI end-to-end |
| AI runtime | mock provider, fixtures, provider wire formats against local HTTP emulators |
| Isolation | real Linux namespaces and a real Docker container: host-port connection refused, only loopback (or no) interfaces, own PID namespace, no writes, no spawn, empty env; Cloud apps deploy inside namespaces |
| Studio Desktop | local server API (incl. path-escape and symlink attacks, DNS-rebinding Host check), Git with real git, terminal with a real shell, account connection/deploy/sync/package install against a real in-process platform; desktop UI in Chromium |
| Desktop packaging | electron-builder config, staged bundle smoke test (server starts, Studio served, project created and run), launcher, Electron security baseline |
| Website | every page served; samples compiled; CSP (no inline scripts); downloads center (missing/tampered files hidden; unreachable external URLs hidden); community links; onboarding |
| Docs | 78 pages; samples compiled and run; outputs checked; all links resolve |
| Learning Center | 28 lessons; programs and solutions run with exact output; UI progress (browser and account) |
| Billing | Stripe REST adapter against a local stand-in: checkout (monthly/annual), webhooks, plan switch cancels old subscription at provider, failed payment, cancellation, refunds, disputes, analytics |
| Email | SMTP client against a real local SMTP server; welcome/billing/deploy notifications |

## Journeys A–L

| | Journey | Result |
|---|---|---|
| A | register → get Studio → project → run | passed (web, desktop UI); installing an installer not runnable |
| B | CLI, debugger, profiler | passed |
| C | install a package | passed |
| D | publish a package | passed |
| E | AI with real credentials | **unrunnable** (no keys); mock/emulators pass |
| F | Cloud deploy | passed |
| G | docs + tutorial | passed |
| H | admin moderation | passed |
| I | real Stripe test-mode purchase + cancellation | **unrunnable** (needs account holder's test keys + network); stand-in passes |
| J | download and open desktop app | **unrunnable** (no Electron/macOS/Windows); bundle smoke test passes |
| K | Desktop → Cloud | passed |
| L | update the app | update check passed; applying an update unrunnable |

**Totals for journeys: 8 passed, 4 not runnable in this environment (E, I, J, L-install), 0 failed.**

## Clean-extract verification
See OUMUA_V1_RELEASE_REPORT.md §Release verification for the clean install and test run from the final archive.
