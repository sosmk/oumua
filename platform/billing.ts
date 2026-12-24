// Billing: plans, marketplace products, orders, subscriptions, entitlements, receipts, refunds,
// creator balances and webhook processing. Payments are inert until (1) a provider is configured
// in the environment and (2) the owner enables the `billing.checkout` feature flag. State changes
// to "paid" come only from signed provider webhooks, never from a browser redirect.
import { App, str } from "./app.js";
import { now } from "./db.js";
import { Ctx, HttpError, send } from "./http.js";
import { PaymentProvider, ProviderError, ProviderEvent, providerFromEnv } from "./payments.js";

export interface PlanDef { id: string; name: string; priceCents: number; interval: "month" | "year" | null; limits: PlanLimits; summary: string; /** Plans in the same tier grant the same limits (monthly vs annual billing). */ tier: "free" | "pro" }
export interface PlanLimits { assistTokensDaily: number; cloudApps: number; cloudMemoryMb: number; privatePackages: number }

/** Plan catalogue. Prices are the launch proposal in docs/BUSINESS_MODEL.md; change them here. */
export const PLANS: Record<string, PlanDef> = {
  free: { id: "free", tier: "free", name: "OUMUA Free", priceCents: 0, interval: null, summary: "Language, CLI, Studio, Playground, public packages, 1 Cloud app",
    limits: { assistTokensDaily: 20_000, cloudApps: 1, cloudMemoryMb: 128, privatePackages: 3 } },
  pro: { id: "pro", tier: "pro", name: "OUMUA Pro", priceCents: 900, interval: "month", summary: "More AI assistant usage, 5 Cloud apps with more memory, unlimited private packages",
    limits: { assistTokensDaily: 100_000, cloudApps: 5, cloudMemoryMb: 256, privatePackages: 1_000 } },
  pro_annual: { id: "pro_annual", tier: "pro", name: "OUMUA Pro (annual)", priceCents: 9000, interval: "year", summary: "Everything in Pro, billed yearly — two months free compared with monthly",
    limits: { assistTokensDaily: 100_000, cloudApps: 5, cloudMemoryMb: 256, privatePackages: 1_000 } },
};

export const REFUND_WINDOW_DAYS = 14;
export const HOLD_DAYS = 14;            // creator earnings become available after the refund window
export const MIN_PAYOUT_CENTS = 2500;
// OUMUA's fee also pays the processor's per-charge fee (about 2.9% + $0.30 for US cards at Stripe's
// standard rate); below $5 a sale would cost more to process than the platform fee brings in.
const MIN_PRICE_CENTS = 500, MAX_PRICE_CENTS = 100_000;

