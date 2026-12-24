# OUMUA security model (v1.0)

## Trust boundaries

| Input | Treated as | Controls |
|---|---|---|
| `.oum` source and `.oumb` bytecode | untrusted | bytecode verifier (opcodes, operand ranges, jump targets, debug ranges) before execution |
| JSON text (`json.decode`) | untrusted | decoded only into declared types; no code execution; exact integer handling |
| AI model output | untrusted | validated against declared OUMUA types before use; tool arguments validated before any tool code runs |
| AI tool execution | untrusted intent | per-agent capability scope (`allow`), optional per-call human approval, max steps, budgets |
| Environment secrets | sensitive | read by the host at call time; never in bytecode, logs, audit, or errors (redaction of known keys and `sk-…` patterns) |

## Capabilities

The host grants coarse permissions (`fs`, `net`, `process`; CLI flags and `[permissions]`).
AI agents further restrict their tools to the capabilities in their `allow` list:
`fs.read`, `fs.write`, `net`, `process`, `env`. The VM enforces this per fiber, so async work
started by a tool cannot escape it. Process execution never uses a shell (`execFile`), has a timeout
and a 16 MB output cap, and is disabled unless explicitly allowed.

## Resource limits

`VMOptions.instructionBudget` and `maxFrames` (default 20 000) bound runaway programs; `range()`
and `String.repeat` refuse huge allocations; AI calls have timeouts, retry caps, `maxSteps`, and
cost/token budgets.

## Platform server (v0.3)

* **Passwords**: scrypt (N=16384, r=8, p=1, 16-byte salt), timing-safe compare; a dummy hash runs for
  unknown emails so login timing doesn't reveal accounts. Minimum 10 characters.
* **Sessions**: random 32-byte token in an `HttpOnly; SameSite=Lax` cookie (`Secure` when
  `OUMUA_SECURE_COOKIES=1`); the DB stores only its SHA-256. Password change/reset revokes other sessions.
* **CSRF**: every cookie-authenticated write must send `x-oumua-csrf: 1` (a custom header that a
  cross-site form cannot set). API-key (Bearer) requests are exempt because browsers never attach them.
* **API keys**: shown once; only a hash is stored; revocable; usable for the registry and CLI.
* **Authorization**: every protected route checks the user, org role or project access on the server.
  Projects a user cannot read return 404 (no existence leak). Platform roles (owner, admin, support,
  moderator, developer, finance) gate moderation; all admin and membership actions write to `activity`.
* **Rate limits**: fixed windows per IP (all API traffic, register, login, reset) and per user (assistant, runs, export); the assistant also has a daily token limit.
* **Headers**: CSP (`default-src 'self'`, scripts from self and cdn.jsdelivr.net for Monaco),
  `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`; static files are path-traversal safe.
* **Secrets**: provider keys are read from the environment only and are never sent to the browser.

## Sandboxed runner and Cloud apps

Untrusted programs (Playground and Studio runs, Cloud apps) run in a **separate Node process**, never inside the web server: `--permission` with read access only to the compiled toolchain (no fs writes, no child processes, no worker threads, no native addons), `--disallow-code-generation-from-strings`, a heap cap, an empty environment, `cwd /`, a wall-clock SIGKILL, an output cap and a VM instruction budget.

On top of that, `OUMUA_SANDBOX` (platform/sandbox.ts) selects an OS-level boundary:

* **`namespaces`** — util-linux `unshare` creates new user, network, PID, IPC, UTS and mount namespaces and `prlimit` caps address space, core dumps, open files and file size. The process has no network interfaces except an isolated (down) loopback, cannot see host processes, and has no host privileges.
* **`container`** — Docker with `--network none`, read-only root, `--cap-drop ALL`, `no-new-privileges`, uid 10001, memory/CPU/PID and file-descriptor limits, and only the toolchain mounted read-only. The image is built locally from the Node binary (`scripts/build-runner-image.sh`).
* **`auto`** picks `namespaces` when the kernel allows it, otherwise `none` with a warning. Cloud apps that enable outbound network keep the network but every other restriction.

`tests/sandbox.test.ts` runs the worker self-test in each mode and asserts: no connection to a service on the host, no non-loopback interfaces, own PID namespace (namespaces mode), no file writes, no process spawning, empty environment — and that programs and Cloud apps still work.

**Not independently reviewed.** These are standard mechanisms, configured carefully and tested here, but nobody outside the project has tried to break them. The server refuses `OUMUA_PLAYGROUND_PUBLIC=1` with `OUMUA_SANDBOX=none`, and anonymous execution must stay off until an independent review is done. Seccomp profiles and microVMs (gVisor, Firecracker) are recommended additional layers; see `docs/security/HARDENING.md`.

## Studio Desktop

