// OUMUA Studio. Talks to the platform API for projects, files, runs and the AI assistant, and to the
// language-service worker (real compiler) for editor intelligence. No compilation or execution happens here.
import { api, dialog, esc, toast, keyLabel } from "/ds/oumua-ui.js";
import { devicePanel } from "/ds/bench.js";
import { BuiltinEditor, lineDiff, loadMonaco, registerMonacoLanguage, renderMd } from "/studio/editor.js";
import { CodeMirrorAdapter, loadCodeMirror } from "/studio/codemirror-adapter.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");
const LS_KEY = "oumua.studio.v1";
const prefs = Object.assign({ fontSize: 14, autosave: true, sideW: 240, bottomH: 220, aiW: 340, side: "explorer", sideOpen: true, bottomOpen: true, aiOpen: false, recent: [], editor: "auto" }, JSON.parse(localStorage.getItem(LS_KEY) || "{}"));
const savePrefs = () => localStorage.setItem(LS_KEY, JSON.stringify(prefs));

const S = {
  user: null, project: null, files: new Map(), open: [], active: null, diags: {}, bps: new Map(),
  run: null, es: null, paused: null, selectedFrame: 0, editor: null, monaco: null, entry: "src/main.oum",
};

// ------------------------------------------------------------------ language service client
class Ls {
  constructor() {
    this.seq = 0; this.pending = new Map();
    this.ready = new Promise((r) => { this.markReady = r; });
    this.w = new Worker("/studio/ls-worker.js", { type: "module" });
    this.w.onmessage = (e) => {
      if (e.data.ready) return this.markReady();
      const p = this.pending.get(e.data.id); if (!p) return;
      this.pending.delete(e.data.id);
      e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result);
    };
    this.w.onerror = (e) => console.error("language service failed to start", e);
  }
  async call(method, args = [], params) { await this.ready; const id = ++this.seq; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.w.postMessage({ id, method, params: params ?? { args } }); }); }
}
const ls = new Ls();
window.__oumuaLs = ls; // for diagnostics in the browser console

// ------------------------------------------------------------------ views
function show(view) {
  app.dataset.view = view;
  for (const id of ["loading", "auth", "dashboard", "workspace"]) $("#" + id).classList.toggle("o-hidden", id !== view);
  $("#accountBtn").textContent = S.user ? S.user.username : "Account";
  renderCrumbs();
}
function renderCrumbs() {
  const c = $("#crumbs");
  c.innerHTML = S.project ? `<a href="/studio/" data-cmd="dashboard">Projects</a> / <span>${esc(S.project.name)}</span>` : "";
}

async function boot() {
  try { S.user = (await api("/api/auth/me")).user; } catch { S.user = null; }
  if (!S.user) return showAuth();
  if (S.user.local) {
    // Studio Desktop: projects are folders on this computer (see web/studio/desktop.js).
    const { initDesktop } = await import("/studio/desktop.js");
    await initDesktop({ S, openProject, showDashboard, saveAll, setBottomTab, openSide, addCommands: (cs) => COMMANDS.push(...cs), removeCommands: (ids) => { for (const id of ids) { const i = COMMANDS.findIndex((c) => c.id === id); if (i >= 0) COMMANDS.splice(i, 1); } }, onSide: (f) => sideListeners.push(f), onAi: (ai) => { S.ai = ai; if (S.project) { applyLayout(); refreshAiStatus(); } }, reopen: async () => { if (S.project) await openProject(S.project.id); } }).catch((e) => toast(`Desktop features unavailable: ${e.message}`, "error"));
  }
  const id = new URLSearchParams(location.search).get("project");
  if (id) return openProject(id);
  return showDashboard();
}

// ------------------------------------------------------------------ auth
let authMode = "login";
function showAuth() {
  show("auth");
  $$("[data-authtab]").forEach((t) => t.onclick = () => {
    authMode = t.dataset.authtab;
    $$("[data-authtab]").forEach((x) => x.setAttribute("aria-selected", String(x === t)));
    $$(".register-only").forEach((x) => x.classList.toggle("o-hidden", authMode !== "register"));
    $("#loginLabel").textContent = authMode === "register" ? "Username" : "Email or username";
    $("[data-testid=auth-submit]").textContent = authMode === "register" ? "Create account" : "Sign in";
  });
  $("#authForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    $("#authError").textContent = "";
    try {
      const r = authMode === "register"
        ? await api("/api/auth/register", { method: "POST", body: { email: f.get("email"), username: f.get("login"), password: f.get("password") } })
        : await api("/api/auth/login", { method: "POST", body: { login: f.get("login"), password: f.get("password") } });
      S.user = r.user;
      if (authMode === "register") toast("Account created. Check your email to verify it.", "success");
      boot();
    } catch (err) { $("#authError").textContent = err.message; }
  };
}

// ------------------------------------------------------------------ dashboard
async function showDashboard() {
  S.project = null; history.replaceState(null, "", "/studio/");
  show("dashboard");
  const list = $("#projectList");
  list.innerHTML = `<div class="o-skeleton" style="height:96px"></div><div class="o-skeleton" style="height:96px"></div>`;
  try {
    const { projects } = await api("/api/projects");
    const recent = new Map(prefs.recent.map((r, i) => [r, i]));
    projects.sort((a, b) => (recent.get(a.id) ?? 999) - (recent.get(b.id) ?? 999));
    list.innerHTML = projects.length ? projects.map((p) => `<article class="o-card o-card--interactive st-proj" tabindex="0" data-open="${p.id}" data-testid="project-card">
        <div class="o-row"><h3 class="o-grow">${esc(p.name)}</h3><span class="o-badge">${esc(p.visibility)}</span></div>
        <p>${esc(p.owner.kind === "org" ? p.owner.name + " / " : "")}${esc(p.slug)}${recent.has(p.id) ? " · recent" : ""}</p>
        <p>${esc(p.description || "")}</p></article>`).join("")
      : `<div class="o-card o-empty" style="grid-column:1/-1"><h3>No projects yet</h3><p>Create your first OUMUA project from a template.</p><button class="o-btn o-btn--primary" data-cmd="newProject">New project</button></div>`;
    $$("[data-open]").forEach((el) => { el.onclick = () => openProject(el.dataset.open); el.onkeydown = (e) => { if (e.key === "Enter") openProject(el.dataset.open); }; });
  } catch (e) { list.innerHTML = `<div class="o-alert o-alert--error">${esc(e.message)}</div>`; }
}

async function newProjectDialog() {
  const { templates } = await api("/api/templates");
  const form = document.createElement("form");
  form.className = "o-stack";
  form.innerHTML = `<label class="o-field"><span class="o-label">Name</span><input class="o-input" name="name" required maxlength="80" data-testid="project-name"></label>
    <label class="o-field"><span class="o-label">Template</span><select class="o-select" name="template">${templates.map((t) => `<option value="${t.id}">${esc(t.id)} — ${esc(t.description)}</option>`).join("")}</select></label>
    ${S.user?.local ? "" : `<label class="o-field"><span class="o-label">Visibility</span><select class="o-select" name="visibility"><option value="private">Private</option><option value="unlisted">Unlisted (anyone with the link can view)</option><option value="public">Public</option></select></label>`}`;
  form.onsubmit = (e) => { e.preventDefault(); form.closest(".o-dialog").close("create"); };
  const r = await dialog("New project", form, { actions: [{ label: "Cancel", value: null }, { label: "Create", value: "create", primary: true }] });
  if (r !== "create") return;
  const f = new FormData(form);
  try {
    const { project } = await api("/api/projects", { method: "POST", body: { name: f.get("name"), template: f.get("template"), visibility: f.get("visibility") ?? undefined } });
    toast(`Created ${project.name}`, "success");
    openProject(project.id);
  } catch (e) { toast(e.message, "error"); }
}

async function importProjectDialog() {
  const box = document.createElement("div");
  box.className = "o-stack";
  box.innerHTML = `<p class="o-muted">Choose an OUMUA project export (.json) downloaded from Studio.</p><input type="file" accept=".json,application/json" class="o-input">`;
  const r = await dialog("Import project", box, { actions: [{ label: "Cancel", value: null }, { label: "Import", value: "ok", primary: true }] });
  const file = box.querySelector("input").files[0];
  if (r !== "ok" || !file) return;
  try {
    const data = JSON.parse(await file.text());
    const { project } = await api("/api/projects/import", { method: "POST", body: data });
    openProject(project.id);
  } catch (e) { toast(`Import failed: ${e.message}`, "error"); }
}

