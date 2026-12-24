# OUMUA platform HTTP API (v0.9)

Base URL: your server (default `http://localhost:8787`). All bodies are JSON unless noted.

## Conventions

* **Auth**: either the session cookie `oumua_session` (set by login/register) or `Authorization: Bearer oumua_…` (an API key).
* **CSRF**: cookie-authenticated `POST/PUT/PATCH/DELETE` must include the header `x-oumua-csrf: 1`. Bearer requests don't need it.
* **Errors**: `{"error": "message"}` with a meaningful status: 400 invalid input, 401 not signed in, 403 not allowed or not verified, 404 not found (also used for resources you cannot see), 409 conflict, 413 too large, 429 rate limited, 503 feature disabled or busy.
* **Verified email**: routes marked *(verified)* need a verified email address.

## Health

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | `{ok, service, schema, time}` |

## Accounts

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/register` | `{email, username, password, name?}` → user + session cookie; sends a verification mail |
| POST | `/api/auth/login` | `{login, password}` (email or username) |
| POST | `/api/auth/logout` | ends this session |
| GET | `/api/auth/me` | current user, or 401 |
| POST | `/api/auth/verify` | `{token}` from the verification mail |
| POST | `/api/auth/resend-verification` | |
| POST | `/api/auth/forgot` | `{email}`; always 200 (no account enumeration) |
| POST | `/api/auth/reset` | `{token, password}`; signs out every session |
| POST | `/api/auth/password` | `{current, password}`; signs out other sessions |
| GET | `/api/auth/sessions` | active sessions |
| DELETE | `/api/auth/sessions/:id` | revoke one |
| PATCH | `/api/account` | `{name?, bio?, username?}` |
| GET | `/api/account/export` | full JSON export of your data (no secrets or hashes) |
| DELETE | `/api/account` | `{password}`; refused while you are the sole owner of an org |
| GET | `/api/users/:username` | public profile |
| GET | `/api/activity` | your audit trail |

## API keys

| Method | Path | Notes |
|---|---|---|
| GET | `/api/keys` | active keys (prefix only) |
| POST | `/api/keys` | `{name}` → `{key}` shown **once** *(verified)* |
| DELETE | `/api/keys/:id` | revoke |

## Organizations

Org roles: `owner`, `admin`, `member`, `viewer`.

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/orgs` | list yours / create `{slug, name}` *(verified)* |
| GET | `/api/orgs/:slug` | members (members only) |
| DELETE | `/api/orgs/:slug` | owner only |
| POST | `/api/orgs/:slug/invites` | `{email, role}` admin+; mails a token |
| POST | `/api/invites/accept` | `{token}`; email must match |
| PATCH | `/api/orgs/:slug/members/:userId` | `{role}`; only owners grant/revoke owner; the last owner cannot be demoted |
| DELETE | `/api/orgs/:slug/members/:userId` | admin+, or yourself |
| GET | `/api/orgs/:slug/activity` | admin+ |

## Projects

| Method | Path | Notes |
|---|---|---|
| GET | `/api/templates` | `hello`, `ai`, `library` |
| GET/POST | `/api/projects` | list / create `{name, template?, org?, visibility?}` |
| GET/PATCH/DELETE | `/api/projects/:id` | |
| GET/PUT/DELETE | `/api/projects/:id/files/:path*` | PUT body `{content}`; DELETE of a folder is recursive |
| POST | `/api/projects/:id/rename-file` | `{from, to}` |
| GET | `/api/projects/:id/export` | `oumua-project@1` JSON |
| POST | `/api/projects/import` | an export document |
| POST | `/api/projects/:id/fork` | |
| GET | `/api/projects/:id/activity` | |

Limits: 300 files, 1 MB per file, 8 MB per project; no `..`, no dot-files.

## Runs (sandboxed runner)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/runs` | `{mode: run|test|check|profile|debug, projectId}` or `{mode, files}` (inline files only when `OUMUA_PLAYGROUND_PUBLIC=1` for anonymous users) → `{id}` |
| GET | `/api/runs/:id/events` | Server-Sent Events: `stdout`, `stderr`, `diagnostics`, `tests`, `profile`, `paused`, `exit` … |
| GET | `/api/runs/:id?from=N` | same events by polling |
| POST | `/api/runs/:id/stop` | |
| POST | `/api/runs/:id/debug` | `{cmd: resume|stop|break|clear, mode?: continue|into|over|out, file?, line?}` (debug runs only) |
| GET | `/api/runner/status` | limits, queue, whether public execution is enabled |

