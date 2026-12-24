# OUMUA setup and connection guide (v1.0.0)

This guide lists every outside connection OUMUA needs, sorted into categories. **Never paste keys, passwords or tokens into chats, issues or source files** — put them only into `platform/.env` on your server or your CI system's secret store.

> **Age and authority.** Several providers (Stripe, Apple Developer Program, Windows code-signing certificate authorities, domain registrars, some cloud hosts) require the account holder to be an adult (18+) or an authorized representative of a registered business, and some require identity or business verification. If that isn't you, a parent, guardian or authorized business representative must open and own those accounts. Don't work around age, identity, payment, contract or business requirements.

## Categories
- **A — Works now, no outside account:** language, CLI, Studio Desktop experience (`npm run studio:local`), Web Studio, Playground, Learning Center, docs, packages and Marketplace (free), Cloud on your own server, Admin, sandbox isolation.
- **B — Needs an account you open (simple):** domain + DNS, hosting VM, email (SMTP) provider, AI provider keys, GitHub (for CI).
- **C — Needs an account with verification and legal/business setup:** Stripe (payments), Apple Developer Program (macOS signing/notarization), Windows code-signing certificate.
- **D — Needs configuration on your infrastructure:** HTTPS/reverse proxy, isolation mode, backups, monitoring, storage for release files, per-app hostnames/custom domains.
- **E — Needs outside professionals:** independent security review of the sandbox; legal review of terms/privacy, refunds and tax; accountant for billing and (future) creator payouts.

## B — exact steps

### B1. Domain and DNS
1. Buy a domain from a registrar.
2. Create an `A` record (and `AAAA` if IPv6) for `your-domain` pointing at your server's IP.
3. Optional: `*.apps.your-domain` wildcard record if you want per-app hostnames (`OUMUA_APPS_DOMAIN`).
4. Set `OUMUA_PUBLIC_URL=https://your-domain` in `platform/.env`.

### B2. Hosting
1. Create a Linux VM (Ubuntu 24.04 LTS, 2 vCPU / 4 GB RAM is a reasonable start), SSH keys only.
2. Install Node.js 22.5+, git and Caddy; optionally Docker.
3. Copy the release to `/opt/oumua`, then `npm install && npm run setup` (creates `platform/.env` with `OUMUA_SECRETS_KEY`).
4. Install `infrastructure/systemd/oumua.service`; `sudo systemctl enable --now oumua`.

### B3. Email (SMTP)
1. Open an account with a transactional email provider; verify your sending domain (add the SPF, DKIM and DMARC records they show).
2. Create SMTP credentials.
3. In `platform/.env`: `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM="OUMUA <no-reply@your-domain>"`, `OUMUA_MAIL_LOG=0`.
4. Restart; register a test account and confirm the verification and welcome emails arrive.

### B4. AI providers
1. Create an API key in your provider's console (Anthropic or OpenAI), or install Ollama for local models.
2. Server assistant: `OUMUA_ASSIST_MODEL=anthropic:<model-id>` and `ANTHROPIC_API_KEY=...` in `platform/.env`; optional `OUMUA_AI_PRICING` JSON with current prices.
3. Your own programs: `export ANTHROPIC_API_KEY=...` in your shell and `[ai] default = "anthropic:<model-id>"` in `oumua.toml`; run `oumua doctor`.
4. Set a spending limit in the provider console too.

### B5. GitHub (CI)
Push the repository to GitHub. `.github/workflows/ci.yml` runs tests; `.github/workflows/desktop.yml` builds installers on version tags.

## C — exact steps

### C1. Stripe
1. The adult/authorized account holder creates a Stripe account and completes business verification.
2. In **test mode**, copy the secret key (`sk_test_...`) into `STRIPE_SECRET_KEY`.
3. Create a webhook endpoint `https://your-domain/api/billing/webhook` for: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
4. Enable the customer portal in Stripe (Settings → Billing → Customer portal).
5. Restart; Admin → Feature flags → enable `billing.checkout`.
6. Verify in test mode with Stripe's test cards: monthly Pro, annual Pro, switching monthly→annual, cancellation, a refund, and a failed renewal (test clock). Check emails and Admin → Billing.
7. Only after terms, refund policy, tax registration and legal review: switch to live keys and a live webhook. Creator payouts stay disabled.

### C2. Apple (macOS signing + notarization)
1. The account holder enrolls in the Apple Developer Program.
2. Create a **Developer ID Application** certificate; export it as `.p12` with a password.
3. Create an app-specific password for the Apple ID.
4. GitHub → Settings → Secrets: `MAC_CERT_P12_BASE64` (base64 of the .p12), `MAC_CERT_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
5. Tag a release (`git tag v1.0.0 && git push --tags`); the workflow signs and notarizes the `.dmg`.

### C3. Windows code signing
1. Buy an OV or EV code-signing certificate from a certificate authority (identity/business verification required).
2. Export as `.pfx`; add `WIN_CERT_PFX_BASE64` and `WIN_CERT_PASSWORD` to GitHub secrets. (EV certificates on hardware tokens need a signing service instead — see electron-builder's docs.)

## D — exact steps

### D1. HTTPS
Edit `infrastructure/Caddyfile` with your domain, copy it to `/etc/caddy/Caddyfile`, `sudo systemctl reload caddy`. Set `OUMUA_SECURE_COOKIES=1`.

### D2. Isolation
`sh scripts/build-runner-image.sh` then `OUMUA_SANDBOX=container` (or `namespaces`); verify with `node --test dist/tests/sandbox.test.js` on the server. Keep `OUMUA_PLAYGROUND_PUBLIC=0`.

### D3. Backups and monitoring
Install `infrastructure/cron.example`; copy backups off-server; monitor `https://your-domain/api/health`. See docs/security/BACKUP_RESTORE.md.

### D4. Release storage and downloads
Download installer artifacts from the CI run, test each on its OS, then:
`node scripts/publish-release.mjs --version 1.0.0 --notes-file notes.md [--signed] [--notarized] <files...>` (files go to `OUMUA_RELEASES_DIR`). Only pass `--signed`/`--notarized` for builds that are.

### D5. Custom domains / app hostnames
Set `OUMUA_CLOUD_DOMAIN_TARGET` and, for wildcard hostnames, `OUMUA_APPS_DOMAIN` plus a wildcard certificate (Caddy with a DNS challenge).

### D6. Community links
Set `OUMUA_CONTACT_EMAIL` and any `OUMUA_COMMUNITY_*` https links you actually operate.

## E — professionals
- **Security:** commission an independent review of the sandbox and platform before enabling anonymous execution or opening Cloud widely.
- **Legal:** review `docs/site/legal/terms.md` and `privacy.md`, the refund policy, and consumer-law requirements in your markets; choose a LICENSE.
- **Tax/accounting:** sales tax/VAT on subscriptions; bookkeeping; payouts compliance before ever enabling creator payouts.
