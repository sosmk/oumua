# Configuration and environment variables

This page lists every setting of the OUMUA platform server. `platform/.env.example` in the repository has the same list with comments; `npm run setup` copies it to `platform/.env`. Never commit `.env` files or paste their values anywhere.

## Server

| Variable | Default | Purpose |
|---|---|---|
| `OUMUA_PORT` | 8787 | HTTP port |
| `OUMUA_HOST` | 127.0.0.1 | bind address (`0.0.0.0` in a container) |
| `OUMUA_PUBLIC_URL` | `http://localhost:8787` | public address used in emails and links |
| `OUMUA_SECURE_COOKIES` | 0 | set to 1 behind HTTPS (required in production) |
| `OUMUA_DB_PATH` | `data/oumua.db` | SQLite database file |
| `OUMUA_BOOTSTRAP_OWNER_EMAIL` | — | the first account with this email becomes the platform owner |
| `OUMUA_SECRETS_KEY` | — | 32 random bytes (base64 or hex) that encrypt Cloud secrets; back it up separately |

## Code execution and isolation

| Variable | Default | Purpose |
|---|---|---|
| `OUMUA_SANDBOX` | auto | `namespaces`, `container`, `none` or `auto` (namespaces when available) |
| `OUMUA_SANDBOX_IMAGE` | `oumua-runner:local` | image for container mode (`scripts/build-runner-image.sh`) |
| `OUMUA_PLAYGROUND_PUBLIC` | 0 | anonymous runs; refused unless the sandbox is namespaces or container |
| `OUMUA_RUNNER_CONCURRENCY` | 4 | parallel runs |
| `OUMUA_RUNNER_PREFIX`, `OUMUA_CLOUD_PREFIX` | — | legacy explicit wrappers |

## Email

| Variable | Purpose |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | SMTP relay |
| `SMTP_REQUIRE_TLS`, `SMTP_CA_FILE`, `SMTP_HELO` | TLS policy, extra CA, HELO name |
| `MAIL_FROM` | sender, on a domain verified with your provider |
| `OUMUA_MAIL_LOG` | 1 prints queued mail to the log (development) |

## Payments

| Variable | Purpose |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` first; `sk_live_…` only when you're ready to take real payments |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` for `https://<your-domain>/api/billing/webhook` |
| `OUMUA_MARKETPLACE_FEE_PERCENT` | platform share of Marketplace sales (default 15) |

Checkout also needs the `billing.checkout` feature flag (Admin → Feature flags).

## Cloud

| Variable | Purpose |
|---|---|
| `OUMUA_APPS_DOMAIN` | serve apps at `<app>.<domain>` (needs wildcard DNS and TLS) |
| `OUMUA_CLOUD_DOMAIN_TARGET` | CNAME target shown for custom domains |

## AI

| Variable | Purpose |
|---|---|
| `OUMUA_ASSIST_MODEL` | Studio assistant model (`mock:assistant` until you configure a provider) |
| `OUMUA_ASSIST_DAILY_TOKENS` | optional cap for everyone |
| `OUMUA_AI_PRICING` | JSON prices for cost estimates |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OLLAMA_HOST` | providers |

## Website

| Variable | Purpose |
|---|---|
| `OUMUA_RELEASES_DIR` | downloads center storage (`manifest.json` and `files/`) |
| `OUMUA_CONTACT_EMAIL` | contact address on the community page |
| `OUMUA_COMMUNITY_GITHUB`, `_DISCUSSIONS`, `_DISCORD`, `_X`, `_YOUTUBE`, `_REDDIT` | community links (https only; unset ones are hidden) |

## Studio Desktop

Set by the desktop app itself; you don't normally touch them: `OUMUA_LOCAL_TOKEN` (per-launch secret), `OUMUA_LOCAL_SECRET_KEY` (from the OS keychain), `OUMUA_DESKTOP`.

## Feature flags

Admin → Feature flags switches features at runtime without a restart, for example `billing.checkout`, `cloud.deploys`, `playground.signed_in`.
