// OUMUA Marketplace: discovery, listings, reviews, publisher pages and the publisher dashboard,
// built directly on the package registry tables (one source of truth). Paid listings come from
// billing.ts through `MarketplaceDeps`; nothing here charges money.
import { App, str } from "./app.js";
import { now } from "./db.js";
import { Ctx, HttpError } from "./http.js";
import { CATEGORIES, listingFromManifest } from "./registry.js";
import { compareStr } from "../src/pkg/semver.js";
import { unpack } from "../src/pkg/archive.js";

export interface MarketplaceDeps {
  /** Price and the viewer's entitlement for a package, or null when it is free. */
  productFor?: (pkg: string, userId?: string) => { id: string; priceCents: number; currency: string; interval: string | null; entitled: boolean; purchasable: boolean } | null;
  /** Packages that have an active paid product (for the price filter). */
  paidPackages?: () => Set<string>;
  /** Creator earnings summary for the dashboard. */
  earningsFor?: (userId: string) => unknown;
  /** Creates a project for the user from files (used by "Use template"). */
  createProject?: (ctx: Ctx, name: string, files: Record<string, string>) => { id: string };
}

interface Pkg { name: string; description: string; visibility: string; owner_org_id: string | null; status: string; category: string; keywords: string; license: string; repository: string; homepage: string; featured_at: string | null; created_at: string; updated_at: string }

const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);

