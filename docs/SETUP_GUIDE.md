# Setup guide (step by step, for beginners)

This guide assumes you've never run a server. Every command is copy-and-paste; the line under it says what it does. **Never paste passwords, API keys or secret values into a chat with anyone (including an AI assistant).** You only ever type them into `platform/.env` on your own machine or into a provider's website.

There are four stages: **A. Local development → B. Private testing → C. Public launch → D. Production.** Do them in order.

---

## Accounts and services you may need

| Service | Needed for | Required? | Cost | Notes |
|---|---|---|---|---|
| Node.js | running OUMUA | Yes | Free | nodejs.org |
| A computer you control | local development | Yes | — | Windows, macOS or Linux |
| Code hosting (e.g. GitHub) | backups of code, CI | Recommended | Free tier | |
| Domain name | public launch | For C/D | Paid yearly | any registrar |
| Linux server (VPS) | public launch | For C/D | Paid monthly (small VPS); free tiers exist but are limited and change (Oracle cut its Always Free allowance in June 2026) | |
| Email provider with SMTP | verification and reset emails | For C/D | Free tier (e.g. Resend: 3,000/month, 100/day), then paid | |
| Payment provider (e.g. Stripe) | selling Pro and Marketplace items | Optional | Per-transaction fees (Stripe US: 2.9% + 30¢) | **Must be opened by an adult (18+) or the business's authorised representative.** Stripe lets 13–17-year-olds sign up only with a legal guardian as account owner. |
| AI provider (Anthropic/OpenAI) | real AI in the assistant and apps | Optional | Usage-based | |
| Accountant / lawyer | taxes, terms, privacy | Before charging money | Paid | **Business registration, contracts and tax filings may legally require an adult or authorised representative.** Don't work around that. |

---

## A. Local development (your own computer, free)

### 1. Install Node.js
Download the **LTS** version from https://nodejs.org and install it (accept the defaults).

### 2. Open a terminal
- **Windows:** press Start, type `PowerShell`, open it.
- **macOS:** press Cmd+Space, type `Terminal`, open it.
- **Linux:** open your Terminal app.

Check Node:
```sh
node --version
```
*Prints the version. It must be v22.5.0 or newer.*

### 3. Extract the archive
Double-click `oumua-<version>.zip` (or right-click → Extract All). You get a folder called `oumua`.

### 4. Open that folder in the terminal
```sh
cd path/to/oumua
```
*Moves the terminal into the folder.* Tip: type `cd ` (with a space) and drag the folder onto the terminal window, then press Enter.

### 5. Install and build
```sh
npm run setup
```
*Installs the build tools, builds everything, creates `platform/.env` with a fresh secret key, and creates the `data/` folder.* Safe to run again.

### 6. Start the platform
```sh
npm run platform:dev
```
*Starts the website and API on your computer.* Leave this window open; press Ctrl+C to stop.

### 7. Open the website
Go to **http://localhost:8787** in your browser.

### 8. Create your account (and become the owner)
1. Stop the server (Ctrl+C).
2. Open `platform/.env` in a text editor and set `OUMUA_BOOTSTRAP_OWNER_EMAIL=you@example.com` (your email).
3. Start it again with `npm run platform:dev`.
4. On the website, click **Create account** using that email.
5. Locally there's no email sending yet: the verification link is printed in the terminal (look for `[oumua-mail]`). Open it in your browser.

You now see **Admin** in the top bar.

### 9. Run the tests (optional)
```sh
npm test
```
*Builds and runs the whole test suite. Browser tests are skipped unless Playwright and Chromium are installed.*

---

## B. Private testing (still free; invite a few people)

Pick one:

- **On your computer, for people on your network:** set `OUMUA_HOST=0.0.0.0` in `platform/.env`, restart, and share `http://<your-computer's-IP>:8787`. Only do this on a network you trust.
- **On a small server:** follow section D, but use a test subdomain and keep `registrations.open` on only while you're inviting testers (Admin → Feature flags).

Use Admin → Feature flags to switch things off quickly if something goes wrong. Keep `OUMUA_PLAYGROUND_PUBLIC=0`.

---

## C. Public launch checklist

Do all of these before you share a public link:

1. **Domain** pointed at your server (section D, step 4).
2. **HTTPS** working (Caddy does this automatically).
3. **Email delivery** configured (step 12) and tested by registering a second account.
4. **Backups** scheduled (step 19) and one restore tested.
5. **Terms and privacy notice** reviewed by a lawyer and linked in the footer (drafts are in `docs/site/legal/`).
6. `OUMUA_SECURE_COOKIES=1`, `OUMUA_MAIL_LOG=0`, `OUMUA_PLAYGROUND_PUBLIC=0`.
7. `npm run health -- https://your-domain` passes.

---

## D. Production deployment (a Linux server)

### 10. Rent a server
Create an Ubuntu LTS server with **at least 2 GB of memory** at a VPS provider. Add your SSH key when asked. Note its IP address.

### 11. Install the software on the server
From your computer:
```sh
ssh root@YOUR_SERVER_IP
```
*Logs in to the server.* Then on the server:
```sh
apt update && apt -y upgrade
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt -y install nodejs zip caddy
adduser --system --group --home /opt/oumua oumua
```
*Updates the system, installs Node.js 22, zip and the Caddy web server (Caddy may need its own repository on some systems — see caddyserver.com/docs/install), and creates a user for OUMUA.*

Copy the archive to the server (run this **on your computer**):
```sh
scp oumua-<version>.zip root@YOUR_SERVER_IP:/opt/
```
Back on the server:
```sh
cd /opt && unzip -o oumua-<version>.zip && chown -R oumua:oumua /opt/oumua
cd /opt/oumua && sudo -u oumua npm run setup
```
*Unpacks OUMUA into /opt/oumua and builds it.*

