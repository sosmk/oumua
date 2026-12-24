// Payment provider abstraction. The platform never handles card data: checkout happens on the
// provider's hosted page, and an order becomes "paid" only when a signed webhook from the provider
// says so. Credentials come from the environment only.
import * as crypto from "node:crypto";

export interface CheckoutRequest {
  orderId: string;
  mode: "payment" | "subscription";
  name: string;
  amountCents: number;
  currency: string;
  interval?: "month" | "year" | null;
  customerEmail: string;
  customerRef?: string | null;
  successUrl: string;
  cancelUrl: string;
}
export interface ProviderEvent {
  id: string;
  type: string;
  /** Normalized fields the billing service needs. */
  orderId?: string;
  sessionId?: string;
  paymentRef?: string;
  subscriptionRef?: string;
  customerRef?: string;
  amountCents?: number;
  refundedCents?: number;
  currency?: string;
  status?: string;
  periodEnd?: string;
  periodStart?: string;
  cancelAtPeriodEnd?: boolean;
  invoiceId?: string;
  invoiceUrl?: string;
}
export interface PaymentProvider {
  readonly name: string;
  /** Whether real money moves (live keys) as opposed to the provider's test mode. */
  readonly live: boolean;
  createCheckout(req: CheckoutRequest): Promise<{ url: string; sessionId: string }>;
  /** Throws if the signature is invalid or too old. */
  verifyWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent;
  refund(paymentRef: string, amountCents?: number): Promise<{ refundId: string }>;
  cancelSubscription(subscriptionRef: string): Promise<void>;
  /** Ends a subscription immediately (used when a plan is replaced); unused time is prorated as account credit. */
  cancelSubscriptionNow(subscriptionRef: string): Promise<void>;
  portalUrl(customerRef: string, returnUrl: string): Promise<string>;
}

export class ProviderError extends Error {}

/** Stripe adapter using the REST API directly (form-encoded), no SDK. */
export class StripeProvider implements PaymentProvider {
  readonly name = "stripe";
  readonly live: boolean;
  constructor(private secretKey: string, private webhookSecret: string, private apiBase = "https://api.stripe.com", private toleranceSec = 300) {
    this.live = secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_");
  }

  private async call(method: string, path: string, params: Record<string, string> = {}, idempotencyKey?: string): Promise<any> {
    const body = new URLSearchParams(params).toString();
    const headers: Record<string, string> = { authorization: `Bearer ${this.secretKey}`, "content-type": "application/x-www-form-urlencoded" };
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    let res: Response;
    try { res = await fetch(this.apiBase + path, { method, headers, body: method === "GET" ? undefined : body, signal: AbortSignal.timeout(20_000) }); }
    catch (e) { throw new ProviderError(`payment provider unreachable: ${(e as Error).message}`); }
    const data = await res.json().catch(() => ({})) as any;
    if (!res.ok) throw new ProviderError(`payment provider error (${res.status}): ${data?.error?.message ?? "unknown error"}`);
    return data;
  }

  async createCheckout(req: CheckoutRequest) {
    const p: Record<string, string> = {
      mode: req.mode,
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
      client_reference_id: req.orderId,
      "metadata[order_id]": req.orderId,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": req.currency,
      "line_items[0][price_data][unit_amount]": String(req.amountCents),
      "line_items[0][price_data][product_data][name]": req.name,
    };
    if (req.mode === "subscription") {
      p["line_items[0][price_data][recurring][interval]"] = req.interval ?? "month";
      p["subscription_data[metadata][order_id]"] = req.orderId;
    } else p["payment_intent_data[metadata][order_id]"] = req.orderId;
    if (req.customerRef) p.customer = req.customerRef; else p.customer_email = req.customerEmail;
    const s = await this.call("POST", "/v1/checkout/sessions", p, `checkout-${req.orderId}`);
    if (!s?.url || !s?.id) throw new ProviderError("payment provider did not return a checkout URL");
    return { url: s.url, sessionId: s.id };
  }

  verifyWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): ProviderEvent {
    const header = String(headers["stripe-signature"] ?? "");
    const parts = Object.fromEntries(header.split(",").map((kv) => { const i = kv.indexOf("="); return [kv.slice(0, i).trim(), kv.slice(i + 1)]; }));
    const t = Number(parts.t);
    const sigs = header.split(",").filter((x) => x.trim().startsWith("v1=")).map((x) => x.trim().slice(3));
    if (!t || !sigs.length) throw new ProviderError("missing webhook signature");
    if (Math.abs(Date.now() / 1000 - t) > this.toleranceSec) throw new ProviderError("webhook timestamp outside the allowed window");
    const expected = crypto.createHmac("sha256", this.webhookSecret).update(`${t}.`).update(raw).digest();
    const ok = sigs.some((s) => { const b = Buffer.from(s, "hex"); return b.length === expected.length && crypto.timingSafeEqual(b, expected); });
    if (!ok) throw new ProviderError("invalid webhook signature");
    const ev = JSON.parse(raw.toString("utf8"));
    const o = ev?.data?.object ?? {};
    const iso = (sec?: number) => (sec ? new Date(sec * 1000).toISOString() : undefined);
    const out: ProviderEvent = { id: String(ev.id), type: String(ev.type) };
    switch (ev.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired":
        Object.assign(out, { orderId: o.metadata?.order_id ?? o.client_reference_id, sessionId: o.id, paymentRef: o.payment_intent ?? undefined, subscriptionRef: o.subscription ?? undefined, customerRef: o.customer ?? undefined, amountCents: o.amount_total, currency: o.currency, status: o.payment_status });
        break;
      case "charge.refunded":
        Object.assign(out, { paymentRef: o.payment_intent, amountCents: o.amount, refundedCents: o.amount_refunded, currency: o.currency });
        break;
      case "charge.dispute.created":
      case "charge.dispute.closed":
        Object.assign(out, { paymentRef: o.payment_intent, amountCents: o.amount, currency: o.currency, status: o.status });
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        Object.assign(out, { subscriptionRef: o.id, customerRef: o.customer, status: o.status, periodEnd: iso(o.current_period_end ?? o.items?.data?.[0]?.current_period_end), cancelAtPeriodEnd: !!o.cancel_at_period_end, orderId: o.metadata?.order_id });
        break;
      case "invoice.paid":
      case "invoice.payment_failed":
        Object.assign(out, { invoiceId: o.id, subscriptionRef: o.subscription ?? o.parent?.subscription_details?.subscription, customerRef: o.customer, amountCents: o.amount_paid ?? o.amount_due, currency: o.currency, invoiceUrl: o.hosted_invoice_url, periodStart: iso(o.period_start), periodEnd: iso(o.period_end), status: o.status });
        break;
    }
    return out;
  }

  async refund(paymentRef: string, amountCents?: number) {
    const p: Record<string, string> = { payment_intent: paymentRef };
    if (amountCents) p.amount = String(amountCents);
    const r = await this.call("POST", "/v1/refunds", p, `refund-${paymentRef}-${amountCents ?? "full"}`);
    return { refundId: String(r.id) };
  }
  async cancelSubscription(ref: string) { await this.call("POST", `/v1/subscriptions/${encodeURIComponent(ref)}`, { cancel_at_period_end: "true" }); }
  async cancelSubscriptionNow(ref: string) { await this.call("DELETE", `/v1/subscriptions/${encodeURIComponent(ref)}`, { prorate: "true" }); }
  async portalUrl(customerRef: string, returnUrl: string) {
    const s = await this.call("POST", "/v1/billing_portal/sessions", { customer: customerRef, return_url: returnUrl });
    return String(s.url);
  }
}

export function providerFromEnv(env: (n: string) => string | undefined): { provider: PaymentProvider | null; reason: string } {
  const key = env("STRIPE_SECRET_KEY"), hook = env("STRIPE_WEBHOOK_SECRET");
  if (!key && !hook) return { provider: null, reason: "no payment provider is configured (set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET)" };
  if (!key || !hook) return { provider: null, reason: "payment provider configuration is incomplete: both STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are required" };
  // STRIPE_API_BASE exists for automated tests against a local stand-in; never set it in production.
  return { provider: new StripeProvider(key, hook, env("STRIPE_API_BASE") ?? "https://api.stripe.com"), reason: "" };
}