export function registerMarketplaceRoutes(app: App, deps: MarketplaceDeps = {}) {
  const { router: r, db } = app;

  const PUBLIC = "p.status = 'active' AND p.visibility = 'public'";
  const latestOf = (name: string) => {
    const vs = db.all<{ version: string }>("SELECT version FROM package_versions WHERE package_name = ? AND yanked_at IS NULL", name).map((v) => v.version).sort(compareStr);
    return vs[vs.length - 1] ?? null;
  };
  const ratingOf = (name: string) => {
    const r = db.get<{ n: number; avg: number | null }>("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE package_name = ? AND status = 'visible'", name)!;
    return { count: Number(r.n), average: r.avg === null ? null : Math.round(Number(r.avg) * 10) / 10 };
  };
  const publisherOf = (p: Pkg) => {
    if (p.owner_org_id) { const o = db.get<{ slug: string; name: string }>("SELECT slug, name FROM orgs WHERE id = ?", p.owner_org_id); if (o) return { kind: "org", handle: o.slug, name: o.name }; }
    const u = db.get<{ username: string; display_name: string }>("SELECT u.username, u.display_name FROM package_maintainers m JOIN users u ON u.id = m.user_id WHERE m.package_name = ? AND m.role = 'owner'", p.name);
    return u ? { kind: "user", handle: u.username, name: u.display_name || u.username } : null;
  };
  const card = (p: Pkg & { downloads?: number; recent?: number }, userId?: string) => {
    const product = deps.productFor?.(p.name, userId) ?? null;
    return {
      name: p.name, description: p.description, category: p.category, keywords: p.keywords ? p.keywords.split(" ") : [],
      latest: latestOf(p.name), downloads: Number(p.downloads ?? 0), recentDownloads: Number(p.recent ?? 0), rating: ratingOf(p.name),
      publisher: publisherOf(p), featured: !!p.featured_at, updatedAt: p.updated_at,
      price: product ? { cents: product.priceCents, currency: product.currency, interval: product.interval } : null,
    };
  };
  const DL = "COALESCE((SELECT SUM(count) FROM package_downloads d WHERE d.package_name = p.name), 0)";
  const RECENT = (days: number) => `COALESCE((SELECT SUM(count) FROM package_downloads d WHERE d.package_name = p.name AND d.day >= '${daysAgo(days)}'), 0)`;

  const canSee = (p: Pkg, ctx: Ctx) => {
    if (p.status === "active" && p.visibility === "public") return true;
    const u = ctx.user;
    if (!u) return false;
    if (["owner", "admin", "moderator"].includes(u.platform_role)) return true;
    if (db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ?", p.name, u.id)) return true;
    return p.status === "active" && !!p.owner_org_id && !!app.orgRole(p.owner_org_id, u.id);
  };
  const load = (ctx: Ctx, name = ctx.params.name) => {
    const p = db.get<Pkg>("SELECT * FROM packages WHERE name = ?", name);
    if (!p || !canSee(p, ctx)) throw new HttpError(404, `'${name}' not found`);
    return p;
  };
  const isMaintainer = (name: string, userId?: string) => !!userId && !!db.get("SELECT 1 FROM package_maintainers WHERE package_name = ? AND user_id = ?", name, userId);

  // ---------- discovery ----------
  r.get("/api/marketplace/home", (ctx) => {
    const uid = ctx.user?.id;
    const q = (order: string, where = "", limit = 8) => db.all<Pkg & { downloads: number; recent: number }>(`SELECT p.*, ${DL} AS downloads, ${RECENT(14)} AS recent FROM packages p WHERE ${PUBLIC} ${where} ORDER BY ${order} LIMIT ${limit}`).map((p) => card(p, uid));
    const counts = new Map(db.all<{ category: string; n: number }>(`SELECT category, COUNT(*) AS n FROM packages p WHERE ${PUBLIC} GROUP BY category`).map((c) => [c.category, Number(c.n)]));
    const topRated = db.all<Pkg & { downloads: number }>(`SELECT p.*, ${DL} AS downloads FROM packages p JOIN reviews r ON r.package_name = p.name AND r.status = 'visible' WHERE ${PUBLIC} GROUP BY p.name HAVING COUNT(r.id) >= 1 ORDER BY AVG(r.rating) DESC, COUNT(r.id) DESC LIMIT 8`).map((p) => card(p, uid));
    return {
      featured: q("p.featured_at DESC", "AND p.featured_at IS NOT NULL"),
      trending: q("recent DESC, downloads DESC", `AND ${RECENT(14)} > 0`),
      newest: q("p.created_at DESC"),
      topRated,
      categories: Object.entries(CATEGORIES).map(([id, label]) => ({ id, label, count: counts.get(id) ?? 0 })),
      totals: { items: [...counts.values()].reduce((a, b) => a + b, 0) },
    };
  });

  r.get("/api/marketplace/search", (ctx) => {
    const q = (ctx.query.get("q") ?? "").trim().toLowerCase().slice(0, 100);
    const category = ctx.query.get("category") ?? "";
    const sort = ctx.query.get("sort") ?? (q ? "relevance" : "downloads");
    const price = ctx.query.get("price") ?? "";
    const limit = Math.min(Number(ctx.query.get("limit") ?? 24) || 24, 100), offset = Math.max(Number(ctx.query.get("offset") ?? 0) || 0, 0);
    if (category && !(category in CATEGORIES)) throw new HttpError(400, "unknown category");
    const where = [PUBLIC], params: unknown[] = [];
    if (q) { where.push("(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR (' ' || p.keywords || ' ') LIKE ? ESCAPE '\\')"); params.push(like(q), like(q), like(` ${q} `)); }
    if (category) { where.push("p.category = ?"); params.push(category); }
    const order = { relevance: "(p.name = ?) DESC, (p.name LIKE ?) DESC, downloads DESC", downloads: "downloads DESC, p.name", updated: "p.updated_at DESC", newest: "p.created_at DESC", rating: "(SELECT AVG(rating) FROM reviews r WHERE r.package_name = p.name AND r.status = 'visible') DESC NULLS LAST, downloads DESC" }[sort];
    if (!order) throw new HttpError(400, "sort must be relevance, downloads, rating, updated or newest");
    const orderParams = sort === "relevance" ? [q, `${q.replace(/[%_\\]/g, "")}%`] : [];
    let rows = db.all<Pkg & { downloads: number; recent: number }>(`SELECT p.*, ${DL} AS downloads, ${RECENT(14)} AS recent FROM packages p WHERE ${where.join(" AND ")} ORDER BY ${order}`, ...params, ...orderParams);
    if (price === "free" || price === "paid") { const paid = deps.paidPackages?.() ?? new Set(); rows = rows.filter((p) => paid.has(p.name) === (price === "paid")); }
    return { total: rows.length, items: rows.slice(offset, offset + limit).map((p) => card(p, ctx.user?.id)) };
  });

  // ---------- item detail ----------
  r.get("/api/marketplace/items/:name", (ctx) => {
    const p = load(ctx);
    const versions = db.all<{ version: string; published_at: string; deprecated: string | null; yanked_at: string | null; size: number; integrity: string; manifest_json: string; publisher: string | null; readme: string }>(
      "SELECT v.version, v.published_at, v.deprecated, v.yanked_at, v.size, v.integrity, v.manifest_json, v.readme, u.username AS publisher FROM package_versions v LEFT JOIN users u ON u.id = v.published_by WHERE v.package_name = ?", p.name)
      .sort((a, b) => compareStr(b.version, a.version));
    const latest = versions.find((v) => !v.yanked_at) ?? versions[0];
    const daily = db.all<{ day: string; n: number }>("SELECT day, SUM(count) AS n FROM package_downloads WHERE package_name = ? AND day >= ? GROUP BY day ORDER BY day", p.name, daysAgo(29));
    const total = Number(db.get<{ n: number }>("SELECT COALESCE(SUM(count), 0) AS n FROM package_downloads WHERE package_name = ?", p.name)!.n);
    const dist = db.all<{ rating: number; n: number }>("SELECT rating, COUNT(*) AS n FROM reviews WHERE package_name = ? AND status = 'visible' GROUP BY rating", p.name);
    const product = deps.productFor?.(p.name, ctx.user?.id) ?? null;
    return {
      ...card(p, ctx.user?.id),
      visibility: p.visibility, status: p.status, license: p.license, repository: p.repository, homepage: p.homepage, createdAt: p.created_at,
      readme: latest?.readme ?? "",
      dependencies: latest ? (JSON.parse(latest.manifest_json).dependencies ?? {}) : {},
      dependents: db.all<{ name: string }>(`SELECT DISTINCT v.package_name AS name FROM package_versions v JOIN packages p ON p.name = v.package_name WHERE ${PUBLIC} AND v.manifest_json LIKE ? ESCAPE '\\'`, like(`"${p.name}":`)).map((d) => d.name).filter((n) => n !== p.name).slice(0, 20),
      versions: versions.map((v) => ({ version: v.version, publishedAt: v.published_at, publisher: v.publisher, size: v.size, integrity: v.integrity, deprecated: v.deprecated, yanked: !!v.yanked_at })),
      downloads: total, downloadsDaily: daily.map((d) => ({ day: d.day, count: Number(d.n) })),
      ratingDistribution: [1, 2, 3, 4, 5].map((s) => Number(dist.find((d) => d.rating === s)?.n ?? 0)),
      maintainers: db.all("SELECT u.username, m.role FROM package_maintainers m JOIN users u ON u.id = m.user_id WHERE m.package_name = ? ORDER BY m.role DESC, u.username", p.name),
      install: { cli: `oumua add ${p.name}`, manifest: latest ? `${p.name} = "^${latest.version}"` : null },
      isMaintainer: isMaintainer(p.name, ctx.user?.id),
      product: product ? { id: product.id, priceCents: product.priceCents, currency: product.currency, interval: product.interval, entitled: product.entitled, purchasable: product.purchasable } : null,
      myReview: ctx.user ? db.get("SELECT id, rating, title, body, status, updated_at AS updatedAt FROM reviews WHERE package_name = ? AND user_id = ?", p.name, ctx.user.id) ?? null : null,
    };
  });

  // ---------- reviews ----------
  r.get("/api/marketplace/items/:name/reviews", (ctx) => {
    const p = load(ctx);
    const sort = ctx.query.get("sort") === "rating" ? "r.rating DESC, r.created_at DESC" : "r.created_at DESC";
    return { reviews: db.all(`SELECT r.id, r.rating, r.title, r.body, r.version, r.created_at AS createdAt, r.updated_at AS updatedAt, u.username AS author FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.package_name = ? AND r.status = 'visible' ORDER BY ${sort} LIMIT 200`, p.name), rating: ratingOf(p.name) };
  });

  r.post("/api/marketplace/items/:name/reviews", (ctx) => {
    const u = app.requireVerified(ctx);
    if (!app.flag("marketplace.reviews", true)) throw new HttpError(503, "reviews are temporarily disabled");
    app.limiter.check(`review:${u.id}`, 20, 3600_000);
    const p = load(ctx);
    if (p.status !== "active" || p.visibility !== "public") throw new HttpError(400, "only public packages can be reviewed");
    if (isMaintainer(p.name, u.id)) throw new HttpError(403, "you can't review your own package");
    const rating = (ctx.body as { rating?: unknown })?.rating;
    if (!Number.isInteger(rating) || (rating as number) < 1 || (rating as number) > 5) throw new HttpError(400, "rating must be a whole number from 1 to 5");
    const title = str(ctx.body, "title", { optional: true, max: 120 });
    const body = str(ctx.body, "body", { optional: true, max: 4000 });
    const existing = db.get<{ id: string; status: string }>("SELECT id, status FROM reviews WHERE package_name = ? AND user_id = ?", p.name, u.id);
    if (existing?.status === "hidden") throw new HttpError(403, "your review was hidden by a moderator and can't be edited");
    const id = existing?.id ?? crypto.randomUUID();
    db.run(`INSERT INTO reviews (id, package_name, user_id, rating, title, body, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(package_name, user_id) DO UPDATE SET rating = excluded.rating, title = excluded.title, body = excluded.body, version = excluded.version, updated_at = excluded.updated_at`,
      id, p.name, u.id, rating, title, body, latestOf(p.name), now(), now());
    app.audit(ctx, existing ? "review.update" : "review.create", p.name, { rating });
    return { created: !existing, id, rating: ratingOf(p.name) };
  });

  r.delete("/api/marketplace/items/:name/reviews", (ctx) => {
    const u = app.requireUser(ctx);
    const res = db.run("DELETE FROM reviews WHERE package_name = ? AND user_id = ? AND status = 'visible'", ctx.params.name, u.id);
    if (!Number(res.changes)) throw new HttpError(404, "you have no review on this item");
    app.audit(ctx, "review.delete", ctx.params.name);
    return { ok: true };
  });

  r.post("/api/marketplace/reviews/:id/report", (ctx) => {
    const u = app.requireVerified(ctx);
    app.limiter.check(`report:${u.id}`, 20, 3600_000);
    const rv = db.get<{ id: string; package_name: string }>("SELECT id, package_name FROM reviews WHERE id = ? AND status = 'visible'", ctx.params.id);
    if (!rv) throw new HttpError(404, "review not found");
    const reason = str(ctx.body, "reason", { min: 3, max: 1000 });
    db.run("INSERT INTO reports (id, kind, target, reporter_id, reason, created_at) VALUES (?, 'review', ?, ?, ?, ?)", crypto.randomUUID(), rv.id, u.id, reason, now());
    app.audit(ctx, "review.report", rv.id, { package: rv.package_name });
    return { created: true };
  });

  // ---------- publishers ----------
  r.get("/api/marketplace/publishers/:handle", (ctx) => {
    const h = ctx.params.handle;
    const org = db.get<{ id: string; slug: string; name: string; created_at: string }>("SELECT id, slug, name, created_at FROM orgs WHERE slug = ?", h);
    let rows: (Pkg & { downloads: number })[], profile: Record<string, unknown>;
    if (org) {
      rows = db.all(`SELECT p.*, ${DL} AS downloads FROM packages p WHERE ${PUBLIC} AND p.owner_org_id = ? ORDER BY downloads DESC`, org.id);
      profile = { kind: "org", handle: org.slug, name: org.name, joinedAt: org.created_at };
    } else {
      const u = db.get<{ id: string; username: string; display_name: string; bio: string; created_at: string; status: string }>("SELECT id, username, display_name, bio, created_at, status FROM users WHERE username = ?", h);
      if (!u || u.status !== "active") throw new HttpError(404, "publisher not found");
      rows = db.all(`SELECT p.*, ${DL} AS downloads FROM packages p JOIN package_maintainers m ON m.package_name = p.name WHERE ${PUBLIC} AND m.user_id = ? AND p.owner_org_id IS NULL ORDER BY downloads DESC`, u.id);
      profile = { kind: "user", handle: u.username, name: u.display_name || u.username, bio: u.bio, joinedAt: u.created_at };
    }
    const items = rows.map((p) => card(p, ctx.user?.id));
    return { publisher: profile, items, totals: { items: items.length, downloads: items.reduce((n, i) => n + i.downloads, 0) } };
  });

  // ---------- publisher dashboard ----------
  r.get("/api/marketplace/dashboard", (ctx) => {
    const u = app.requireUser(ctx);
    const rows = db.all<Pkg & { downloads: number; recent: number }>(`SELECT p.*, ${DL} AS downloads, ${RECENT(30)} AS recent FROM packages p
      WHERE p.name IN (SELECT package_name FROM package_maintainers WHERE user_id = ?)
         OR p.owner_org_id IN (SELECT org_id FROM memberships WHERE user_id = ? AND role IN ('owner','admin')) ORDER BY p.updated_at DESC`, u.id, u.id);
    return {
      items: rows.map((p) => ({ ...card(p, u.id), visibility: p.visibility, status: p.status, versions: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM package_versions WHERE package_name = ?", p.name)!.n),
        openReports: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM reports WHERE kind = 'package' AND target = ? AND status = 'open'", p.name)!.n),
        recentReviews: db.all("SELECT r.rating, r.title, u.username AS author, r.created_at AS createdAt FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.package_name = ? AND r.status = 'visible' ORDER BY r.created_at DESC LIMIT 3", p.name) })),
      earnings: deps.earningsFor?.(u.id) ?? null,
    };
  });

  r.patch("/api/marketplace/items/:name/listing", (ctx) => {
    const u = app.requireVerified(ctx);
    const p = load(ctx);
    if (!isMaintainer(p.name, u.id) && !(p.owner_org_id && ["owner", "admin"].includes(app.orgRole(p.owner_org_id, u.id) ?? ""))) throw new HttpError(403, "only maintainers can edit the listing");
    const b = (ctx.body ?? {}) as Record<string, unknown>;
    const listing = listingFromManifest({ category: b.category ?? p.category, keywords: b.keywords ?? (p.keywords ? p.keywords.split(" ") : []), license: b.license ?? p.license, repository: b.repository ?? p.repository, homepage: b.homepage ?? p.homepage });
    const description = b.description === undefined ? p.description : str(b, "description", { optional: true, max: 300 });
    db.run("UPDATE packages SET description = ?, category = ?, keywords = ?, license = ?, repository = ?, homepage = ?, updated_at = ? WHERE name = ?", description, listing.category, listing.keywords, listing.license, listing.repository, listing.homepage, now(), p.name);
    app.audit(ctx, "listing.update", p.name);
    return { ok: true };
  });

  // Templates and starter projects become a new project in the user's account.
  r.post("/api/marketplace/items/:name/use", (ctx) => {
    app.requireVerified(ctx);
    const p = load(ctx);
    if (!["template", "starter"].includes(p.category)) throw new HttpError(400, "only templates and starter projects can be used to create a project");
    const product = deps.productFor?.(p.name, ctx.user!.id);
    if (product && !product.entitled) throw new HttpError(402, "purchase this item first");
    const v = latestOf(p.name);
    if (!v || !deps.createProject) throw new HttpError(404, "no published version");
    const row = db.get<{ archive: Uint8Array }>("SELECT archive FROM package_versions WHERE package_name = ? AND version = ?", p.name, v)!;
    const files = unpack(Buffer.from(row.archive));
    const name = str(ctx.body, "name", { optional: true, max: 80 }) || p.name;
    const proj = deps.createProject(ctx, name, files);
    app.audit(ctx, "marketplace.use_template", `${p.name}@${v}`, {}, { projectId: proj.id });
    return { created: true, projectId: proj.id };
  });

  // ---------- moderation of featured items and reviews ----------
  r.post("/api/admin/packages/:name/feature", (ctx) => {
    app.requirePermission(ctx, "marketplace.moderate");
    const featured = (ctx.body as { featured?: unknown })?.featured;
    if (typeof featured !== "boolean") throw new HttpError(400, "featured must be true or false");
    const res = db.run("UPDATE packages SET featured_at = ? WHERE name = ? AND status = 'active' AND visibility = 'public'", featured ? now() : null, ctx.params.name);
    if (!Number(res.changes)) throw new HttpError(404, "public package not found");
    app.audit(ctx, "admin.marketplace.feature", ctx.params.name, { featured });
    return { ok: true };
  });

  r.get("/api/admin/reviews", (ctx) => {
    app.requirePermission(ctx, "marketplace.moderate");
    return { reviews: db.all(`SELECT r.id, r.package_name AS package, r.rating, r.title, r.body, r.status, r.hidden_reason AS hiddenReason, r.created_at AS createdAt, u.username AS author,
      (SELECT COUNT(*) FROM reports x WHERE x.kind = 'review' AND x.target = r.id AND x.status = 'open') AS openReports FROM reviews r JOIN users u ON u.id = r.user_id ORDER BY openReports DESC, r.created_at DESC LIMIT 200`) };
  });
  for (const [verb, status] of [["hide", "hidden"], ["restore", "visible"]] as const) {
    r.post(`/api/admin/reviews/:id/${verb}`, (ctx) => {
      app.requirePermission(ctx, "marketplace.moderate");
      const reason = verb === "hide" ? str(ctx.body, "reason", { min: 3, max: 500 }) : null;
      const res = db.run("UPDATE reviews SET status = ?, hidden_reason = ?, updated_at = ? WHERE id = ?", status, reason, now(), ctx.params.id);
      if (!Number(res.changes)) throw new HttpError(404, "review not found");
      if (verb === "hide") db.run("UPDATE reports SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = ? WHERE kind = 'review' AND target = ? AND status = 'open'", `review hidden: ${reason}`, ctx.user!.id, now(), ctx.params.id);
      app.audit(ctx, `admin.review.${verb}`, ctx.params.id, reason ? { reason } : {});
      return { ok: true };
    });
  }
}
