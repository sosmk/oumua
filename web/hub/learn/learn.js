// OUMUA Learning Center: learning paths, search, progress tracking and lesson pages.
// Progress is saved to your account when you're signed in, otherwise in this browser.
import { api, esc, toast } from "/ds/oumua-ui.js";
import { mountShell, signInHref } from "/ds/shell.js";
import { renderMarkdown } from "/ds/markdown.js";

const main = document.getElementById("main");
const user = await mountShell("learn");
const { levels, lessons } = await (await fetch("/learn/content/index.json")).json();
const LS = "oumua.learn.done";
let done = new Set();
if (user) { try { done = new Set((await api("/api/learn/progress")).completed.map((c) => c.lesson)); } catch { /* offline */ } }
else { try { done = new Set(JSON.parse(localStorage.getItem(LS) || "[]")); } catch { /* storage unavailable */ } }
const saveLocal = () => { try { localStorage.setItem(LS, JSON.stringify([...done])); } catch { /* storage unavailable */ } };
const byId = new Map(lessons.map((l) => [l.id, l]));
const inLevel = (lv) => lessons.filter((l) => l.level === lv).sort((a, b) => a.order - b.order);
const b64url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
let filter = { q: "", level: "all" };

async function setDone(id, value) {
  if (value) done.add(id); else done.delete(id);
  if (user) { try { await api(`/api/learn/progress/${id}`, { method: "PUT", body: { completed: value } }); } catch (e) { toast(e.message, "error"); } }
  else saveLocal();
}