// ------------------------------------------------------------------ workspace
async function openProject(id) {
  show("loading");
  try {
    const { project, files } = await api(`/api/projects/${id}`);
    S.project = project; S.files.clear(); S.open = []; S.active = null; S.diags = {};
    const contents = await Promise.all(files.map((f) => api(`/api/projects/${id}/files/${encodePath(f.path)}`)));
    for (const f of contents) S.files.set(f.path, { content: f.content, saved: f.content });
    S.entry = /entry\s*=\s*"([^"]+)"/.exec(S.files.get("oumua.toml")?.content ?? "")?.[1] ?? (S.files.has("src/main.oum") ? "src/main.oum" : [...S.files.keys()].find((p) => p.endsWith(".oum")));
    S.bps = new Map(Object.entries(JSON.parse(localStorage.getItem(`oumua.bps.${id}`) || "{}")).map(([k, v]) => [k, new Set(v)]));
    prefs.recent = [id, ...prefs.recent.filter((x) => x !== id)].slice(0, 12); savePrefs();
    history.replaceState(null, "", `/studio/?project=${id}`);
    show("workspace");
    applyLayout();
    await ls.call("load", [], { files: Object.fromEntries([...S.files].map(([p, f]) => [p, f.content])), entry: S.entry });
    await loadPackageSources();
    renderTree();
    await ensureEditor();
    if (S.entry && S.files.has(S.entry)) openFile(S.entry);
    refreshDiagnostics();
    if (project.access === "read") toast("You have read-only access. Fork the project to make changes.", "warning");
  } catch (e) { toast(e.message, "error"); showDashboard(); }
}
const encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");

/** Gives the language service the sources of the project's locked packages (they are not shown in the tree). */
async function loadPackageSources() {
  if (!/^\s*\[dependencies\]\s*\n\s*[a-z]/m.test(S.files.get("oumua.toml")?.content ?? "")) return;
  try { const { files } = await api(`/api/projects/${S.project.id}/package-files`); for (const [p, c] of Object.entries(files)) await ls.call("setFile", [], { path: p, content: c }); }
  catch (e) { toast(`Packages: ${e.message}`, "warning"); }
}
async function reloadProjectFiles(paths) {
  for (const p of paths) { const f = await api(`/api/projects/${S.project.id}/files/${encodePath(p)}`); S.files.set(p, { content: f.content, saved: f.content }); await ls.call("setFile", [], { path: p, content: f.content }); }
  if (paths.includes(S.active)) S.editor.value = S.files.get(S.active).content;
  renderTree(); await loadPackageSources(); refreshDiagnostics();
}
async function addPackageDialog() {
  const box = document.createElement("div");
  box.innerHTML = `<div class="o-stack"><label class="o-field"><span class="o-label">Package name</span><input class="o-input" name="pkg" placeholder="jsonkit" data-testid="pkg-name"></label><label class="o-field"><span class="o-label">Version range (optional)</span><input class="o-input" name="range" placeholder="latest, e.g. ^1.2.0"></label><p class="o-help">Browse packages on the <a href="/marketplace/" target="_blank">Marketplace</a>. Packages never run install scripts.</p></div>`;
  if (await dialog("Add package", box, { actions: [{ label: "Cancel", value: null }, { label: "Add", value: "ok", primary: true }] }) !== "ok") return;
  try {
    await saveAll();
    const r = await api(`/api/projects/${S.project.id}/dependencies`, { method: "POST", body: { name: box.querySelector("[name=pkg]").value.trim(), range: box.querySelector("[name=range]").value.trim() || undefined } });
    await reloadProjectFiles(["oumua.toml", "oumua.lock"]);
    toast(`Added ${box.querySelector("[name=pkg]").value.trim()} ${r.range}`, "success");
  } catch (e) { toast(e.message, "error"); }
}
async function packagesDialog() {
  const { dependencies, locked } = await api(`/api/projects/${S.project.id}/dependencies`);
  const box = document.createElement("div");
  box.innerHTML = Object.keys(locked).length ? `<table class="o-table"><thead><tr><th>Package</th><th>Range</th><th>Locked</th><th></th></tr></thead><tbody>${Object.entries(locked).map(([n, e]) => `<tr><td><a href="/marketplace/#/item/${encodeURIComponent(n)}" target="_blank">${esc(n)}</a></td><td>${esc(dependencies[n] ?? "(transitive)")}</td><td>${esc(e.version)}</td><td>${dependencies[n] ? `<button class="o-btn o-btn--sm" data-rm="${esc(n)}">Remove</button>` : ""}</td></tr>`).join("")}</tbody></table>` : `<p class="o-muted">No packages yet.</p>`;
  box.querySelectorAll("[data-rm]").forEach((b) => { b.onclick = async () => { try { await saveAll(); await api(`/api/projects/${S.project.id}/dependencies/${b.dataset.rm}`, { method: "DELETE" }); box.closest(".o-dialog")?.close?.(null); await reloadProjectFiles(["oumua.toml", "oumua.lock"]); toast(`Removed ${b.dataset.rm}`, "success"); } catch (e) { toast(e.message, "error"); } }; });
  await dialog("Packages", box, { actions: [{ label: "Add package", value: "add" }, { label: "Close", value: null, primary: true }] }).then((v) => v === "add" && addPackageDialog());
}

function renderTree() {
  const paths = [...S.files.keys()].sort((a, b) => { const da = a.split("/").length, db = b.split("/").length; return a.split("/")[0] === b.split("/")[0] ? a.localeCompare(b) : a.localeCompare(b); });
  const seen = new Set();
  let html = "";
  for (const p of paths) {
    const parts = p.split("/");
    for (let i = 0; i < parts.length - 1; i++) {
      const dir = parts.slice(0, i + 1).join("/");
      if (!seen.has(dir)) { seen.add(dir); html += `<div class="st-item" style="padding-left:${10 + i * 12}px" role="treeitem" aria-expanded="true"><span>▾</span><span class="o-muted">${esc(parts[i])}</span><button class="o-btn o-btn--ghost o-btn--icon o-btn--sm st-del" data-delfile="${esc(dir)}" aria-label="Delete folder ${esc(dir)}">✕</button></div>`; }
    }
    const errs = (S.diags[p] ?? []).filter((d) => d.severity === "error").length;
    html += `<div class="st-item" role="treeitem" tabindex="0" data-file="${esc(p)}" aria-selected="${S.active === p}" style="padding-left:${10 + (parts.length - 1) * 12}px"><span>${p.endsWith(".oum") ? "◆" : "·"}</span><span class="o-grow">${esc(parts[parts.length - 1])}</span>${errs ? `<span class="o-badge o-badge--danger">${errs}</span>` : ""}${S.files.get(p).content !== S.files.get(p).saved ? "<span>●</span>" : ""}<button class="o-btn o-btn--ghost o-btn--icon o-btn--sm st-del" data-delfile="${esc(p)}" aria-label="Delete ${esc(p)}">✕</button></div>`;
  }
  $("#tree").innerHTML = html;
  $$("#tree [data-file]").forEach((el) => { el.onclick = (e) => { if (!e.target.closest("[data-delfile]")) openFile(el.dataset.file); }; el.ondblclick = () => renameFile(el.dataset.file); el.onkeydown = (e) => { if (e.key === "Enter") openFile(el.dataset.file); if (e.key === "F2") renameFile(el.dataset.file); }; });
  $$("#tree [data-delfile]").forEach((el) => el.onclick = (e) => { e.stopPropagation(); deleteFile(el.dataset.delfile); });
}