* The local workspace server binds 127.0.0.1 only, validates the Host header (DNS-rebinding protection), requires a per-launch 256-bit token (HttpOnly SameSite=Strict cookie or header), and requires the CSRF header on writes. It never sends CORS headers.
* File APIs are confined to project folders with path validation plus realpath checks against symlink escapes; dot-folders are never exposed.
* The Electron window uses context isolation, the renderer sandbox, no Node integration, a navigation allow-list, a deny-all permission handler and a two-function preload bridge.
* The account API key is encrypted with a key held by the OS keychain (Electron `safeStorage`); without a keychain it is stored in a user-only (0600) file and the UI says so. It is never returned to the page.
* The integrated terminal is the user's own shell with their own permissions, reachable only with the token.

## Packages

* No install scripts exist in the format; installing only writes `.oum`/docs files under `oumua_modules/`.
* Archives are deterministic; every file path is validated (no `..`, no absolute paths, allowlisted extensions).
* `oumua.lock` records a `sha256-` integrity per package; installs verify it and `oumua audit` re-checks installed files.
* Versions are immutable once published; yanking hides a version from new resolution only.
* The registry rejects packages that contain what looks like private keys or API keys, and files over 1 MB.
  This is a heuristic scan, not malware analysis.
* Registry content is never executed on the server.

## Administration

* Platform roles: owner, admin, moderator, support, finance, developer. The permission matrix (`PERMISSIONS` in `platform/app.ts`) is checked on the server for every admin route; the UI hides sections only for convenience.
* Only the owner can grant or remove the owner/admin roles; the last owner can't be demoted; nobody can change their own role or suspend themselves; suspending revokes sessions.
* Support tools are limited to actions the user could take themselves (resend verification, send a reset link, sign out everywhere). No impersonation, no password or secret viewing.
* Every admin and moderation action is written to the audit log; failed logins are recorded as security events with masked identifiers and never with passwords.
* Feature flags let the owner switch off registration, reviews, Playground execution, Cloud deploys and checkout instantly.

## Payments

* No card data touches OUMUA: checkout runs on the provider's hosted page.
* An order becomes **paid only from a signed provider webhook** (HMAC-SHA256 over timestamp + raw body, 5-minute tolerance, timing-safe compare). Browser redirects grant nothing. Webhooks are idempotent (event ids are stored).
* Amount mismatches between the order and the provider's event are refused and recorded as security events.
* Fraud controls: verified email required, checkout rate limits, cap on pending orders, purchases blocked after repeated disputes, disputes revoke access immediately.
* Paid package archives are served only to entitled users (or maintainers); the CLI uses the buyer's API key.
* Checkout is inert until provider keys exist *and* the owner turns on `billing.checkout`.

## Email

* SMTP with STARTTLS or implicit TLS and certificate verification; the client refuses to send without TLS unless `SMTP_REQUIRE_TLS=0` (only for a local relay).
* Header injection is rejected; message bodies are escaped in the HTML template.
* Marketing mail goes only to verified, opted-in users, carries a signed one-click unsubscribe (HMAC with a server secret) and `List-Unsubscribe` headers; transactional and marketing mail are separated.

## Cloud

* Each live release runs in its own worker process with the same restrictions as the runner (`--permission`, read-only toolchain, empty OS environment, heap cap, no code generation from strings). Outbound network is off unless the app owner enables it.
* Secrets are encrypted at rest with AES-256-GCM (`OUMUA_SECRETS_KEY`), never returned by the API, and only passed to the app's own worker.
* Apps served under `/apps/<name>/` share the platform origin, so the proxy strips `Cookie` and `Authorization` from requests, drops `Set-Cookie` and CORS headers from responses, and adds `Content-Security-Policy: sandbox …` so app pages run with an opaque origin and can't use the platform session. Serving apps on a separate domain (`OUMUA_APPS_DOMAIN`) is stronger and recommended in production.
* Per-app limits: request timeout (10 s, then the instance restarts), 1 MB request bodies, storage quotas, log retention, crash-restart backoff.
* The same caveat as the runner applies: Node's permission model is defence in depth, not a complete sandbox (it doesn't restrict network sockets at the OS level). Use a container wrapper (`OUMUA_CLOUD_PREFIX`) with no network for apps that don't need it, and have the isolation reviewed before offering Cloud to untrusted users.

## Analytics and privacy

* Page views are counted per path and day with an optional campaign tag; no cookies, IP addresses or user ids; skipped when the browser sends Do Not Track.
* Usage counters are daily aggregates; no content is recorded.
* Referral links attribute sign-ups only; there are no rewards and no tracking cookies.

## What is NOT yet safe

* **The CLI** runs programs in its own process; that is fine for your own code and is not an isolation boundary.
* **The runner and Cloud workers** are not independently verified against hostile code (see above). Don't enable anonymous execution or open Cloud to untrusted users before container isolation is in place and reviewed.
* **Payments** have been verified only against a local stand-in for the provider; do a full test-mode purchase, refund and dispute with your real provider account before going live.
* **No independent security audit** has been done.
* **SQLite** is single-node; there is no replication. Back up the DB file (`npm run backup`).
* **Live AI providers** are wire-format tested against local emulators only until you run them with
  real keys (see `docs/AI.md` → "Verify a provider").
* **Pricing** used for cost estimates is whatever you configure; OUMUA ships no price table.

## Reporting

Until a security contact is set up, report issues privately to the project owner rather than in
public issue trackers.
