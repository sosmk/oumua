# Testing OUMUA (v1.0)

```sh
npm install
npm test            # builds, then runs every suite (about 2–3 minutes; 530 tests)
node --test dist/tests/cloud.test.js     # one suite (after `npm run build`)
```

## Suites

| File | What it covers |
|---|---|
| `unit`, `programs`, `cli`, `debug`, `ai` | language, compiler, VM, stdlib, CLI, debugger, profiler, AI runtime (providers against local emulators) |
| `lsp` | language service |
| `platform` | accounts, sessions, CSRF, orgs, API keys, projects, audit, migrations |
| `runner` | sandbox self-test, limits, runs over HTTP, debug/profile |
| `pkg` | semver, archives, CLI package lifecycle against a live registry |
| `admin` | permission matrix per role, users, suspensions, roles, support tools, audit, security events, flags, analytics, growth funnel |
| `marketplace` | listings, search, item pages, reviews, moderation, featuring, publishers, dashboard, templates, private limits; **billing** with and without a provider (local Stripe stand-in): checkout, signed webhooks, amount checks, entitlements, paid downloads, refunds, disputes, subscriptions, invoices, plan limits |
| `mail` | SMTP client against a real local SMTP server (STARTTLS with a generated certificate, AUTH, multipart MIME, bounces, retries), templates, announcements, unsubscribe |
| `playground` | examples, gating, runs, flags, shares, save-as-project |
| `cloud` | workflow engine units, secrets crypto, then real app worker processes: failed builds, wrong handler, failing health checks, live deploys through the proxy, cookie isolation, env + secrets, storage across restarts, crash handling, rollbacks, metrics, actions, workflows, schedules, packages at build time, admin |
| `cloud-cli` | `oumua deploy/apps/env/secrets/rollback/logs/cloud` against a live server |
| `docs` | every ```oumua sample compiles; complete samples run and shown outputs match; every docs link resolves |
| `learn` | 28 lessons: structure, links, every block compiles, complete programs and solutions produce the stated output (AI via mock + fixtures); Learning Center UI in Chromium |
| `sandbox` | isolation modes: command construction, Node-only (documents that sockets are open), namespaces and Docker container self-tests, Cloud apps inside namespaces |
| `local` | Studio Desktop server: token/Host/CSRF, filesystem projects and escape attempts, offline runs/tests/debug/profile, terminal, Git, connection, package install, Cloud deploy, AI pass-through, sync conflicts, update check |
| `desktop-ui` | Chromium against the desktop server: onboarding, run, terminal, Git commit, connect + deploy, open folder |
| `desktop-shell` | packaging config, staged bundle smoke test, launcher, Electron security baseline |
| `site` | pages served, samples compile, no inline scripts, nav, downloads center verification, community links, onboarding progress; browser checks |
| `brand` | SVG validity, no text in mascot/icons, PNG sizes, ICO, web copies |
| `notify` | welcome mail, Cloud alerts and opt-out, plan list |
| `studio` | Chromium: Studio with the built-in editor (13 tests) |
| `web` | Chromium: journeys A–E through the real UI, including CodeMirror in Studio, hosted checkout via the stand-in, Cloud dashboard, Admin (11 tests) |

## Stand-ins for external services (and what they don't prove)

| Service | Stand-in | Proves | Doesn't prove |
|---|---|---|---|
| Stripe | `tests/fake-stripe.ts` (local HTTP server + webhook signing with a test secret) | our requests, idempotency keys, webhook verification and state machine | that a real Stripe account, live webhooks, taxes or payouts work |
| SMTP provider | `tests/fake-smtp.ts` (real SMTP over TCP with STARTTLS) | the SMTP client, TLS, auth, retries, bounces | deliverability, SPF/DKIM/DMARC, the provider's limits |
| AI providers | local HTTP emulators in `ai.test.ts` | wire format, retries, validation | live model behaviour and pricing |

Browser suites need Playwright (`/opt/npm-tools/node_modules/playwright`) and Chromium (`PLAYWRIGHT_BROWSERS_PATH`); without them they report **skipped**, not passed.

## Not covered by automated tests

Monaco (CDN blocked here), the Electron shell and installers (built in CI), the platform's own Docker image, a reverse proxy with real TLS, public DNS verification of custom domains, load testing.
