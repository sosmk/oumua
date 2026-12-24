// Top bar for the static site. No accounts and no tracking: nothing here talks to a server.
import { GITHUB_URL } from "/site-config.js";
const LINKS = [["playground", "/playground/", "Playground"], ["learn", "/learn/", "Lessons"], ["docs", "/docs/", "Docs"]];
export const signInHref = () => "/";
export const currentUser = async () => null;
export async function mountShell(active) {
  const host = document.getElementById("shell");
  host.innerHTML = `<nav class="s-nav" aria-label="Main"><a class="s-brand" href="/" aria-label="OUMUA home"><img src="/ds/brand/icon.svg" alt="" width="30" height="30"><img class="s-word" src="/ds/brand/wordmark.svg" alt="" height="14"></a><span class="s-links">${LINKS.map(([k, h, l]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ""}>${l}</a>`).join("")}${GITHUB_URL ? `<a class="s-gh" href="${GITHUB_URL}" rel="noopener">GitHub</a>` : ""}</span></nav>`;
  return null;
}
export function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
