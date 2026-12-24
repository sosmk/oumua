// OUMUA Playground: edit with live diagnostics from the real compiler (in a Web Worker, nothing is
// executed in the browser), run through the sandboxed runner, share links, save to a project.
import { api, esc, toast, dialog } from "/ds/oumua-ui.js";
import { mountShell, signInHref, el } from "/ds/shell.js";
import { BuiltinEditor } from "/studio/editor.js";

const $ = (s) => document.querySelector(s);
const FILE = "main.oum";
const DRAFT = "oumua.playground.draft";
const user = await mountShell("playground");
const config = await api("/api/playground/config");
const { examples } = await api("/api/playground/examples");

// ---- language service (real compiler front end, diagnostics only) ----
const worker = new Worker("/studio/ls-worker.js", { type: "module" });
let seq = 0; const pending = new Map(); let lsReady; const ready = new Promise((r) => (lsReady = r));
worker.onmessage = (e) => { if (e.data.ready) return lsReady(); const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result); };
const ls = async (method, args = [], params) => { await ready; const id = ++seq; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, method, params: params ?? { args } }); }); };

await ls("load", [], { files: { [FILE]: "" }, entry: FILE });
let diagTimer, forkedFrom = null;
const editor = new BuiltinEditor($("#editor"), {
  onChange: (v) => { try { localStorage.setItem(DRAFT, v); } catch { /* storage unavailable */ } clearTimeout(diagTimer); diagTimer = setTimeout(check, 250); },
  provider: {
    completions: async (l, c) => { await ls("setFile", [], { path: FILE, content: editor.value }); return ls("completions", [FILE, l, c]); },
    signatureHelp: async (l, c) => { await ls("setFile", [], { path: FILE, content: editor.value }); return ls("signatureHelp", [FILE, l, c]); },
    hover: async (l, c) => { await ls("setFile", [], { path: FILE, content: editor.value }); return ls("hover", [FILE, l, c]); },
  },
});

async function check() {
  await ls("setFile", [], { path: FILE, content: editor.value });
  const diags = ((await ls("diagnostics", [])) ?? {})[FILE] ?? [];
  editor.setDiagnostics(diags);
  const errors = diags.filter((d) => d.severity !== "warning");
  $("#diagSummary").textContent = errors.length ? `${errors.length} problem${errors.length === 1 ? "" : "s"}` : "✓ no problems";
  $("#probCount").textContent = diags.length ? `(${diags.length})` : "";
  $("#problems").innerHTML = diags.length ? "" : '<span class="o-muted">No problems.</span>';
  for (const d of diags) { const a = document.createElement("a"); a.textContent = `${d.range.line}:${d.range.col} ${d.code ? `[${d.code}] ` : ""}${d.message}${d.hint ? ` — hint: ${d.hint}` : ""}`; a.onclick = () => { showTab("problems"); editor.reveal(d.range.line, d.range.col); }; $("#problems").append(a); }
}