async function ensureEditor() {
  if (S.editor) return;
  const host = $("#editorHost");
  host.innerHTML = "";
  const monaco = prefs.editor === "auto" || prefs.editor === "monaco" ? await loadMonaco() : null;
  const CM = !monaco && prefs.editor !== "builtin" ? await loadCodeMirror() : null;
  const provider = {
    completions: async (l, c) => { await syncActive(); return ls.call("completions", [S.active, l, c]); },
    signatureHelp: async (l, c) => { await syncActive(); return ls.call("signatureHelp", [S.active, l, c]); },
    hover: async (l, c) => { await syncActive(); return ls.call("hover", [S.active, l, c]); },
    definition: () => goToDefinition(),
  };
  if (!monaco && CM) {
    S.editor = new CodeMirrorAdapter(CM, host, { fontSize: prefs.fontSize, onChange: (v) => onEdit(v), onCursor: (c) => { $("#sbCursor").textContent = `Ln ${c.line}, Col ${c.col}`; }, onGutterClick: (ln) => toggleBreakpoint(S.active, ln), provider });
    $("#sbEditor").textContent = "Editor: CodeMirror";
  } else if (monaco) {
    S.monaco = monaco;
    registerMonacoLanguage(monaco, ls, () => S.active);
    S.editor = new MonacoAdapter(monaco, host);
    $("#sbEditor").textContent = "Editor: Monaco";
  } else {
    S.editor = new BuiltinEditor(host, {
      fontSize: prefs.fontSize,
      onChange: (v) => onEdit(v),
      onCursor: (c) => { $("#sbCursor").textContent = `Ln ${c.line}, Col ${c.col}`; },
      onGutterClick: (ln) => toggleBreakpoint(S.active, ln),
      provider: {
        completions: async (l, c) => { await syncActive(); return ls.call("completions", [S.active, l, c]); },
        signatureHelp: async (l, c) => { await syncActive(); return ls.call("signatureHelp", [S.active, l, c]); },
        hover: async (l, c) => { await syncActive(); return ls.call("hover", [S.active, l, c]); },
        definition: () => goToDefinition(),
      },
    });
    $("#sbEditor").textContent = "Editor: built-in";
  }
}

