// OUMUA documentation viewer: #/<page>[#heading]. Content is built from the repository docs.
import { esc } from "/ds/oumua-ui.js";
import { mountShell } from "/ds/shell.js";
import { renderMarkdown } from "/ds/markdown.js";

await mountShell("docs");
const nav = await (await fetch("/docs/content/nav.json")).json();
const aliases = await (await fetch("/docs/content/aliases.json")).json().catch(() => ({}));
const flat = nav.flatMap((s) => s.items);
let index = null;
const $ = (s) => document.querySelector(s);

$("#nav").innerHTML = nav.map((s) => `<h4>${esc(s.section)}</h4>${s.items.map(([p, t]) => `<a href="#/${p}" data-p="${p}">${esc(t)}</a>`).join("")}`).join("");

async function show() {
  const [, page = "getting-started/what-is-oumua", anchor] = /^#\/([\w/-]+)(?:#([\w-]+))?/.exec(location.hash) ?? [];
  if (aliases[page]) { location.replace(`#/${aliases[page]}${anchor ? `#${anchor}` : ""}`); return; }
  const entry = flat.find(([p]) => p === page);
  for (const a of document.querySelectorAll("#nav a")) a.toggleAttribute("aria-current", a.dataset.p === page);
  if (!entry) { $("#doc").innerHTML = `<h1>Page not found</h1><p><a href="#/getting-started/what-is-oumua">Getting started</a></p>`; return; }
  const res = await fetch(`/docs/content/${page}.md`);
  const md = res.ok ? await res.text() : `# ${entry[1]}\n\nThis page could not be loaded.`;
  const { html, toc } = renderMarkdown(md);
  $("#doc").innerHTML = html;
  document.title = `${entry[1]} · OUMUA Docs`;
  // Heading links stay inside the SPA: #/page#heading
  for (const h of document.querySelectorAll("#doc h2[id], #doc h3[id]")) { const a = document.createElement("a"); a.href = `#/${page}#${h.id}`; a.textContent = " #"; a.className = "o-muted"; a.style.fontSize = "0.7em"; h.append(a); }
  for (const a of document.querySelectorAll('#doc a[href^="#"]:not([href^="#/"])')) a.setAttribute("href", `#/${page}${a.getAttribute("href")}`);
  $("#toc").innerHTML = toc.map((t) => `<a class="l${t.level}" href="#/${page}#${t.id}">${esc(t.text)}</a>`).join("") || '<span class="o-muted">—</span>';
  const i = flat.findIndex(([p]) => p === page);
  $("#pager").innerHTML = `${i > 0 ? `<a href="#/${flat[i - 1][0]}">Back: ${esc(flat[i - 1][1])}</a>` : "<span></span>"}${i < flat.length - 1 ? `<a href="#/${flat[i + 1][0]}">Next: ${esc(flat[i + 1][1])}</a>` : "<span></span>"}`;
  if (anchor) document.getElementById(anchor)?.scrollIntoView(); else scrollTo(0, 0);
}

$("#q").addEventListener("input", async (e) => {
  const q = e.target.value.trim().toLowerCase();
  const box = $("#results");
  if (q.length < 2) return box.classList.add("o-hidden");
  index ??= await (await fetch("/docs/content/search.json")).json();
  const words = q.split(/\s+/);
  const hits = index.map((d) => ({ d, score: words.reduce((s, w) => s + (d.title.toLowerCase().includes(w) ? 5 : 0) + (d.headings.some((h) => h.toLowerCase().includes(w)) ? 3 : 0) + (d.text.includes(w) ? 1 : 0), 0) }))
    .filter((h) => words.every((w) => h.d.text.includes(w) || h.d.title.toLowerCase().includes(w))).sort((a, b) => b.score - a.score).slice(0, 8);
  box.innerHTML = hits.length ? hits.map(({ d }) => { const h = d.headings.find((x) => words.some((w) => x.toLowerCase().includes(w))); return `<a href="#/${d.path}" data-hit>${esc(d.title)}${h ? `<small>${esc(h)}</small>` : ""}</a>`; }).join("") : '<div class="o-menu-item o-muted">No results</div>';
  box.classList.remove("o-hidden");
});
$("#results").addEventListener("click", () => { $("#results").classList.add("o-hidden"); $("#q").value = ""; });
addEventListener("hashchange", show);
show();
