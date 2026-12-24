// Top bar for the static site. No tracking, and nothing here talks to a server.
import { GITHUB_URL } from "/site-config.js";
import { enabled, me } from "/account/api.js";
const LINKS = [["playground", "/playground/", "Playground"], ["learn", "/learn/", "Lessons"], ["docs", "/docs/", "Docs"]];
export const signInHref = () => "/";
export const currentUser = async () => null;
export async function mountShell(active) {
  document.body.classList.toggle("s-wide", active === "playground" || active === "docs"); // these two fill the window
  const host = document.getElementById("shell");
  host.innerHTML = `<nav class="s-nav" aria-label="Main"><a class="s-brand" href="/" aria-label="OUMUA home"><img src="/ds/brand/icon.svg" alt="" width="30" height="30"><img class="s-word" src="/ds/brand/wordmark.svg" alt="" height="14"></a><span class="s-links">${LINKS.map(([k, h, l]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ""}>${l}</a>`).join("")}${GITHUB_URL ? `<a class="s-gh" href="${GITHUB_URL}" rel="noopener">GitHub</a>` : ""}${enabled ? `<a class="s-me" href="/account/"${active === "account" ? ' aria-current="page"' : ""}></a>` : ""}</span></nav>`;
  if (enabled) host.querySelector(".s-me").textContent = me() ? "Account" : "Sign in";
  // Supabase falls back to the home page if /account/ isn't on its redirect list.
  if (enabled && location.pathname === "/" && /[?&#](code|error_description)=/.test(location.search + location.hash)) location.replace(`/account/${location.search}${location.hash}`);
  return null;
}
export function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