## Studio assistant

| Method | Path | Notes |
|---|---|---|
| GET | `/api/assist/status` | configured model, whether it is the mock, usage vs daily limit |
| POST | `/api/assist` | `{action: explain|generate|refactor|fix|tests|docs|review|ask, prompt?, file?, files?, selection?, diagnostics?}` → `{explanation, edits:[{path, content}]}`. **Never writes files**; Studio shows the edits as diffs and saves only on Apply |
| GET | `/api/assist/usage` | your recent calls, tokens and estimated cost |

## Registry

| Method | Path | Notes |
|---|---|---|
| GET | `/api/registry/search?q=` | public, non-suspended packages |
| GET | `/api/registry/packages/:name` | metadata, versions, integrity, yanked/deprecated |
| GET | `/api/registry/packages/:name/:version/archive` | `application/gzip`; counts a download |
| PUT | `/api/registry/packages/:name/:version` | raw archive body (≤ 5 MB) *(verified)*; immutable versions; scope `@org/name` requires org member role |
| POST | `…/:name/:version/yank` · `/unyank` | maintainers |
| POST | `…/:name/:version/deprecate` | `{message}` (empty clears) |
| POST | `/api/registry/packages/:name/maintainers` | `{username}` owner only |
| DELETE | `/api/registry/packages/:name/maintainers/:username` | owner only |
| POST | `/api/registry/packages/:name/report` | `{reason, details?}` |

## Moderation (platform roles)

| Method | Path | Roles |
|---|---|---|
| GET | `/api/moderation/reports` | owner, admin, moderator, support |
| POST | `/api/moderation/reports/:id/resolve` | owner, admin, moderator |
| POST | `/api/moderation/packages/:name/suspend` · `/unsuspend` | owner, admin, moderator |

Every moderation action is written to the audit log.

## Project packages (Studio)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/projects/:id/dependencies` | declared ranges and locked versions |
| POST | `/api/projects/:id/dependencies` | `{name, range?}` (default `^latest`); resolves and writes `oumua.toml` + `oumua.lock` |
| DELETE | `/api/projects/:id/dependencies/:name` | |
| GET | `/api/projects/:id/package-files` | installed package sources (for the language service), integrity-checked |

## Playground

| Method | Path | Notes |
|---|---|---|
| GET | `/api/playground/config` | whether the caller can run code |
| GET | `/api/playground/examples` | programs from `examples/` |
| POST | `/api/playground/shares` | `{code, title?, forkedFrom?}` → `{id, url}` (signed in) |
| GET | `/api/playground/shares/:id` | public |
| GET | `/api/playground/mine` · DELETE `/api/playground/shares/:id` | own shares |
| POST | `/api/playground/save` | `{code, name?}` → new project |

## Marketplace

| Method | Path | Notes |
|---|---|---|
| GET | `/api/marketplace/home` | featured, trending (14-day downloads), top rated, newest, categories |
| GET | `/api/marketplace/search` | `q, category, sort (relevance|downloads|rating|updated|newest), price (free|paid), limit, offset` |
| GET | `/api/marketplace/items/:name` | full item page data |
| GET/POST/DELETE | `/api/marketplace/items/:name/reviews` | POST `{rating 1–5, title?, body?}` (verified; not your own package) |
| POST | `/api/marketplace/reviews/:id/report` | `{reason}` |
| GET | `/api/marketplace/publishers/:handle` | user or org |
| GET | `/api/marketplace/dashboard` | your packages, stats, earnings |
| PATCH | `/api/marketplace/items/:name/listing` | maintainers: description, category, keywords, license, repository, homepage |
| POST | `/api/marketplace/items/:name/use` | templates/starters → new project |

## Billing

