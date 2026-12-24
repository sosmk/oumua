// OUMUA Marketplace: home, search, item pages, reviews, publisher profiles and the publisher dashboard.
// Hash routes: #/  #/search?q=&category=  #/item/<name>  #/publisher/<handle>  #/dashboard
import { api, esc, toast, dialog } from "/ds/oumua-ui.js";
import { mountShell, signInHref, fmtDate, fmtDay, fmtNum, fmtMoney, el } from "/ds/shell.js";
import { renderMarkdown } from "/ds/markdown.js";

const main = document.getElementById("main");
const user = await mountShell("marketplace");
let categories = [];
let itemTab = { name: null, tab: "0" };

const stars = (avg) => avg == null ? '<span class="o-muted">no ratings</span>' : `<span class="o-stars" aria-label="${avg} out of 5">${"★".repeat(Math.round(avg))}${"☆".repeat(5 - Math.round(avg))}</span> ${avg}`;
const price = (p) => (p ? `<span class="o-badge o-badge--warning">${fmtMoney(p.cents, p.currency)}${p.interval ? `/${p.interval}` : ""}</span>` : '<span class="o-badge o-badge--success">Free</span>');
const catLabel = (id) => categories.find((c) => c.id === id)?.label ?? id;
const card = (i) => `<a class="o-card o-card--interactive mk-card" href="#/item/${encodeURIComponent(i.name)}">
  <div class="o-row" style="justify-content:space-between"><h3>${esc(i.name)}</h3>${price(i.price)}</div>
  <p>${esc(i.description || "No description")}</p>
  <div class="mk-meta"><span>${esc(catLabel(i.category))}</span><span>v${esc(i.latest ?? "—")}</span><span>${fmtNum(i.downloads)} downloads</span><span>${stars(i.rating.average)}</span></div>
  ${i.publisher ? `<div class="mk-meta">by ${esc(i.publisher.name)}</div>` : ""}</a>`;
const grid = (items, empty) => items.length ? `<div class="o-grid-cards">${items.map(card).join("")}</div>` : `<p class="o-muted">${empty}</p>`;
const searchBar = (q = "") => `<form class="mk-search" id="sf"><input class="o-input" name="q" type="search" placeholder="Search packages, agents, tools…" value="${esc(q)}" aria-label="Search the Marketplace"><button class="o-btn o-btn--primary">Search</button></form>`;
const bindSearch = () => { const f = main.querySelector("#sf"); if (f) f.onsubmit = (e) => { e.preventDefault(); location.hash = `#/search?q=${encodeURIComponent(new FormData(f).get("q"))}`; }; };

async function route() {
  const [path, qs] = location.hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  const q = new URLSearchParams(qs ?? "");
  main.innerHTML = `<div class="o-loading" role="status">Loading…</div>`;
  try {
    if (!categories.length) categories = (await api("/api/marketplace/home")).categories;
    if (parts[0] === "item" && parts[1]) await item(decodeURIComponent(parts[1]));
    else if (parts[0] === "publisher" && parts[1]) await publisher(decodeURIComponent(parts[1]));
    else if (parts[0] === "dashboard") await dashboard();
    else if (parts[0] === "search") await search(q);
    else await home();
    scrollTo(0, 0);
  } catch (e) { main.innerHTML = `<div class="o-empty"><h2>${e.status === 404 ? "Not found" : "Something went wrong"}</h2><p class="o-muted">${esc(e.message)}</p><a class="o-btn" href="#/">Marketplace home</a></div>`; }
}