### 12. Configure environment variables
```sh
sudo -u oumua nano /opt/oumua/platform/.env
```
*Opens the configuration file. Use the arrow keys to edit, Ctrl+O then Enter to save, Ctrl+X to exit.* Set:
```text
OUMUA_PUBLIC_URL=https://your-domain.com
OUMUA_SECURE_COOKIES=1
OUMUA_DB_PATH=/opt/oumua/data/oumua.db
OUMUA_BOOTSTRAP_OWNER_EMAIL=you@your-domain.com
OUMUA_MAIL_LOG=0
```

**Email** (from your email provider's dashboard → SMTP settings; verify your domain there first by adding the DNS records it shows you):
```text
SMTP_HOST=<provider's SMTP host>
SMTP_PORT=587
SMTP_USER=<username>
SMTP_PASS=<password or API key>
MAIL_FROM=OUMUA <no-reply@your-domain.com>
```

### 13. Create the database and start the service
The database is created automatically on first start (migrations run by themselves).
```sh
cp /opt/oumua/infrastructure/systemd/oumua.service /etc/systemd/system/
mkdir -p /opt/oumua/data /opt/oumua/backups && chown -R oumua:oumua /opt/oumua
systemctl daemon-reload && systemctl enable --now oumua
systemctl status oumua --no-pager
```
*Installs OUMUA as a service that starts on boot, and shows whether it's running ("active (running)").*

### 14. Put it on your domain with HTTPS
At your domain registrar's DNS settings, create an **A record** for `your-domain.com` pointing to `YOUR_SERVER_IP`. Then on the server:
```sh
cp /opt/oumua/infrastructure/Caddyfile /etc/caddy/Caddyfile
nano /etc/caddy/Caddyfile        # replace example.com with your-domain.com, save
systemctl reload caddy
```
*Caddy gets a free HTTPS certificate automatically and forwards traffic to OUMUA.*

### 15. Verify the deployment
```sh
cd /opt/oumua && sudo -u oumua npm run health -- https://your-domain.com
```
*Checks the main pages and API. Every line should show ✔.* Then register your owner account on the website and confirm the verification email arrives.

### 16. Configure AI providers (optional)
Create an API key in the provider's console. Add to `platform/.env`:
```text
OUMUA_ASSIST_MODEL=anthropic:<model-id>
ANTHROPIC_API_KEY=<your key>
OUMUA_AI_PRICING={"anthropic:<model-id>":"<input price>/<output price>"}
```
Use the model id and prices from the provider's own pricing page. Restart: `systemctl restart oumua`. Admin → System health shows which keys are present (never their values). Read the AI cost guardrail in `docs/BUSINESS_MODEL.md` first.

### 17. Configure payments (only when legally ready)
1. An adult or the business's authorised representative creates the Stripe account and completes verification.
2. In Stripe → Developers → Webhooks, add the endpoint `https://your-domain.com/api/billing/webhook` with the events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.
3. Put the **test** keys in `platform/.env` first:
   ```text
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```
4. Restart, then in Admin → Feature flags turn on `billing.checkout`.
5. Buy Pro with a Stripe test card, check Account → Plan shows Pro, then refund it from Admin → Billing.
6. Only after terms, refunds, taxes and the provider's requirements are sorted out, switch to live keys (`sk_live_...` and the live webhook secret).

### 18. Configure Cloud
Cloud works out of the box at `https://your-domain.com/apps/<app>/`. Optional extras:
- **Per-app hostnames:** set `OUMUA_APPS_DOMAIN=apps.your-domain.com`, create a wildcard DNS record `*.apps.your-domain.com` → your server, and enable wildcard HTTPS in Caddy (needs a DNS-provider plugin; see Caddy docs).
- **Custom domains for users:** set `OUMUA_CLOUD_DOMAIN_TARGET=your-domain.com` so users see the CNAME to create.
- **Stronger isolation:** build the runner image (`docker build -f infrastructure/runner.Dockerfile -t oumua-runner .`) and set `OUMUA_CLOUD_PREFIX` / `OUMUA_RUNNER_PREFIX` as shown in `docs/DEPLOYMENT.md`. **Have someone verify the isolation before you let strangers run code.**

### 19. Back up the database
```sh
crontab -u oumua -e
```
*Opens the scheduler.* Paste the backup line from `infrastructure/cron.example`, save. Test it now:
```sh
cd /opt/oumua && sudo -u oumua OUMUA_DB_PATH=/opt/oumua/data/oumua.db npm run backup -- /opt/oumua/backups
```
Also save a copy of `/opt/oumua/platform/.env` in your password manager (it contains the key that decrypts Cloud secrets).

### 20. If something fails
| Symptom | Check | Fix |
|---|---|---|
| Site doesn't load | `systemctl status oumua`, `journalctl -u oumua -n 100` | Read the last error lines; usually a typo in `.env` |
| HTTPS error | `journalctl -u caddy -n 50` | DNS not pointing at the server yet; wait and reload Caddy |
| No emails arrive | Admin → Email (shows the last error) | Wrong SMTP credentials, or domain not verified with the provider |
| Payments say "not available" | Admin → Billing (shows the reason) | Keys missing, or `billing.checkout` flag off |
| Data looks wrong | — | Restore the last backup (docs/OPERATIONS.md §4) |
| Server lost | — | Disaster recovery in docs/OPERATIONS.md §4 |

Updating to a new release: back up, upload and unzip the new archive over `/opt/oumua` (your `platform/.env` and `data/` stay), `sudo -u oumua npm run setup`, `systemctl restart oumua`, `npm run health`.
