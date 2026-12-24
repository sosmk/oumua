# OUMUA v1.0.0 — security report

This is a self-assessment, not an independent audit.

## What changed in 1.0
- **OS-level isolation** for untrusted code (`OUMUA_SANDBOX`): Linux namespaces (user, network, PID, IPC, UTS, mount + `prlimit`) or Docker (no network, read-only, no capabilities, no-new-privileges, uid 10001, cgroup limits). Verified by self-test probes in `tests/sandbox.test.ts`. The server refuses public execution without isolation.
- **Desktop app** threat surface: local server bound to 127.0.0.1 with Host validation, per-launch token, SameSite=Strict cookie, CSRF header, no CORS; path confinement with realpath checks (symlink escape test); Electron context isolation, renderer sandbox, navigation allow-list, deny-all permissions; API key encrypted via OS keychain.
- **CSP fix**: all inline scripts removed (they were being blocked); a test prevents regressions.
- **Billing fix**: plan replacement now cancels the old subscription at the provider (prevents double charges).
- Security documentation set in `docs/security/`.

## Audit performed
- Repository scan for committed secrets (Stripe, AWS, private keys): none found; only `.env.example` with names.
- Release archives built with `git archive` and checked for `.git`, `node_modules`, `.env`, databases, `data/` and credential files.
- Reviewed authentication, sessions, CSRF, RBAC, rate limits and secrets handling (unchanged from 0.9 and covered by `platform`/`admin` suites).
- Reviewed new endpoints: downloads (safe file-name pattern, served only from the verified manifest), site config (https-only links), learn progress (lesson id pattern), onboarding (own data only).

## Open items
| Item | Severity | Status |
|---|---|---|
| No independent review of the sandbox | High | **Release blocker** for anonymous execution and broad Cloud access |
| No 2FA | Medium | roadmap |
| Single-server in-memory rate limits | Medium | documented; scaling path in ARCHITECTURE |
| Docker group access for the service user is root-equivalent | Medium | use rootless Docker or a separate runner host (HARDENING.md) |
| Unsigned desktop builds until certificates exist | Medium | labelled on the downloads page |
| Monaco CDN allowed by CSP | Low | CodeMirror bundled fallback |
| Package scanning is not malware analysis | Low | documented |
| Payments verified only against a stand-in | High for billing | **Release blocker** for billing |

Details: docs/security/SECURITY_LIMITATIONS.md, THREAT_MODEL.md, CHECKLIST.md.
