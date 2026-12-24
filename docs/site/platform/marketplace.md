# Marketplace

The [Marketplace](/marketplace/) lists every public package with its README, versions, dependencies, dependents, downloads, ratings and reviews.

## Find and install

Search by keyword or browse by category (library, extension, tool, AI agent, AI tool, integration, template, starter, UI component). On an item page:

- **Add to a project** shows the `oumua add` command, or use Studio's **Packages: add package**.
- **Create a project from this** for templates and starters.

## Publish

1. Verify your email address.
2. Create an API key in **Account → API keys** and run `oumua login`.
3. Fill in `[package]` in `oumua.toml` (name, version, entry, description, category, keywords, license, repository).
4. `oumua test`, then `oumua publish --dry-run` to see exactly what will be uploaded, then `oumua publish`.

Details and registry rules: [Package manager](#/platform/packages).

## Listing and reviews

Maintainers can edit the listing (description, category, keywords, links) and see downloads and reviews in the [publisher dashboard](/marketplace/#/dashboard). Signed-in users can rate and review packages; reviews can be reported and are moderated.

## Trust and safety

- Installing never runs package code.
- Uploads are scanned for private keys and API keys.
- Verified-creator badges are granted by moderators.
- **Report this package** sends a report to moderators, who can suspend packages. Moderation actions are audited.

## Paid items and creator payouts

The platform supports setting prices for packages, but **paid sales are only possible when the server operator has connected a payment provider and switched checkout on**, and **creator payouts are not enabled**. Payouts will only be switched on once payout infrastructure, creator eligibility checks, accounting, tax and compliance work, and payment testing are complete. The planned platform commission is 15% of each sale. See [Billing](#/platform/billing).
