# Known limitations (v1.0.0)

## Needs your accounts, infrastructure or outside review
* **Payments:** the Stripe integration is tested only against a local stand-in in this repository. Live use needs a Stripe account held by an adult or an authorized business representative, business/legal/tax setup, test-mode verification with real Stripe, and the `billing.checkout` flag.
* **Creator payouts:** balances are tracked; payouts are **not enabled** and not implemented as transfers.
* **Email:** needs an SMTP provider and a verified sending domain.
* **AI providers:** adapters are tested against local emulators; real calls need your keys.
* **Desktop installers:** `.dmg`, `.exe`, `.AppImage` and `.deb` are produced by CI on macOS, Windows and Linux runners; they were not built or launched in this build environment. Signing and notarization need an Apple Developer account and a Windows code-signing certificate.
* **Sandbox:** Linux namespace and Docker container isolation are implemented and tested here, but have had **no independent security review**. Anonymous execution stays off and refuses to start without isolation.
* **Custom domains / per-app hostnames:** need DNS and TLS at your reverse proxy; not exercised against public DNS.
* **Monaco** editor loads from a CDN; offline Studio uses the bundled CodeMirror editor.

## Not built
* Full terminal emulator in Studio Desktop (the integrated terminal is line-based; no pty).
* Team (per-seat) billing, enterprise contracts and SSO.
* Usage-based Cloud or AI billing beyond plan limits.
* Database standard library, AI agent memory and streaming.
* Binary HTTP responses for Cloud apps; WebSockets.
* Third-party editor extensions (VS Code etc.).
* Automatic in-place desktop updates (Studio notifies and links to the downloads page).

## Technical limits
* Oumua Core compiles for ARM and RISC-V microcontrollers but has not been run on a physical board. It has no files, network, processes, crypto or AI.
* SQLite: one API server process; see docs/ARCHITECTURE.md for scaling limits and the migration path.
* In-memory rate limits, run registry and Cloud instance registry (reset on restart).
* Per-IP rate limits see the proxy's IP when behind a local reverse proxy.
* Cloud apps handle one request at a time; 10 s request timeout; 1 MB request bodies; ~5,000 log lines kept per app.
* Package scanning detects secrets and oversized files only; it is not malware analysis.
* Flat package resolution (one version per package).
* The formatter doesn't reflow long lines.
* Studio Desktop on macOS and Windows runs programs with the Node permission model and resource limits only (Linux adds namespaces); it runs your own code on your own machine.

## Legal and business
* Terms and privacy notice are drafts that need legal review.
* No LICENSE file until the owner chooses one.
* No independent security audit.
