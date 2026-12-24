# Plans and billing

## Plans

| Plan | Price | Includes |
|---|---|---|
| **Free** | $0 | Language, CLI, Studio (desktop and web), Playground, public packages, up to 3 private packages, 1 Cloud app (128 MB), 20,000 assistant tokens per day |
| **Pro** | $9 per month | 5 Cloud apps (up to 256 MB each), 100,000 assistant tokens per day, unlimited private packages |
| **Pro (annual)** | $90 per year | Everything in Pro, billed once a year (two months free compared with monthly) |

Teams and Enterprise plans are planned for the future and aren't available yet. Each server's operator decides which plans are offered and can change prices; the account page always shows the current ones.

## How payments work

Payments are processed by Stripe. OUMUA never sees or stores your card number.

1. **Upgrade** on Account → Plan opens Stripe's hosted checkout.
2. Your plan changes only after Stripe confirms the payment to the server (a signed webhook).
3. You receive a receipt by email, and the purchase appears on Account → Purchases.
4. **Manage billing** opens Stripe's customer portal to change your card, see invoices or resume a cancelled plan.

Switching between monthly and annual Pro replaces the old subscription; Stripe credits the unused time.

## Cancelling

Cancel from Account → Plan or the customer portal. You keep Pro until the end of the period you paid for and aren't charged again. We email you when the cancellation is confirmed and when the plan ends.

## Failed payments

If a renewal fails, your subscription becomes **past due**, we email you a link to update your payment method, and Stripe retries. Pro features stay active while Stripe retries; if all retries fail, the plan ends and the account returns to Free. Your projects, packages and apps are kept.

## Refunds

You can request a refund within 14 days of a purchase from Account → Purchases. Requests are reviewed by staff; approved refunds go back to the original payment method and can take several business days to appear. Disputed charges (chargebacks) remove access to what was bought.

## Who can pay

Payment, subscription and payout accounts must be held by someone who is legally able to enter into the agreement — in most places an adult (18+), or an authorized representative of a business. Ask a parent, guardian or authorized representative if that isn't you.

## Marketplace sales

The planned commission on Marketplace sales is 15%. **Creator payouts are not enabled** on any server until payout infrastructure, eligibility checks, accounting, tax and compliance work, and end-to-end payment testing are complete. See [Marketplace](#/platform/marketplace).

## For server operators

Billing is off until an operator connects Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) and turns on the `billing.checkout` feature flag. See the setup guide in the repository (`OUMUA_SETUP_AND_CONNECTION_GUIDE.md`).