/** Monaco wrapper exposing the same surface Studio uses with the built-in editor. */
class MonacoAdapter {
  constructor(monaco, host) {
    this.monaco = monaco;
    this.ed = monaco.editor.create(host, { language: "oumua", theme: "oumua-dark", automaticLayout: true, fontSize: prefs.fontSize, minimap: { enabled: false }, glyphMargin: true, fontFamily: "JetBrains Mono, monospace" });
    this.deco = [];
    this.ed.onDidChangeModelContent(() => onEdit(this.ed.getValue()));
    this.ed.onDidChangeCursorPosition((e) => { $("#sbCursor").textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`; });
    this.ed.onMouseDown((e) => { if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || e.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS) toggleBreakpoint(S.active, e.target.position.lineNumber); });
  }
  get value() { return this.ed.getValue(); }
  set value(v) { this.ed.setValue(v); }
  focus() { this.ed.focus(); }
  cursor() { const p = this.ed.getPosition(); return { line: p.lineNumber, col: p.column }; }
  selectionText() { return this.ed.getModel().getValueInRange(this.ed.getSelection()); }
  reveal(line, col) { this.ed.revealLineInCenter(line); this.ed.setPosition({ lineNumber: line, column: col }); this.ed.focus(); }
  setDiagnostics(ds) { this.monaco.editor.setModelMarkers(this.ed.getModel(), "oumua", ds.map((d) => ({ startLineNumber: d.range.line, startColumn: d.range.col, endLineNumber: d.range.endLine, endColumn: d.range.endCol, message: `${d.message}${d.hint ? `\nhint: ${d.hint}` : ""}`, code: d.code, severity: d.severity === "error" ? 8 : 4 }))); }
  setBreakpoints(lines) { this.bpDeco = this.ed.deltaDecorations(this.bpDeco ?? [], lines.map((l) => ({ range: new this.monaco.Range(l, 1, l, 1), options: { glyphMarginClassName: "ed-ln--bp" } }))); }
  setExecLine(n) { this.deco = this.ed.deltaDecorations(this.deco, n ? [{ range: new this.monaco.Range(n, 1, n, 1), options: { isWholeLine: true, className: "ed-line--exec" } }] : []); if (n) this.ed.revealLineInCenter(n); }
  replaceRange() { /* not used with Monaco */ }
}

function openFile(path) {
  if (!S.files.has(path)) return;
  if (!S.open.includes(path)) S.open.push(path);
  S.active = path;
  S.editor.value = S.files.get(path).content;
  S.editor.setDiagnostics(S.diags[path] ?? []);
  S.editor.setBreakpoints([...(S.bps.get(path) ?? [])]);
  S.editor.setExecLine(S.paused && S.paused.frames[S.selectedFrame]?.file === path ? S.paused.frames[S.selectedFrame].line : 0);
  $("#sbLang").textContent = path.endsWith(".oum") ? "OUMUA" : path.split(".").pop().toUpperCase();
  renderTabs(); renderTree(); refreshOutline();
  S.editor.focus();
}

function renderTabs() {
  $("#tabs").innerHTML = S.open.map((p) => `<button class="st-tab" role="tab" aria-selected="${p === S.active}" data-tab="${esc(p)}">${esc(p.split("/").pop())}${S.files.get(p)?.content !== S.files.get(p)?.saved ? '<span class="dirty" aria-label="unsaved"></span>' : ""}<span class="x" data-close="${esc(p)}" aria-label="Close">✕</span></button>`).join("");
  $$("[data-tab]").forEach((t) => t.onclick = (e) => { if (e.target.dataset.close) closeTab(e.target.dataset.close); else openFile(t.dataset.tab); });
}
async function closeTab(p) {
  const f = S.files.get(p);
  if (f && f.content !== f.saved) {
    const r = await dialog("Unsaved changes", Object.assign(document.createElement("p"), { textContent: `Save changes to ${p}?` }), { actions: [{ label: "Cancel", value: null }, { label: "Discard", value: "discard", danger: true }, { label: "Save", value: "save", primary: true }] });
    if (!r) return;
    if (r === "save") await saveFile(p); else { f.content = f.saved; await ls.call("setFile", [], { path: p, content: f.saved }); }
  }
  S.open = S.open.filter((x) => x !== p);
  if (S.active === p) { S.active = null; if (S.open.length) openFile(S.open[S.open.length - 1]); else { S.editor.value = ""; renderTabs(); } }
  else renderTabs();
}

let diagTimer, saveTimer, lsSynced = new Map();
/** Sends the active file's current text to the language service if it changed since the last sync. */
async function syncActive() {
  if (!S.active) return;
  const content = S.files.get(S.active)?.content;
  if (lsSynced.get(S.active) === content) return;
  lsSynced.set(S.active, content);
  await ls.call("setFile", [], { path: S.active, content });
}
function onEdit(v) {
  if (!S.active) return;
  const f = S.files.get(S.active);
  const wasDirty = f.content !== f.saved;
  f.content = v;
  if (wasDirty !== (f.content !== f.saved)) { renderTabs(); renderTree(); }
  clearTimeout(diagTimer);
  diagTimer = setTimeout(async () => { await syncActive(); refreshDiagnostics(); refreshOutline(); }, 250);
  if (prefs.autosave) { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveAll(true), 1500); }
}

async function saveFile(p) {
  const f = S.files.get(p);
  if (!f || f.content === f.saved) return;
  if (S.project.access === "read") throw new Error("read-only project");
  await api(`/api/projects/${S.project.id}/files/${encodePath(p)}`, { method: "PUT", body: { content: f.content } });
  f.saved = f.content;
}
async function saveAll(quiet) {
  try { for (const p of S.files.keys()) await saveFile(p); renderTabs(); renderTree(); if (!quiet) toast("Saved", "success", 1500); }
  catch (e) { toast(`Save failed: ${e.message}`, "error"); throw e; }
}

async function refreshDiagnostics() {
  S.diags = await ls.call("diagnostics");
  const all = Object.entries(S.diags).flatMap(([file, ds]) => ds.map((d) => ({ ...d, file })));
  $("#problemCount").textContent = String(all.length);
  $("#problems").innerHTML = all.length ? all.map((d, i) => `<button class="st-item" data-prob="${i}"><span class="o-badge o-badge--${d.severity === "error" ? "danger" : "warning"}">${d.code}</span><span class="o-grow">${esc(d.message)}${d.hint ? ` <span class="o-muted">— ${esc(d.hint)}</span>` : ""}</span><span class="o-muted">${esc(d.file)}:${d.range.line}:${d.range.col}</span></button>`).join("") : `<div class="o-empty"><p>No problems detected.</p></div>`;
  $$("[data-prob]").forEach((b) => b.onclick = () => { const d = all[Number(b.dataset.prob)]; goTo(d.file, d.range.line, d.range.col); });
  if (S.active) S.editor.setDiagnostics(S.diags[S.active] ?? []);
  renderTree();
}

async function refreshOutline() {
  if (!S.active?.endsWith(".oum")) { $("#outline").innerHTML = ""; return; }
  const syms = await ls.call("symbols", [S.active]);
  const row = (s, depth) => `<button class="st-item" style="padding-left:${10 + depth * 14}px" data-sym="${s.range.line}"><span class="o-badge">${esc(s.kind)}</span>${esc(s.name)}</button>` + (s.children ?? []).map((c) => row(c, depth + 1)).join("");
  $("#outline").innerHTML = syms.map((s) => row(s, 0)).join("") || `<div class="o-empty"><p>No symbols</p></div>`;
  $$("[data-sym]").forEach((b) => b.onclick = () => S.editor.reveal(Number(b.dataset.sym), 1));
}

function goTo(file, line, col) { if (S.active !== file) openFile(file); S.editor.reveal(line, col); }
async function goToDefinition() {
  if (!S.active) return;
  await syncActive();
  const c = S.editor.cursor();
  const d = await ls.call("definition", [S.active, c.line, c.col]);
  if (d) goTo(d.file, d.range.line, d.range.col); else toast("No definition found here", "info", 1800);
}
async function findReferences() {
  const c = S.editor.cursor();
  const refs = await ls.call("references", [S.active, c.line, c.col]);
  setBottomTab("problems");
  $("#problems").innerHTML = `<div class="st-subhead">${refs.length} reference(s)</div>` + refs.map((r, i) => `<button class="st-item" data-ref="${i}"><span class="o-grow">${esc(lineText(r.file, r.range.line).trim())}</span><span class="o-muted">${esc(r.file)}:${r.range.line}</span></button>`).join("");
  $$("[data-ref]").forEach((b) => b.onclick = () => { const r = refs[Number(b.dataset.ref)]; goTo(r.file, r.range.line, r.range.col); });
}
const lineText = (file, line) => (S.files.get(file)?.content.split("\n")[line - 1] ?? "");

async function renameSymbol() {
  const c = S.editor.cursor();
  const input = Object.assign(document.createElement("input"), { className: "o-input", placeholder: "New name" });
  const r = await dialog("Rename symbol", input, { actions: [{ label: "Cancel", value: null }, { label: "Rename", value: "ok", primary: true }] });
  if (r !== "ok" || !input.value) return;
  const res = await ls.call("rename", [S.active, c.line, c.col, input.value.trim()]);
  if (res.error) return toast(res.error, "error");
  for (const [file, edits] of Object.entries(res.edits)) {
    const lines = S.files.get(file).content.split("\n");
    for (const e of [...edits].sort((a, b) => b.range.line - a.range.line || b.range.col - a.range.col)) {
      const l = lines[e.range.line - 1];
      lines[e.range.line - 1] = l.slice(0, e.range.col - 1) + e.newText + l.slice(e.range.endCol - 1);
    }
    S.files.get(file).content = lines.join("\n");
    await ls.call("setFile", [], { path: file, content: S.files.get(file).content });
  }
  openFile(S.active); refreshDiagnostics();
  toast(`Renamed in ${Object.keys(res.edits).length} file(s)`, "success");
}

async function formatDocument() {
  if (!S.active?.endsWith(".oum")) return;
  await ls.call("setFile", [], { path: S.active, content: S.files.get(S.active).content });
  const r = await ls.call("format", [S.active]);
  if (!r.ok) return toast(`Cannot format: ${r.errors[0]}`, "error");
  const c = S.editor.cursor();
  S.editor.value = r.text; onEdit(r.text); S.editor.reveal(c.line, c.col);
}

async function newFile() {
  const input = Object.assign(document.createElement("input"), { className: "o-input", placeholder: "src/utils.oum  (folders are created automatically)", value: "src/" });
  input.dataset.testid = "new-file-path";
  const r = await dialog("New file", input, { actions: [{ label: "Cancel", value: null }, { label: "Create", value: "ok", primary: true }] });
  const p = input.value.trim().replace(/^\/+/, "");
  if (r !== "ok" || !p) return;
  if (S.files.has(p)) return toast("That file already exists", "warning");
  try {
    await api(`/api/projects/${S.project.id}/files/${encodePath(p)}`, { method: "PUT", body: { content: "" } });
    S.files.set(p, { content: "", saved: "" });
    await ls.call("setFile", [], { path: p, content: "" });
    renderTree(); openFile(p);
  } catch (e) { toast(e.message, "error"); }
}
async function deleteFile(p) {
  const r = await dialog("Delete", Object.assign(document.createElement("p"), { textContent: `Delete ${p}? This cannot be undone.` }), { actions: [{ label: "Cancel", value: null }, { label: "Delete", value: "ok", danger: true }] });
  if (r !== "ok") return;
  try {
    await api(`/api/projects/${S.project.id}/files/${encodePath(p)}`, { method: "DELETE" });
    for (const k of [...S.files.keys()]) if (k === p || k.startsWith(p + "/")) { S.files.delete(k); S.open = S.open.filter((x) => x !== k); await ls.call("deleteFile", [], { path: k }); if (S.active === k) S.active = null; }
    renderTree(); renderTabs(); refreshDiagnostics();
    if (!S.active && S.open.length) openFile(S.open[0]);
  } catch (e) { toast(e.message, "error"); }
}
async function renameFile(p) {
  const input = Object.assign(document.createElement("input"), { className: "o-input", value: p });
  const r = await dialog("Rename file", input, { actions: [{ label: "Cancel", value: null }, { label: "Rename", value: "ok", primary: true }] });
  const to = input.value.trim();
  if (r !== "ok" || !to || to === p) return;
  try {
    await saveFile(p);
    await api(`/api/projects/${S.project.id}/rename-file`, { method: "POST", body: { from: p, to } });
    S.files.set(to, S.files.get(p)); S.files.delete(p);
    S.open = S.open.map((x) => (x === p ? to : x)); if (S.active === p) S.active = to;
    await ls.call("deleteFile", [], { path: p }); await ls.call("setFile", [], { path: to, content: S.files.get(to).content });
    renderTree(); renderTabs(); refreshDiagnostics();
  } catch (e) { toast(e.message, "error"); }
}

// ------------------------------------------------------------------ runs, debugger, profiler
function out(text, cls) {
  const o = $("#output");
  const span = document.createElement("span");
  if (cls) span.className = cls;
  span.textContent = text;
  o.append(span);
  o.scrollTop = o.scrollHeight;
}
function outTrace(trace) {
  for (const t of trace) {
    const m = /\((.+):(\d+)\)$/.exec(t);
    const line = document.createElement("span");
    line.className = "err";
    if (m && S.files.has(m[1])) { const a = document.createElement("a"); a.textContent = `    ${t}\n`; a.onclick = () => goTo(m[1], Number(m[2]), 1); line.append(a); }
    else line.textContent = `    ${t}\n`;
    $("#output").append(line);
  }
}
function setRunning(on, label = "") {
  $("[data-cmd=stop]").disabled = !on;
  $$("#runActions [data-cmd]:not([data-cmd=stop])").forEach((b) => b.disabled = on);
  $("#runStatus").textContent = label;
}

async function startRun(mode) {
  if (!S.project || S.run) return;
  try { if (S.project.access !== "read") await saveAll(true); } catch { return; }
  setBottomTab(mode === "profile" ? "profiler" : mode === "test" ? "tests" : "output");
  if (mode !== "profile") { $("#output").textContent = ""; }
  out(`▸ oumua ${mode}${mode === "run" || mode === "debug" ? ` ${S.entry}` : ""}\n`, "sys");
  const body = { projectId: S.project.id, mode };
  if (mode === "debug") { body.breakpoints = [...S.bps].flatMap(([file, ls2]) => [...ls2].map((line) => ({ file, line }))); openSide("debugger"); }
  let started;
  try { started = await api("/api/runs", { method: "POST", body }); }
  catch (e) { out(`${e.message}\n`, "err"); return; }
  document.querySelector(".o-bench")?.remove();
  S.run = { id: started.runId, mode };
  setRunning(true, mode === "debug" ? "debugging…" : "running…");
  if (mode === "test") $("#tests").innerHTML = "";
  const es = new EventSource(`/api/runs/${started.runId}/events`);
  S.es = es;
  es.onmessage = (m) => onRunEvent(JSON.parse(m.data));
  es.onerror = () => { if (S.run?.id === started.runId && S.es === es) { es.close(); finishRun({ t: "exit", code: -1, killed: "connection to the runner was lost" }); } };
}

function onRunEvent(e) {
  switch (e.t) {
    case "compiled":
      if (!e.ok) {
        out(`✖ compilation failed (${e.diagnostics.length} error${e.diagnostics.length === 1 ? "" : "s"})\n`, "err");
        for (const d of e.diagnostics) { const a = document.createElement("a"); a.className = "err"; a.textContent = `  ${d.file}:${d.line}:${d.col} error[${d.code}]: ${d.message}\n`; a.onclick = () => goTo(d.file, d.line, d.col); $("#output").append(a); }
      } else out(`compiled in ${e.ms} ms\n`, "sys");
      break;
    case "out": out(e.s); break;
    case "err": out(e.s, "err"); break;
    case "panic":
      out(`\npanic: ${e.message}\n`, "err"); outTrace(e.trace ?? []);
      if (e.inspect) { S.paused = e.inspect; S.selectedFrame = 0; renderDebug(); }
      break;
    case "test": {
      const row = document.createElement("div");
      row.className = "st-item";
      row.innerHTML = `<span class="o-badge o-badge--${e.ok ? "success" : "danger"}">${e.ok ? "pass" : "fail"}</span><span class="o-grow">${esc(e.name)}${e.ok ? "" : ` <span class="o-muted">— ${esc(e.message)}</span>`}</span><span class="o-muted">${esc(e.file)}${e.ms !== undefined ? ` · ${e.ms} ms` : ""}</span>`;
      $("#tests").append(row);
      break;
    }
    case "profile": renderProfile(e.report); break;
    case "device": onDevice(e); break;
    case "ask": askApproval(e); break;
    case "answered": S.asks?.get(e.id)?.(e.yes); break;
    case "ai": S.run && (S.run.ai = e); break;
    case "pause": S.paused = e.info; S.selectedFrame = 0; renderDebug(); $("#runStatus").textContent = `paused (${e.info.reason})`; break;
    case "breakpoint": if (e.line === null) toast(`No code at ${e.file}:${e.requested}`, "warning"); break;
    case "exit": finishRun(e); break;
  }
}

/** The program uses `device`: show its inputs as sliders and its outputs as meters, above the output. */
function onDevice(e) {
  if (e.k === "send") return out(`${e.name}: ${e.text}\n`, "sys");
  if (!S.run.bench) {
    const id = S.run.id, waiting = new Map(); let busy = false;
    const push = async () => { if (busy) return; busy = true; while (waiting.size && S.run?.id === id) { const [name, body] = waiting.entries().next().value; waiting.delete(name); try { await api(`/api/runs/${id}/device`, { method: "POST", body: { name, ...body } }); } catch { break; } } busy = false; }; // only the newest value of each slider matters
    S.run.bench = devicePanel({ set: (name, value) => { waiting.set(name, { value }); push(); }, text: (name, text) => { api(`/api/runs/${id}/device`, { method: "POST", body: { name, text } }).catch((x) => toast(x.message, "error")); } });
    S.run.bench.el.dataset.bpanel = "output"; setBottomTab("output"); $("#output").before(S.run.bench.el);
  }
  S.run.bench.on(e);
}
/** An agent wants to use a tool that needs a person's yes. The program waits here. */
function askApproval(e) {
  setBottomTab("output"); $("#runStatus").textContent = "waiting for you";
  const runId = S.run.id, d = document.createElement("div"); d.className = "st-ask"; d.dataset.testid = "ask"; d.setAttribute("role", "group"); d.setAttribute("aria-label", "Approval needed");
  d.innerHTML = `<b>Allow this?</b><p>The AI agent <b>${esc(e.agent)}</b> wants to use <b>${esc(e.tool)}</b>:</p><code>${esc(e.tool)}(${esc(JSON.stringify(e.input))})</code><div class="o-row"><button class="o-btn o-btn--primary" data-yes>Allow</button><button class="o-btn" data-no>Deny</button></div>`;
  const settle = (yes) => { d.classList.add("done"); d.querySelector(".o-row").innerHTML = `<span class="o-muted">${yes === null ? "The run ended before you answered." : yes ? "You allowed it." : "You denied it."}</span>`; S.asks.delete(e.id); if (S.run) $("#runStatus").textContent = "running…"; };
  (S.asks ??= new Map()).set(e.id, settle);
  const answer = async (yes) => { d.querySelectorAll("button").forEach((b) => (b.disabled = true)); try { await api(`/api/runs/${runId}/answer`, { method: "POST", body: { id: e.id, yes } }); } catch (x) { toast(x.message, "error"); } };
  d.querySelector("[data-yes]").onclick = () => answer(true); d.querySelector("[data-no]").onclick = () => answer(false);
  $("#output").append(d); $("#output").scrollTop = $("#output").scrollHeight; d.querySelector("[data-no]").focus();
}
/** Says where the AI answers came from, so sample answers never pass for real ones. */
function aiNote(a) {
  if (!a) return;
  if (!a.sample) return out(`\nAI: ${a.calls} call${a.calls === 1 ? "" : "s"} to ${S.ai?.model ?? "your model"}, ${a.tokens.toLocaleString()} tokens\n`, "sys");
  const p = document.createElement("span"); p.className = "sys"; p.textContent = "\nThese AI answers are made-up samples. ";
  if (S.ai && S.run?.mode !== "test") { const l = document.createElement("a"); l.dataset.cmd = "connectAi"; l.textContent = "Connect AI"; l.setAttribute("role", "button"); l.tabIndex = 0; p.append(l, " to get real ones.\n"); } else p.append("\n");
  $("#output").append(p);
}

function finishRun(e) {
  if (!S.run) return;
  for (const f of [...(S.asks?.values() ?? [])]) f(null);
  S.run.bench?.end();
  aiNote(S.run.ai);
  const mode = S.run.mode;
  S.es?.close(); S.es = null; S.run = null;
  if (e.killed) out(`\n■ ${e.killed}\n`, "err");
  else if (mode === "test") out(`\n${e.failed ? "✖" : "✔"} ${e.tests - e.failed} passed, ${e.failed} failed\n`, e.failed ? "err" : "ok");
  else out(`\n${e.code === 0 ? "✔ finished" : `✖ exited with code ${e.code}`}\n`, e.code === 0 ? "ok" : "err");
  setRunning(false, "");
  if (S.paused && !S.paused.panic) { S.paused = null; renderDebug(); }
}

async function stopRun() { if (S.run) await api(`/api/runs/${S.run.id}/stop`, { method: "POST" }).catch(() => {}); }
async function debugCmd(mode) {
  if (!S.run || S.run.mode !== "debug" || !S.paused) return;
  S.paused = null; renderDebug(); $("#runStatus").textContent = "running…";
  await api(`/api/runs/${S.run.id}/debug`, { method: "POST", body: { cmd: "resume", mode } }).catch((e) => toast(e.message, "error"));
}

function toggleBreakpoint(file, line) {
  if (!file) return;
  const set = S.bps.get(file) ?? new Set();
  set.has(line) ? set.delete(line) : set.add(line);
  S.bps.set(file, set);
  localStorage.setItem(`oumua.bps.${S.project.id}`, JSON.stringify(Object.fromEntries([...S.bps].map(([k, v]) => [k, [...v]]))));
  if (file === S.active) S.editor.setBreakpoints([...set]);
  if (S.run?.mode === "debug") api(`/api/runs/${S.run.id}/debug`, { method: "POST", body: { cmd: set.has(line) ? "break" : "clear", file, line } }).catch(() => {});
  renderBreakpoints();
}
function renderBreakpoints() {
  const all = [...S.bps].flatMap(([f, ls2]) => [...ls2].map((l) => ({ f, l })));
  $("#bpList").innerHTML = all.map((b) => `<button class="st-item" data-bp="${esc(b.f)}:${b.l}"><span style="color:var(--o-danger)">●</span>${esc(b.f)}:${b.l}</button>`).join("") || `<div class="o-muted" style="padding:4px 10px">Click a line number to add one.</div>`;
  $$("[data-bp]").forEach((b) => b.onclick = () => { const [f, l] = b.dataset.bp.split(":"); goTo(f, Number(l), 1); });
}
function renderDebug() {
  const p = S.paused;
  if (!p) {
    $("#variables").innerHTML = `<div class="o-muted" style="padding:4px 10px">${S.run?.mode === "debug" ? "Running…" : "Start debugging to inspect variables."}</div>`;
    $("#callstack").innerHTML = "";
    if (S.editor) S.editor.setExecLine(0);
    renderBreakpoints();
    return;
  }
  const fr = p.frames[S.selectedFrame] ?? p.frames[0];
  const vars = [...(fr?.variables ?? []), ...p.globals];
  $("#variables").innerHTML = vars.map((v) => `<div class="st-item"><span>${esc(v.name)}</span><span class="o-muted">${v.kind === "local" ? "" : v.kind}</span><span class="o-grow" style="text-align:right;font-family:var(--o-mono);font-size:12px">${esc(v.value)}</span></div>`).join("") || `<div class="o-muted" style="padding:4px 10px">No variables in scope.</div>`;
  $("#callstack").innerHTML = p.frames.map((f, i) => `<button class="st-item" data-frame="${i}" aria-selected="${i === S.selectedFrame}"><span class="o-grow">${esc(f.function)}</span><span class="o-muted">${esc(f.file)}:${f.line}</span></button>`).join("");
  $$("[data-frame]").forEach((b) => b.onclick = () => { S.selectedFrame = Number(b.dataset.frame); renderDebug(); });
  if (fr) { goTo(fr.file, fr.line, 1); S.editor.setExecLine(fr.line); }
  renderBreakpoints();
}

function renderProfile(r) {
  const fns = r.functions.filter((f) => f.file !== "<std>").slice(0, 25);
  const pct = (x) => ((100 * x) / Math.max(1, r.totalInstructions)).toFixed(1) + "%";
  $("#profiler").innerHTML = `<div style="padding:8px 12px" class="o-muted">${r.totalInstructions.toLocaleString()} instructions in ${r.wallMs.toFixed(1)} ms</div>
    <table class="o-table"><thead><tr><th>Function</th><th>Self</th><th>Calls</th><th>Inclusive ms</th></tr></thead><tbody>${fns.map((f) => `<tr><td>${esc(f.name)} <span class="o-muted">${esc(f.file)}</span></td><td>${pct(f.selfInstructions)}</td><td>${f.calls}</td><td>${f.inclusiveMs.toFixed(2)}</td></tr>`).join("")}</tbody></table>
    <div class="st-subhead">Hot lines</div>${r.lines.slice(0, 10).map((l) => `<button class="st-item" data-hot="${esc(l.file)}:${l.line}"><span class="o-grow">${esc(lineText(l.file, l.line).trim())}</span><span class="o-muted">${esc(l.file)}:${l.line} · ${pct(l.instructions)}</span></button>`).join("")}`;
  $$("[data-hot]").forEach((b) => b.onclick = () => { const i = b.dataset.hot.lastIndexOf(":"); goTo(b.dataset.hot.slice(0, i), Number(b.dataset.hot.slice(i + 1)), 1); });
}

// ------------------------------------------------------------------ AI assistant
async function refreshAiStatus() {
  try {
    const s = await api("/api/assist/status");
    $("#aiModel").textContent = s.model ? (s.own ? s.model.model : `${s.model.provider}:${s.model.model}`) : "not connected";
    $("#aiModel").className = `o-badge ${s.mock ? "o-badge--warning" : ""}`;
    $("#aiModel").title = s.mock ? "Mock provider: answers are placeholders. Configure OUMUA_ASSIST_MODEL and a provider key on the server." : "";
    if (s.own) { $("#aiUsage").textContent = "Answers can be wrong. Check them."; return; }
    $("#aiUsage").textContent = `${s.usedTokens24h.toLocaleString()} / ${s.dailyTokenLimit.toLocaleString()} tokens today`;
  } catch (e) { $("#aiModel").textContent = "unavailable"; }
}
function aiMsg(html, cls = "") { const d = document.createElement("div"); d.className = `st-aimsg ${cls}`; d.innerHTML = html; $("#aiLog").append(d); d.scrollIntoView({ block: "end" }); return d; }
async function assist(action, prompt = "") {
  if (!S.project) return;
  if (!$("#ai").classList.contains("o-hidden") === false) toggleAi(true);
  const selection = S.editor?.selectionText?.() ?? "";
  aiMsg(`<b>${esc(action[0].toUpperCase() + action.slice(1))}</b>${prompt ? `: ${esc(prompt)}` : ""}${selection ? `<div class="o-muted">on ${selection.split("\n").length} selected line(s)</div>` : ""}`, "user");
  const pending = aiMsg(`<span class="o-spinner"></span> Thinking…`);
  const files = Object.fromEntries([...S.files].filter(([p]) => p.endsWith(".oum") || p === "oumua.toml").map(([p, f]) => [p, f.content]));
  try {
    const r = await api("/api/assist", { method: "POST", body: { action, prompt, file: S.active, selection, files, diagnostics: Object.entries(S.diags).flatMap(([file, ds]) => ds.map((d) => ({ file, line: d.range.line, code: d.code, message: d.message }))) } });
    pending.innerHTML = `${r.mock ? `<div class="o-alert o-alert--warning" style="margin-bottom:8px">This is a made-up sample answer. No AI is connected.</div>` : ""}${renderMd(r.explanation || "(no explanation)")}<div class="o-muted" style="font-size:11px;margin-top:6px">${esc(r.model)} · ${r.usage.inputTokens + r.usage.outputTokens} tokens</div>`;
    for (const edit of r.edits) pending.append(diffCard(edit));
    refreshAiStatus();
  } catch (e) { pending.innerHTML = `<div class="o-alert o-alert--error">${esc(e.message)}</div>`; }
}
function diffCard(edit) {
  const before = S.files.get(edit.path)?.content ?? "";
  const rows = lineDiff(before, edit.content);
  const card = document.createElement("div");
  card.className = "st-diff";
  card.dataset.testid = "ai-diff";
  card.innerHTML = `<header><span class="o-grow">${esc(edit.path)}${S.files.has(edit.path) ? "" : " (new file)"}</span><button class="o-btn o-btn--sm" data-reject>Reject</button><button class="o-btn o-btn--primary o-btn--sm" data-apply>Apply</button></header>
    <pre>${rows.map((r) => `<div class="${r.type === "same" ? "" : r.type}">${r.type === "add" ? "+" : r.type === "del" ? "−" : " "} ${esc(r.text)}</div>`).join("")}</pre>`;
  card.querySelector("[data-reject]").onclick = () => { card.querySelector("header").innerHTML = `<span class="o-muted">${esc(edit.path)} — rejected</span>`; };
  card.querySelector("[data-apply]").onclick = async () => {
    try {
      await api(`/api/projects/${S.project.id}/files/${encodePath(edit.path)}`, { method: "PUT", body: { content: edit.content } });
      S.files.set(edit.path, { content: edit.content, saved: edit.content });
      await ls.call("setFile", [], { path: edit.path, content: edit.content });
      renderTree(); if (S.active === edit.path || !S.files.has(S.active)) openFile(edit.path);
      refreshDiagnostics();
      card.querySelector("header").innerHTML = `<span class="ok" style="color:var(--o-success)">${esc(edit.path)} — applied</span>`;
    } catch (e) { toast(e.message, "error"); }
  };
  return card;
}

// ------------------------------------------------------------------ search
function runSearch() {
  const q = $("#searchQ").value;
  if (!q) { $("#searchResults").innerHTML = ""; return; }
  const hits = [];
  for (const [p, f] of S.files) f.content.split("\n").forEach((l, i) => { const c = l.indexOf(q); if (c >= 0 && hits.length < 500) hits.push({ p, line: i + 1, col: c + 1, text: l }); });
  $("#searchResults").innerHTML = `<div class="st-subhead">${hits.length} result(s)</div>` + hits.map((h, i) => `<button class="st-item" data-hit="${i}"><span class="o-grow" style="font-family:var(--o-mono);font-size:12px">${esc(h.text.trim()).slice(0, 80)}</span><span class="o-muted">${esc(h.p)}:${h.line}</span></button>`).join("");
  $$("[data-hit]").forEach((b) => b.onclick = () => { const h = hits[Number(b.dataset.hit)]; goTo(h.p, h.line, h.col); });
}
async function replaceAll() {
  const q = $("#searchQ").value, rep = $("#replaceQ").value;
  if (!q) return;
  let n = 0;
  for (const [p, f] of S.files) {
    const parts = f.content.split(q);
    if (parts.length > 1) { n += parts.length - 1; f.content = parts.join(rep); await ls.call("setFile", [], { path: p, content: f.content }); }
  }
  if (S.active) S.editor.value = S.files.get(S.active).content;
  renderTabs(); renderTree(); runSearch(); refreshDiagnostics();
  toast(`Replaced ${n} occurrence(s). Save to keep the changes.`, "success");
}

// ------------------------------------------------------------------ layout
function applyLayout() {
  if (document.documentElement.dataset.accounts === "off") { if (!S.ai?.connected) prefs.aiOpen = false; if (prefs.side === "cloud") prefs.side = "explorer"; }
  const w = $("#workspace");
  w.style.setProperty("--side-w", `${prefs.sideW}px`);
  w.style.setProperty("--ai-w", `${prefs.aiW}px`);
  $(".st-center").style.setProperty("--bottom-h", `${prefs.bottomH}px`);
  w.classList.toggle("side-closed", !prefs.sideOpen);
  w.classList.toggle("ai-open", prefs.aiOpen);
  $("#ai").classList.toggle("o-hidden", !prefs.aiOpen);
  $("[data-resize=ai]").classList.toggle("o-hidden", !prefs.aiOpen);
  $(".st-center").classList.toggle("bottom-closed", !prefs.bottomOpen);
  showSide(prefs.side, true);
  if (prefs.aiOpen) refreshAiStatus();
}
function showSide(name, keep) {
  if (!keep) {
    if (prefs.side === name && prefs.sideOpen) { prefs.sideOpen = false; applyLayout(); savePrefs(); return; }
    prefs.sideOpen = true;
    $("#workspace").classList.remove("side-closed");
  }
  prefs.side = name;
  $$("[data-panel]").forEach((p) => p.classList.toggle("o-hidden", p.dataset.panel !== name));
  $$("[data-side]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.side === name)));
  if (name === "debugger") renderDebug();
  for (const f of sideListeners) f(name);
  savePrefs();
}
const sideListeners = [];
/** Opens a sidebar view without toggling it closed when it is already showing. */
function openSide(name) { prefs.sideOpen = true; $("#workspace").classList.remove("side-closed"); showSide(name, true); savePrefs(); }
function toggleAi(force) {
  if (S.ai && !S.ai.connected && document.documentElement.dataset.accounts === "off") return runCmd("connectAi");
  prefs.aiOpen = force ?? !prefs.aiOpen; savePrefs(); applyLayout();
}
function setBottomTab(name) {
  prefs.bottomOpen = true; $(".st-center").classList.remove("bottom-closed");
  $$("[data-btab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.btab === name)));
  $$("[data-bpanel]").forEach((p) => p.classList.toggle("o-hidden", p.dataset.bpanel !== name));
}
function initResizers() {
  $$("[data-resize]").forEach((h) => h.onpointerdown = (e) => {
    const kind = h.dataset.resize, start = { x: e.clientX, y: e.clientY, side: prefs.sideW, bottom: prefs.bottomH, ai: prefs.aiW };
    h.classList.add("dragging"); h.setPointerCapture(e.pointerId);
    h.onpointermove = (m) => {
      if (kind === "side") prefs.sideW = Math.max(160, Math.min(520, start.side + m.clientX - start.x));
      if (kind === "bottom") prefs.bottomH = Math.max(80, Math.min(window.innerHeight - 200, start.bottom - (m.clientY - start.y)));
      if (kind === "ai") prefs.aiW = Math.max(260, Math.min(720, start.ai - (m.clientX - start.x)));
      applyLayout();
    };
    h.onpointerup = () => { h.classList.remove("dragging"); h.onpointermove = null; savePrefs(); };
  });
}

// ------------------------------------------------------------------ account, settings, palette
async function accountDialog() {
  if (!S.user) return;
  const box = document.createElement("div");
  box.className = "o-stack";
  const { keys } = await api("/api/keys");
  box.innerHTML = `<div><b>${esc(S.user.username)}</b> <span class="o-muted">${esc(S.user.email)}</span> ${S.user.emailVerifiedAt ? '<span class="o-badge o-badge--success">verified</span>' : '<span class="o-badge o-badge--warning">unverified</span>'}</div>
    <div class="st-subhead" style="padding-left:0">API keys (for the oumua CLI)</div>
    <div id="keyList">${keys.map((k) => `<div class="o-row"><code class="o-grow">${esc(k.prefix)}…</code><span class="o-muted">${esc(k.name)}</span><button class="o-btn o-btn--sm o-btn--danger" data-revoke="${k.id}">Revoke</button></div>`).join("") || '<p class="o-muted">No API keys.</p>'}</div>
    <div class="o-row"><input class="o-input" id="keyName" placeholder="Key name, e.g. laptop"><button class="o-btn" id="mkKey">Create key</button></div>
    <div id="newKey"></div>`;
  box.querySelector("#mkKey").onclick = async () => {
    try { const k = await api("/api/keys", { method: "POST", body: { name: box.querySelector("#keyName").value || "studio" } }); box.querySelector("#newKey").innerHTML = `<div class="o-alert o-alert--success">Copy this key now — it won't be shown again:<br><code>${esc(k.key)}</code></div>`; }
    catch (e) { toast(e.message, "error"); }
  };
  box.querySelectorAll("[data-revoke]").forEach((b) => b.onclick = async () => { await api(`/api/keys/${b.dataset.revoke}`, { method: "DELETE" }); b.closest(".o-row").remove(); });
  const r = await dialog("Account", box, { actions: [{ label: "Sign out", value: "logout", danger: true }, { label: "Close", value: null, primary: true }] });
  if (r === "logout") { await api("/api/auth/logout", { method: "POST" }); S.user = null; location.href = "/studio/"; }
}
async function settingsDialog() {
  const box = document.createElement("div");
  box.className = "o-stack";
  box.innerHTML = `<label class="o-field"><span class="o-label">Editor font size</span><input class="o-input" type="number" min="10" max="24" name="fontSize" value="${prefs.fontSize}"></label>
    <label class="o-check"><input type="checkbox" name="autosave" ${prefs.autosave ? "checked" : ""}> Save automatically</label>
    <label class="o-field"><span class="o-label">Editor engine</span><select class="o-select" name="editor"><option value="auto" ${prefs.editor === "auto" ? "selected" : ""}>Monaco when reachable, otherwise CodeMirror</option><option value="codemirror" ${prefs.editor === "codemirror" ? "selected" : ""}>CodeMirror (bundled, works offline)</option><option value="builtin" ${prefs.editor === "builtin" ? "selected" : ""}>Built-in lightweight editor</option></select></label>
    <p class="o-muted">Keyboard: ${keyLabel("Ctrl+S save · Ctrl+Enter run · F5 debug/continue · F10/F11 step · F12 go to definition · Shift+F12 references · F2 rename · Shift+Alt+F format · Ctrl+Space completions · Ctrl+Shift+P commands")}</p>`;
  const r = await dialog("Settings", box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] });
  if (r !== "ok") return;
  const editorBefore = prefs.editor;
  prefs.fontSize = Math.max(10, Math.min(24, Number(box.querySelector("[name=fontSize]").value) || 14));
  prefs.autosave = box.querySelector("[name=autosave]").checked;
  prefs.editor = box.querySelector("[name=editor]").value;
  savePrefs();
  S.editor?.setFontSize?.(prefs.fontSize);
  if (editorBefore !== prefs.editor) toast("Reload Studio to switch editor engines.", "info");
}