async function home() {
  const h = await api("/api/marketplace/home");
  main.innerHTML = `<div class="mk-hero"><div><h1>Marketplace</h1><p class="o-muted">${fmtNum(h.totals.items)} libraries, agents, tools and templates for OUMUA${user ? ` · <a href="#/dashboard">Publisher dashboard</a>` : ""}</p></div>${searchBar()}</div>
    <nav class="mk-cats" aria-label="Categories">${h.categories.map((c) => `<a href="#/search?category=${c.id}">${esc(c.label)} <span class="o-muted">${c.count}</span></a>`).join("")}</nav>
    ${h.featured.length ? `<section class="mk-section"><h2>Featured</h2>${grid(h.featured)}</section>` : ""}
    <section class="mk-section"><h2>Trending this fortnight</h2>${grid(h.trending, "No downloads in the last 14 days yet.")}</section>
    ${h.topRated.length ? `<section class="mk-section"><h2>Top rated</h2>${grid(h.topRated)}</section>` : ""}
    <section class="mk-section"><h2>New</h2>${grid(h.newest, "Nothing published yet. <a href='/docs/#/guides/packages'>Publish the first package</a>.")}</section>
    <section class="o-card" style="margin-top:40px"><h2 style="margin-top:0">Publish to the Marketplace</h2><p class="o-muted">Every package published with <code>oumua publish</code> appears here. Set its category and keywords in <code>oumua.toml</code>.</p><a class="o-btn" href="/docs/#/guides/packages">Read the packaging guide</a></section>`;
  bindSearch();
}

