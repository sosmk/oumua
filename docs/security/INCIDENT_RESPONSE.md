# Incident response guide

## 1. Detect and record
Write down what was noticed, when, and by whom. Start a timeline. Don't delete logs or data.

## 2. Contain
| Situation | Immediate action |
|---|---|
| Suspected sandbox escape or abuse | Admin → Feature flags: turn off `playground.signed_in` and `cloud.deploys`; suspend the account; stop affected apps |
| Leaked provider key (Stripe, SMTP, AI) | revoke and rotate it at the provider, update `platform/.env`, restart |
| Leaked `OUMUA_SECRETS_KEY` | treat all Cloud secrets as exposed: ask owners to rotate them; generate a new key and re-enter secrets |
| Compromised staff account | suspend it, revoke its sessions and API keys, review the audit log |
| Malicious package | suspend the package (Admin → Packages), yank versions, notify dependents |
| Payment fraud | turn off `billing.checkout`, review orders and disputes in Stripe |
| Server compromise | take it offline, preserve the disk for analysis, rebuild from known-good sources and backups |

## 3. Assess
Use Admin → Audit and Security events, server logs and provider dashboards to establish what was accessed and when.

## 4. Notify
Tell affected users promptly and plainly: what happened, what data was involved, what you've done, what they should do. Personal-data breaches can have legal notification deadlines (for example 72 hours under the GDPR); get legal advice.

## 5. Recover
Fix the root cause, restore from backups if needed, re-enable features one at a time, and watch closely.

## 6. Learn
Within a week, write a short blameless review: timeline, cause, what worked, what to change. Track the follow-ups.