const COMMANDS = [
  { id: "run", title: "Run program", key: "Ctrl+Enter", run: () => startRun("run") },
  { id: "debug", title: "Start debugging", key: "F5", run: () => (S.paused ? debugCmd("continue") : startRun("debug")) },
  { id: "test", title: "Run tests", run: () => startRun("test") },
  { id: "check", title: "Type-check project", run: () => startRun("check") },
  { id: "profile", title: "Profile program", run: () => startRun("profile") },
  { id: "stop", title: "Stop", run: stopRun },
  { id: "save", title: "Save all", key: "Ctrl+S", run: () => saveAll(false) },
  { id: "format", title: "Format document", key: "Shift+Alt+F", run: formatDocument },
  { id: "definition", title: "Go to definition", key: "F12", run: goToDefinition },
  { id: "references", title: "Find references", key: "Shift+F12", run: findReferences },
  { id: "rename", title: "Rename symbol", key: "F2", run: renameSymbol },
  { id: "newFile", title: "New file", run: newFile },
  { id: "newProject", title: "New project", run: newProjectDialog },
  { id: "importProject", title: "Import project", run: importProjectDialog },
  { id: "exportProject", title: "Export project", run: async () => { const data = await api(`/api/projects/${S.project.id}/export`); const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })), download: `${S.project.slug}.oumua.json` }); a.click(); } },
  { id: "forkProject", title: "Fork project", run: async () => { const { project } = await api(`/api/projects/${S.project.id}/fork`, { method: "POST", body: {} }); openProject(project.id); } },
  { id: "projectSettings", title: "Project settings", run: projectSettings },
  { id: "packages", title: "Packages: show dependencies", run: packagesDialog },
  { id: "addPackage", title: "Packages: add package", run: addPackageDialog },
  { id: "dashboard", title: "Open projects", run: showDashboard },
  { id: "toggleAi", title: "Toggle AI assistant", run: () => toggleAi() },
  { id: "toggleSidebar", title: "Toggle sidebar", key: "Ctrl+B", run: () => { prefs.sideOpen = !prefs.sideOpen; savePrefs(); applyLayout(); } },
  { id: "togglePanel", title: "Toggle bottom panel", key: "Ctrl+J", run: () => { prefs.bottomOpen = !prefs.bottomOpen; savePrefs(); applyLayout(); } },
  { id: "settings", title: "Settings", run: settingsDialog },
  { id: "account", title: "Account and API keys", run: accountDialog },
  { id: "clearOutput", title: "Clear output", run: () => { $("#output").textContent = ""; } },
  { id: "replaceAll", title: "Replace all in project", run: replaceAll },
  { id: "dbgContinue", title: "Debug: continue", run: () => debugCmd("continue") },
  { id: "dbgOver", title: "Debug: step over", key: "F10", run: () => debugCmd("over") },
  { id: "dbgInto", title: "Debug: step into", key: "F11", run: () => debugCmd("into") },
  { id: "dbgOut", title: "Debug: step out", key: "Shift+F11", run: () => debugCmd("out") },
  { id: "palette", title: "Show all commands", key: "Ctrl+Shift+P", run: () => palette() },
];
const runCmd = (id) => COMMANDS.find((c) => c.id === id)?.run();

