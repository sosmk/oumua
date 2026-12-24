// Account settings: profile, email preferences, password, sessions, API keys, plan and billing,
// purchases and refunds, data export and account deletion. All actions call the platform API.
import { api, esc, toast, dialog } from "/ds/oumua-ui.js";
import { mountShell, signInHref, fmtDate, fmtMoney, el } from "/ds/shell.js";

const main = document.getElementById("main");
const user = await mountShell("account");
if (!user) { main.innerHTML = `<div class="o-empty"><h2>Sign in to manage your account</h2><a class="o-btn o-btn--primary" href="${signInHref()}">Sign in</a></div>`; }
else render();

async function render() {
  const [me, sessions, keys, billing, bstatus, onboarding] = await Promise.all([api("/api/auth/me"), api("/api/auth/sessions"), api("/api/keys"), api("/api/billing/me"), api("/api/billing/status"), api("/api/onboarding")]);
  const u = me.user;
  main.innerHTML = `
  <h1>Account</h1>
  ${onboarding.completed < onboarding.total ? `<section class="o-card" style="margin-bottom:16px;display:flex;gap:16px;align-items:center" data-testid="onboarding-card"><img src="/ds/brand/illustration-focus.svg" alt="" width="120"><div class="o-grow"><h2 style="margin:0 0 4px">Getting started · ${onboarding.completed} of ${onboarding.total}</h2><p class="o-muted" style="margin:0 0 8px">Next: ${esc(onboarding.steps.find((s) => !s.done).title)}</p><a class="o-btn o-btn--primary o-btn--sm" href="${esc(onboarding.steps.find((s) => !s.done).href)}">Continue</a> <a class="o-btn o-btn--ghost o-btn--sm" href="/get-started/">See all steps</a></div></section>` : ""}
  ${u.emailVerifiedAt ? "" : `<div class="o-alert o-alert--warning" style="margin-bottom:16px">Your email address isn't verified yet. <button class="o-btn o-btn--sm" id="resend">Resend verification email</button></div>`}
  <section class="o-card" style="margin-bottom:16px" id="profile"><h2>Profile</h2>
    <form id="pf" class="o-stack"><div class="o-field"><label class="o-label">Username</label><input class="o-input" value="${esc(u.username)}" disabled></div>
    <div class="o-field"><label class="o-label" for="dn">Display name</label><input class="o-input" id="dn" name="displayName" maxlength="80" value="${esc(u.displayName ?? "")}"></div>
    <div class="o-field"><label class="o-label" for="bio">Bio</label><textarea class="o-input o-textarea" id="bio" name="bio" maxlength="500">${esc(u.bio ?? "")}</textarea></div>
    <div><button class="o-btn o-btn--primary">Save profile</button> <a class="o-btn o-btn--ghost" href="/marketplace/#/publisher/${encodeURIComponent(u.username)}">View public profile</a></div></form></section>

  <section class="o-card" style="margin-bottom:16px"><h2>Invite developers</h2><p class="o-muted">Share your link. We only count sign-ups that came through it (shown to the OUMUA team); there are no rewards or tracking cookies.</p><pre class="o-code" style="user-select:all">${esc(location.origin)}/signin/?mode=register&amp;ref=${esc(u.username)}</pre></section>

  <section class="o-card" style="margin-bottom:16px"><h2>Email</h2><p class="o-muted">${esc(u.email)}</p>
    <label class="o-check"><input type="checkbox" checked disabled> Account and security emails (always on)</label><br>
    <label class="o-check"><input type="checkbox" id="n-packages" ${u.notify?.packages !== false ? "checked" : ""}> Package activity (reports, deprecations of packages you use)</label><br>
    <label class="o-check"><input type="checkbox" id="n-deploys" ${u.notify?.deploys !== false ? "checked" : ""}> Cloud alerts (failed deployments, apps stopped after repeated crashes)</label><br>
    <label class="o-check"><input type="checkbox" id="n-product" ${u.notify?.product ? "checked" : ""}> Product news and announcements (occasional; unsubscribe any time)</label></section>

  <section class="o-card" style="margin-bottom:16px" id="billing"><h2>Plan and billing</h2>
    <p>Current plan: <b>${esc(billing.plan.name)}</b> — ${esc(billing.plan.summary)}</p>
    <p class="o-help">Assistant usage in the last 24 hours: ${billing.usage.assistTokens24h.toLocaleString()} of ${billing.plan.limits.assistTokensDaily.toLocaleString()} tokens.</p>
    ${billing.checkout.enabled ? "" : `<div class="o-alert o-alert--warning" style="margin:12px 0">Paid plans aren't available on this server yet: ${esc(billing.checkout.reason)}</div>`}
    <div class="o-grid-cards" style="margin:12px 0">${bstatus.plans.map((p) => `<div class="o-card"><h3>${esc(p.name)}</h3><p style="font-size:22px;margin:4px 0">${p.priceCents ? `${fmtMoney(p.priceCents)}<span class="o-muted" style="font-size:13px"> / ${p.interval}</span>` : "Free"}</p><p class="o-help">${esc(p.summary)}</p>${p.id === billing.plan.id ? '<span class="o-badge o-badge--success">Current plan</span>' : p.priceCents ? `<button class="o-btn o-btn--primary o-btn--sm" data-plan="${p.id}" ${billing.checkout.enabled ? "" : "disabled"}>${billing.plan.tier === p.tier ? `Switch to ${p.interval === "year" ? "annual" : "monthly"}` : "Upgrade"}</button>` : ""}</div>`).join("")}</div>
    ${billing.subscriptions.length ? `<h3>Subscriptions</h3><table class="o-table"><thead><tr><th>Plan</th><th>Status</th><th>Renews / ends</th><th></th></tr></thead><tbody>${billing.subscriptions.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.status)}${s.cancelAtPeriodEnd ? " (cancels at period end)" : ""}</td><td>${fmtDate(s.currentPeriodEnd)}</td><td>${s.status !== "canceled" && !s.cancelAtPeriodEnd ? `<button class="o-btn o-btn--sm" data-cancel="${s.id}">Cancel</button>` : ""}</td></tr>`).join("")}</tbody></table><p><button class="o-btn o-btn--sm" id="portal">Update payment method</button></p>` : ""}
    <h3>Purchases</h3>${billing.orders.length ? `<table class="o-table"><thead><tr><th>Item</th><th>Amount</th><th>Status</th><th>Date</th><th></th></tr></thead><tbody>${billing.orders.map((o) => `<tr><td>${esc(o.description)}</td><td>${fmtMoney(o.amountCents, o.currency)}</td><td>${esc(o.status)}${o.refundRequest ? ` · refund ${esc(o.refundRequest)}` : ""}</td><td>${fmtDate(o.paidAt ?? o.createdAt)}</td><td class="o-row">${o.receipt ? `<button class="o-btn o-btn--sm" data-receipt="${o.id}">Receipt</button>` : ""}${o.status === "paid" && !o.refundRequest ? `<button class="o-btn o-btn--sm o-btn--ghost" data-refund="${o.id}">Request refund</button>` : ""}</td></tr>`).join("")}</tbody></table>` : `<p class="o-muted">No purchases yet.</p>`}
    ${billing.invoices.length ? `<h3>Invoices</h3><ul>${billing.invoices.map((i) => `<li>${fmtDate(i.createdAt)} — ${fmtMoney(i.amountCents, i.currency)} — ${esc(i.status)} ${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">view</a>` : ""}</li>`).join("")}</ul>` : ""}
  </section>

  <section class="o-card" style="margin-bottom:16px"><h2>API keys</h2><p class="o-muted">Use API keys with the CLI (<code>oumua login</code>) to publish packages and deploy apps.</p>
    ${keys.keys.length ? `<table class="o-table"><thead><tr><th>Name</th><th>Prefix</th><th>Created</th><th>Last used</th><th></th></tr></thead><tbody>${keys.keys.map((k) => `<tr><td>${esc(k.name)}</td><td><code>${esc(k.prefix)}…</code></td><td>${fmtDate(k.createdAt)}</td><td>${fmtDate(k.lastUsedAt)}</td><td><button class="o-btn o-btn--sm o-btn--danger" data-revoke="${k.id}">Revoke</button></td></tr>`).join("")}</tbody></table>` : ""}
    <p><button class="o-btn" id="newkey" ${u.emailVerifiedAt ? "" : "disabled title='Verify your email first'"}>Create API key</button></p></section>

  <section class="o-card" style="margin-bottom:16px"><h2>Security</h2>
    <form id="pw" class="o-stack" style="max-width:360px"><div class="o-field"><label class="o-label">Current password</label><input class="o-input" type="password" name="current" required autocomplete="current-password"></div><div class="o-field"><label class="o-label">New password</label><input class="o-input" type="password" name="next" required minlength="10" autocomplete="new-password"></div><div><button class="o-btn">Change password</button></div></form>
    <h3>Active sessions</h3><table class="o-table"><thead><tr><th>Device</th><th>IP</th><th>Last active</th><th></th></tr></thead><tbody>${sessions.sessions.map((s) => `<tr><td>${esc((s.userAgent || "unknown").slice(0, 60))}</td><td>${esc(s.ip)}</td><td>${fmtDate(s.lastSeenAt)}</td><td>${s.current ? '<span class="o-badge">this device</span>' : `<button class="o-btn o-btn--sm" data-session="${s.id}">Sign out</button>`}</td></tr>`).join("")}</tbody></table></section>

  <section class="o-card" style="margin-bottom:16px"><h2>Your data</h2><p class="o-muted">Download everything OUMUA stores about you as JSON, or delete your account.</p>
    <div class="o-row"><button class="o-btn" id="export">Download my data</button><button class="o-btn o-btn--danger" id="delete">Delete account</button></div></section>`;

  const q = (s) => main.querySelector(s);
  q("#resend")?.addEventListener("click", () => api("/api/auth/resend-verification", { method: "POST" }).then(() => toast("Verification email sent", "success"), (e) => toast(e.message, "error")));
  q("#pf").onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api("/api/account", { method: "PATCH", body: d }); toast("Profile saved", "success"); } catch (x) { toast(x.message, "error"); } };
  const saveNotify = async () => { try { await api("/api/account", { method: "PATCH", body: { notify: { product: q("#n-product").checked, packages: q("#n-packages").checked, deploys: q("#n-deploys").checked } } }); toast("Email preferences saved", "success"); } catch (x) { toast(x.message, "error"); } };
  q("#n-product").onchange = saveNotify; q("#n-packages").onchange = saveNotify; q("#n-deploys").onchange = saveNotify;
  for (const b of main.querySelectorAll("[data-plan]")) b.onclick = async () => { try { const r = await api("/api/billing/checkout", { method: "POST", body: { plan: b.dataset.plan } }); location.href = r.url; } catch (x) { toast(x.message, "error"); } };
  for (const b of main.querySelectorAll("[data-cancel]")) b.onclick = async () => { if (await dialog("Cancel subscription?", el("<p>Your plan stays active until the end of the current billing period, then you move to Free.</p>"), { actions: [{ label: "Keep plan", value: null }, { label: "Cancel subscription", value: "ok", danger: true }] }) === "ok") { try { const r = await api(`/api/billing/subscriptions/${b.dataset.cancel}/cancel`, { method: "POST" }); toast(r.note, "success"); render(); } catch (x) { toast(x.message, "error"); } } };
  q("#portal")?.addEventListener("click", async () => { try { location.href = (await api("/api/billing/portal", { method: "POST" })).url; } catch (x) { toast(x.message, "error"); } });
  for (const b of main.querySelectorAll("[data-receipt]")) b.onclick = async () => { const { receipt: r } = await api(`/api/billing/orders/${b.dataset.receipt}/receipt`); dialog(`Receipt ${r.receipt}`, el(`<dl class="o-stack"><div><b>Item:</b> ${esc(r.description)}</div><div><b>Amount:</b> ${fmtMoney(r.amountCents, r.currency)}</div><div><b>Paid:</b> ${fmtDate(r.paidAt)}</div><div><b>Billed to:</b> ${esc(r.email)}</div>${r.refundedCents ? `<div><b>Refunded:</b> ${fmtMoney(r.refundedCents, r.currency)}</div>` : ""}<div class="o-help">${esc(r.note)}</div></dl>`), { actions: [{ label: "Print", value: "print" }, { label: "Close", value: null }] }).then((v) => v === "print" && print()); };
  for (const b of main.querySelectorAll("[data-refund]")) b.onclick = async () => { const box = el(`<div class="o-field"><label class="o-label">Why are you requesting a refund?</label><textarea class="o-input o-textarea" maxlength="1000"></textarea></div>`); if (await dialog("Request a refund", box, { actions: [{ label: "Cancel", value: null }, { label: "Send request", value: "ok", primary: true }] }) === "ok") { try { await api(`/api/billing/orders/${b.dataset.refund}/refund-request`, { method: "POST", body: { reason: box.querySelector("textarea").value } }); toast("Refund request sent", "success"); render(); } catch (x) { toast(x.message, "error"); } } };
  for (const b of main.querySelectorAll("[data-revoke]")) b.onclick = async () => { try { await api(`/api/keys/${b.dataset.revoke}`, { method: "DELETE" }); toast("API key revoked", "success"); render(); } catch (x) { toast(x.message, "error"); } };
  q("#newkey").onclick = async () => {
    const box = el(`<div class="o-field"><label class="o-label">Key name</label><input class="o-input" maxlength="60" placeholder="laptop CLI"></div>`);
    if (await dialog("Create API key", box, { actions: [{ label: "Cancel", value: null }, { label: "Create", value: "ok", primary: true }] }) !== "ok") return;
    try { const r = await api("/api/keys", { method: "POST", body: { name: box.querySelector("input").value || "CLI" } }); await dialog("Copy your API key now", el(`<div><p>This is the only time it's shown. Store it in a password manager; don't paste it into chats or source files.</p><pre class="o-code" style="user-select:all;white-space:pre-wrap;word-break:break-all">${esc(r.key)}</pre><p class="o-help">Then run <code>oumua login</code> and paste it when asked.</p></div>`), { actions: [{ label: "Done", value: null, primary: true }] }); render(); } catch (x) { toast(x.message, "error"); }
  };
  q("#pw").onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api("/api/auth/password", { method: "POST", body: d }); toast("Password changed; other sessions were signed out", "success"); e.target.reset(); } catch (x) { toast(x.message, "error"); } };
  for (const b of main.querySelectorAll("[data-session]")) b.onclick = async () => { await api(`/api/auth/sessions/${b.dataset.session}`, { method: "DELETE" }); render(); };
  q("#export").onclick = async () => { const data = await api("/api/account/export"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); a.download = `oumua-export-${u.username}.json`; a.click(); };
  q("#delete").onclick = async () => {
    const box = el(`<div><p>This permanently deletes your account, projects and API keys. Packages you published stay available to people who depend on them, without your name. This can't be undone.</p><div class="o-field"><label class="o-label">Password</label><input class="o-input" type="password" autocomplete="current-password"></div></div>`);
    if (await dialog("Delete your account?", box, { actions: [{ label: "Cancel", value: null }, { label: "Delete permanently", value: "ok", danger: true }] }) !== "ok") return;
    try { await api("/api/account", { method: "DELETE", body: { password: box.querySelector("input").value } }); location.href = "/"; } catch (x) { toast(x.message, "error"); }
  };
}
