# Operations handbook

How to run OUMUA day to day, handle incidents, ship releases, and keep the business transferable.

## 1. Daily and weekly routine

| When | Task | Where |
|---|---|---|
| Daily (5 min) | Check health, open reports, failed emails, failed deployments | `npm run health -- https://<domain>`; Admin → Overview, Reports, Email, Cloud |
| Daily | Confirm last night's backup exists and passed the integrity check | `backups/backup.log` |
| Weekly (30 min) | Growth review: sign-ups → verified → ran code → day-28 retention → paid, by source | Admin → Growth funnel |
| Weekly | Security events (failed logins, rejected webhooks, disputes) | Admin → Security events |
| Monthly | Test a restore on a copy; export billing records; review costs | below |

## 2. Support

- **Channels:** the contact address published on the docs Community page; Admin tools for account issues.
- **What support can do** (Support role): view users, resend verification, send a password-reset email, sign a user out everywhere. Support can't see passwords, read secrets or impersonate users — by design.
- **Never** ask a user for their password, API key or payment details.
- **Account recovery:** send a reset link to the account's email. If the user lost access to that email, don't change it on request; ask for proof that's already on file (e.g. a past receipt number) and record the decision.
- **Refunds:** within 14 days, approve from Admin → Billing (Finance role). The order changes only when the payment provider confirms.
- **Abuse reports:** Moderator role reviews Admin → Reports; suspend packages or accounts with a written reason (audited).
- Response targets you can sustain alone: first reply within 2 business days; security reports within 24 hours.

## 3. Incident response

1. **Detect:** health check alert, user report, error spike in Admin → System health / Cloud.
2. **Stabilise:** if code execution is being abused, turn off `playground.signed_in` and/or `cloud.deploys` in Admin → Feature flags. If registrations are being abused, turn off `registrations.open`. If payments look wrong, turn off `billing.checkout`.
3. **Contain secrets:** if a secret may have leaked, rotate it at the provider (Stripe, SMTP, AI keys), update `platform/.env`, restart. If `OUMUA_SECRETS_KEY` leaked, ask users to rotate their Cloud app secrets.
4. **Communicate:** short status note on your social channels and, if user data was involved, follow the legal notification rules for your jurisdiction (ask counsel).
5. **Recover:** restore from backup if data is damaged (section 4).
6. **Write it up** within a week: timeline, cause, fix, prevention. Keep these in a private `incidents/` folder.

## 4. Backup and recovery

