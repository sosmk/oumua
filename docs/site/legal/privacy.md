# Privacy notice (draft)

> **Draft for legal review.** This describes what the software actually stores. A qualified lawyer must review it (and add the operator's identity, legal bases, retention periods and data-transfer details) before you accept users.

## What we store

- **Account:** email address, username, display name, bio, password hash (scrypt — never the password), email-verification and notification preferences.
- **Sessions and API keys:** only SHA-256 hashes of tokens and keys, plus the device user-agent and IP address of active sessions.
- **Your work:** projects and files, packages you publish, reviews, Playground share links, Cloud apps (code, settings, encrypted secrets, app storage, logs and metrics).
- **Activity log:** security-relevant actions (sign-ins, failed sign-ins with masked identifiers, changes to keys, publishing, moderation) with IP addresses, for security and abuse prevention.
- **Usage counters:** daily aggregate counts (for example "runs per day") linked to your user id; no page content or keystrokes.
- **AI assistant:** token counts and estimated cost per call. Prompts and code you send to the assistant are forwarded to the configured AI provider and are not stored by us.
- **Billing:** orders, subscriptions and invoices, and the payment provider's customer reference. Card details are handled by the payment provider and never reach our servers.
- **Email:** a delivery log (recipient, subject, status).

## What we don't do

No advertising trackers, no third-party analytics scripts, no selling of personal data.

## Your choices

- Download all your data (Account → Download my data).
- Delete your account (Account → Delete account). Financial records we're legally required to keep are retained without your account link; published packages remain available without your name.
- Product-news emails are opt-in and include an unsubscribe link. Account and security emails can't be turned off.

## Processors

[List the hosting provider, email provider, payment provider and AI providers you configure, with links to their privacy terms.]

## Contact

[operator contact and, where required, data-protection contact]
