# Security limitations (v1.0.0)

These are known gaps. Items marked **release blocker** must be resolved before the related feature is offered to the public.

1. **No independent security review** of the platform or the sandbox. **Release blocker** for anonymous code execution and for opening Cloud to untrusted users at scale.
2. **Sandbox scope.** Namespaces and container modes are tested in this repository but not against a determined attacker. There is no seccomp profile or microVM layer by default.
3. **Node permission model** alone (`OUMUA_SANDBOX=none`, and Studio Desktop on macOS/Windows) is not a security boundary: it doesn't restrict network sockets.
4. **No two-factor authentication** for accounts yet.
5. **Single server.** Rate limits, the run registry and Cloud instances are in memory; restarts reset limits.
6. **Proxy IPs.** Behind a reverse proxy, set `OUMUA_TRUST_PROXY=1`, or per-IP rate limits treat all visitors as one.
    Cloud apps with networking on can reach the public internet only: private, loopback and metadata addresses are refused inside the app process. An app that escaped the VM would not be held by that check, so also firewall the server.
7. **Package scanning** finds secrets and oversized files, not malware.
8. **Monaco from a CDN** is allowed by the CSP; self-host it or use the bundled CodeMirror to remove the dependency.
9. **Payments** are verified only against a local stand-in here. **Release blocker for billing** until verified with real Stripe test mode by the account holder.
10. **Unsigned desktop builds** until the operator has Apple and Windows signing certificates; the downloads page labels them.
11. **Legal documents** (terms, privacy) are drafts awaiting legal review.