async function projectSettings() {
  const box = document.createElement("div");
  box.className = "o-stack";
  box.innerHTML = `<label class="o-field"><span class="o-label">Name</span><input class="o-input" name="name" value="${esc(S.project.name)}"></label>
    <label class="o-field"><span class="o-label">Description</span><textarea class="o-textarea" name="description">${esc(S.project.description)}</textarea></label>
    <label class="o-field"><span class="o-label">Visibility</span><select class="o-select" name="visibility">${["private", "unlisted", "public"].map((v) => `<option ${v === S.project.visibility ? "selected" : ""}>${v}</option>`).join("")}</select></label>`;
  const r = await dialog("Project settings", box, { actions: [{ label: "Delete project", value: "delete", danger: true }, { label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] });
  if (r === "ok") {
    const { project } = await api(`/api/projects/${S.project.id}`, { method: "PATCH", body: { name: box.querySelector("[name=name]").value, description: box.querySelector("[name=description]").value, visibility: box.querySelector("[name=visibility]").value } });
    S.project = project; renderCrumbs(); toast("Project updated", "success");
  } else if (r === "delete") {
    const ok = await dialog("Delete project?", Object.assign(document.createElement("p"), { textContent: S.user?.local ? `This removes ${S.project.name} from Studio. Projects in your projects folder are moved to Studio's trash folder; opened folders stay where they are.` : `This permanently deletes ${S.project.name} and all its files.` }), { actions: [{ label: "Cancel", value: null }, { label: "Delete forever", value: "yes", danger: true }] });
    if (ok === "yes") { await api(`/api/projects/${S.project.id}`, { method: "DELETE" }); showDashboard(); }
  }
}

function palette() {
  if ($(".st-palette")) return;
  const wrap = document.createElement("div");
  wrap.className = "st-palette";
  wrap.innerHTML = `<input class="o-input" placeholder="Type a command" aria-label="Command"><div class="o-menu" role="listbox"></div>`;
  document.body.append(wrap);
  const input = wrap.querySelector("input"), list = wrap.querySelector(".o-menu");
  let items = [], idx = 0;
  const close = () => wrap.remove();
  const draw = () => {
    const q = input.value.toLowerCase();
    items = COMMANDS.filter((c) => c.title.toLowerCase().includes(q));
    idx = Math.min(idx, Math.max(0, items.length - 1));
    list.innerHTML = items.map((c, i) => `<button class="o-menu-item" aria-selected="${i === idx}" data-i="${i}"><span class="o-grow">${esc(c.title)}</span>${c.key ? `<span class="o-kbd">${esc(keyLabel(c.key))}</span>` : ""}</button>`).join("");
    list.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => { close(); items[Number(b.dataset.i)].run(); });
  };
  input.oninput = () => { idx = 0; draw(); };
  input.onkeydown = (e) => {
    if (e.key === "Escape") close();
    if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); draw(); e.preventDefault(); }
    if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
    if (e.key === "Enter" && items[idx]) { close(); items[idx].run(); }
  };
  input.onblur = () => setTimeout(close, 150);
  draw(); input.focus();
}