async function search(q) {
  const params = new URLSearchParams({ q: q.get("q") ?? "", category: q.get("category") ?? "", sort: q.get("sort") ?? "", price: q.get("price") ?? "" });
  for (const [k, v] of [...params]) if (!v) params.delete(k);
  const r = await api(`/api/marketplace/search?${params}`);
  const sel = (name, opts) => `<select class="o-input" name="${name}" style="max-width:190px" aria-label="${name}">${opts.map(([v, l]) => `<option value="${v}" ${q.get(name) === v || (!q.get(name) && !v) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  main.innerHTML = `<div class="mk-hero"><div><h1>${q.get("category") ? esc(catLabel(q.get("category"))) : q.get("q") ? `Results for “${esc(q.get("q"))}”` : "All items"}</h1><p class="o-muted">${fmtNum(r.total)} item${r.total === 1 ? "" : "s"}</p></div>${searchBar(q.get("q") ?? "")}</div>
    <form class="o-row" id="ff" style="margin-bottom:24px;flex-wrap:wrap">${sel("category", [["", "All categories"], ...categories.map((c) => [c.id, c.label])])}${sel("sort", [["", "Best match"], ["downloads", "Most downloaded"], ["rating", "Highest rated"], ["updated", "Recently updated"], ["newest", "Newest"]])}${sel("price", [["", "Free and paid"], ["free", "Free"], ["paid", "Paid"]])}</form>
    ${grid(r.items, "No items match. Try a different search.")}`;
  bindSearch();
  main.querySelector("#ff").onchange = (e) => { const f = new FormData(e.currentTarget); const p = new URLSearchParams(); if (q.get("q")) p.set("q", q.get("q")); for (const [k, v] of f) if (v) p.set(k, v); location.hash = `#/search?${p}`; };
}

async function item(name) {
  const [d, rv] = await Promise.all([api(`/api/marketplace/items/${encodeURIComponent(name)}`), api(`/api/marketplace/items/${encodeURIComponent(name)}/reviews`)]);
  const readme = renderMarkdown(d.readme || `# ${d.name}\n\nThis package has no README.`).html;
  const max = Math.max(1, ...d.downloadsDaily.map((x) => x.count));
  const owned = d.product?.entitled;
  const buy = d.product && !owned
    ? (d.product.purchasable ? `<button class="o-btn o-btn--primary" id="buy" style="width:100%">Buy for ${fmtMoney(d.product.priceCents, d.product.currency)}${d.product.interval ? ` / ${d.product.interval}` : ""}</button>` : `<div class="o-alert o-alert--warning">This is a paid item, but purchases aren't enabled on this server yet.</div>`)
    : "";
  main.innerHTML = `<p><a href="#/">Marketplace</a> / <a href="#/search?category=${d.category}">${esc(catLabel(d.category))}</a></p>
  ${d.status === "suspended" ? '<div class="o-alert o-alert--error">This package is suspended by moderators and hidden from the Marketplace.</div>' : ""}
  <div class="mk-hero"><div><h1>${esc(d.name)} <span class="o-muted" style="font-size:18px">v${esc(d.latest ?? "—")}</span></h1><p class="o-muted">${esc(d.description)}</p>
  <div class="mk-meta">${price(d.price)} ${d.publisher ? `<span>by <a href="#/publisher/${encodeURIComponent(d.publisher.handle)}">${esc(d.publisher.name)}</a></span>` : ""}<span>${stars(d.rating.average)} (${d.rating.count})</span><span>${fmtNum(d.downloads)} downloads</span>${d.keywords.map((k) => `<a class="o-badge" href="#/search?q=${encodeURIComponent(k)}">${esc(k)}</a>`).join(" ")}</div></div></div>
  <div class="mk-detail"><div>
    <div class="o-tabs" role="tablist" style="margin-bottom:16px">${["Readme", "Versions", `Reviews (${rv.rating.count})`, "Dependencies"].map((t, i) => `<button class="o-tab" role="tab" data-tab="${i}" aria-selected="${i === 0}">${t}</button>`).join("")}</div>
    <div data-panel="0" class="md">${readme}</div>
    <div data-panel="1" hidden><table class="o-table"><thead><tr><th>Version</th><th>Published</th><th>By</th><th>Size</th><th>Status</th></tr></thead><tbody>${d.versions.map((v) => `<tr><td><code>${esc(v.version)}</code></td><td>${fmtDay(v.publishedAt)}</td><td>${esc(v.publisher ?? "—")}</td><td>${(v.size / 1024).toFixed(1)} KB</td><td>${v.yanked ? '<span class="o-badge o-badge--danger">yanked</span>' : v.deprecated ? `<span class="o-badge o-badge--warning" title="${esc(v.deprecated)}">deprecated</span>` : ""}</td></tr>`).join("")}</tbody></table></div>
    <div data-panel="2" hidden>${reviewForm(d)}${rv.reviews.map((r) => `<div class="mk-review"><div class="o-row" style="justify-content:space-between"><b>${esc(r.title || "Review")}</b><span class="o-stars">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</span></div><p style="margin:6px 0">${esc(r.body)}</p><div class="mk-meta">${esc(r.author)} · ${fmtDay(r.updatedAt)}${r.version ? ` · v${esc(r.version)}` : ""} ${user ? `<button class="o-btn o-btn--sm o-btn--ghost" data-report-review="${r.id}">Report</button>` : ""}</div></div>`).join("") || '<p class="o-muted">No reviews yet.</p>'}</div>
    <div data-panel="3" hidden><h3>Dependencies</h3>${Object.keys(d.dependencies).length ? `<ul>${Object.entries(d.dependencies).map(([n, r]) => `<li><a href="#/item/${encodeURIComponent(n)}">${esc(n)}</a> <code>${esc(r)}</code></li>`).join("")}</ul>` : '<p class="o-muted">None.</p>'}<h3>Used by</h3>${d.dependents.length ? `<ul>${d.dependents.map((n) => `<li><a href="#/item/${encodeURIComponent(n)}">${esc(n)}</a></li>`).join("")}</ul>` : '<p class="o-muted">No public packages depend on this yet.</p>'}</div>
  </div><aside class="mk-side">
    <div class="o-card">${buy}${owned && d.product ? '<span class="o-badge o-badge--success">You own this</span>' : ""}
      <h3>Install</h3><div class="mk-install"><code id="cli">${esc(d.install.cli)}</code><button class="o-btn o-btn--sm" data-copy="cli">Copy</button></div>
      ${d.install.manifest ? `<p class="o-help" style="margin-top:8px">or add to <code>[dependencies]</code> in oumua.toml:</p><div class="mk-install"><code id="man">${esc(d.install.manifest)}</code><button class="o-btn o-btn--sm" data-copy="man">Copy</button></div>` : ""}
      ${["template", "starter"].includes(d.category) ? `<button class="o-btn" id="use" style="width:100%;margin-top:12px">Create a project from this</button>` : ""}
    </div>
    <div class="o-card"><h3>Downloads (30 days)</h3><div class="mk-bars">${d.downloadsDaily.map((x) => `<span title="${x.day}: ${x.count}" style="height:${(x.count / max) * 100}%"></span>`).join("") || '<span class="o-muted" style="background:none">No downloads yet</span>'}</div></div>
    <div class="o-card"><dl><dt>License</dt><dd>${esc(d.license || "not specified")}</dd><dt>Published</dt><dd>${fmtDay(d.createdAt)}</dd><dt>Updated</dt><dd>${fmtDay(d.updatedAt)}</dd>${d.repository ? `<dt>Repository</dt><dd><a href="${esc(d.repository)}" target="_blank" rel="noopener noreferrer">link</a></dd>` : ""}${d.homepage ? `<dt>Homepage</dt><dd><a href="${esc(d.homepage)}" target="_blank" rel="noopener noreferrer">link</a></dd>` : ""}<dt>Maintainers</dt><dd>${d.maintainers.map((m) => `<a href="#/publisher/${encodeURIComponent(m.username)}">${esc(m.username)}</a>`).join(", ")}</dd><dt>Integrity</dt><dd><code style="font-size:11px;word-break:break-all">${esc(d.versions.find((v) => v.version === d.latest)?.integrity ?? "")}</code></dd></dl></div>
    ${d.isMaintainer ? `<div class="o-card"><h3>Maintainer</h3><div class="o-stack"><button class="o-btn" id="edit">Edit listing</button><button class="o-btn" id="price">Set price</button></div></div>` : ""}
    ${user && !d.isMaintainer ? `<button class="o-btn o-btn--ghost o-btn--sm" id="report">Report this package</button>` : ""}
  </aside></div>`;

  const selectTab = (tab) => { itemTab = { name: d.name, tab }; for (const x of main.querySelectorAll("[data-tab]")) x.setAttribute("aria-selected", x.dataset.tab === tab); for (const p of main.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== tab; };
  for (const t of main.querySelectorAll("[data-tab]")) t.onclick = () => selectTab(t.dataset.tab);
  selectTab(itemTab.name === d.name ? itemTab.tab : "0");
  for (const b of main.querySelectorAll("[data-copy]")) b.onclick = () => navigator.clipboard.writeText(main.querySelector(`#${b.dataset.copy}`).textContent).then(() => toast("Copied", "success"));
  main.querySelector("#buy")?.addEventListener("click", async () => { if (!user) return (location.href = signInHref()); try { location.href = (await api("/api/billing/checkout", { method: "POST", body: { package: d.name } })).url; } catch (e) { toast(e.message, "error"); } });
  main.querySelector("#use")?.addEventListener("click", async () => { if (!user) return (location.href = signInHref()); try { const r = await api(`/api/marketplace/items/${encodeURIComponent(d.name)}/use`, { method: "POST", body: {} }); location.href = `/studio/?project=${r.projectId}`; } catch (e) { toast(e.message, "error"); } });
  main.querySelector("#report")?.addEventListener("click", async () => { const box = el(`<div class="o-stack"><div class="o-field"><label class="o-label">Reason</label><select class="o-input"><option>malware or harmful code</option><option>spam</option><option>impersonation or trademark</option><option>license violation</option><option>other</option></select></div><div class="o-field"><label class="o-label">Details</label><textarea class="o-input o-textarea" maxlength="1000"></textarea></div></div>`); if (await dialog(`Report ${d.name}`, box, { actions: [{ label: "Cancel", value: null }, { label: "Send report", value: "ok", danger: true }] }) === "ok") { try { await api(`/api/registry/packages/${encodeURIComponent(d.name)}/report`, { method: "POST", body: { reason: box.querySelector("select").value, details: box.querySelector("textarea").value } }); toast("Report sent to moderators", "success"); } catch (e) { toast(e.message, "error"); } } });
  for (const b of main.querySelectorAll("[data-report-review]")) b.onclick = async () => { const box = el(`<div class="o-field"><label class="o-label">What's wrong with this review?</label><textarea class="o-input o-textarea" maxlength="1000"></textarea></div>`); if (await dialog("Report review", box, { actions: [{ label: "Cancel", value: null }, { label: "Report", value: "ok", danger: true }] }) === "ok") { try { await api(`/api/marketplace/reviews/${b.dataset.reportReview}/report`, { method: "POST", body: { reason: box.querySelector("textarea").value } }); toast("Thanks, moderators will take a look", "success"); } catch (e) { toast(e.message, "error"); } } };
  main.querySelector("#rf")?.addEventListener("submit", async (e) => { e.preventDefault(); const f = new FormData(e.target); try { await api(`/api/marketplace/items/${encodeURIComponent(d.name)}/reviews`, { method: "POST", body: { rating: Number(f.get("rating")), title: f.get("title"), body: f.get("body") } }); toast("Review saved", "success"); route(); } catch (x) { toast(x.message, "error"); } });
  main.querySelector("#rdel")?.addEventListener("click", async () => { await api(`/api/marketplace/items/${encodeURIComponent(d.name)}/reviews`, { method: "DELETE" }); route(); });
  main.querySelector("#edit")?.addEventListener("click", () => editListing(d));
  main.querySelector("#price")?.addEventListener("click", () => setPrice(d));
}

function reviewForm(d) {
  if (!user) return `<p><a href="${signInHref()}">Sign in</a> to review this item.</p>`;
  if (d.isMaintainer) return "";
  const r = d.myReview;
  if (r?.status === "hidden") return `<div class="o-alert o-alert--warning">Your review was hidden by a moderator.</div>`;
  return `<form id="rf" class="o-card o-stack" style="margin-bottom:16px"><b>${r ? "Edit your review" : "Write a review"}</b>
    <div class="o-row" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<label class="o-check"><input type="radio" name="rating" value="${n}" ${r?.rating === n || (!r && n === 5) ? "checked" : ""}> ${n}★</label>`).join("")}</div>
    <input class="o-input" name="title" maxlength="120" placeholder="Title (optional)" value="${esc(r?.title ?? "")}"><textarea class="o-input o-textarea" name="body" maxlength="4000" placeholder="What worked, what didn't?">${esc(r?.body ?? "")}</textarea>
    <div class="o-row"><button class="o-btn o-btn--primary">${r ? "Update review" : "Post review"}</button>${r ? '<button type="button" class="o-btn o-btn--ghost" id="rdel">Delete</button>' : ""}</div></form>`;
}

async function editListing(d) {
  const box = el(`<div class="o-stack" style="min-width:min(480px,80vw)"><div class="o-field"><label class="o-label">Description</label><input class="o-input" name="description" maxlength="300" value="${esc(d.description)}"></div>
    <div class="o-field"><label class="o-label">Category</label><select class="o-input" name="category">${categories.map((c) => `<option value="${c.id}" ${c.id === d.category ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>
    <div class="o-field"><label class="o-label">Keywords (space separated)</label><input class="o-input" name="keywords" value="${esc(d.keywords.join(" "))}"></div>
    <div class="o-field"><label class="o-label">Repository URL</label><input class="o-input" name="repository" value="${esc(d.repository)}" placeholder="https://"></div>
    <div class="o-field"><label class="o-label">Homepage URL</label><input class="o-input" name="homepage" value="${esc(d.homepage)}" placeholder="https://"></div></div>`);
  if (await dialog("Edit listing", box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) !== "ok") return;
  const v = (n) => box.querySelector(`[name=${n}]`).value.trim();
  try { await api(`/api/marketplace/items/${encodeURIComponent(d.name)}/listing`, { method: "PATCH", body: { description: v("description"), category: v("category"), keywords: v("keywords").split(/\s+/).filter(Boolean), repository: v("repository"), homepage: v("homepage") } }); toast("Listing updated", "success"); route(); } catch (e) { toast(e.message, "error"); }
}

async function setPrice(d) {
  const status = await api("/api/billing/status");
  const box = el(`<div class="o-stack"><p class="o-muted">Buyers pay on the payment provider's checkout page. OUMUA keeps ${status.marketplaceFeePercent}%; the rest is credited to you after the ${status.refundWindowDays}-day refund window.${status.checkout.enabled ? "" : ` <b>Sales are not enabled on this server yet</b> (${esc(status.checkout.reason)}).`}</p>
    <div class="o-field"><label class="o-label">Price in USD (0 = free)</label><input class="o-input" type="number" min="0" max="1000" step="0.01" value="${d.product ? (d.product.priceCents / 100).toFixed(2) : "0"}"></div>
    <div class="o-field"><label class="o-label">Billing</label><select class="o-input"><option value="">One-time purchase</option><option value="month" ${d.product?.interval === "month" ? "selected" : ""}>Monthly subscription</option><option value="year" ${d.product?.interval === "year" ? "selected" : ""}>Yearly subscription</option></select></div></div>`);
  if (await dialog("Set price", box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) !== "ok") return;
  try { await api(`/api/billing/products/package/${encodeURIComponent(d.name)}`, { method: "PUT", body: { priceCents: Math.round(Number(box.querySelector("input").value) * 100), interval: box.querySelector("select").value || null } }); toast("Price saved", "success"); route(); } catch (e) { toast(e.message, "error"); }
}

async function publisher(handle) {
  const p = await api(`/api/marketplace/publishers/${encodeURIComponent(handle)}`);
  main.innerHTML = `<div class="mk-hero"><div><h1>${esc(p.publisher.name)}</h1><p class="o-muted">@${esc(p.publisher.handle)} · ${p.publisher.kind === "org" ? "Organization" : "Developer"} · joined ${fmtDay(p.publisher.joinedAt)}</p>${p.publisher.bio ? `<p>${esc(p.publisher.bio)}</p>` : ""}<div class="mk-meta">${p.totals.items} items · ${fmtNum(p.totals.downloads)} downloads</div></div></div>${grid(p.items, "No public items yet.")}`;
}

async function dashboard() {
  if (!user) { main.innerHTML = `<div class="o-empty"><h2>Sign in to see your packages</h2><a class="o-btn o-btn--primary" href="${signInHref()}">Sign in</a></div>`; return; }
  const d = await api("/api/marketplace/dashboard");
  const e = d.earnings;
  main.innerHTML = `<h1>Publisher dashboard</h1>
    ${e ? `<div class="o-grid-cards" style="margin-bottom:24px"><div class="o-card"><span class="o-muted">Lifetime sales (your share)</span><h2>${fmtMoney(e.lifetimeCents)}</h2></div><div class="o-card"><span class="o-muted">Pending (refund window)</span><h2>${fmtMoney(e.pendingCents)}</h2></div><div class="o-card"><span class="o-muted">Available</span><h2>${fmtMoney(e.availableCents)}</h2><p class="o-help">${e.payout.eligible ? "Eligible for payout" : esc(e.payout.reasons.join("; "))}</p></div></div>` : ""}
    ${d.items.length ? `<table class="o-table"><thead><tr><th>Package</th><th>Latest</th><th>Downloads (30d / total)</th><th>Rating</th><th>Open reports</th><th>Status</th></tr></thead><tbody>${d.items.map((i) => `<tr><td><a href="#/item/${encodeURIComponent(i.name)}"><b>${esc(i.name)}</b></a> ${i.visibility === "private" ? '<span class="o-badge">private</span>' : ""}</td><td>${esc(i.latest ?? "—")} <span class="o-muted">(${i.versions} versions)</span></td><td>${fmtNum(i.recentDownloads)} / ${fmtNum(i.downloads)}</td><td>${stars(i.rating.average)} (${i.rating.count})</td><td>${i.openReports}</td><td>${i.status}</td></tr>`).join("")}</tbody></table>` : `<div class="o-empty"><p class="o-muted">You haven't published anything yet.</p><pre class="o-code">oumua login\noumua publish --dry-run\noumua publish</pre><a class="o-btn" href="/docs/#/guides/packages">Packaging guide</a></div>`}
    ${e?.recent?.length ? `<h2>Recent earnings activity</h2><table class="o-table"><thead><tr><th>Date</th><th>Item</th><th>Type</th><th>Amount</th></tr></thead><tbody>${e.recent.map((x) => `<tr><td>${fmtDate(x.createdAt)}</td><td>${esc(x.description ?? "")}</td><td>${esc(x.kind)}</td><td>${fmtMoney(x.amountCents)}</td></tr>`).join("")}</tbody></table>` : ""}`;
}

addEventListener("hashchange", route);
route();
