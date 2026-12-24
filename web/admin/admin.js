// OUMUA Admin dashboard. Every action calls the Admin API, which enforces permissions on the server;
// sections the user's role can't use are hidden here only for convenience.
import { api, esc, toast, dialog } from "/ds/oumua-ui.js";
import { mountShell, signInHref, fmtDate, fmtNum, fmtMoney, el } from "/ds/shell.js";

const main = document.getElementById("adm-main");
const SECTIONS = [
  ["overview", "Overview", "admin.view"],
  ["analytics", "Usage analytics", "admin.view"],
  ["growth", "Growth funnel", "admin.view"],
  ["users", "Users", "users.view"],
  ["orgs", "Organizations", "users.view"],
  ["projects", "Projects", "projects.manage"],
  ["packages", "Packages", "packages.moderate"],
  ["reviews", "Reviews", "marketplace.moderate"],
  ["reports", "Reports", "reports.view"],
  ["billing", "Billing", "billing.view"],
  ["cloud", "Cloud", "cloud.manage"],
  ["mail", "Email", "system.view"],
  ["flags", "Feature flags", "admin.view"],
  ["audit", "Audit log", "audit.view"],
  ["security", "Security events", "security.view"],
  ["system", "System health", "system.view"],
];
let me = null;
const can = (p) => me?.permissions.includes(p);

async function start() {
  const user = await mountShell("admin");
  if (!user) { main.innerHTML = `<div class="o-empty"><h2>Sign in required</h2><p class="o-muted">The admin dashboard is for OUMUA staff.</p><a class="o-btn o-btn--primary" href="${signInHref()}">Sign in</a></div>`; return; }
  try { me = await api("/api/admin/me"); } catch (e) {
    main.innerHTML = `<div class="o-empty"><h2>No admin access</h2><p class="o-muted">${esc(e.message)}. Your account role is <b>${esc(user.platformRole)}</b>.</p></div>`; return;
  }
  document.getElementById("adm-nav").innerHTML = SECTIONS.filter(([, , p]) => can(p)).map(([k, label]) => `<a href="#${k}" data-k="${k}">${label}</a>`).join("");
  addEventListener("hashchange", route);
  route();
}

function route() {
  const k = (location.hash.slice(1) || "overview").split("/")[0];
  const sec = SECTIONS.find((s) => s[0] === k && can(s[2])) ?? SECTIONS[0];
  for (const a of document.querySelectorAll("#adm-nav a")) a.toggleAttribute("aria-current", a.dataset.k === sec[0]), a.dataset.k === sec[0] && a.setAttribute("aria-current", "page");
  main.innerHTML = `<div class="o-loading" role="status">Loading…</div>`;
  VIEWS[sec[0]]().catch((e) => { main.innerHTML = `<div class="o-alert o-alert--error">${esc(e.message)}</div>`; });
}

const stat = (label, value, sub = "") => `<div class="o-card adm-stat"><span class="o-muted">${esc(label)}</span><b>${value}</b>${sub ? `<span class="o-help">${sub}</span>` : ""}</div>`;
const badge = (s) => `<span class="o-badge ${{ active: "o-badge--success", suspended: "o-badge--danger", open: "o-badge--warning", resolved: "o-badge--success", dismissed: "", sent: "o-badge--success", failed: "o-badge--danger", pending: "o-badge--warning", running: "o-badge--success", stopped: "", crashed: "o-badge--danger", visible: "o-badge--success", hidden: "o-badge--danger" }[s] ?? ""}">${esc(s)}</span>`;
const table = (cols, rows, empty = "Nothing here yet.") => rows.length
  ? `<div style="overflow:auto"><table class="o-table"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`
  : `<div class="o-empty"><p class="o-muted">${empty}</p></div>`;