// ------------------------------------------------------------------ wiring
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-cmd]");
  if (c && !c.disabled) { e.preventDefault(); runCmd(c.dataset.cmd); }
  const a = e.target.closest("[data-ai]");
  if (a) { e.preventDefault(); assist(a.dataset.ai, a.dataset.ai === "generate" ? $("#aiPrompt").value : ""); }
  const s = e.target.closest("[data-side]");
  if (s) showSide(s.dataset.side);
  const bt = e.target.closest("[data-btab]");
  if (bt) setBottomTab(bt.dataset.btab);
});
$("#aiForm").onsubmit = (e) => { e.preventDefault(); const q = $("#aiPrompt").value.trim(); if (q) { assist("ask", q); $("#aiPrompt").value = ""; } };
$("#searchQ").oninput = runSearch;
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (mod && e.shiftKey && (k === "P" || k === "p")) { e.preventDefault(); palette(); }
  else if (k === "F1") { e.preventDefault(); palette(); }
  else if (mod && (k === "s" || k === "S")) { e.preventDefault(); saveAll(false); }
  else if (mod && k === "Enter") { e.preventDefault(); startRun("run"); }
  else if (mod && (k === "b" || k === "B")) { e.preventDefault(); runCmd("toggleSidebar"); }
  else if (mod && (k === "j" || k === "J")) { e.preventDefault(); runCmd("togglePanel"); }
  else if (k === "F5") { e.preventDefault(); runCmd("debug"); }
  else if (k === "F10") { e.preventDefault(); debugCmd("over"); }
  else if (k === "F11") { e.preventDefault(); debugCmd(e.shiftKey ? "out" : "into"); }
  else if (k === "F12") { e.preventDefault(); e.shiftKey ? findReferences() : goToDefinition(); }
  else if (k === "F2" && S.monaco === null && document.activeElement?.classList.contains("ed-input")) { e.preventDefault(); renameSymbol(); }
  else if (e.shiftKey && e.altKey && (k === "F" || k === "f")) { e.preventDefault(); formatDocument(); }
});
window.addEventListener("beforeunload", (e) => { if ([...S.files.values()].some((f) => f.content !== f.saved)) { e.preventDefault(); e.returnValue = ""; } });
for (const el of $$("[data-tooltip]")) el.dataset.tooltip = keyLabel(el.dataset.tooltip);
initResizers();
boot();
window.__studio = { S, runCmd, startRun };