export function registerBillingRoutes(app: App, env: (n: string) => string | undefined) {
  const { router: r, db } = app;
  const { provider, reason: providerReason } = providerFromEnv(env);
  const feePercent = Math.min(Math.max(Number(env("OUMUA_MARKETPLACE_FEE_PERCENT") ?? 15), 0), 50);

  const checkoutState = () => {
    if (!provider) return { enabled: false, reason: providerReason };
    if (!app.flag("billing.checkout", false)) return { enabled: false, reason: "checkout is switched off (feature flag billing.checkout); the platform owner turns it on after business, legal and tax setup" };
    return { enabled: true, reason: "" };
  };
  const requireProvider = (): PaymentProvider => {
    const s = checkoutState();
    if (!s.enabled) throw new HttpError(503, `payments are not available: ${s.reason}`);
    return provider!;
  };

  // ---------- products ----------
  interface ProductRow { id: string; kind: string; package_name: string | null; plan: string | null; seller_user_id: string | null; seller_org_id: string | null; name: string; price_cents: number; currency: string; interval: string | null; active: number }
  const planProduct = (planId: string): ProductRow => {
    const plan = PLANS[planId];
    let p = db.get<ProductRow>("SELECT * FROM products WHERE kind = 'plan' AND plan = ? AND active = 1", planId);
    if (!p || p.price_cents !== plan.priceCents) {
      db.run("UPDATE products SET active = 0 WHERE kind = 'plan' AND plan = ?", planId);
      const id = crypto.randomUUID();
      db.run("INSERT INTO products (id, kind, plan, name, price_cents, currency, interval, created_at, updated_at) VALUES (?, 'plan', ?, ?, ?, 'usd', ?, ?, ?)", id, planId, plan.name, plan.priceCents, plan.interval, now(), now());
      p = db.get<ProductRow>("SELECT * FROM products WHERE id = ?", id)!;
    }
    return p;
  };
  const entitled = (userId: string | undefined, productId: string) => !!userId && !!db.get("SELECT 1 FROM entitlements WHERE user_id = ? AND product_id = ? AND status = 'active'", userId, productId);
  const isSeller = (p: ProductRow, userId?: string) => !!userId && (p.seller_user_id === userId || (!!p.seller_org_id && ["owner", "admin"].includes(app.orgRole(p.seller_org_id, userId) ?? "")));

  /** Active paid product of a package plus whether `userId` may use it. */
  const productFor = (pkg: string, userId?: string) => {
    const p = db.get<ProductRow>("SELECT * FROM products WHERE package_name = ? AND active = 1", pkg);
    if (!p || p.price_cents === 0) return null;
    const maint = !!userId && !!db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ?", pkg, userId);
    return { id: p.id, priceCents: p.price_cents, currency: p.currency, interval: p.interval, entitled: maint || isSeller(p, userId) || entitled(userId, p.id), purchasable: checkoutState().enabled };
  };
  const paidPackages = () => new Set(db.all<{ package_name: string }>("SELECT package_name FROM products WHERE active = 1 AND package_name IS NOT NULL AND price_cents > 0").map((x) => x.package_name));

  /** Current plan and limits for a user (Free unless an active Pro subscription exists). */
  const planOf = (userId: string): PlanDef => {
    const sub = db.get<{ plan: string }>("SELECT p.plan FROM subscriptions s JOIN products p ON p.id = s.product_id WHERE s.user_id = ? AND s.status IN ('active','past_due') AND p.kind = 'plan' ORDER BY s.created_at DESC LIMIT 1", userId);
    return PLANS[sub?.plan ?? "free"] ?? PLANS.free;
  };

  // Sellers set a price on their package (stored; sales only happen once checkout is enabled).
  r.put("/api/billing/products/package/:name", (ctx) => {
    const u = app.requireVerified(ctx);
    const pkg = db.get<{ name: string; owner_org_id: string | null; visibility: string }>("SELECT name, owner_org_id, visibility FROM packages WHERE name = ?", ctx.params.name);
    if (!pkg) throw new HttpError(404, "package not found");
    const owner = db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ? AND role = 'owner'", pkg.name, u.id) || (pkg.owner_org_id && ["owner", "admin"].includes(app.orgRole(pkg.owner_org_id, u.id) ?? ""));
    if (!owner) throw new HttpError(403, "only the package owner can set a price");
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const price = b.priceCents;
    if (!Number.isInteger(price) || ((price as number) !== 0 && ((price as number) < MIN_PRICE_CENTS || (price as number) > MAX_PRICE_CENTS))) throw new HttpError(400, `priceCents must be 0 (free) or between ${MIN_PRICE_CENTS} and ${MAX_PRICE_CENTS}`);
    const interval = b.interval === "month" || b.interval === "year" ? b.interval : null;
    db.tx(() => {
      db.run("UPDATE products SET active = 0, updated_at = ? WHERE package_name = ? AND active = 1", now(), pkg.name);
      if (price !== 0) db.run("INSERT INTO products (id, kind, package_name, seller_user_id, seller_org_id, name, price_cents, currency, interval, created_at, updated_at) VALUES (?, 'marketplace', ?, ?, ?, ?, ?, 'usd', ?, ?, ?)",
        crypto.randomUUID(), pkg.name, pkg.owner_org_id ? null : u.id, pkg.owner_org_id, pkg.name, price, interval, now(), now());
    });
    app.audit(ctx, "billing.product.price", pkg.name, { priceCents: price, interval });
    return { ok: true, product: productFor(pkg.name, u.id) };
  });

  // ---------- checkout ----------
  r.get("/api/billing/status", (ctx) => {
    const s = checkoutState();
    const user = ctx.user;
    return {
      checkout: s, provider: provider ? { name: provider.name, mode: provider.live ? "live" : "test" } : null, marketplaceFeePercent: feePercent,
      refundWindowDays: REFUND_WINDOW_DAYS,
      plans: Object.values(PLANS).map((p) => ({ id: p.id, tier: p.tier, name: p.name, priceCents: p.priceCents, interval: p.interval, summary: p.summary, limits: p.limits })),
      currentPlan: user ? planOf(user.id).id : null,
    };
  });

  r.post("/api/billing/checkout", async (ctx) => {
    const u = app.requireVerified(ctx);
    const prov = requireProvider();
    app.limiter.check(`checkout:${u.id}`, 10, 3600_000);
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    let product: ProductRow;
    if (typeof b.plan === "string") {
      if (!PLANS[b.plan] || PLANS[b.plan].priceCents === 0) throw new HttpError(400, "unknown paid plan");
      if (planOf(u.id).id === b.plan) throw new HttpError(409, "you are already on this plan");
      if (PLANS[b.plan].tier === "free") throw new HttpError(400, "unknown paid plan");
      product = planProduct(b.plan);
    } else {
      const pkg = str(b, "package");
      const p = db.get<ProductRow>("SELECT * FROM products WHERE package_name = ? AND active = 1 AND price_cents > 0", pkg);
      if (!p) throw new HttpError(404, "this item is not for sale");
      const listed = db.get<{ status: string; visibility: string }>("SELECT status, visibility FROM packages WHERE name = ?", pkg);
      if (listed?.status !== "active" || listed.visibility !== "public") throw new HttpError(404, "this item is not available");
      if (isSeller(p, u.id) || db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ?", pkg, u.id)) throw new HttpError(400, "you can't buy your own item");
      if (entitled(u.id, p.id)) throw new HttpError(409, "you already own this item");
      product = p;
    }
    // Fraud controls: cap concurrent pending orders and block accounts with repeated disputes.
    const pending = Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ? AND status = 'pending' AND created_at >= ?", u.id, new Date(Date.now() - 864e5).toISOString())!.n);
    if (pending >= 5) throw new HttpError(429, "too many unfinished checkouts; complete or wait for them to expire");
    const disputes = Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ? AND status = 'disputed'", u.id)!.n);
    if (disputes >= 2) { app.audit(ctx, "security.checkout_blocked", u.username, { disputes }); throw new HttpError(403, "purchases are disabled on this account; contact support"); }

    const orderId = crypto.randomUUID();
    const fee = product.kind === "marketplace" ? Math.round(product.price_cents * feePercent / 100) : product.price_cents;
    db.run("INSERT INTO orders (id, buyer_id, product_id, description, amount_cents, currency, provider, platform_fee_cents, creator_share_cents, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      orderId, u.id, product.id, product.name, product.price_cents, product.currency, prov.name, fee, product.price_cents - fee, now(), now());
    const customer = db.get<{ billing_customer: string | null }>("SELECT billing_customer FROM users WHERE id = ?", u.id)?.billing_customer ?? null;
    const back = product.kind === "plan" ? "/account/#billing" : `/marketplace/#/item/${encodeURIComponent(product.package_name ?? "")}`;
    try {
      const s = await prov.createCheckout({
        orderId, mode: product.interval ? "subscription" : "payment", name: product.name, amountCents: product.price_cents, currency: product.currency, interval: product.interval as "month" | "year" | null,
        customerEmail: u.email, customerRef: customer, successUrl: `${app.config.publicUrl}${back}${back.includes("?") ? "&" : "?"}order=${orderId}`, cancelUrl: `${app.config.publicUrl}${back}`,
      });
      db.run("UPDATE orders SET provider_session = ?, updated_at = ? WHERE id = ?", s.sessionId, now(), orderId);
      app.audit(ctx, "billing.checkout", product.name, { orderId, amountCents: product.price_cents });
      return { created: true, orderId, url: s.url };
    } catch (e) {
      db.run("UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ?", now(), orderId);
      if (e instanceof ProviderError) throw new HttpError(502, e.message);
      throw e;
    }
  });

  // ---------- webhooks ----------
  r.post("/api/billing/webhook", async (ctx) => {
    if (!provider) throw new HttpError(503, "no payment provider configured");
    let ev: ProviderEvent;
    try { ev = provider.verifyWebhook(ctx.rawBody ?? Buffer.alloc(0), ctx.req.headers); }
    catch (e) { app.audit(ctx, "security.webhook_rejected", "", { error: (e as Error).message }); throw new HttpError(400, (e as Error).message); }
    if (db.get("SELECT 1 FROM billing_events WHERE id = ?", ev.id)) { send(ctx.res, 200, { ok: true, duplicate: true }); return; }
    let result = "ignored";
    db.tx(() => { result = handleEvent(ev); db.run("INSERT INTO billing_events (id, provider, type, result, received_at) VALUES (?, ?, ?, ?, ?)", ev.id, provider.name, ev.type, result, now()); });
    for (const m of pendingMail.splice(0)) app.sendMail(m.to, m.subject, m.body, { kind: m.kind });
    await Promise.all(pendingProvider.splice(0).map((f) => f()));
    return { ok: true, result };
  }, { raw: true });

  const pendingMail: { to: string; subject: string; body: string; kind: string }[] = [];
  const pendingProvider: (() => Promise<unknown>)[] = [];
  const money = (c: number, cur: string) => `${(c / 100).toFixed(2)} ${cur.toUpperCase()}`;
  const emailOf = (userId: string | null) => (userId ? db.get<{ email: string }>("SELECT email FROM users WHERE id = ?", userId)?.email : undefined);

  function grant(order: { id: string; buyer_id: string | null; product_id: string }, source: string) {
    if (!order.buyer_id) return;
    db.run("INSERT INTO entitlements (user_id, product_id, source, status, granted_at) VALUES (?, ?, ?, 'active', ?) ON CONFLICT(user_id, product_id) DO UPDATE SET status = 'active', source = excluded.source, granted_at = excluded.granted_at, revoked_at = NULL",
      order.buyer_id, order.product_id, source, now());
  }
  function revoke(buyer: string | null, productId: string) {
    if (buyer) db.run("UPDATE entitlements SET status = 'revoked', revoked_at = ? WHERE user_id = ? AND product_id = ?", now(), buyer, productId);
  }

  function handleEvent(ev: ProviderEvent): string {
    type O = { id: string; buyer_id: string | null; product_id: string; status: string; amount_cents: number; currency: string; creator_share_cents: number; refunded_cents: number; description: string };
    const orderBy = (sql: string, v?: string) => (v ? db.get<O>(`SELECT * FROM orders WHERE ${sql} = ?`, v) : undefined);
    const productOf = (id: string) => db.get<ProductRow>("SELECT * FROM products WHERE id = ?", id)!;
    switch (ev.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const o = orderBy("id", ev.orderId) ?? orderBy("provider_session", ev.sessionId);
        if (!o) return "unknown order";
        if (ev.status && ev.status !== "paid" && ev.status !== "no_payment_required") return `payment ${ev.status}`;
        if (o.status !== "pending") return `already ${o.status}`;
        if (ev.amountCents !== undefined && ev.amountCents !== o.amount_cents) { app.audit(undefined, "security.amount_mismatch", o.id, { expected: o.amount_cents, got: ev.amountCents }); return "amount mismatch"; }
        const receipt = `OU-${new Date().getUTCFullYear()}-${o.id.slice(0, 8).toUpperCase()}`;
        db.run("UPDATE orders SET status = 'paid', provider_payment = ?, provider_subscription = ?, receipt_number = ?, paid_at = ?, updated_at = ? WHERE id = ?", ev.paymentRef ?? null, ev.subscriptionRef ?? null, receipt, now(), now(), o.id);
        if (ev.customerRef && o.buyer_id) db.run("UPDATE users SET billing_customer = COALESCE(billing_customer, ?) WHERE id = ?", ev.customerRef, o.buyer_id);
        const p = productOf(o.product_id);
        if (ev.subscriptionRef && o.buyer_id) {
          db.run("INSERT INTO subscriptions (id, user_id, product_id, status, provider_ref, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?) ON CONFLICT(provider_ref) DO UPDATE SET status = 'active', updated_at = excluded.updated_at",
            crypto.randomUUID(), o.buyer_id, o.product_id, ev.subscriptionRef, now(), now());
          if (p.kind === "plan") {
            // A new plan replaces the old one (e.g. monthly → annual): end the old subscription at the
            // provider too, so the customer is never billed for two plans.
            const old = db.all<{ provider_ref: string; product_id: string }>("SELECT provider_ref, product_id FROM subscriptions WHERE user_id = ? AND provider_ref <> ? AND status IN ('active','past_due') AND product_id IN (SELECT id FROM products WHERE kind = 'plan')", o.buyer_id, ev.subscriptionRef);
            db.run("UPDATE subscriptions SET status = 'canceled', updated_at = ? WHERE user_id = ? AND provider_ref <> ? AND status IN ('active','past_due') AND product_id IN (SELECT id FROM products WHERE kind = 'plan')", now(), o.buyer_id, ev.subscriptionRef);
            for (const x of old) if (x.product_id !== o.product_id) revoke(o.buyer_id, x.product_id);
            for (const { provider_ref } of old) pendingProvider.push(() => provider!.cancelSubscriptionNow(provider_ref).catch((e) => app.audit(undefined, "billing.replace_cancel_failed", provider_ref, { error: (e as Error).message })));
          }
        }
        grant(o, ev.subscriptionRef ? `subscription:${ev.subscriptionRef}` : `order:${o.id}`);
        if (p.kind === "marketplace" && o.creator_share_cents > 0)
          db.run("INSERT INTO ledger (seller_user_id, seller_org_id, order_id, kind, amount_cents, currency, available_at, created_at) VALUES (?, ?, ?, 'sale', ?, ?, ?, ?)",
            p.seller_user_id, p.seller_org_id, o.id, o.creator_share_cents, o.currency, new Date(Date.now() + HOLD_DAYS * 864e5).toISOString(), now());
        const to = emailOf(o.buyer_id);
        if (to && p.kind === "plan") pendingMail.push({ to, kind: "billing", subject: `${p.name} is active`, body: `Thanks for subscribing to ${p.name}. Your account now has the Pro limits: ${PLANS[p.plan ?? "pro"]?.limits.cloudApps ?? 5} Cloud apps, more assistant usage each day and unlimited private packages.\n\nManage or cancel your plan any time: ${app.config.publicUrl}/account/#billing` });
        if (to) pendingMail.push({ to, kind: "receipt", subject: `Your OUMUA receipt ${receipt}`, body: `Thanks for your purchase.\n\nReceipt: ${receipt}\nItem: ${o.description}\nAmount: ${money(o.amount_cents, o.currency)}${p.interval ? ` per ${p.interval}` : ""}\nDate: ${now().slice(0, 10)}\n\nView your purchases: ${app.config.publicUrl}/account/#billing\nRefunds can be requested within ${REFUND_WINDOW_DAYS} days from that page.` });
        return "paid";
      }
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const o = orderBy("id", ev.orderId) ?? orderBy("provider_session", ev.sessionId);
        if (!o || o.status !== "pending") return "no pending order";
        db.run("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?", ev.type.endsWith("expired") ? "expired" : "failed", now(), o.id);
        return ev.type.endsWith("expired") ? "expired" : "failed";
      }
      case "charge.refunded": {
        const o = orderBy("provider_payment", ev.paymentRef);
        if (!o) return "unknown payment";
        const refunded = ev.refundedCents ?? o.amount_cents;
        const delta = refunded - o.refunded_cents;
        if (delta <= 0) return "no change";
        const full = refunded >= o.amount_cents;
        db.run("UPDATE orders SET status = ?, refunded_cents = ?, updated_at = ? WHERE id = ?", full ? "refunded" : "partially_refunded", refunded, now(), o.id);
        const p = productOf(o.product_id);
        if (full) revoke(o.buyer_id, o.product_id);
        if (p.kind === "marketplace" && o.creator_share_cents > 0) {
          const share = Math.round(o.creator_share_cents * delta / o.amount_cents);
          db.run("INSERT INTO ledger (seller_user_id, seller_org_id, order_id, kind, amount_cents, currency, available_at, created_at) VALUES (?, ?, ?, 'refund', ?, ?, ?, ?)", p.seller_user_id, p.seller_org_id, o.id, -share, o.currency, now(), now());
        }
        db.run("UPDATE refund_requests SET status = 'approved', decided_at = COALESCE(decided_at, ?) WHERE order_id = ? AND status = 'open'", now(), o.id);
        const to = emailOf(o.buyer_id);
        if (to) pendingMail.push({ to, kind: "receipt", subject: "Your OUMUA refund", body: `We refunded ${money(delta, o.currency)} for ${o.description}.\nIt can take several business days to appear on your statement.` });
        return full ? "refunded" : "partially refunded";
      }
      case "charge.dispute.created": {
        const o = orderBy("provider_payment", ev.paymentRef);
        if (!o) return "unknown payment";
        db.run("UPDATE orders SET status = 'disputed', updated_at = ? WHERE id = ?", now(), o.id);
        revoke(o.buyer_id, o.product_id);
        const p = productOf(o.product_id);
        if (p.kind === "marketplace" && o.creator_share_cents > 0) db.run("INSERT INTO ledger (seller_user_id, seller_org_id, order_id, kind, amount_cents, currency, available_at, created_at) VALUES (?, ?, ?, 'dispute', ?, ?, ?, ?)", p.seller_user_id, p.seller_org_id, o.id, -o.creator_share_cents, o.currency, now(), now());
        app.audit(undefined, "security.payment_dispute", o.id, { amountCents: o.amount_cents });
        return "disputed";
      }
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const s = db.get<{ id: string; user_id: string; product_id: string; status: string }>("SELECT * FROM subscriptions WHERE provider_ref = ?", ev.subscriptionRef ?? "");
        if (!s) return "unknown subscription";
        const st = ev.type.endsWith("deleted") || ev.status === "canceled" ? "canceled" : ev.status === "past_due" || ev.status === "unpaid" ? "past_due" : ev.status === "active" || ev.status === "trialing" ? "active" : "incomplete";
        db.run("UPDATE subscriptions SET status = ?, current_period_end = COALESCE(?, current_period_end), cancel_at_period_end = ?, updated_at = ? WHERE id = ?", st, ev.periodEnd ?? null, ev.cancelAtPeriodEnd ? 1 : 0, now(), s.id);
        if (st === "canceled") {
          revoke(s.user_id, s.product_id);
          const prod = productOf(s.product_id), to = emailOf(s.user_id);
          // Plans replaced by another plan were already marked canceled locally; only mail real endings.
          if (s.status !== "canceled" && prod.kind === "plan" && to) pendingMail.push({ to, kind: "billing", subject: `Your ${prod.name} plan has ended`, body: `Your ${prod.name} subscription has ended and your account is now on OUMUA Free. Your projects, packages and apps are kept; Free plan limits apply from now on.\n\nYou can subscribe again any time: ${app.config.publicUrl}/account/#billing` });
        }
        if (st === "active") grant({ id: s.id, buyer_id: s.user_id, product_id: s.product_id }, `subscription:${ev.subscriptionRef}`);
        return `subscription ${st}`;
      }
      case "invoice.paid":
      case "invoice.payment_failed": {
        const s = db.get<{ id: string; user_id: string }>("SELECT id, user_id FROM subscriptions WHERE provider_ref = ?", ev.subscriptionRef ?? "");
        if (!ev.invoiceId) return "no invoice";
        db.run("INSERT INTO invoices (id, user_id, subscription_id, amount_cents, currency, status, hosted_url, period_start, period_end, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, hosted_url = excluded.hosted_url",
          ev.invoiceId, s?.user_id ?? null, s?.id ?? null, ev.amountCents ?? 0, ev.currency ?? "usd", ev.type === "invoice.paid" ? "paid" : "payment_failed", ev.invoiceUrl ?? null, ev.periodStart ?? null, ev.periodEnd ?? null, now());
        if (s && ev.type === "invoice.payment_failed") {
          db.run("UPDATE subscriptions SET status = 'past_due', updated_at = ? WHERE id = ?", now(), s.id);
          const to = emailOf(s.user_id);
          if (to) pendingMail.push({ to, kind: "billing", subject: "Payment failed for your OUMUA subscription", body: `We couldn't charge your payment method${ev.amountCents ? ` (${money(ev.amountCents, ev.currency ?? "usd")})` : ""}.\nUpdate it here to keep your plan: ${app.config.publicUrl}/account/#billing` });
        }
        return ev.type === "invoice.paid" ? "invoice recorded" : "payment failed";
      }
    }
    return "ignored";
  }

  // ---------- account: billing history, entitlements, refunds, subscription management ----------
  r.get("/api/billing/me", (ctx) => {
    const u = app.requireUser(ctx);
    const plan = planOf(u.id);
    return {
      plan, checkout: checkoutState(),
      subscriptions: db.all("SELECT s.id, p.name, p.price_cents AS priceCents, p.currency, p.interval, s.status, s.current_period_end AS currentPeriodEnd, s.cancel_at_period_end AS cancelAtPeriodEnd FROM subscriptions s JOIN products p ON p.id = s.product_id WHERE s.user_id = ? ORDER BY s.created_at DESC", u.id),
      orders: db.all("SELECT id, description, amount_cents AS amountCents, currency, status, receipt_number AS receipt, refunded_cents AS refundedCents, created_at AS createdAt, paid_at AS paidAt, (SELECT status FROM refund_requests rr WHERE rr.order_id = orders.id ORDER BY created_at DESC LIMIT 1) AS refundRequest FROM orders WHERE buyer_id = ? ORDER BY created_at DESC LIMIT 100", u.id),
      entitlements: db.all("SELECT p.name, p.package_name AS package, p.kind, e.granted_at AS grantedAt FROM entitlements e JOIN products p ON p.id = e.product_id WHERE e.user_id = ? AND e.status = 'active'", u.id),
      invoices: db.all("SELECT id, amount_cents AS amountCents, currency, status, hosted_url AS url, period_end AS periodEnd, created_at AS createdAt FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 50", u.id),
      usage: { assistTokens24h: Number(db.get<{ n: number }>("SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS n FROM ai_usage WHERE user_id = ? AND created_at >= ?", u.id, new Date(Date.now() - 864e5).toISOString())!.n) },
    };
  });

  r.get("/api/billing/orders/:id/receipt", (ctx) => {
    const u = app.requireUser(ctx);
    const o = db.get<Record<string, unknown>>("SELECT o.id, o.description, o.amount_cents AS amountCents, o.currency, o.status, o.receipt_number AS receipt, o.paid_at AS paidAt, o.refunded_cents AS refundedCents, u.email FROM orders o JOIN users u ON u.id = o.buyer_id WHERE o.id = ? AND o.buyer_id = ?", ctx.params.id, u.id);
    if (!o || !o.receipt) throw new HttpError(404, "receipt not found");
    return { receipt: { ...o, seller: "OUMUA", note: "Taxes are calculated by the payment provider where configured." } };
  });

  r.post("/api/billing/orders/:id/refund-request", (ctx) => {
    const u = app.requireUser(ctx);
    const o = db.get<{ id: string; status: string; paid_at: string }>("SELECT id, status, paid_at FROM orders WHERE id = ? AND buyer_id = ?", ctx.params.id, u.id);
    if (!o) throw new HttpError(404, "order not found");
    if (o.status !== "paid") throw new HttpError(409, "only paid orders can be refunded");
    if (Date.parse(o.paid_at) < Date.now() - REFUND_WINDOW_DAYS * 864e5) throw new HttpError(409, `the ${REFUND_WINDOW_DAYS}-day refund window has passed; contact support`);
    if (db.get("SELECT 1 FROM refund_requests WHERE order_id = ? AND status = 'open'", o.id)) throw new HttpError(409, "a refund request is already open");
    db.run("INSERT INTO refund_requests (id, order_id, user_id, reason, created_at) VALUES (?, ?, ?, ?, ?)", crypto.randomUUID(), o.id, u.id, str(ctx.body, "reason", { min: 3, max: 1000 }), now());
    app.audit(ctx, "billing.refund_request", o.id);
    return { created: true };
  });

  r.post("/api/billing/subscriptions/:id/cancel", async (ctx) => {
    const u = app.requireUser(ctx);
    const s = db.get<{ id: string; provider_ref: string; status: string }>("SELECT id, provider_ref, status FROM subscriptions WHERE id = ? AND user_id = ?", ctx.params.id, u.id);
    if (!s || s.status === "canceled") throw new HttpError(404, "active subscription not found");
    if (!provider) throw new HttpError(503, providerReason);
    try { await provider.cancelSubscription(s.provider_ref); } catch (e) { throw new HttpError(502, (e as Error).message); }
    db.run("UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?", now(), s.id);
    app.audit(ctx, "billing.subscription.cancel", s.id);
    const end = db.get<{ current_period_end: string | null }>("SELECT current_period_end FROM subscriptions WHERE id = ?", s.id)?.current_period_end;
    app.sendMail(u.email, "Your OUMUA subscription will be cancelled", `We've received your cancellation. You won't be charged again, and your plan stays active until ${end ? end.slice(0, 10) : "the end of the current billing period"}.\n\nChanged your mind? Resume from the billing portal: ${app.config.publicUrl}/account/#billing`, { kind: "billing", userId: u.id });
    return { ok: true, note: "Your plan stays active until the end of the current billing period." };
  });

  r.post("/api/billing/portal", async (ctx) => {
    const u = app.requireUser(ctx);
    if (!provider) throw new HttpError(503, providerReason);
    const c = db.get<{ billing_customer: string | null }>("SELECT billing_customer FROM users WHERE id = ?", u.id)?.billing_customer;
    if (!c) throw new HttpError(404, "you have no billing account yet");
    try { return { url: await provider.portalUrl(c, `${app.config.publicUrl}/account/#billing`) }; } catch (e) { throw new HttpError(502, (e as Error).message); }
  });

  // ---------- creators ----------
  const earningsFor = (userId: string) => {
    const orgs = db.all<{ org_id: string }>("SELECT org_id FROM memberships WHERE user_id = ? AND role IN ('owner','admin')", userId).map((o) => o.org_id);
    const where = `(seller_user_id = ?${orgs.length ? ` OR seller_org_id IN (${orgs.map(() => "?").join(",")})` : ""})`;
    const sum = (extra: string, ...p: unknown[]) => Number(db.get<{ n: number }>(`SELECT COALESCE(SUM(amount_cents), 0) AS n FROM ledger WHERE ${where} ${extra}`, userId, ...orgs, ...p)!.n);
    const available = sum("AND available_at <= ?", now());
    const pendingAmt = sum("AND available_at > ?", now());
    const reasons: string[] = [];
    if (available < MIN_PAYOUT_CENTS) reasons.push(`available balance is below the ${(MIN_PAYOUT_CENTS / 100).toFixed(2)} USD minimum`);
    reasons.push("payouts require a connected payout account with the payment provider, which this installation does not have yet");
    return {
      currency: "usd", lifetimeCents: sum("AND kind = 'sale'"), availableCents: available, pendingCents: pendingAmt, feePercent,
      payout: { eligible: false, reasons },
      recent: db.all(`SELECT l.kind, l.amount_cents AS amountCents, l.available_at AS availableAt, l.created_at AS createdAt, o.description FROM ledger l LEFT JOIN orders o ON o.id = l.order_id WHERE ${where.replace(/seller_/g, "l.seller_")} ORDER BY l.id DESC LIMIT 50`, userId, ...orgs),
    };
  };
  r.get("/api/billing/earnings", (ctx) => earningsFor(app.requireUser(ctx).id));

  // ---------- administration ----------
  r.get("/api/admin/billing", (ctx) => {
    app.requirePermission(ctx, "billing.view");
    const n = (sql: string) => Number(db.get<{ n: number }>(sql)!.n);
    return {
      provider: { name: provider?.name ?? "none", live: checkoutState().enabled, mode: provider ? (provider.live ? "live" : "test") : null, reason: checkoutState().reason },
      totals: { paidOrders: n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('paid','partially_refunded','refunded')"), grossCents: n("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM orders WHERE paid_at IS NOT NULL"), refundedCents: n("SELECT COALESCE(SUM(refunded_cents), 0) AS n FROM orders"), activeSubscriptions: n("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'active'"), creatorOwedCents: n("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM ledger") },
      orders: db.all("SELECT o.id, o.description, o.amount_cents AS amountCents, o.currency, o.status, o.created_at AS createdAt, u.username AS buyer FROM orders o LEFT JOIN users u ON u.id = o.buyer_id ORDER BY o.created_at DESC LIMIT 100"),
      refundRequests: db.all("SELECT r.id, r.order_id AS orderId, r.reason, r.status, r.created_at AS createdAt, u.username AS user FROM refund_requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.status = 'open' ORDER BY r.created_at"),
      events: db.all("SELECT type, result, received_at AS receivedAt FROM billing_events ORDER BY received_at DESC LIMIT 50"),
      subscriptions: subscriptionAnalytics(),
    };
  });

  /** Subscription analytics from local subscription records (kept in sync by provider webhooks). */
  function subscriptionAnalytics() {
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const rows = db.all<{ plan: string; interval: string | null; price: number; status: string; n: number }>(
      "SELECT p.plan, p.interval, p.price_cents AS price, s.status, COUNT(*) AS n FROM subscriptions s JOIN products p ON p.id = s.product_id WHERE p.kind = 'plan' GROUP BY p.plan, p.interval, p.price_cents, s.status");
    const byPlan: Record<string, { active: number; pastDue: number; canceled: number; mrrCents: number }> = {};
    let mrr = 0;
    for (const r of rows) {
      const b = (byPlan[r.plan] ??= { active: 0, pastDue: 0, canceled: 0, mrrCents: 0 });
      if (r.status === "active") { b.active += r.n; const m = r.interval === "year" ? Math.round(r.price / 12) : r.price; b.mrrCents += m * r.n; mrr += m * r.n; }
      else if (r.status === "past_due") b.pastDue += r.n;
      else if (r.status === "canceled") b.canceled += r.n;
    }
    const q = (sql: string, ...a: unknown[]) => Number(db.get<{ n: number }>(sql, ...a)!.n);
    const plan = "AND product_id IN (SELECT id FROM products WHERE kind = 'plan')";
    const active = q(`SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'active' ${plan}`);
    const new30 = q(`SELECT COUNT(*) AS n FROM subscriptions WHERE created_at >= ? ${plan}`, since);
    // Churned = ended in the window, excluding plan switches (the same user still has an active plan).
    const churned30 = q(`SELECT COUNT(*) AS n FROM subscriptions s WHERE status = 'canceled' AND updated_at >= ? ${plan} AND NOT EXISTS (SELECT 1 FROM subscriptions x WHERE x.user_id = s.user_id AND x.status IN ('active','past_due') AND x.product_id IN (SELECT id FROM products WHERE kind = 'plan'))`, since);
    const startBase = active + churned30 - new30;
    return {
      activePaid: active, mrrCents: mrr, arrCents: mrr * 12, byPlan,
      new30d: new30, churned30d: churned30, churnRate30d: startBase > 0 ? +(churned30 / startBase).toFixed(4) : null,
      pastDue: q(`SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'past_due' ${plan}`),
      scheduledCancellations: q(`SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'active' AND cancel_at_period_end = 1 ${plan}`),
      paidConversion: (() => { const users = q("SELECT COUNT(*) AS n FROM users WHERE status = 'active'"); return users ? +(active / users).toFixed(4) : null; })(),
      note: "Computed from webhook-synchronised subscription records; reconcile with the payment provider's dashboard before reporting revenue.",
    };
  }

  r.post("/api/admin/billing/orders/:id/refund", async (ctx) => {
    app.requirePermission(ctx, "billing.refund");
    const o = db.get<{ id: string; status: string; provider_payment: string | null; amount_cents: number }>("SELECT id, status, provider_payment, amount_cents FROM orders WHERE id = ?", ctx.params.id);
    if (!o) throw new HttpError(404, "order not found");
    if (o.status !== "paid" || !o.provider_payment) throw new HttpError(409, "only paid orders with a payment reference can be refunded");
    if (!provider) throw new HttpError(503, providerReason);
    const reason = str(ctx.body, "reason", { min: 3, max: 500 });
    try { await provider.refund(o.provider_payment); } catch (e) { throw new HttpError(502, (e as Error).message); }
    db.run("UPDATE refund_requests SET decided_by = ?, decision_note = ? WHERE order_id = ? AND status = 'open'", ctx.user!.id, reason, o.id);
    app.audit(ctx, "admin.billing.refund", o.id, { reason });
    return { ok: true, note: "Refund submitted to the payment provider; the order updates when its webhook arrives." };
  });

  r.post("/api/admin/billing/refund-requests/:id/deny", (ctx) => {
    app.requirePermission(ctx, "billing.refund");
    const note = str(ctx.body, "reason", { min: 3, max: 500 });
    const res = db.run("UPDATE refund_requests SET status = 'denied', decided_by = ?, decision_note = ?, decided_at = ? WHERE id = ? AND status = 'open'", ctx.user!.id, note, now(), ctx.params.id);
    if (!Number(res.changes)) throw new HttpError(404, "open refund request not found");
    app.audit(ctx, "admin.billing.refund_denied", ctx.params.id, { reason: note });
    return { ok: true };
  });

  return { productFor, paidPackages, earningsFor, planOf, checkoutState, health: () => ({ provider: provider?.name ?? "none", checkout: checkoutState() }) };
}

export type Billing = ReturnType<typeof registerBillingRoutes>;
export type { Ctx };
