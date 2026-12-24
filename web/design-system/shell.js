// Shared site shell for the OUMUA web products (Hub, Docs, Playground, Marketplace, Cloud, Admin):
// top navigation, session state and sign-in links. Plain ES module.
import { api, esc } from "/ds/oumua-ui.js";

const LINKS = [
  ["home", "/", "Home"],
  ["language", "/product/language/", "Language"],
  ["studio-product", "/product/studio/", "Studio"],
  ["ai", "/product/ai/", "AI"],
  ["marketplace", "/marketplace/", "Marketplace"],
  ["playground", "/playground/", "Playground"],
  ["cloud-product", "/product/cloud/", "Cloud"],
  ["docs", "/docs/", "Documentation"],
  ["learn", "/learn/", "Tutorials"],
  ["downloads", "/downloads/", "Downloads"],
  ["community", "/community/", "Community"],
];

let mePromise = null;
/** The signed-in user or null. Cached for the page. */
export function currentUser() {
  mePromise ??= api("/api/auth/me").then((r) => r.user).catch(() => null);
  return mePromise;
}

export const signInHref = () => `/signin/?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;

// Privacy-friendly page view: path and campaign source only (?src= or ?utm_source=); no cookies or identifiers.
try {
  const q = new URLSearchParams(location.search);
  const source = q.get("src") || q.get("utm_source") || "";
  if (q.get("ref")) sessionStorage.setItem("oumua.ref", q.get("ref"));
  if (source) sessionStorage.setItem("oumua.source", source);
  if (navigator.doNotTrack !== "1") fetch("/api/metrics/pageview", { method: "POST", headers: { "content-type": "application/json", "x-oumua-csrf": "1" }, body: JSON.stringify({ path: location.pathname, source }), keepalive: true }).catch(() => {});
} catch { /* storage unavailable */ }

/** Renders the top bar into <header id="shell"> and returns the current user. */
export async function mountShell(active) {
  const host = document.getElementById("shell") ?? document.body.insertBefore(document.createElement("header"), document.body.firstChild);
  host.innerHTML = `<nav class="o-nav" aria-label="Main">
    <a class="o-brand" href="/" aria-label="OUMUA home"><img src="/ds/brand/icon.svg" alt=""><img class="o-brand-word" src="/ds/brand/wordmark.svg" alt="OUMUA"></a>
    <button class="o-btn o-btn--ghost o-btn--sm o-navtoggle" aria-expanded="false" aria-controls="o-navlinks">Menu</button><div class="o-navlinks" id="o-navlinks">
    ${LINKS.map(([k, href, label]) => `<a class="o-navlink" href="${href}"${k === active || (active === "cloud" && k === "cloud-product") ? ' aria-current="page"' : ""}>${label}</a>`).join("")}
    </div>
    <span class="o-grow"></span><span id="shell-user" class="o-row"></span></nav>`;
  const toggle = host.querySelector(".o-navtoggle");
  toggle.onclick = () => { const open = host.querySelector(".o-nav").classList.toggle("open"); toggle.setAttribute("aria-expanded", String(open)); };
  const user = await currentUser();
  const slot = host.querySelector("#shell-user");
  if (!user) {
    slot.innerHTML = `<a class="o-btn o-btn--ghost o-btn--sm" href="${signInHref()}" title="Account">Sign in</a><a class="o-btn o-btn--primary o-btn--sm" href="/signin/?mode=register&next=${encodeURIComponent(location.pathname)}">Create account</a>`;
  } else {
    const staff = user.platformRole && user.platformRole !== "developer";
    slot.innerHTML = `${staff ? `<a class="o-navlink" href="/admin/"${active === "admin" ? ' aria-current="page"' : ""}>Admin</a>` : ""}
      <a class="o-navlink" href="/account/" title="Account"${active === "account" ? ' aria-current="page"' : ""}>Account · ${esc(user.username)}</a>
      <button class="o-btn o-btn--ghost o-btn--sm" id="shell-signout">Sign out</button>`;
    slot.querySelector("#shell-signout").onclick = async () => { await api("/api/auth/logout", { method: "POST" }); location.href = "/"; };
  }
  return user;
}

/** Small helpers shared by product pages. */
export const fmtDate = (s) => (s ? new Date(s).toLocaleString() : "—");
export const fmtDay = (s) => (s ? new Date(s).toLocaleDateString() : "—");
export const fmtNum = (n) => Number(n ?? 0).toLocaleString();
export const fmtMoney = (cents, currency = "usd") => new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format((cents ?? 0) / 100);
export function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
