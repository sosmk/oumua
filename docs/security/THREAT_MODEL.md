# Threat model

## Assets
User accounts and sessions; source code in projects; Cloud app secrets and stored data; API keys; payment records; the platform's own secrets (`OUMUA_SECRETS_KEY`, provider keys); the integrity of published packages and desktop installers; the reputation of the service.

## Actors
| Actor | Capability |
|---|---|
| Anonymous visitor | reads public pages, registers, uses the Playground editor (no execution by default) |
| Signed-in developer | runs code in the sandbox, deploys Cloud apps, publishes packages, uses the assistant |
| Malicious developer | same as above, with intent to escape the sandbox, abuse resources, or attack other users |
| Compromised package author | publishes a malicious package version |
| Network attacker | observes or modifies traffic |
| Malicious web page | runs in the same browser as a Studio Desktop user |
| Insider / compromised staff account | uses admin features |

## Threats and mitigations
| Threat | Mitigation | Residual risk |
|---|---|---|
| Sandbox escape from user code | separate process, Node permission model, namespaces or containers, resource limits, empty env | no independent review (**release blocker for anonymous execution**) |
| Sandboxed code attacking internal services | network namespace / `--network none`; tested by self-test probes | Cloud apps with outbound network can reach the internet by design |
| Resource exhaustion | instruction budgets, wall-clock kill, memory caps, PID limits, rate limits | single-server capacity; in-memory rate limits reset on restart |
| Account takeover | scrypt, rate-limited login, session hashes, reset tokens single-use, email on new API keys | no 2FA yet |
| CSRF / XSS | custom CSRF header, CSP without inline scripts, escaping in all templates, sandboxed app proxy | third-party CDN for Monaco is allowed by CSP |
| Malicious packages | no install scripts, integrity hashes, secret scanning, reports and suspension | packages run with the program's permissions when imported |
| Prompt injection against AI agents | tool allow-lists, capability scoping, approvals, budgets | the meaning of model output must still be validated by the app |
| Payment fraud / webhook forgery | HMAC-verified webhooks with timestamp tolerance, amount checks, dispute handling | depends on Stripe's controls |
| Malicious page attacking Studio Desktop's local server | 127.0.0.1 bind, Host check, per-launch token, SameSite=Strict, CSRF header, no CORS | a local malware process running as the user can read the user's files anyway |
| Tampered desktop installer | CI builds, signing/notarization when certificates are configured, published checksums | unsigned builds until the operator obtains certificates |
| Secret leakage | env-only keys, redaction in logs/audit/errors, AES-256-GCM for Cloud secrets, keychain on desktop | operator mistakes (committing `.env`) |
| Insider misuse | role-based permissions on the server, audit log for staff actions | owner account is all-powerful |