| Method | Path | Notes |
|---|---|---|
| GET | `/api/billing/status` | provider (name/mode), checkout state and reason, plans, your plan |
| PUT | `/api/billing/products/package/:name` | owners: `{priceCents (0 or 500–100000), interval?: month|year}` |
| POST | `/api/billing/checkout` | `{plan}` or `{package}` → `{orderId, url}` (hosted checkout) |
| POST | `/api/billing/webhook` | provider webhooks (raw body, `Stripe-Signature`) |
| GET | `/api/billing/me` | plan, subscriptions, orders, entitlements, invoices, usage |
| GET | `/api/billing/orders/:id/receipt` | own orders |
| POST | `/api/billing/orders/:id/refund-request` | `{reason}` within 14 days |
| POST | `/api/billing/subscriptions/:id/cancel` | cancels at period end |
| POST | `/api/billing/portal` | provider customer portal URL |
| GET | `/api/billing/earnings` | creator balances and payout eligibility |

## Email

| Method | Path | Notes |
|---|---|---|
| POST | `/api/mail/unsubscribe` | `{u, t}` signed link values (marketing mail only) |

## Cloud

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/cloud/apps` | list / create `{name, org?, memoryMb?, projectId?}` (verified; plan limits) |
| GET/PATCH/DELETE | `/api/cloud/apps/:name` | PATCH `{memoryMb, allowNet, aiModel, healthPath, projectId}`; DELETE `{confirm: name}` |
| POST | `/api/cloud/apps/:name/deploy` | `{projectId}` or `{files, entry?}` → deployment `{version, status, error, log, url}` |
| POST | `/api/cloud/apps/:name/rollback` | `{version?}` (default: previous live) |
| GET | `/api/cloud/apps/:name/deployments` · `/deployments/:version` | history; build log |
| POST | `/api/cloud/apps/:name/stop` · `/start` · `/restart` | |
| GET | `/api/cloud/apps/:name/logs` | `after, stream, limit` |
| GET | `/api/cloud/apps/:name/metrics` | `hours` (per-minute series + totals) |
| PUT | `/api/cloud/apps/:name/env` | `{vars: {NAME: value}}` |
| PUT/DELETE | `/api/cloud/apps/:name/secrets/:NAME` | PUT `{value}`; values are never returned |
| GET · DELETE | `/api/cloud/apps/:name/storage` · `/storage/:key` | app key-value store |
| POST · POST · DELETE | `/api/cloud/apps/:name/domains` · `/domains/:host/verify` · `/domains/:host` | custom domains (DNS TXT verification) |
| POST | `/api/cloud/apps/:name/actions/:action` | `{input}` → `{output}` |
| GET · PUT · DELETE | `/api/cloud/apps/:name/workflows` · `/workflows/:wf` | PUT `{definition, schedule?, enabled?, notifyOnFailure?}` |
| POST · GET | `/api/cloud/apps/:name/workflows/:wf/run` · `/runs` | `{input}`; history |
| GET | `/api/cloud/usage` | per-app usage, plan limits |
| ANY | `/apps/:name/*` (or app hostnames) | traffic to the app's `handle` |

## Metrics

| Method | Path | Notes |
|---|---|---|
| POST | `/api/metrics/pageview` | `{path, source?}`; aggregate daily counts, no identifiers |

## Admin (permission in brackets)

`GET /api/admin/me` · `overview` · `analytics` · `analytics/growth` [admin.view] · `users`, `users/:id` [users.view] · `POST users/:id/suspend|restore` [users.suspend] · `POST users/:id/role` [users.roles] · `POST users/:id/resend-verification|send-reset|revoke-sessions` [users.support] · `orgs` [users.view] · `DELETE orgs/:slug` [orgs.manage] · `projects`, `POST projects/:id/unpublish`, `DELETE projects/:id` [projects.manage] · `packages` [packages.moderate] · `POST packages/:name/feature`, `reviews`, `POST reviews/:id/hide|restore` [marketplace.moderate] · `reports` [reports.view] · `audit` [audit.view] · `security` [security.view] · `flags` [admin.view], `PUT flags/:key` [flags.manage] · `system` [system.view] · `billing` [billing.view], `POST billing/orders/:id/refund`, `POST billing/refund-requests/:id/deny` [billing.refund] · `cloud`, `POST cloud/apps/:name/stop` [cloud.manage] · `mail`, `POST mail/retry` [system.view] · `DELETE mail/suppressions/:email` [users.support] · `POST mail/announcement` [flags.manage].