// ---- examples, shares, drafts ----
$("#examples").innerHTML += examples.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}${x.needsAi ? " (AI, mock provider)" : ""}</option>`).join("");
$("#examples").onchange = (e) => { const x = examples.find((y) => y.id === e.target.value); if (!x) return; load(x.code, x.title); forkedFrom = null; history.replaceState(null, "", `/playground/?example=${x.id}`); };
function load(code, title = "") { editor.value = code; $("#title").textContent = title; check(); }

const q = new URLSearchParams(location.search);
if (q.get("s")) {
  try { const s = await api(`/api/playground/shares/${encodeURIComponent(q.get("s"))}`); load(s.code, `${s.title || "Shared program"}${s.author ? ` · by ${s.author}` : ""}`); forkedFrom = s.id; }
  catch (e) { toast(e.message, "error"); load(examples[0]?.code ?? 'print("Hello, OUMUA")\n'); }
} else if (location.hash.startsWith("#code=")) {
  // Code handed over by the Learning Center or docs: #code=<base64url UTF-8>&title=<text>. Stays in the browser (fragments aren't sent to the server).
  const h = new URLSearchParams(location.hash.slice(1));
  try { const b = atob((h.get("code") ?? "").replace(/-/g, "+").replace(/_/g, "/")); load(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))), h.get("title") || "From the Learning Center"); }
  catch { toast("That code link is damaged.", "error"); load(examples[0]?.code ?? 'print("Hello, OUMUA")\n'); }
} else if (q.get("example") && examples.find((x) => x.id === q.get("example"))) { const x = examples.find((y) => y.id === q.get("example")); load(x.code, x.title); $("#examples").value = x.id; }
else { let draft = null; try { draft = localStorage.getItem(DRAFT); } catch { /* none */ } load(draft ?? examples.find((x) => x.id === "hello")?.code ?? 'print("Hello, OUMUA")\n', draft ? "Your draft" : "Hello"); }

// ---- running ----
const out = (s, cls) => { const span = document.createElement("span"); if (cls) span.className = cls; span.textContent = s; $("#output").append(span); $("#output").scrollTop = $("#output").scrollHeight; };
let run = null;
function setRunning(on) { $("#run").classList.toggle("o-hidden", on); $("#stop").classList.toggle("o-hidden", !on); }
async function start() {
  if (run) return;
  if (!config.canRun) {
    $("#output").textContent = "";
    out("Running code requires an account on this server.\n", "sys");
    out("Diagnostics, examples and formatting work without one; programs run in an isolated sandbox for signed-in users.\n", "sys");
    const a = document.createElement("a"); a.href = signInHref(); a.textContent = "Sign in or create a free account →"; $("#output").append(a);
    return;
  }
  $("#output").textContent = "";
  showTab("output");
  let started;
  try { started = await api("/api/runs", { method: "POST", body: { mode: "run", files: { [FILE]: editor.value }, entry: FILE } }); }
  catch (e) { out(`${e.message}\n`, "err"); return; }
  run = started; setRunning(true);
  out(`running in the sandbox (limit ${Math.round(started.limits.wallMs / 1000)} s)…\n`, "sys");
  const es = new EventSource(`/api/runs/${started.runId}/events`);
  const finish = (e) => {
    es.close(); run = null; setRunning(false);
    if (e.killed) out(`\n■ ${e.killed}\n`, "err"); else out(`\n${e.code === 0 ? "✔ finished" : `✖ exited with code ${e.code}`}\n`, e.code === 0 ? "ok" : "err");
  };
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.t === "compiled") { if (!e.ok) { out(`✖ compilation failed\n`, "err"); for (const d of e.diagnostics) out(`  ${d.line}:${d.col} error[${d.code}]: ${d.message}\n`, "err"); } else out(`compiled in ${e.ms} ms\n`, "sys"); }
    else if (e.t === "out") out(e.s);
    else if (e.t === "err") out(e.s, "err");
    else if (e.t === "panic") { out(`\npanic: ${e.message}\n`, "err"); for (const f of e.trace ?? []) out(`  ${typeof f === "string" ? f : JSON.stringify(f)}\n`, "err"); }
    else if (e.t === "exit") finish(e);
  };
  es.onerror = () => { if (run?.runId === started.runId) finish({ killed: "connection to the runner was lost" }); };
}
$("#run").onclick = start;
$("#stop").onclick = () => run && api(`/api/runs/${run.runId}/stop`, { method: "POST" }).catch(() => {});
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); start(); } if (e.shiftKey && e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); format(); } });

async function format() { await ls("setFile", [], { path: FILE, content: editor.value }); const f = await ls("format", [FILE]); if (f?.ok && f.text !== editor.value) { editor.value = f.text; check(); } else if (f && !f.ok) toast(`Can't format: ${f.errors[0]}`, "warning"); }
$("#format").onclick = format;

function showTab(t) { for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", b.dataset.tab === t); $("#output").classList.toggle("o-hidden", t !== "output"); $("#problems").classList.toggle("o-hidden", t !== "problems"); }
for (const b of document.querySelectorAll("[data-tab]")) b.onclick = () => showTab(b.dataset.tab);

// ---- share and save ----
$("#share").onclick = async () => {
  if (!user) return (location.href = signInHref());
  const box = el(`<div class="o-field"><label class="o-label">Title (optional)</label><input class="o-input" maxlength="120" value="${esc($("#title").textContent.split(" · ")[0])}"></div>`);
  if (await dialog("Share this program", box, { actions: [{ label: "Cancel", value: null }, { label: "Create link", value: "ok", primary: true }] }) !== "ok") return;
  try {
    const r = await api("/api/playground/shares", { method: "POST", body: { code: editor.value, title: box.querySelector("input").value, forkedFrom } });
    history.replaceState(null, "", `/playground/?s=${r.id}`);
    await navigator.clipboard?.writeText(r.url).catch(() => {});
    dialog("Link created", el(`<div><p>Anyone with this link can view and run a copy of the program.</p><pre class="o-code" style="user-select:all;white-space:pre-wrap;word-break:break-all">${esc(r.url)}</pre></div>`), { actions: [{ label: "Done", value: null, primary: true }] });
  } catch (e) { toast(e.message, "error"); }
};
$("#save").onclick = async () => {
  if (!user) return (location.href = signInHref());
  const box = el(`<div class="o-field"><label class="o-label">Project name</label><input class="o-input" maxlength="80" value="${esc($("#title").textContent.split(" · ")[0] || "Playground program")}"></div>`);
  if (await dialog("Save as a project", box, { actions: [{ label: "Cancel", value: null }, { label: "Save and open in Studio", value: "ok", primary: true }] }) !== "ok") return;
  try { const r = await api("/api/playground/save", { method: "POST", body: { code: editor.value, name: box.querySelector("input").value } }); location.href = `/studio/?project=${r.projectId}`; } catch (e) { toast(e.message, "error"); }
};

if (!config.canRun) { $("#run").title = "Sign in to run code"; out("Edit freely: problems are checked live by the OUMUA compiler.\nSign in to run programs in the sandbox.\n", "sys"); }
editor.focus();