async function act(fn, ok) { try { await fn(); if (ok) toast(ok, "success"); route(); } catch (e) { toast(e.message, "error"); } }
async function ask(title, label, { confirm = "Confirm", danger = false, placeholder = "" } = {}) {
  const box = el(`<div class="o-field"><label class="o-label">${esc(label)}</label><input class="o-input" placeholder="${esc(placeholder)}"></div>`);
  const r = await dialog(title, box, { actions: [{ label: "Cancel", value: null }, { label: confirm, value: "ok", primary: !danger, danger }] });
  return r === "ok" ? box.querySelector("input").value.trim() : null;
}

const VIEWS = {
  async overview() {
    const o = await api("/api/admin/overview");
    main.innerHTML = `<h1>Overview</h1><div class="adm-grid">
      ${stat("Users", fmtNum(o.users.total), `${fmtNum(o.users.verified)} verified · ${fmtNum(o.users.new7d)} new this week`)}
      ${stat("Active (24h / 7d / 30d)", `${o.active.d1} / ${o.active.d7} / ${o.active.d30}`)}
      ${stat("Projects", fmtNum(o.projects))}
      ${stat("Organizations", fmtNum(o.orgs))}
      ${stat("Packages", fmtNum(o.packages.total), `${fmtNum(o.packages.versions)} versions · ${fmtNum(o.packages.downloads)} downloads`)}
      ${stat("Open reports", fmtNum(o.reports.open))}
      ${stat("Suspended users", fmtNum(o.users.suspended))}
      ${stat("Security events (24h)", fmtNum(o.securityEvents24h))}
    </div><p class="o-muted">All numbers come from the platform database. Nothing here is estimated.</p>`;
  },

  async analytics() {
    const a = await api("/api/admin/analytics?days=30");
    const kinds = [...new Set(a.series.map((x) => x.kind))];
    const days = [...Array(a.days)].map((_, i) => new Date(Date.parse(a.since) + i * 864e5).toISOString().slice(0, 10));
    const bars = (pts) => { const m = Math.max(1, ...pts); return `<div class="adm-bars">${pts.map((v, i) => `<span title="${days[i]}: ${v}" style="height:${(v / m) * 100}%"></span>`).join("")}</div>`; };
    const by = (rows, key = "n") => days.map((d) => Number(rows.find((r) => r.day === d)?.[key] ?? 0));
    main.innerHTML = `<h1>Usage analytics <span class="o-muted" style="font-size:14px">last ${a.days} days</span></h1>
      <div class="o-card" style="margin-bottom:16px"><h3>Sign-ups</h3>${bars(by(a.signups))}<h3>Email verifications</h3>${bars(by(a.verified))}</div>
      ${kinds.map((k) => `<div class="o-card" style="margin-bottom:16px"><h3>${esc(k.replace(/_/g, " "))} <span class="o-muted" style="font-size:13px">${k === "active" ? "distinct users per day" : "events per day"}</span></h3>${bars(by(a.series.filter((x) => x.kind === k), k === "active" ? "users" : "events"))}</div>`).join("")}
      <div class="o-card"><h3>Studio assistant</h3>${table(["Day", "Calls", "Tokens", "Estimated cost"], a.ai.map((r) => `<tr><td>${r.day}</td><td>${r.calls}</td><td>${fmtNum(r.tokens)}</td><td>$${Number(r.costUsd).toFixed(4)}</td></tr>`), "No assistant usage in this period.")}</div>
      <p class="o-help">Aggregated daily counters only; no page content or personal data beyond the user id is recorded.</p>`;
  },

  async growth() {
    const g = await api("/api/admin/analytics/growth?days=30");
    const f = g.funnel;
    const steps = [["Page views", f.pageViews], ["Sign-ups", f.signups], ["Verified email", f.verified], ["Created a project", f.createdProject], ["Ran code", f.ranCode], ["Published a package", f.published], ["Deployed an app", f.deployed], ["Paid", f.paying]];
    const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
    main.innerHTML = `<h1>Growth funnel <span class="o-muted" style="font-size:14px">last ${g.days} days</span></h1>
      <div class="adm-grid">${stat("Weekly active developers", fmtNum(g.wau))}${stat("Monthly active developers", fmtNum(g.mau))}${stat("Stickiness (WAU/MAU)", `${(g.stickiness * 100).toFixed(0)}%`)}${stat("Active subscriptions", fmtNum(g.subscriptions.active), `churn 30d: ${(g.subscriptions.churn30d * 100).toFixed(1)}%`)}${stat("Marketplace GMV", fmtMoney(g.marketplace.gmvCents), `${g.marketplace.paidOrders} paid orders`)}${stat("Cloud deploys", fmtNum(g.cloud.deploys), `${g.cloud.liveApps} live apps`)}</div>
      <div class="o-card" style="margin-bottom:16px"><h3>Activation (users who signed up in this period)</h3>${table(["Step", "Users", "of sign-ups"], steps.map(([l, v], i) => `<tr><td>${l}</td><td>${fmtNum(v)}</td><td>${i === 0 ? "" : pct(v, f.signups)}</td></tr>`))}</div>
      <div class="o-card" style="margin-bottom:16px"><h3>Weekly cohorts — retention</h3>${table(["Sign-up week", "Users", "Active after 7 days", "Active after 28 days"], g.cohorts.map((c) => `<tr><td>${esc(c.week)}</td><td>${c.users}</td><td>${pct(c.d7, c.users)}</td><td>${pct(c.d28, c.users)}</td></tr>`), "No cohorts yet.")}</div>
      <div class="o-grid-cards"><div class="o-card"><h3>Sign-up sources</h3>${table(["Source", "Sign-ups"], g.sources.map((x) => `<tr><td>${esc(x.source)}</td><td>${x.signups}</td></tr>`))}</div><div class="o-card"><h3>Referrals</h3>${table(["Referrer", "Sign-ups", "Verified"], g.referrals.map((x) => `<tr><td>${esc(x.referrer)}</td><td>${x.signups}</td><td>${x.verified}</td></tr>`), "No referred sign-ups.")}</div><div class="o-card"><h3>Top pages</h3>${table(["Path", "Views"], g.topPages.map((x) => `<tr><td>${esc(x.path)}</td><td>${x.views}</td></tr>`))}</div><div class="o-card"><h3>Campaign sources (?src=)</h3>${table(["Source", "Views"], g.pageSources.map((x) => `<tr><td>${esc(x.source)}</td><td>${x.views}</td></tr>`), "Add ?src=reddit (etc.) to links you share.")}</div></div>
      <p class="o-help">Page views are counted per path and day without cookies or IP addresses, and not at all when the browser sends Do Not Track.</p>`;
  },

  async users() {
    const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
    const r = await api(`/api/admin/users?${q}`);
    main.innerHTML = `<h1>Users <span class="o-muted" style="font-size:14px">${fmtNum(r.total)}</span></h1>
      <form class="adm-toolbar" id="f"><input class="o-input" name="q" placeholder="Search email, username, name" value="${esc(q.get("q") ?? "")}">
      <select class="o-input" name="role" style="max-width:160px"><option value="">Any role</option>${["owner", "admin", "moderator", "support", "finance", "developer"].map((x) => `<option ${q.get("role") === x ? "selected" : ""}>${x}</option>`).join("")}</select>
      <select class="o-input" name="status" style="max-width:150px"><option value="">Any status</option><option ${q.get("status") === "active" ? "selected" : ""}>active</option><option ${q.get("status") === "suspended" ? "selected" : ""}>suspended</option></select>
      <button class="o-btn">Search</button></form>
      ${table(["User", "Email", "Role", "Status", "Verified", "Last seen", ""], r.users.map((u) => `<tr><td><b>${esc(u.username)}</b><div class="o-help">${esc(u.displayName)}</div></td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${badge(u.status)}</td><td>${u.verifiedAt ? "yes" : "no"}</td><td>${fmtDate(u.lastSeenAt)}</td><td><button class="o-btn o-btn--sm" data-u="${esc(u.username)}">Open</button></td></tr>`))}`;
    main.querySelector("#f").onsubmit = (e) => { e.preventDefault(); location.hash = "users?" + new URLSearchParams(new FormData(e.target)); };
    for (const b of main.querySelectorAll("[data-u]")) b.onclick = () => userDetail(b.dataset.u);
  },

  async orgs() {
    const r = await api("/api/admin/orgs");
    main.innerHTML = `<h1>Organizations</h1>${table(["Slug", "Name", "Members", "Projects", "Created", ""], r.orgs.map((o) => `<tr><td><b>${esc(o.slug)}</b></td><td>${esc(o.name)}</td><td>${o.members}</td><td>${o.projects}</td><td>${fmtDate(o.createdAt)}</td><td>${can("orgs.manage") ? `<button class="o-btn o-btn--sm o-btn--danger" data-del="${esc(o.slug)}">Delete</button>` : ""}</td></tr>`))}`;
    for (const b of main.querySelectorAll("[data-del]")) b.onclick = async () => {
      const v = await ask(`Delete ${b.dataset.del}?`, `This deletes the organization and its projects. Type "${b.dataset.del}" to confirm.`, { confirm: "Delete", danger: true });
      if (v !== null) act(() => api(`/api/admin/orgs/${b.dataset.del}`, { method: "DELETE", body: { confirm: v } }), "Organization deleted");
    };
  },

  async projects() {
    const r = await api("/api/admin/projects");
    main.innerHTML = `<h1>Projects</h1>${table(["Project", "Owner", "Visibility", "Files", "Updated", ""], r.projects.map((p) => `<tr><td><b>${esc(p.name)}</b><div class="o-help">${esc(p.slug)}</div></td><td>${esc(p.owner)}</td><td>${esc(p.visibility)}</td><td>${p.files}</td><td>${fmtDate(p.updatedAt)}</td><td class="o-row">${p.visibility !== "private" ? `<button class="o-btn o-btn--sm" data-unpub="${p.id}">Make private</button>` : ""}<button class="o-btn o-btn--sm o-btn--danger" data-del="${p.id}" data-slug="${esc(p.slug)}">Delete</button></td></tr>`))}`;
    for (const b of main.querySelectorAll("[data-unpub]")) b.onclick = async () => { const reason = await ask("Make project private", "Reason (recorded in the audit log)"); if (reason !== null) act(() => api(`/api/admin/projects/${b.dataset.unpub}/unpublish`, { method: "POST", body: { reason } }), "Project is now private"); };
    for (const b of main.querySelectorAll("[data-del]")) b.onclick = async () => { const v = await ask("Delete project", `Type "${b.dataset.slug}" to confirm. This cannot be undone.`, { confirm: "Delete", danger: true }); if (v !== null) act(() => api(`/api/admin/projects/${b.dataset.del}`, { method: "DELETE", body: { confirm: v } }), "Project deleted"); };
  },

  async packages() {
    const r = await api("/api/admin/packages");
    main.innerHTML = `<h1>Packages</h1>${table(["Package", "Visibility", "Versions", "Open reports", "Status", ""], r.packages.map((p) => `<tr><td><a href="/marketplace/#/item/${encodeURIComponent(p.name)}"><b>${esc(p.name)}</b></a></td><td>${esc(p.visibility)}</td><td>${p.versions}</td><td>${p.openReports}</td><td>${badge(p.status)}</td><td>${p.status === "active" ? `<button class="o-btn o-btn--sm o-btn--danger" data-s="${esc(p.name)}">Suspend</button>` : `<button class="o-btn o-btn--sm" data-u="${esc(p.name)}">Restore</button>`}</td></tr>`))}`;
    for (const b of main.querySelectorAll("[data-s]")) b.onclick = async () => { const reason = await ask(`Suspend ${b.dataset.s}`, "Reason (shown to maintainers, recorded in the audit log)", { confirm: "Suspend", danger: true }); if (reason) act(() => api(`/api/moderation/packages/${b.dataset.s}/suspend`, { method: "POST", body: { reason } }), "Package suspended"); };
    for (const b of main.querySelectorAll("[data-u]")) b.onclick = () => act(() => api(`/api/moderation/packages/${b.dataset.u}/unsuspend`, { method: "POST" }), "Package restored");
  },

  async reviews() {
    const r = await api("/api/admin/reviews");
    main.innerHTML = `<h1>Reviews</h1>${table(["Item", "Author", "Rating", "Review", "Reports", "Status", ""], r.reviews.map((v) => `<tr><td>${esc(v.package)}</td><td>${esc(v.author)}</td><td>${"★".repeat(v.rating)}</td><td style="max-width:360px">${esc(v.body)}</td><td>${v.openReports}</td><td>${badge(v.status)}</td><td>${v.status === "visible" ? `<button class="o-btn o-btn--sm o-btn--danger" data-h="${v.id}">Hide</button>` : `<button class="o-btn o-btn--sm" data-r="${v.id}">Restore</button>`}</td></tr>`))}`;
    for (const b of main.querySelectorAll("[data-h]")) b.onclick = async () => { const reason = await ask("Hide review", "Reason", { confirm: "Hide", danger: true }); if (reason) act(() => api(`/api/admin/reviews/${b.dataset.h}/hide`, { method: "POST", body: { reason } }), "Review hidden"); };
    for (const b of main.querySelectorAll("[data-r]")) b.onclick = () => act(() => api(`/api/admin/reviews/${b.dataset.r}/restore`, { method: "POST" }), "Review restored");
  },

  async reports() {
    const status = new URLSearchParams(location.hash.split("?")[1] ?? "").get("status") ?? "open";
    const r = await api(`/api/admin/reports?status=${status}`);
    main.innerHTML = `<h1>Reports</h1><div class="o-tabs adm-toolbar">${["open", "resolved", "dismissed"].map((s) => `<a class="o-tab" href="#reports?status=${s}" ${s === status ? 'aria-selected="true"' : ""}>${s}</a>`).join("")}</div>
      ${table(["Kind", "Target", "Reason", "Reporter", "Created", status === "open" ? "" : "Resolution"], r.reports.map((x) => `<tr><td>${esc(x.kind)}</td><td><b>${esc(x.target)}</b></td><td style="max-width:320px">${esc(x.reason)}</td><td>${esc(x.reporter ?? "deleted user")}</td><td>${fmtDate(x.createdAt)}</td><td>${x.status === "open" ? (can("reports.resolve") ? `<button class="o-btn o-btn--sm" data-res="${x.id}">Resolve</button> <button class="o-btn o-btn--sm o-btn--ghost" data-dis="${x.id}">Dismiss</button>` : "") : `${esc(x.resolution ?? "")} <span class="o-help">by ${esc(x.resolvedBy ?? "?")}</span>`}</td></tr>`), "No reports with this status.")}`;
    const resolve = (id, status) => async () => { const note = await ask(status === "resolved" ? "Resolve report" : "Dismiss report", "Note (recorded)"); if (note !== null) act(() => api(`/api/moderation/reports/${id}/resolve`, { method: "POST", body: { status, resolution: note } }), "Report updated"); };
    for (const b of main.querySelectorAll("[data-res]")) b.onclick = resolve(b.dataset.res, "resolved");
    for (const b of main.querySelectorAll("[data-dis]")) b.onclick = resolve(b.dataset.dis, "dismissed");
  },

  async billing() {
    const b = await api("/api/admin/billing");
    main.innerHTML = `<h1>Billing</h1>
      ${b.provider.live ? "" : `<div class="o-alert o-alert--warning" style="margin-bottom:16px">Payments are not live: ${esc(b.provider.reason)}</div>`}
      <div class="adm-grid">${stat("Provider", esc(b.provider.name))}${stat("Paid orders", fmtNum(b.totals.paidOrders))}${stat("Gross", fmtMoney(b.totals.grossCents))}${stat("Refunded", fmtMoney(b.totals.refundedCents))}${stat("Active subscriptions", fmtNum(b.totals.activeSubscriptions))}${stat("Creator balances owed", fmtMoney(b.totals.creatorOwedCents))}</div>
      <h3>Subscriptions</h3>
      <div class="adm-grid">${stat("Active paid", fmtNum(b.subscriptions.activePaid))}${stat("MRR", fmtMoney(b.subscriptions.mrrCents))}${stat("ARR (run rate)", fmtMoney(b.subscriptions.arrCents))}${stat("New (30 days)", fmtNum(b.subscriptions.new30d))}${stat("Churned (30 days)", fmtNum(b.subscriptions.churned30d))}${stat("Churn rate (30 days)", b.subscriptions.churnRate30d === null ? "—" : `${(b.subscriptions.churnRate30d * 100).toFixed(1)}%`)}${stat("Past due", fmtNum(b.subscriptions.pastDue))}${stat("Cancelling at period end", fmtNum(b.subscriptions.scheduledCancellations))}${stat("Paid conversion", b.subscriptions.paidConversion === null ? "—" : `${(b.subscriptions.paidConversion * 100).toFixed(1)}%`)}</div>
      ${table(["Plan", "Active", "Past due", "Ended", "MRR"], Object.entries(b.subscriptions.byPlan).map(([p, x]) => `<tr><td>${esc(p)}</td><td>${x.active}</td><td>${x.pastDue}</td><td>${x.canceled}</td><td>${fmtMoney(x.mrrCents)}</td></tr>`), "No subscriptions yet.")}
      <p class="o-help">${esc(b.subscriptions.note)}</p>
      <h3>Recent orders</h3>${table(["Order", "Buyer", "Item", "Amount", "Status", "Created", ""], b.orders.map((o) => `<tr><td class="adm-pre">${esc(o.id.slice(0, 8))}</td><td>${esc(o.buyer)}</td><td>${esc(o.description)}</td><td>${fmtMoney(o.amountCents, o.currency)}</td><td>${badge(o.status)}</td><td>${fmtDate(o.createdAt)}</td><td>${o.status === "paid" && can("billing.refund") ? `<button class="o-btn o-btn--sm" data-ref="${o.id}">Refund</button>` : ""}</td></tr>`), "No orders yet.")}
      <h3>Webhook events</h3>${table(["Received", "Type", "Result"], b.events.map((e) => `<tr><td>${fmtDate(e.receivedAt)}</td><td>${esc(e.type)}</td><td>${esc(e.result)}</td></tr>`), "No webhook events received.")}`;
    for (const x of main.querySelectorAll("[data-ref]")) x.onclick = async () => { const reason = await ask("Refund order", "Reason (recorded)", { confirm: "Refund" }); if (reason) act(() => api(`/api/admin/billing/orders/${x.dataset.ref}/refund`, { method: "POST", body: { reason } }), "Refund requested"); };
  },

  async cloud() {
    const c = await api("/api/admin/cloud");
    main.innerHTML = `<h1>Cloud</h1><div class="adm-grid">${stat("Apps", fmtNum(c.apps))}${stat("Running instances", fmtNum(c.running))}${stat("Deployments (24h)", fmtNum(c.deploys24h))}${stat("Failed deployments (24h)", fmtNum(c.failed24h))}</div>
      ${table(["App", "Owner", "Status", "Release", "Restarts", "Memory", "Updated"], c.instances.map((i) => `<tr><td><b>${esc(i.app)}</b></td><td>${esc(i.owner)}</td><td>${badge(i.status)}</td><td>v${i.version ?? "—"}</td><td>${i.restarts}</td><td>${i.rssMb ? i.rssMb + " MB" : "—"}</td><td>${fmtDate(i.updatedAt)}</td></tr>`), "No apps deployed.")}`;
  },

  async mail() {
    const m = await api("/api/admin/mail");
    main.innerHTML = `<h1>Email</h1>${m.provider.configured ? "" : `<div class="o-alert o-alert--warning" style="margin-bottom:16px">No email provider is configured: messages stay queued. ${esc(m.provider.hint)}</div>`}
      <div class="adm-grid">${stat("Provider", esc(m.provider.name))}${stat("Queued", fmtNum(m.counts.pending))}${stat("Sent", fmtNum(m.counts.sent))}${stat("Failed", fmtNum(m.counts.failed))}${stat("Suppressed addresses", fmtNum(m.counts.suppressed))}</div>
      ${table(["To", "Subject", "Kind", "Status", "Attempts", "Last error", "Created"], m.recent.map((x) => `<tr><td>${esc(x.to)}</td><td>${esc(x.subject)}</td><td>${esc(x.kind)}</td><td>${badge(x.status)}</td><td>${x.attempts}</td><td class="adm-pre">${esc(x.error ?? "")}</td><td>${fmtDate(x.createdAt)}</td></tr>`))}`;
  },

  async flags() {
    const r = await api("/api/admin/flags");
    main.innerHTML = `<h1>Feature flags</h1>${table(["Flag", "Description", "Enabled", "Changed"], r.flags.map((f) => `<tr><td class="adm-pre">${esc(f.key)}</td><td>${esc(f.description)}</td><td><label class="o-check"><input type="checkbox" data-f="${esc(f.key)}" ${f.enabled ? "checked" : ""} ${can("flags.manage") ? "" : "disabled"}> ${f.enabled ? "on" : "off"}</label></td><td>${f.updatedBy ? `${esc(f.updatedBy)}, ${fmtDate(f.updatedAt)}` : `<span class="o-muted">default (${f.default ? "on" : "off"})</span>`}</td></tr>`))}`;
    for (const c of main.querySelectorAll("[data-f]")) c.onchange = () => act(() => api(`/api/admin/flags/${c.dataset.f}`, { method: "PUT", body: { enabled: c.checked } }), "Flag updated");
  },

  async audit() { await events("/api/admin/audit", "Audit log"); },
  async security() { await events("/api/admin/security", "Security events"); },

  async system() {
    const s = await api("/api/admin/system");
    const kv = (o) => `<dl class="adm-kv">${Object.entries(o).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === "object" && v !== null ? JSON.stringify(v) : v ?? "—")}</dd>`).join("")}</dl>`;
    const d = await api("/api/admin/downloads").catch(() => null);
    const dl = d ? `<div class="o-card" style="margin-bottom:16px"><h3>Downloads center</h3><p class="o-help">Storage: <code>${esc(d.dir)}</code> · latest listed release: ${esc(d.latest ?? "none")}</p>${table(["Release", "Listed files", "Skipped"], d.releases.map((r) => `<tr><td>${esc(r.version)}</td><td>${r.artifacts.length}</td><td>${r.missing}</td></tr>`), "No releases published.")}${d.problems.length ? `<div class="o-alert o-alert--warning" style="margin-top:8px">${d.problems.map(esc).join("<br>")}</div>` : ""}</div>` : "";
    main.innerHTML = `<h1>System health</h1>${Object.entries(s).map(([k, v]) => `<div class="o-card" style="margin-bottom:16px"><h3 style="text-transform:capitalize">${esc(k)}</h3>${kv(v)}</div>`).join("")}${dl}`;
  },
};

async function events(url, title) {
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
  const r = await api(`${url}?${q}`);
  const key = location.hash.slice(1).split("?")[0];
  main.innerHTML = `<h1>${title}</h1><form class="adm-toolbar" id="f"><input class="o-input" name="action" placeholder="Action contains…" value="${esc(q.get("action") ?? "")}"><input class="o-input" name="actor" placeholder="Actor username" value="${esc(q.get("actor") ?? "")}"><button class="o-btn">Filter</button></form>
    ${table(["Time", "Actor", "Action", "Target", "Details", "IP"], r.events.map((e) => `<tr><td>${fmtDate(e.createdAt)}</td><td>${esc(e.actor ?? "—")}</td><td class="adm-pre">${esc(e.action)}</td><td>${esc(e.target)}</td><td class="adm-pre">${esc(Object.keys(e.meta).length ? JSON.stringify(e.meta) : "")}</td><td>${esc(e.ip)}</td></tr>`), "No events.")}`;
  main.querySelector("#f").onsubmit = (ev) => { ev.preventDefault(); location.hash = `${key}?` + new URLSearchParams(new FormData(ev.target)); };
}

async function userDetail(username) {
  const d = await api(`/api/admin/users/${encodeURIComponent(username)}`);
  const u = d.user;
  const box = el(`<div style="min-width:min(640px,80vw)"><dl class="adm-kv">
      <dt>Email</dt><dd>${esc(u.email)} ${u.verifiedAt ? "" : '<span class="o-badge o-badge--warning">unverified</span>'}</dd>
      <dt>Role</dt><dd>${esc(u.role)}</dd><dt>Status</dt><dd>${badge(u.status)} ${esc(u.suspendedReason ?? "")}</dd>
      <dt>Joined</dt><dd>${fmtDate(u.createdAt)}</dd><dt>Last seen</dt><dd>${fmtDate(u.lastSeenAt)}</dd>
      <dt>Organizations</dt><dd>${d.orgs.map((o) => `${esc(o.slug)} (${esc(o.role)})`).join(", ") || "—"}</dd>
      <dt>Packages</dt><dd>${d.packages.map((p) => esc(p.name)).join(", ") || "—"}</dd>
      <dt>Projects</dt><dd>${d.projects.length}</dd><dt>Active sessions</dt><dd>${d.sessions.length}</dd><dt>API keys</dt><dd>${d.apiKeys.length}</dd></dl>
    <div class="o-row" style="flex-wrap:wrap;margin-top:16px" id="acts"></div>
    <h3>Recent activity</h3><div style="max-height:220px;overflow:auto">${table(["Time", "Action", "Target"], d.activity.map((a) => `<tr><td>${fmtDate(a.createdAt)}</td><td class="adm-pre">${esc(a.action)}</td><td>${esc(a.target)}</td></tr>`))}</div></div>`);
  const acts = box.querySelector("#acts");
  const button = (label, fn, cls = "") => { const b = el(`<button class="o-btn o-btn--sm ${cls}">${label}</button>`); b.onclick = () => { box.closest(".o-dialog").close(); fn(); }; acts.append(b); };
  if (can("users.support")) {
    if (!u.verifiedAt) button("Resend verification", () => act(() => api(`/api/admin/users/${u.id}/resend-verification`, { method: "POST" }), "Verification email queued"));
    button("Send password reset", () => act(() => api(`/api/admin/users/${u.id}/send-reset`, { method: "POST" }), "Reset email queued"));
    button("Sign out everywhere", () => act(() => api(`/api/admin/users/${u.id}/revoke-sessions`, { method: "POST" }), "Sessions revoked"));
  }
  if (can("users.suspend")) {
    if (u.status === "active") button("Suspend", async () => { const reason = await ask(`Suspend ${u.username}`, "Reason (recorded in the audit log)", { confirm: "Suspend", danger: true }); if (reason) act(() => api(`/api/admin/users/${u.id}/suspend`, { method: "POST", body: { reason } }), "User suspended"); }, "o-btn--danger");
    else button("Restore", () => act(() => api(`/api/admin/users/${u.id}/restore`, { method: "POST" }), "User restored"));
  }
  if (can("users.roles")) button("Change role", async () => {
    const sel = el(`<div class="o-field"><label class="o-label">Platform role</label><select class="o-input">${["developer", "support", "moderator", "finance", "admin", "owner"].map((r) => `<option ${r === u.role ? "selected" : ""}>${r}</option>`).join("")}</select></div>`);
    if (await dialog(`Role for ${u.username}`, sel, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) === "ok")
      act(() => api(`/api/admin/users/${u.id}/role`, { method: "POST", body: { role: sel.querySelector("select").value } }), "Role updated");
  });
  dialog(u.username, box, { actions: [{ label: "Close", value: null }] });
}

start();
