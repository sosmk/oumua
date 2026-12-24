import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, publishPkg, signUp, startPlatform, TestServer } from "./platform-helpers.js";
import { startFakeStripe, FakeStripe } from "./fake-stripe.js";

describe("marketplace", () => {
  let s: TestServer, alice: Client, bob: Client, carol: Client, owner: Client;
  before(async () => {
    s = await startPlatform({ bootstrapOwnerEmail: "own@example.com" });
    owner = await signUp(s, "own");
    alice = await signUp(s, "alice"); bob = await signUp(s, "bob"); carol = await signUp(s, "carol");
    assert.equal((await publishPkg(s, alice, "jsonkit", "1.0.0", { manifest: 'description = "Typed JSON helpers"\ncategory = "library"\nkeywords = ["json", "parsing"]\nlicense = "MIT"\nrepository = "https://example.com/jsonkit"' })).status, 200);
    assert.equal((await publishPkg(s, alice, "jsonkit", "1.1.0", { manifest: 'description = "Typed JSON helpers"\ncategory = "library"\nkeywords = ["json", "parsing"]\nlicense = "MIT"' })).status, 200);
    assert.equal((await publishPkg(s, bob, "summarizer", "0.1.0", { manifest: 'description = "An AI agent that summarizes text"\ncategory = "ai-agent"\nkeywords = ["ai", "summary"]', deps: { jsonkit: "^1.0.0" } })).status, 200);
    assert.equal((await publishPkg(s, bob, "web-starter", "1.0.0", { manifest: 'description = "Starter project"\ncategory = "starter"', files: { "src/main.oum": 'print("starter")\n' } })).status, 200);
  });
  after(() => s.close());

  it("rejects unknown categories and bad listing fields at publish time", async () => {
    assert.equal((await publishPkg(s, alice, "badcat", "1.0.0", { manifest: 'category = "weapons"' })).status, 400);
    assert.equal((await publishPkg(s, alice, "badurl", "1.0.0", { manifest: 'homepage = "javascript:alert(1)"' })).status, 400);
    assert.equal((await publishPkg(s, alice, "badkw", "1.0.0", { manifest: 'keywords = ["UPPER CASE"]' })).status, 400);
  });

  it("home page lists categories, newest and trending from real downloads", async () => {
    await fetch(`${s.base}/api/registry/packages/jsonkit/1.1.0/archive`);
    await fetch(`${s.base}/api/registry/packages/jsonkit/1.1.0/archive`);
    const h = (await new Client(s.base).get("/api/marketplace/home")).data;
    assert.equal(h.totals.items, 3);
    assert.equal(h.categories.find((c: any) => c.id === "ai-agent").count, 1);
    assert.equal(h.trending[0].name, "jsonkit");
    assert.equal(h.trending[0].recentDownloads, 2);
    assert.equal(h.newest.length, 3);
    assert.deepEqual(h.featured, []);
  });

  it("searches by text and keyword, filters by category and sorts", async () => {
    const c = new Client(s.base);
    assert.deepEqual((await c.get("/api/marketplace/search?q=parsing")).data.items.map((i: any) => i.name), ["jsonkit"]);
    assert.deepEqual((await c.get("/api/marketplace/search?category=ai-agent")).data.items.map((i: any) => i.name), ["summarizer"]);
    assert.equal((await c.get("/api/marketplace/search?sort=newest")).data.items[0].name, "web-starter");
    assert.equal((await c.get("/api/marketplace/search?category=nope")).status, 400);
    assert.equal((await c.get("/api/marketplace/search?q=%25")).data.total, 0, "LIKE wildcards are escaped");
  });

  it("item pages show versions, readme, dependencies, dependents, install and stats", async () => {
    const d = (await new Client(s.base).get("/api/marketplace/items/jsonkit")).data;
    assert.equal(d.latest, "1.1.0");
    assert.deepEqual(d.versions.map((v: any) => v.version), ["1.1.0", "1.0.0"]);
    assert.match(d.readme, /# jsonkit/);
    assert.equal(d.install.cli, "oumua add jsonkit");
    assert.equal(d.install.manifest, 'jsonkit = "^1.1.0"');
    assert.deepEqual(d.dependents, ["summarizer"]);
    assert.equal(d.license, "MIT");
    assert.equal(d.downloads, 2);
    assert.equal(d.publisher.handle, "alice");
    assert.equal(d.product, null);
    const sm = (await new Client(s.base).get("/api/marketplace/items/summarizer")).data;
    assert.deepEqual(sm.dependencies, { jsonkit: "^1.0.0" });
  });

  it("reviews: one per user, not on your own package, verified only, average updates", async () => {
    assert.equal((await alice.post("/api/marketplace/items/jsonkit/reviews", { rating: 5 })).status, 403, "own package");
    const unverified = await signUp(s, "newb", { verify: false });
    assert.equal((await unverified.post("/api/marketplace/items/jsonkit/reviews", { rating: 5 })).status, 403);
    assert.equal((await bob.post("/api/marketplace/items/jsonkit/reviews", { rating: 6 })).status, 400);
    assert.equal((await bob.post("/api/marketplace/items/jsonkit/reviews", { rating: 4, title: "Solid", body: "Works well." })).status, 201);
    assert.equal((await carol.post("/api/marketplace/items/jsonkit/reviews", { rating: 2, body: "Missing docs" })).status, 201);
    const upd = await carol.post("/api/marketplace/items/jsonkit/reviews", { rating: 3, body: "Docs improved" });
    assert.equal(upd.status, 200);
    assert.deepEqual(upd.data.rating, { count: 2, average: 3.5 });
    const list = (await new Client(s.base).get("/api/marketplace/items/jsonkit/reviews")).data;
    assert.equal(list.reviews.length, 2);
    assert.equal(list.reviews.find((r: any) => r.author === "carol").body, "Docs improved");
    const item = (await bob.get("/api/marketplace/items/jsonkit")).data;
    assert.equal(item.myReview.rating, 4);
    assert.deepEqual(item.ratingDistribution, [0, 0, 1, 1, 0]);
    assert.equal((await new Client(s.base).get("/api/marketplace/home")).data.topRated[0].name, "jsonkit");
  });

  it("review reports reach moderators, who can hide reviews (audited)", async () => {
    const rid = (await new Client(s.base).get("/api/marketplace/items/jsonkit/reviews")).data.reviews.find((r: any) => r.author === "carol").id;
    assert.equal((await alice.post(`/api/marketplace/reviews/${rid}/report`, { reason: "off-topic" })).status, 201);
    assert.equal((await bob.get("/api/admin/reviews")).status, 403);
    const q = (await owner.get("/api/admin/reviews")).data.reviews;
    assert.equal(q[0].openReports, 1);
    assert.equal((await owner.post(`/api/admin/reviews/${rid}/hide`, { reason: "off-topic" })).status, 200);
    assert.equal((await new Client(s.base).get("/api/marketplace/items/jsonkit/reviews")).data.reviews.length, 1);
    assert.equal((await carol.post("/api/marketplace/items/jsonkit/reviews", { rating: 5 })).status, 403, "hidden reviews are locked");
    assert.equal((await owner.get("/api/admin/reports?status=resolved")).data.reports.filter((r: any) => r.kind === "review").length, 1);
    assert.ok((await owner.get("/api/admin/audit?action=admin.review.hide")).data.events.length === 1);
  });

  it("featuring is a moderator action and shows on the home page", async () => {
    assert.equal((await alice.post("/api/admin/packages/summarizer/feature", { featured: true })).status, 403);
    assert.equal((await owner.post("/api/admin/packages/summarizer/feature", { featured: true })).status, 200);
    assert.deepEqual((await new Client(s.base).get("/api/marketplace/home")).data.featured.map((f: any) => f.name), ["summarizer"]);
  });

  it("publisher profiles and the publisher dashboard", async () => {
    const p = (await new Client(s.base).get("/api/marketplace/publishers/bob")).data;
    assert.deepEqual(p.items.map((i: any) => i.name).sort(), ["summarizer", "web-starter"]);
    assert.equal((await new Client(s.base).get("/api/marketplace/publishers/nobody")).status, 404);
    const d = (await alice.get("/api/marketplace/dashboard")).data;
    assert.equal(d.items.length, 1);
    assert.equal(d.items[0].versions, 2);
    assert.equal(d.items[0].recentReviews.length, 1);
    assert.equal(d.earnings.lifetimeCents, 0);
    assert.equal(d.earnings.payout.eligible, false);
  });

  it("maintainers edit listings; others can't", async () => {
    assert.equal((await bob.patch("/api/marketplace/items/jsonkit/listing", { description: "hijacked" })).status, 403);
    assert.equal((await alice.patch("/api/marketplace/items/jsonkit/listing", { description: "JSON for OUMUA", keywords: ["json"], category: "tool" })).status, 200);
    const d = (await new Client(s.base).get("/api/marketplace/items/jsonkit")).data;
    assert.equal(d.description, "JSON for OUMUA");
    assert.equal(d.category, "tool");
  });

  it("starter projects create a real project in the user's account", async () => {
    assert.equal((await carol.post("/api/marketplace/items/jsonkit/use", {})).status, 400);
    const r = await carol.post("/api/marketplace/items/web-starter/use", { name: "My site" });
    assert.equal(r.status, 201);
    const f = await carol.get(`/api/projects/${r.data.projectId}/files/src/main.oum`);
    assert.match(f.data.content, /starter/);
  });

  it("enforces the plan's private-package limit (Free: 3)", async () => {
    for (const n of ["priv-a", "priv-b", "priv-c"]) assert.equal((await publishPkg(s, carol, n, "1.0.0", { manifest: "private = true" })).status, 200);
    const r = await publishPkg(s, carol, "priv-d", "1.0.0", { manifest: "private = true" });
    assert.equal(r.status, 402);
    assert.match(r.data.error, /allows 3 private packages/);
    assert.equal((await publishPkg(s, carol, "priv-a", "1.0.1", { manifest: "private = true" })).status, 200, "new versions of existing packages are fine");
  });

  it("private and suspended packages are hidden from the marketplace", async () => {
    assert.equal((await publishPkg(s, alice, "secret-lib", "1.0.0", { manifest: "private = true" })).status, 200);
    assert.equal((await new Client(s.base).get("/api/marketplace/items/secret-lib")).status, 404);
    assert.equal((await alice.get("/api/marketplace/items/secret-lib")).status, 200);
    assert.equal((await new Client(s.base).get("/api/marketplace/search?q=secret")).data.total, 0);
    await owner.post("/api/moderation/packages/summarizer/suspend", { reason: "malicious behaviour" });
    assert.equal((await new Client(s.base).get("/api/marketplace/items/summarizer")).status, 404);
    assert.equal((await new Client(s.base).get("/api/marketplace/home")).data.featured.length, 0);
    await owner.post("/api/moderation/packages/summarizer/unsuspend");
  });
});

describe("billing", () => {
  describe("without a payment provider", () => {
    let s: TestServer, alice: Client;
    before(async () => { s = await startPlatform(); alice = await signUp(s, "alice"); });
    after(() => s.close());

    it("reports payments as unavailable and refuses checkout honestly", async () => {
      const st = (await new Client(s.base).get("/api/billing/status")).data;
      assert.equal(st.checkout.enabled, false);
      assert.match(st.checkout.reason, /no payment provider/);
      assert.equal(st.provider, null);
      const r = await alice.post("/api/billing/checkout", { plan: "pro" });
      assert.equal(r.status, 503);
      assert.equal(s.platform.app.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM orders")!.n, 0, "no order is created");
      assert.equal((await new Client(s.base).post("/api/billing/webhook", {})).status, 503);
      assert.equal((await alice.get("/api/billing/me")).data.plan.id, "free");
    });
  });

  describe("with a provider (local stand-in for Stripe)", () => {
    let s: TestServer, stripe: FakeStripe, owner: Client, seller: Client, buyer: Client, fin: Client;
    const hook = async (type: string, object: Record<string, unknown>, opts: { id?: string; sig?: string } = {}) => {
      const payload = JSON.stringify({ id: opts.id ?? `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } });
      const res = await fetch(`${s.base}/api/billing/webhook`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": opts.sig ?? stripe.sign(payload) }, body: payload });
      return { status: res.status, data: await res.json() as any };
    };
    before(async () => {
      stripe = await startFakeStripe();
      const env: Record<string, string> = { STRIPE_SECRET_KEY: stripe.secret, STRIPE_WEBHOOK_SECRET: stripe.webhookSecret, STRIPE_API_BASE: stripe.base, OUMUA_MARKETPLACE_FEE_PERCENT: "15" };
      s = await startPlatform({ bootstrapOwnerEmail: "own@example.com", env: (n) => env[n] ?? process.env[n] });
      owner = await signUp(s, "own"); seller = await signUp(s, "seller"); buyer = await signUp(s, "buyer"); fin = await signUp(s, "fin");
      s.platform.app.db.run("UPDATE users SET platform_role = 'finance' WHERE username = 'fin'");
      assert.equal((await publishPkg(s, seller, "pro-widgets", "1.0.0", { manifest: 'description = "Premium UI widgets"\ncategory = "ui-component"' })).status, 200);
    });
    after(async () => { await s.close(); await stripe.close(); });

    it("keeps checkout off until the owner enables the flag", async () => {
      const st = (await new Client(s.base).get("/api/billing/status")).data;
      assert.deepEqual(st.provider, { name: "stripe", mode: "test" });
      assert.equal(st.checkout.enabled, false);
      assert.match(st.checkout.reason, /billing\.checkout/);
      assert.equal((await buyer.post("/api/billing/checkout", { plan: "pro" })).status, 503);
      assert.equal((await owner.put("/api/admin/flags/billing.checkout", { enabled: true })).status, 200);
      assert.equal((await new Client(s.base).get("/api/billing/status")).data.checkout.enabled, true);
    });

    it("only package owners set prices, within limits", async () => {
      assert.equal((await buyer.put("/api/billing/products/package/pro-widgets", { priceCents: 500 })).status, 403);
      assert.equal((await seller.put("/api/billing/products/package/pro-widgets", { priceCents: 499 })).status, 400);
      const r = await seller.put("/api/billing/products/package/pro-widgets", { priceCents: 1200 });
      assert.equal(r.status, 200);
      const item = (await buyer.get("/api/marketplace/items/pro-widgets")).data;
      assert.equal(item.product.priceCents, 1200);
      assert.equal(item.product.entitled, false);
      assert.equal(item.product.purchasable, true);
      assert.equal((await seller.get("/api/marketplace/items/pro-widgets")).data.product.entitled, true, "sellers always have access");
      assert.deepEqual((await new Client(s.base).get("/api/marketplace/search?price=paid")).data.items.map((i: any) => i.name), ["pro-widgets"]);
    });

    it("gates paid package downloads until purchase", async () => {
      assert.equal((await fetch(`${s.base}/api/registry/packages/pro-widgets/1.0.0/archive`)).status, 402);
      assert.equal((await buyer.get("/api/registry/packages/pro-widgets/1.0.0/archive")).status, 402);
      assert.equal((await seller.get("/api/registry/packages/pro-widgets/1.0.0/archive")).status, 200);
    });

    let orderId = "";
    it("checkout creates a pending order and a hosted session; the redirect alone grants nothing", async () => {
      assert.equal((await seller.post("/api/billing/checkout", { package: "pro-widgets" })).status, 400, "can't buy your own item");
      const r = await buyer.post("/api/billing/checkout", { package: "pro-widgets" });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      orderId = r.data.orderId;
      assert.match(r.data.url, /^https:\/\/checkout\.example\.test\//);
      const call = stripe.calls.find((c) => c.path === "/v1/checkout/sessions")!;
      assert.equal(call.params.get("mode"), "payment");
      assert.equal(call.params.get("line_items[0][price_data][unit_amount]"), "1200");
      assert.equal(call.params.get("metadata[order_id]"), orderId);
      assert.equal(call.idem, `checkout-${orderId}`);
      const me = (await buyer.get("/api/billing/me")).data;
      assert.equal(me.orders[0].status, "pending");
      assert.equal(me.entitlements.length, 0);
    });

    it("rejects webhooks with a bad or stale signature", async () => {
      const obj = { id: "cs_test_1", metadata: { order_id: orderId }, payment_status: "paid", amount_total: 1200, payment_intent: "pi_1" };
      assert.equal((await hook("checkout.session.completed", obj, { sig: "t=1,v1=deadbeef" })).status, 400);
      const payload = JSON.stringify({ id: "evt_old", type: "checkout.session.completed", data: { object: obj } });
      const old = await fetch(`${s.base}/api/billing/webhook`, { method: "POST", headers: { "stripe-signature": stripe.sign(payload, Math.floor(Date.now() / 1000) - 3600) }, body: payload });
      assert.equal(old.status, 400);
      assert.equal((await buyer.get("/api/billing/me")).data.orders[0].status, "pending");
      assert.ok((await owner.get("/api/admin/security")).data.events.some((e: any) => e.action === "security.webhook_rejected"));
    });

    it("refuses a payment whose amount doesn't match the order", async () => {
      const r = await hook("checkout.session.completed", { id: "cs_test_1", metadata: { order_id: orderId }, payment_status: "paid", amount_total: 1, payment_intent: "pi_x" });
      assert.equal(r.data.result, "amount mismatch");
      assert.equal((await buyer.get("/api/billing/me")).data.orders[0].status, "pending");
    });

    it("a signed completion marks the order paid, grants access, credits the creator and emails a receipt (idempotent)", async () => {
      const obj = { id: "cs_test_1", metadata: { order_id: orderId }, payment_status: "paid", amount_total: 1200, currency: "usd", payment_intent: "pi_1", customer: "cus_1" };
      const r = await hook("checkout.session.completed", obj, { id: "evt_paid" });
      assert.equal(r.data.result, "paid");
      assert.equal((await hook("checkout.session.completed", obj, { id: "evt_paid" })).data.duplicate, true);
      const me = (await buyer.get("/api/billing/me")).data;
      assert.equal(me.orders[0].status, "paid");
      assert.match(me.orders[0].receipt, /^OU-\d{4}-/);
      assert.deepEqual(me.entitlements.map((e: any) => e.package), ["pro-widgets"]);
      assert.equal((await buyer.get("/api/registry/packages/pro-widgets/1.0.0/archive")).status, 200);
      const receipt = (await buyer.get(`/api/billing/orders/${orderId}/receipt`)).data.receipt;
      assert.equal(receipt.amountCents, 1200);
      assert.equal((await seller.get(`/api/billing/orders/${orderId}/receipt`)).status, 404);
      const mail = s.platform.app.db.get<{ subject: string; body: string }>("SELECT subject, body FROM outbox WHERE to_email = 'buyer@example.com' ORDER BY rowid DESC LIMIT 1")!;
      assert.match(mail.subject, /receipt OU-/);
      assert.match(mail.body, /12\.00 USD/);
      const earn = (await seller.get("/api/billing/earnings")).data;
      assert.equal(earn.lifetimeCents, 1020, "85% of 12.00");
      assert.equal(earn.pendingCents, 1020);
      assert.equal(earn.availableCents, 0, "held for the refund window");
      assert.equal(earn.payout.eligible, false);
      assert.equal((await buyer.post("/api/billing/checkout", { package: "pro-widgets" })).status, 409, "already owned");
    });

    it("refund flow: request → finance refunds via provider → webhook revokes access and reverses earnings", async () => {
      assert.equal((await buyer.post(`/api/billing/orders/${orderId}/refund-request`, { reason: "not what I needed" })).status, 201);
      assert.equal((await buyer.post(`/api/billing/orders/${orderId}/refund-request`, { reason: "again" })).status, 409);
      assert.equal((await seller.post(`/api/admin/billing/orders/${orderId}/refund`, { reason: "x" })).status, 403);
      assert.equal((await owner.get("/api/admin/billing")).data.refundRequests.length, 1);
      const r = await fin.post(`/api/admin/billing/orders/${orderId}/refund`, { reason: "within window" });
      assert.equal(r.status, 200);
      assert.equal(stripe.calls.at(-1)!.path, "/v1/refunds");
      assert.equal(stripe.calls.at(-1)!.params.get("payment_intent"), "pi_1");
      assert.equal((await buyer.get("/api/billing/me")).data.orders[0].status, "paid", "unchanged until the provider confirms");
      assert.equal((await hook("charge.refunded", { payment_intent: "pi_1", amount: 1200, amount_refunded: 1200, currency: "usd" })).data.result, "refunded");
      const me = (await buyer.get("/api/billing/me")).data;
      assert.equal(me.orders[0].status, "refunded");
      assert.equal(me.orders[0].refundRequest, "approved");
      assert.equal(me.entitlements.length, 0);
      assert.equal((await buyer.get("/api/registry/packages/pro-widgets/1.0.0/archive")).status, 402);
      assert.equal((await seller.get("/api/billing/earnings")).data.lifetimeCents, 1020);
      assert.equal((await seller.get("/api/billing/earnings")).data.pendingCents + (await seller.get("/api/billing/earnings")).data.availableCents, 0);
    });

    it("Pro subscription: checkout, activation, plan limits, payment failure, cancellation", async () => {
      const r = await buyer.post("/api/billing/checkout", { plan: "pro" });
      assert.equal(r.status, 201);
      const call = stripe.calls.filter((c) => c.path === "/v1/checkout/sessions").at(-1)!;
      assert.equal(call.params.get("mode"), "subscription");
      assert.equal(call.params.get("line_items[0][price_data][recurring][interval]"), "month");
      assert.equal(call.params.get("customer"), "cus_1", "reuses the provider customer");
      await hook("checkout.session.completed", { id: "cs_sub", metadata: { order_id: r.data.orderId }, payment_status: "paid", amount_total: 900, subscription: "sub_1", customer: "cus_1" });
      let me = (await buyer.get("/api/billing/me")).data;
      assert.equal(me.plan.id, "pro");
      assert.equal((await buyer.get("/api/assist/status")).data.dailyTokenLimit, 100_000);
      assert.equal((await seller.get("/api/assist/status")).data.dailyTokenLimit, 20_000);
      await hook("invoice.payment_failed", { id: "in_1", subscription: "sub_1", customer: "cus_1", amount_due: 900, currency: "usd", status: "open" });
      me = (await buyer.get("/api/billing/me")).data;
      assert.equal(me.subscriptions[0].status, "past_due");
      assert.equal(me.invoices[0].status, "payment_failed");
      assert.match(s.platform.app.db.get<{ subject: string }>("SELECT subject FROM outbox ORDER BY rowid DESC LIMIT 1")!.subject, /Payment failed/);
      await hook("invoice.paid", { id: "in_1", subscription: "sub_1", amount_paid: 900, currency: "usd", hosted_invoice_url: "https://invoice.example.test/1" });
      await hook("customer.subscription.updated", { id: "sub_1", status: "active", current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 });
      const subId = (await buyer.get("/api/billing/me")).data.subscriptions[0].id;
      assert.equal((await buyer.post(`/api/billing/subscriptions/${subId}/cancel`)).status, 200);
      assert.equal(stripe.calls.at(-1)!.path, "/v1/subscriptions/sub_1");
      assert.equal(stripe.calls.at(-1)!.params.get("cancel_at_period_end"), "true");
      assert.equal((await buyer.get("/api/billing/me")).data.plan.id, "pro", "active until period end");
      await hook("customer.subscription.deleted", { id: "sub_1", status: "canceled" });
      assert.equal((await buyer.get("/api/billing/me")).data.plan.id, "free");
      assert.equal((await buyer.post("/api/billing/portal")).data.url, "https://billing.example.test/session");
    });

    it("Annual Pro: yearly checkout, Pro limits, switching from monthly replaces the old subscription", async () => {
      const plans = (await buyer.get("/api/billing/status")).data.plans;
      assert.deepEqual(plans.map((p: any) => [p.id, p.priceCents, p.interval]), [["free", 0, null], ["pro", 900, "month"], ["pro_annual", 9000, "year"]]);
      const m = await buyer.post("/api/billing/checkout", { plan: "pro" });
      await hook("checkout.session.completed", { id: "cs_m", metadata: { order_id: m.data.orderId }, payment_status: "paid", amount_total: 900, subscription: "sub_m", customer: "cus_1" });
      assert.equal((await buyer.get("/api/billing/me")).data.plan.id, "pro");
      const r = await buyer.post("/api/billing/checkout", { plan: "pro_annual" });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      const call = stripe.calls.filter((c) => c.path === "/v1/checkout/sessions").at(-1)!;
      assert.equal(call.params.get("line_items[0][price_data][recurring][interval]"), "year");
      assert.equal(call.params.get("line_items[0][price_data][unit_amount]"), "9000");
      await hook("checkout.session.completed", { id: "cs_y", metadata: { order_id: r.data.orderId }, payment_status: "paid", amount_total: 9000, subscription: "sub_y", customer: "cus_1" });
      const me = (await buyer.get("/api/billing/me")).data;
      assert.equal(me.plan.id, "pro_annual");
      assert.deepEqual(me.subscriptions.filter((x: any) => x.status === "active").map((x: any) => x.name), ["OUMUA Pro (annual)"], "the monthly subscription is replaced locally");
      assert.deepEqual(me.entitlements.filter((e: any) => e.kind === "plan").map((e: any) => e.name), ["OUMUA Pro (annual)"]);
      assert.ok(stripe.calls.some((c) => c.path === "/v1/subscriptions/sub_m" && c.method === "DELETE"), "and cancelled at the provider");
      assert.equal((await buyer.get("/api/assist/status")).data.dailyTokenLimit, 100_000);
      assert.equal((await buyer.post("/api/billing/checkout", { plan: "pro_annual" })).status, 409);
      const an = (await owner.get("/api/admin/billing")).data.subscriptions;
      assert.equal(an.activePaid, 1);
      assert.equal(an.mrrCents, 750, "annual $90 counts as $7.50/month");
      assert.equal(an.arrCents, 9000);
      assert.equal(an.byPlan.pro_annual.active, 1);
      assert.equal(an.churned30d, 0, "plan switches (and users who came back) are not churn");
      await hook("customer.subscription.deleted", { id: "sub_y", status: "canceled" });
      assert.equal((await buyer.get("/api/billing/me")).data.plan.id, "free");
      assert.ok(s.platform.app.db.get("SELECT 1 FROM outbox WHERE subject = 'Your OUMUA Pro (annual) plan has ended'"), "plan-ended email");
      assert.ok(s.platform.app.db.get("SELECT 1 FROM outbox WHERE subject = 'OUMUA Pro (annual) is active'"), "plan-active email");
      assert.equal((await owner.get("/api/admin/billing")).data.subscriptions.mrrCents, 0);
    });

    it("disputes revoke access and repeated disputes block purchases", async () => {
      const mk = async () => {
        const r = await buyer.post("/api/billing/checkout", { package: "pro-widgets" });
        const pi = `pi_${r.data.orderId.slice(0, 6)}`;
        await hook("checkout.session.completed", { metadata: { order_id: r.data.orderId }, payment_status: "paid", amount_total: 1200, payment_intent: pi });
        await hook("charge.dispute.created", { payment_intent: pi, amount: 1200, status: "needs_response" });
      };
      await mk(); await mk();
      assert.equal((await buyer.get("/api/billing/me")).data.entitlements.length, 0);
      assert.equal((await buyer.post("/api/billing/checkout", { package: "pro-widgets" })).status, 403);
      const sec = (await owner.get("/api/admin/security")).data.events.map((e: any) => e.action);
      assert.ok(sec.includes("security.payment_dispute"));
      assert.ok(sec.includes("security.checkout_blocked"));
      const adm = (await fin.get("/api/admin/billing")).data;
      assert.equal(adm.provider.mode, "test");
      assert.ok(adm.events.length >= 8);
    });
  });
});