function overview() {
  document.title = "Learning Center · OUMUA";
  const next = lessons.slice().sort((a, b) => levels.findIndex((l) => l.id === a.level) - levels.findIndex((l) => l.id === b.level) || a.order - b.order).find((l) => !done.has(l.id));
  main.innerHTML = `
  <section class="lc-hero"><div><div class="pg-eyebrow" style="color:var(--o-accent);font-weight:600;letter-spacing:.14em;text-transform:uppercase;font-size:12px">Learning Center</div>
    <h1>Learn OUMUA, one lesson at a time.</h1>
    <p>${lessons.length} lessons with runnable examples, common mistakes, exercises and solutions. Every example is checked by the OUMUA compiler.</p>
    <div class="o-row" style="gap:10px;flex-wrap:wrap">${next ? `<a class="o-btn o-btn--primary" href="#/${next.id}" data-testid="continue">${done.size ? "Continue" : "Start"}: ${esc(next.title)}</a>` : `<span class="o-badge o-badge--success">All lessons complete</span>`}
    ${user ? "" : `<a class="o-btn o-btn--ghost" href="${signInHref()}">Sign in to save progress to your account</a>`}</div>
    <p class="o-help" data-testid="progress-total">${done.size} of ${lessons.length} lessons completed${user ? "" : " (saved in this browser)"}</p></div>
    <img src="/ds/brand/illustration-hero.svg" alt="Oumua, the OUMUA mascot"></section>
  <section class="lc-paths">${levels.map((lv) => { const ls = inLevel(lv.id); const n = ls.filter((l) => done.has(l.id)).length; return `<a class="o-card o-card--interactive lc-path" href="#/${(ls.find((l) => !done.has(l.id)) ?? ls[0]).id}" data-testid="path-${lv.id}"><h3>${esc(lv.title)}</h3><p>${esc(lv.description)}</p><div class="lc-bar"><span style="width:${Math.round((n / ls.length) * 100)}%"></span></div><small class="o-muted">${n} of ${ls.length} done · ${ls.reduce((s, l) => s + l.minutes, 0)} min</small></a>`; }).join("")}</section>
  <div class="lc-tools"><input class="o-input" id="lcq" type="search" placeholder="Search lessons" value="${esc(filter.q)}" aria-label="Search lessons" data-testid="lesson-search">
    ${["all", ...levels.map((l) => l.id)].map((lv) => `<button class="lc-chip" data-level="${lv}" aria-pressed="${filter.level === lv}">${lv === "all" ? "All levels" : esc(levels.find((l) => l.id === lv).title)}</button>`).join("")}</div>
  <div id="lclist"></div>`;
  const draw = () => {
    const words = filter.q.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (l) => (filter.level === "all" || l.level === filter.level) && words.every((w) => l.title.toLowerCase().includes(w) || l.text.includes(w) || l.tags.some((t) => t.includes(w)));
    main.querySelector("#lclist").innerHTML = levels.map((lv) => { const ls = inLevel(lv.id).filter(match); return ls.length ? `<section class="lc-level"><h2>${esc(lv.title)}</h2><div class="lc-list">${ls.map((l) => `<a class="lc-item${done.has(l.id) ? " done" : ""}" href="#/${l.id}" data-testid="lesson-item"><span class="lc-num">${done.has(l.id) ? "✓" : l.order}</span><span><b>${esc(l.title)}</b><small>${esc(l.summary.replace(/`/g, "").slice(0, 140))}${l.summary.length > 140 ? "…" : ""}</small></span><span class="o-muted" style="font-size:13px">${l.minutes} min${l.ai ? ' · <span class="o-badge">AI</span>' : ""}</span></a>`).join("")}</div></section>` : ""; }).join("") || `<div class="o-empty"><h3>No lessons match “${esc(filter.q)}”</h3><p>Try another word, or search the <a href="/docs/">documentation</a>.</p></div>`;
  };
  main.querySelector("#lcq").oninput = (e) => { filter.q = e.target.value; draw(); };
  for (const c of main.querySelectorAll("[data-level]")) c.onclick = () => { filter.level = c.dataset.level; main.querySelectorAll("[data-level]").forEach((x) => x.setAttribute("aria-pressed", String(x === c))); draw(); };
  draw();
}

async function lessonPage(id) {
  const l = byId.get(id);
  if (!l) { main.innerHTML = `<div class="o-empty o-empty--error"><h2>Lesson not found</h2><a class="o-btn" href="#/">All lessons</a></div>`; return; }
  document.title = `${l.title} · Learning Center · OUMUA`;
  const md = await (await fetch(`/learn/content/lessons/${id}.md`)).text();
  const siblings = inLevel(l.level);
  const i = siblings.findIndex((x) => x.id === id);
  const level = levels.find((x) => x.id === l.level);
  const { html } = renderMarkdown(md.replace(/^# .*\n/, ""));
  main.innerHTML = `<div class="lc-lesson"><aside class="lc-side" aria-label="${esc(level.title)} lessons"><a href="#/" class="lc-back" style="margin-bottom:8px">← All lessons</a><div class="o-help" style="padding:0 8px">${esc(level.title)}</div>${siblings.map((s) => `<a href="#/${s.id}" class="${done.has(s.id) ? "done" : ""}"${s.id === id ? " aria-current=\"page\"" : ""}>${esc(s.title)}</a>`).join("")}</aside>
    <article><div class="lc-meta"><span class="o-badge">${esc(level.title)} · ${l.order} of ${siblings.length}</span><span>${l.minutes} min</span>${l.ai ? '<span class="o-badge">uses AI (runs offline with the mock provider)</span>' : ""}${done.has(id) ? '<span class="o-badge o-badge--success">completed</span>' : ""}</div>
      <h1 style="margin-top:4px">${esc(l.title)}</h1><div class="md" id="lessonBody">${html}</div>
      <div class="lc-actions"><button class="o-btn ${done.has(id) ? "" : "o-btn--primary"}" id="toggleDone" data-testid="toggle-done">${done.has(id) ? "Mark as not completed" : "Mark as completed"}</button><span class="o-help">${user ? "Progress is saved to your account." : "Progress is saved in this browser. Sign in to keep it across devices."}</span></div>
      <nav class="lc-pager">${i > 0 ? `<a class="o-btn o-btn--ghost" href="#/${siblings[i - 1].id}">← ${esc(siblings[i - 1].title)}</a>` : "<span></span>"}${i < siblings.length - 1 ? `<a class="o-btn" href="#/${siblings[i + 1].id}" data-testid="next-lesson">${esc(siblings[i + 1].title)} →</a>` : `<a class="o-btn" href="#/">Back to all lessons →</a>`}</nav></article></div>`;
  // Lesson cross-links (#/<id>) use lesson titles; every OUMUA example gets an "Open in Playground" button.
  for (const a of main.querySelectorAll('#lessonBody a[href^="#/"]')) { const t = byId.get(a.getAttribute("href").slice(2)); if (t && a.textContent === t.id) a.textContent = t.title; }
  for (const pre of main.querySelectorAll('#lessonBody pre[data-lang="oumua"]')) {
    const bar = document.createElement("div"); bar.className = "lc-codebar";
    bar.innerHTML = `<a class="o-btn o-btn--sm o-btn--ghost" data-testid="open-playground" target="_blank" rel="noopener" href="/playground/#code=${b64url(pre.textContent)}&title=${encodeURIComponent(l.title)}">Open in Playground ↗</a>`;
    pre.after(bar);
  }
  main.querySelector("#toggleDone").onclick = async () => { await setDone(id, !done.has(id)); if (done.has(id)) toast("Lesson completed", "success"); lessonPage(id); };
  scrollTo(0, 0);
}

function route() {
  const m = /^#\/([\w-]+)/.exec(location.hash);
  if (m) lessonPage(m[1]); else overview();
}
addEventListener("hashchange", route);
route();
