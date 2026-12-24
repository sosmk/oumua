# Deployment reference (v1.0)

The step-by-step instructions are in **[SETUP_GUIDE.md](SETUP_GUIDE.md)**. This page is the technical reference.

## Topology

One Linux server running:

- the OUMUA platform (`node dist/platform/main.js`, systemd unit in `infrastructure/systemd/oumua.service`), bound to `127.0.0.1:8787`;
- Caddy (or any reverse proxy) terminating HTTPS (`infrastructure/Caddyfile`); disable response buffering for Server-Sent Events;
- the SQLite database in `data/` on persistent disk;
- sandboxed worker processes started by the platform (runs and Cloud apps).

Requirements: Node.js ≥ 22.5 (`node:sqlite`, permission model), ≥ 2 GB RAM for small deployments (each live Cloud app is a separate process).

## Configuration

All settings are environment variables documented in `platform/.env.example`. Production essentials: `OUMUA_PUBLIC_URL` (https), `OUMUA_SECURE_COOKIES=1`, `OUMUA_DB_PATH` on persistent storage, `OUMUA_SECRETS_KEY` (backed up), SMTP settings, `OUMUA_MAIL_LOG=0`, `OUMUA_PLAYGROUND_PUBLIC=0`.

The platform reads the client IP from the socket. Behind a proxy on the same host this is the proxy's address, so per-IP rate limits become global; acceptable for small deployments, otherwise extend `App` to trust `X-Forwarded-For` from your proxy only.

## Process isolation

Set `OUMUA_SANDBOX` to choose how untrusted programs (Playground and Studio runs, Cloud apps) are isolated. The same mode applies to both.

| Mode | What it adds to the Node permission model | Requirements |
|---|---|---|
| `namespaces` | new user, network, PID, IPC, UTS and mount namespaces (no network, no view of host processes) + resource limits via `prlimit` | Linux with unprivileged user namespaces (`unshare` from util-linux) |
| `container` | Docker container: no network, read-only root, all capabilities dropped, no-new-privileges, uid 10001, memory/CPU/PID limits | Docker; build the image with `sh scripts/build-runner-image.sh` |
| `auto` (default) | `namespaces` when available, otherwise `none` with a warning | |
| `none` | nothing (development only) | |

Cloud apps that enable outbound network keep network access (no `--net` namespace / no `--network none`) but keep every other restriction.

Both modes are covered by automated tests (`tests/sandbox.test.ts`): the worker's self-test proves it cannot connect to a service on the host, sees only a loopback interface (or none), runs in its own PID namespace, cannot write files or start processes, and has an empty environment. **They have not had an independent security review**; keep `OUMUA_PLAYGROUND_PUBLIC=0` (the server refuses to enable it with `OUMUA_SANDBOX=none`). See `docs/security/HARDENING.md`.

## Docker for the platform itself

`infrastructure/Dockerfile` and `docker-compose.yml` build and run the server with the database on a volume. Not built or tested here.

## Database

- Migrations run automatically at start-up (10 versions; `schema` in `/api/health`).
- Backups: `npm run backup -- <folder>` (online `VACUUM INTO` + integrity check; keeps 14). Schedule with `infrastructure/cron.example`.
- Restore and disaster recovery: docs/OPERATIONS.md §4.

## Email, payments, AI, Cloud domains

See SETUP_GUIDE steps 12, 16, 17 and 18. Stripe webhook endpoint: `https://<domain>/api/billing/webhook`.

## Health checks

`npm run health -- https://<domain>` checks the API, the main pages, docs content, billing status and Playground config; exit code 0 means healthy. `GET /api/health` returns `{ok, service, schema, time}` for external monitors.

## CI

`.github/workflows/ci.yml` builds and runs the test suite on pushes and pull requests (browser journeys skip without Playwright). `.github/workflows/desktop.yml` builds the desktop installers on macOS, Windows and Linux and smoke-tests each package.

## Downloads center

Release files live in `OUMUA_RELEASES_DIR` (default `data/releases`). Add them with `node scripts/publish-release.mjs --version X.Y.Z --notes-file notes.md <files…>` (or `--url` for files hosted elsewhere). The website lists only files that exist and match their recorded SHA-256; Admin → System shows any that were skipped and why.