- **Backup:** `npm run backup -- /opt/oumua/backups` (online, consistent, integrity-checked; keeps the newest 14). Schedule it nightly (`infrastructure/cron.example`). Copy backups off the server weekly (another provider or an encrypted download).
- **Also back up** `platform/.env` (especially `OUMUA_SECRETS_KEY` — without it, Cloud secrets can't be decrypted) in a password manager, not in the repository.
- **Restore:**
  ```sh
  sudo systemctl stop oumua
  cp /opt/oumua/backups/oumua-<timestamp>.db /opt/oumua/data/oumua.db
  rm -f /opt/oumua/data/oumua.db-wal /opt/oumua/data/oumua.db-shm
  sudo systemctl start oumua
  npm run health -- https://<domain>
  ```
- **Monthly restore test:** restore the latest backup into a temporary folder and start a second instance on another port with `OUMUA_DB_PATH` pointing at it.
- **Disaster recovery (server lost):** new server → follow SETUP_GUIDE "Production" → restore `.env` from your password manager → restore the newest off-site backup → update DNS. Target: back online within a day.

## 5. Release procedure

1. `npm test` must pass (all suites; browser journeys need Playwright + Chromium).
2. Update `CHANGELOG.md`, bump `version` in `package.json` and `VERSION` in `src/cli.ts`.
3. Commit and tag: `git tag vX.Y.Z`.
4. `npm run release -- X.Y.Z` → `releases/oumua-X.Y.Z.zip` + SHA-256 (never overwrites).
5. Back up the production database, deploy (`git pull` or upload the zip), `npm run build`, `sudo systemctl restart oumua` (migrations run automatically), `npm run health`.
6. Announce with the community template in LAUNCH_PLAN.md.

Rollback: restore the previous release folder and the pre-deploy backup. Migrations only add tables and columns, so an older build can usually run on a newer database, but restore the backup if in doubt.

## 6. Intellectual-property inventory

| Asset | Location | Notes |
|---|---|---|
| Language design and spec | `docs/SPEC.md` | |
| Compiler, VM, stdlib, CLI, language service | `src/` | |
| Platform (accounts, registry, marketplace, billing, mail, cloud, admin) | `platform/` | |
| Web products and design system, brand assets (wordmark, symbol, icons) | `web/` | |
| Documentation and business documents | `docs/` | |
| Tests | `tests/` | |

**Important for ownership and a future sale:** this code was written with substantial assistance from an AI model. How copyright applies to AI-assisted code differs between countries and is still developing. Before relying on IP ownership (fund-raising, licensing, selling the business), get advice from an IP lawyer, keep the git history as a record of authorship and direction, and decide on a license (the README proposes Apache-2.0 for the core; no LICENSE file is included until you choose). Register the "OUMUA" name and logo as trademarks only after a lawyer checks availability.

## 7. Third-party dependencies and licenses

| Component | Used for | License | Shipped? |
|---|---|---|---|
| Node.js (≥ 22.5) | runtime | MIT and others | installed separately |
| TypeScript | build only | Apache-2.0 | dev dependency |
| @types/node | build only | MIT | dev dependency |
| CodeMirror 5.65.1 | Studio editor | MIT | vendored in `web/vendor/codemirror-5.65.1` (license included) |
| Monaco Editor 0.52.2 | Studio editor when its CDN is reachable | MIT | loaded from cdn.jsdelivr.net at runtime, not shipped |
| Playwright + Chromium | browser tests only | Apache-2.0 (Playwright) | not shipped |

The platform has **no runtime npm dependencies**. Re-check this table whenever a dependency is added.

## 8. Infrastructure and service-account inventory (fill in as you create them)

| Service | Purpose | Account owner | Where credentials live | Free / paid |
|---|---|---|---|---|
| Domain registrar | domain | | password manager | paid (yearly) |
| VPS provider | server | | password manager | paid (monthly) once you leave free tiers |
| DNS provider | DNS records | | password manager | often free |
| Email provider (SMTP) | transactional mail | | `platform/.env` + password manager | free tier, then paid |
| Payment provider | payments | eligible adult / business representative | `platform/.env` + password manager | per-transaction fees |
| AI provider (optional) | assistant / app AI | | `platform/.env` | usage-based |
| Code hosting (e.g. GitHub) | repository, CI | | password manager | free tier |

Use a shared business email (not a personal one) as the login for every service, enable two-factor authentication everywhere, and keep recovery codes in the password manager. This is what makes the business transferable.

## 9. Financial reporting

- Monthly: export paid orders, refunds, disputes (Admin → Billing and the provider dashboard), the provider's payout report, and all expense receipts into a spreadsheet; compute revenue, fees, refunds, costs, profit, MRR, churn and creator balances owed.
- Keep business money in a separate account.
- Creator payouts: record each payout against the creator's ledger balance.

## 10. Customer metrics

Admin → Growth funnel: activation funnel, WAU/MAU, 7/28-day retention by weekly cohort, conversion to paid, churn, GMV, Cloud usage, referrals, sources. Export monthly snapshots for a metrics history (useful for investors or buyers).

## 11. Ownership and access

| Access | Who | How it's granted / revoked |
|---|---|---|
| Platform owner role | you | first account with `OUMUA_BOOTSTRAP_OWNER_EMAIL`; owner role changes only by an owner |
| Admin / moderator / support / finance | staff | Admin → Users → Change role (audited) |
| Server SSH | you | SSH keys only; remove keys when people leave |
| Provider dashboards | you (+ staff with their own logins) | never share one login |

## 12. Sale readiness (not legal advice)

What already helps: documented architecture and setup, tests, no runtime dependencies, an audit log, data export, transferable infrastructure (one server, one database, scripted setup). What a buyer will still need: clear IP ownership (section 6), a chosen license, clean financial records, contracts and terms reviewed by a lawyer, and evidence of real usage. Don't describe the business as ready to sell until a lawyer and an accountant have reviewed it.
