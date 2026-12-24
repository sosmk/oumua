// OUMUA Studio Desktop features, loaded by studio.js when Studio talks to the local workspace server
// (platform/local/server.ts): opening folders, first-run onboarding, an integrated terminal, Git,
// Cloud (connect, deploy, logs, env, secrets, workflows, rollback), project sync and update checks.
import { api, dialog, esc, keyLabel, toast } from "/ds/oumua-ui.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const bridge = window.oumuaDesktop ?? null; // Electron preload (desktop/preload.js); absent in a plain browser
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");
let H; // hooks from studio.js
let info = null;

export async function initDesktop(hooks) {
  H = hooks;
  info = await api("/api/desktop/info");
  document.documentElement.dataset.desktop = "1";
  document.documentElement.dataset.accounts = info.accounts ? "on" : "off";
  injectChrome();
  const needsAccount = new Set(["cloudPanel", "deploy", "syncPush", "syncPull", "connect"]);
  if (!info.accounts) hooks.removeCommands(["toggleAi", "account"]);
  hooks.addCommands([
    { id: "openFolder", title: "Open folder…", run: openFolder },
    { id: "newTerminal", title: "Terminal: new terminal", key: "Ctrl+`", run: () => newTerminal() },
    { id: "gitPanel", title: "Git: show changes", run: () => H.openSide("git") },
    { id: "cloudPanel", title: "Cloud: deploy and manage", run: () => H.openSide("cloud") },
    { id: "deploy", title: "Cloud: deploy this project", run: () => { H.openSide("cloud"); deploy(); } },
    { id: "syncPush", title: "Sync: push project to my account", run: () => sync("push") },
    { id: "syncPull", title: "Sync: pull project from my account", run: () => sync("pull") },
    { id: "connect", title: "Account: connect to OUMUA", run: connectDialog },
    { id: "checkUpdates", title: "Check for updates", run: () => checkUpdates(true) },
    { id: "onboarding", title: "Show welcome tour", run: onboarding },
  ].filter((c) => info.accounts || !needsAccount.has(c.id)));
  document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "`") { e.preventDefault(); newTerminal(); } });
  if (!info.settings.onboarded) setTimeout(onboarding, 200);
  else setTimeout(() => checkUpdates(false), 1500);
}

// ------------------------------------------------------------------ chrome
function injectChrome() {
  // Dashboard: workspace + status strip and an Open folder button.
  const head = $(".st-dashhead");
  head.insertAdjacentHTML("beforeend", `<button class="o-btn" data-cmd="openFolder" data-testid="open-folder">Open folder</button>`);
  head.insertAdjacentHTML("afterend", `<div class="o-card desk-strip" data-testid="desk-strip">
    <img src="/ds/brand/icon.svg" alt="" width="40" height="40">
    <div class="o-grow"><b>OUMUA Studio ${esc(info.version)}</b> <span class="o-badge o-badge--success">works offline</span>
      <div class="o-help">Projects folder: <code>${esc(info.workspace)}</code> · Programs run in ${esc(info.isolation)}</div></div>
    <div id="deskConn"></div></div><div id="deskUpdate"></div>`);
  renderConn();
  // Activity bar: Git and Cloud views.
  const search = $("[data-side=search]");
  search.insertAdjacentHTML("afterend", `<button class="st-act" data-side="git" data-tooltip="Source control (Git)" data-testid="side-git">⎇</button><button class="st-act" data-side="cloud" data-tooltip="Cloud" data-testid="side-cloud">☁</button>`);
  $("#side").insertAdjacentHTML("beforeend", `
    <section data-panel="git" class="o-hidden"><div class="st-sidehead"><span>Source control</span><span class="o-grow"></span><button class="o-btn o-btn--ghost o-btn--sm" id="gitRefresh" data-tooltip="Refresh">⟳</button></div><div id="gitBody" class="desk-pane" data-testid="git-body"></div></section>
    <section data-panel="cloud" class="o-hidden"><div class="st-sidehead"><span>Cloud</span><span class="o-grow"></span><button class="o-btn o-btn--ghost o-btn--sm" id="cloudRefresh" data-tooltip="Refresh">⟳</button></div><div id="cloudBody" class="desk-pane" data-testid="cloud-body"></div></section>`);
  $("#gitRefresh").onclick = renderGit; $("#cloudRefresh").onclick = renderCloud;
  H.onSide((name) => { if (name === "git") renderGit(); if (name === "cloud") renderCloud(); });
  // Bottom panel: Terminal tab.
  $("[data-btab=profiler]").insertAdjacentHTML("afterend", `<button class="o-tab" role="tab" aria-selected="false" data-btab="terminal" data-testid="tab-terminal">Terminal</button>`);
  $("#profiler").insertAdjacentHTML("afterend", `<div class="o-hidden desk-term" data-bpanel="terminal" id="terminal"><div class="o-row desk-termbar"><span class="o-muted" id="termInfo">No terminal</span><span class="o-grow"></span><button class="o-btn o-btn--sm" id="termNew" data-testid="term-new">New terminal</button><button class="o-btn o-btn--sm o-btn--ghost" id="termKill">Kill</button></div><pre class="st-output" id="termOut" data-testid="term-out" tabindex="0"></pre><form id="termForm" class="desk-termform"><span class="desk-prompt">$</span><input class="o-input" id="termIn" autocomplete="off" spellcheck="false" placeholder="Type a command and press Enter" data-testid="term-in"></form></div>`);
  $("#termNew").onclick = () => newTerminal();
  $("#termKill").onclick = () => term && api(`/api/terminal/${term.id}/kill`, { method: "POST" });
  $("#termForm").onsubmit = (e) => { e.preventDefault(); sendTerm($("#termIn").value + "\n"); $("#termIn").value = ""; };
  // Account button opens the connection dialog.
  $("#accountBtn").dataset.cmd = "connect";
}

function renderConn() {
  const el = $("#deskConn"); if (!el) return;
  if (!info.accounts) { el.innerHTML = `<span class="o-muted">Accounts and Cloud are coming later</span>`; return; }
  const c = info.connection;
  el.innerHTML = c ? `<span class="o-badge o-badge--success">connected</span> <span class="o-muted">${esc(c.username)} @ ${esc(new URL(c.url).host)}</span>`
    : `<button class="o-btn o-btn--sm" data-cmd="connect" data-testid="connect">Connect account</button>`;
  $("#accountBtn").textContent = c ? c.username : "Connect";
}

// ------------------------------------------------------------------ folders & onboarding
async function openFolder() {
  let p = bridge?.pickFolder ? await bridge.pickFolder() : null;
  if (!bridge?.pickFolder) {
    const box = document.createElement("div");
    box.innerHTML = `<label class="o-field"><span class="o-label">Folder path</span><input class="o-input" name="p" placeholder="/path/to/project" data-testid="folder-path"></label><p class="o-help">The folder must contain an oumua.toml.</p>`;
    if (await dialog("Open folder", box, { actions: [{ label: "Cancel", value: null }, { label: "Open", value: "ok", primary: true }] }) !== "ok") return;
    p = box.querySelector("input").value.trim();
  }
  if (!p) return;
  try { const { project } = await api("/api/desktop/open-folder", { method: "POST", body: { path: p } }); H.openProject(project.id); }
  catch (e) { toast(e.message, "error"); }
}

async function onboarding() {
  const steps = [
    { title: "Welcome to OUMUA Studio", html: `<img src="/ds/brand/illustration-hero.svg" alt="" style="width:100%;max-height:200px;object-fit:contain"><p>OUMUA Studio is an editor, compiler, debugger and profiler for the OUMUA language. Everything you need to write and run programs works on this computer, even offline.</p><p class="o-help">Your projects live in <code>${esc(info.workspace)}</code>.</p>` },
    { title: "Create your first project", html: `<p>Pick a starting point. You can open any existing OUMUA folder later with <b>Open folder</b>.</p><div class="o-stack" id="obTpl"><label class="o-check"><input type="radio" name="tpl" value="hello" checked> Hello — a small program with a test</label><label class="o-check"><input type="radio" name="tpl" value="ai"> AI — a typed AI task and an agent (runs offline with the mock provider)</label><label class="o-check"><input type="radio" name="tpl" value="library"> Library — a reusable package</label><label class="o-check"><input type="radio" name="tpl" value=""> Skip for now</label></div>` },
    { id: "connect", title: "Connect your account (optional)", html: `<p>Connecting unlocks OUMUA Cloud deployments, Marketplace packages, the AI assistant and project sync. You can do this any time from the Account button.</p><p class="o-help">You'll need an API key from Account → API keys on the OUMUA website.</p>` },
    { title: "You're ready", html: `<img src="/ds/brand/illustration-success.svg" alt="" style="width:100%;max-height:160px;object-fit:contain"><p>Press <span class="o-kbd">${keyLabel("Ctrl+Enter")}</span> to run, <span class="o-kbd">F5</span> to debug and <span class="o-kbd">${keyLabel("Ctrl+Shift+P")}</span> for every command. The Learning Center and documentation are linked from the Help menu.</p>` },
  ].filter((s) => info.accounts || s.id !== "connect");
  let tpl = "hello";
  for (let i = 0; i < steps.length; i++) {
    const box = document.createElement("div"); box.className = "o-stack desk-onboard"; box.dataset.testid = `onboard-${i}`;
    box.innerHTML = `<div class="o-help">Step ${i + 1} of ${steps.length}</div>${steps[i].html}`;
    const actions = steps[i].id === "connect" ? [{ label: "Skip", value: "next" }, { label: "Connect now", value: "connect", primary: true }] : [{ label: i ? "Back" : "Skip tour", value: i ? "back" : "skip" }, { label: i === steps.length - 1 ? "Start" : "Next", value: "next", primary: true }];
    const r = await dialog(steps[i].title, box, { actions });
    if (i === 1) tpl = box.querySelector("input[name=tpl]:checked")?.value ?? "";
    if (r === "skip" || r === null) break;
    if (r === "back") { i -= 2; continue; }
    if (r === "connect") await connectDialog();
  }
  await api("/api/desktop/settings", { method: "PUT", body: { onboarded: true } });
  info.settings.onboarded = true;
  if (tpl) {
    try { const { project } = await api("/api/projects", { method: "POST", body: { name: tpl === "ai" ? "My AI app" : tpl === "library" ? "My library" : "Hello OUMUA", template: tpl } }); H.openProject(project.id); }
    catch (e) { toast(e.message, "error"); }
  }
}

async function checkUpdates(manual) {
  const u = await api("/api/desktop/update").catch(() => null);
  if (!u) return;
  const el = $("#deskUpdate");
  if (u.updateAvailable) {
    const html = `<div class="o-alert o-alert--info" data-testid="update-banner">OUMUA Studio ${esc(u.latest)} is available (you have ${esc(u.current)}). <a href="${esc(u.downloadPage)}" target="_blank" rel="noopener">Download it</a>${u.notes ? ` — ${esc(u.notes.slice(0, 200))}` : ""}</div>`;
    if (el) el.innerHTML = html;
    if (bridge?.notify) bridge.notify(`OUMUA Studio ${u.latest} is available`);
    if (manual) toast(`Version ${u.latest} is available`, "success");
  } else if (manual) toast(u.checked ? `You're up to date (${u.current})` : u.reason, u.checked ? "success" : "warning");
}

// ------------------------------------------------------------------ terminal
let term = null;
async function newTerminal() {
  H.setBottomTab("terminal");
  if (term?.es) term.es.close();
  try {
    const t = await api("/api/terminal", { method: "POST", body: { projectId: H.S.project?.id } });
    term = { id: t.id };
    $("#termOut").textContent = "";
    $("#termInfo").textContent = `${t.shell} — ${t.cwd}`;
    term.es = new EventSource(`/api/terminal/${t.id}/events`);
    term.es.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.t === "exit") { $("#termOut").append(`\n[process exited with code ${e.s}]\n`); term.es.close(); return; }
      const span = document.createElement("span"); if (e.t === "err") span.className = "err"; span.textContent = stripAnsi(e.s);
      $("#termOut").append(span); $("#termOut").scrollTop = $("#termOut").scrollHeight;
    };
    $("#termIn").focus();
  } catch (e) { toast(e.message, "error"); }
}
async function sendTerm(data) {
  if (!term) await newTerminal();
  $("#termOut").append(Object.assign(document.createElement("span"), { className: "cmd", textContent: `$ ${data}` }));
  try { await api(`/api/terminal/${term.id}/input`, { method: "POST", body: { data } }); } catch (e) { toast(e.message, "error"); }
}

// ------------------------------------------------------------------ git
async function renderGit() {
  const body = $("#gitBody"), id = H.S.project?.id;
  if (!id) return;
  try {
    const s = await api(`/api/projects/${id}/git/status`);
    if (!s.repo) { body.innerHTML = `<p class="o-muted">This project isn't a Git repository yet.</p><button class="o-btn o-btn--sm" id="gitInit" data-testid="git-init">Initialize repository</button>`; $("#gitInit").onclick = async () => { try { await api(`/api/projects/${id}/git/init`, { method: "POST" }); renderGit(); } catch (e) { toast(e.message, "error"); } }; return; }
    const { commits } = await api(`/api/projects/${id}/git/log`);
    const code = (c) => (c.index === "?" ? "U" : (c.worktree.trim() || c.index));
    body.innerHTML = `<div class="o-row"><b>⎇ ${esc(s.branch ?? "(detached)")}</b>${s.upstream ? `<span class="o-muted">↑${s.ahead} ↓${s.behind}</span>` : ""}<span class="o-grow"></span><button class="o-btn o-btn--sm" data-git="branch">Branch…</button></div>
      <textarea class="o-textarea" id="gitMsg" rows="2" placeholder="Commit message" data-testid="git-msg"></textarea>
      <div class="o-row"><button class="o-btn o-btn--primary o-btn--sm" data-git="commit" data-testid="git-commit" ${s.changes.length ? "" : "disabled"}>Commit all</button><button class="o-btn o-btn--sm" data-git="pull">Pull</button><button class="o-btn o-btn--sm" data-git="push">Push</button><button class="o-btn o-btn--sm o-btn--ghost" data-git="fetch">Fetch</button></div>
      <div class="st-subhead" style="padding-left:0">Changes (${s.changes.length})</div>
      <div class="st-list" data-testid="git-changes">${s.changes.map((c) => `<button class="st-item" data-diff="${esc(c.path)}"><span class="o-grow">${esc(c.path)}</span><span class="o-badge">${esc(code(c))}</span></button>`).join("") || '<p class="o-muted">No changes.</p>'}</div>
      <div class="st-subhead" style="padding-left:0">History</div>
      <div class="st-list">${commits.slice(0, 20).map((c) => `<div class="st-item" title="${esc(c.hash)}"><span class="o-grow">${esc(c.subject)}</span><span class="o-muted">${esc(c.author)}</span></div>`).join("") || '<p class="o-muted">No commits yet.</p>'}</div>`;
    $$("[data-diff]", body).forEach((b) => b.onclick = async () => { const { diff } = await api(`/api/projects/${id}/git/diff?path=${encodeURIComponent(b.dataset.diff)}`); const pre = Object.assign(document.createElement("pre"), { className: "o-code desk-diff" }); pre.innerHTML = esc(diff || "(new file — no previous version)").split("\n").map((l) => `<span class="${l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : ""}">${l}</span>`).join("\n"); dialog(`Changes in ${b.dataset.diff}`, pre, { actions: [{ label: "Close", value: null }] }); });
    $$("[data-git]", body).forEach((b) => b.onclick = async () => {
      const op = b.dataset.git;
      try {
        if (op === "commit") { await H.saveAll(true); const r = await api(`/api/projects/${id}/git/commit`, { method: "POST", body: { message: $("#gitMsg").value } }); toast(r.summary, "success"); }
        else if (op === "branch") { const box = document.createElement("div"); box.innerHTML = `<label class="o-field"><span class="o-label">Branch name</span><input class="o-input"></label><label class="o-check"><input type="checkbox" checked> Create new branch</label>`; if (await dialog("Switch branch", box, { actions: [{ label: "Cancel", value: null }, { label: "Switch", value: "ok", primary: true }] }) !== "ok") return; await api(`/api/projects/${id}/git/checkout`, { method: "POST", body: { branch: box.querySelector(".o-input").value, create: box.querySelector("[type=checkbox]").checked } }); }
        else { const r = await api(`/api/projects/${id}/git/${op}`, { method: "POST" }); toast(r.output || `${op} done`, "success"); if (op === "pull") await H.reopen(); }
        renderGit();
      } catch (e) { toast(e.message, "error"); }
    });
  } catch (e) { body.innerHTML = `<div class="o-alert o-alert--error">${esc(e.message)}</div>`; }
}

// ------------------------------------------------------------------ cloud & account
async function connectDialog() {
  const c = await api("/api/desktop/connection");
  const box = document.createElement("form"); box.className = "o-stack";
  box.innerHTML = c.connected
    ? `<p>Connected as <b>${esc(c.username)}</b> to <code>${esc(c.url)}</code>.</p><p class="o-help">${c.encrypted ? "Your API key is stored encrypted with your system keychain." : "Your API key is stored in a file only your user can read (no system keychain was available)."} It is never shown to web pages.</p>`
    : `<p>Connect Studio to your OUMUA account for Cloud deployments, Marketplace packages, the AI assistant and project sync.</p>
       <label class="o-field"><span class="o-label">Server</span><input class="o-input" name="url" value="${esc(c.url ?? "https://oumua-lang.vercel.app")}" data-testid="conn-url"></label>
       <label class="o-field"><span class="o-label">API key</span><input class="o-input" name="key" type="password" autocomplete="off" placeholder="oumua_…" data-testid="conn-key"></label>
       <p class="o-help">Create a key on the website under Account → API keys. Never share it with anyone else.</p>`;
  box.onsubmit = (e) => { e.preventDefault(); box.closest(".o-dialog").close("ok"); };
  const r = await dialog(c.connected ? "OUMUA account" : "Connect your OUMUA account", box, { actions: c.connected ? [{ label: "Disconnect", value: "disconnect", danger: true }, { label: "Close", value: null, primary: true }] : [{ label: "Cancel", value: null }, { label: "Connect", value: "ok", primary: true }] });
  try {
    if (r === "disconnect") { await api("/api/desktop/connection", { method: "DELETE" }); toast("Disconnected", "success"); }
    if (r === "ok") { const x = await api("/api/desktop/connection", { method: "POST", body: { url: box.querySelector("[name=url]").value.trim(), apiKey: box.querySelector("[name=key]").value.trim() } }); toast(`Connected as ${x.username}`, "success"); }
  } catch (e) { toast(e.message, "error"); }
  info = await api("/api/desktop/info"); renderConn();
  if ($("[data-panel=cloud]:not(.o-hidden)")) renderCloud();
}

const appNameFor = () => (H.S.project?.slug ?? "app").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^[^a-z]+/, "a").slice(0, 38);
async function renderCloud() {
  const body = $("#cloudBody");
  if (!info.connection) { body.innerHTML = `<img src="/ds/brand/illustration-empty.svg" alt="" style="width:100%;max-height:110px;object-fit:contain"><p class="o-muted">Connect your OUMUA account to deploy this project to OUMUA Cloud.</p><button class="o-btn o-btn--primary o-btn--sm" data-cmd="connect">Connect account</button>`; return; }
  body.innerHTML = `<div class="o-loading" role="status">Loading…</div>`;
  try {
    const { apps } = await api("/api/remote/cloud");
    const name = localStorage.getItem(`oumua.desk.app.${H.S.project?.id}`) || appNameFor();
    const mine = apps.find((a) => a.name === name);
    const sync = H.S.project ? await api(`/api/projects/${H.S.project.id}/sync`) : null;
    body.innerHTML = `<label class="o-field"><span class="o-label">Cloud app</span><input class="o-input" id="cloudApp" value="${esc(name)}" data-testid="cloud-app"></label>
      <button class="o-btn o-btn--primary o-btn--sm" id="cloudDeploy" data-testid="cloud-deploy">Deploy this project</button>
      <div id="cloudResult"></div>
      ${mine ? `<div class="st-subhead" style="padding-left:0">${esc(mine.name)} · <span class="o-badge">${esc(mine.status)}</span></div>
        <p><a href="${esc(mine.url)}" target="_blank" rel="noopener" data-testid="cloud-url">${esc(mine.url)}</a></p>
        <div class="o-row" style="flex-wrap:wrap"><button class="o-btn o-btn--sm" data-c="logs">Logs</button><button class="o-btn o-btn--sm" data-c="deployments">Deployments</button><button class="o-btn o-btn--sm" data-c="env">Environment</button><button class="o-btn o-btn--sm" data-c="secret">Add secret</button><button class="o-btn o-btn--sm" data-c="workflows">Workflows</button></div>` : ""}
      <div class="st-subhead" style="padding-left:0">Project sync</div>
      <p class="o-help">${sync?.linked ? "Linked with a project in your account." : "Push once to copy this project into your account; then push and pull to keep both in step."}</p>
      <div class="o-row"><button class="o-btn o-btn--sm" data-cmd="syncPush" data-testid="sync-push">Push</button><button class="o-btn o-btn--sm" data-cmd="syncPull" ${sync?.linked ? "" : "disabled"}>Pull</button></div>
      <div class="st-subhead" style="padding-left:0">All apps (${apps.length})</div>
      <div class="st-list">${apps.map((a) => `<div class="st-item"><span class="o-grow">${esc(a.name)}</span><span class="o-badge">${esc(a.status)}</span></div>`).join("") || '<p class="o-muted">No apps yet.</p>'}</div>`;
    $("#cloudApp").onchange = () => localStorage.setItem(`oumua.desk.app.${H.S.project?.id}`, $("#cloudApp").value.trim());
    $("#cloudDeploy").onclick = deploy;
    $$("[data-c]", body).forEach((b) => b.onclick = () => cloudAction(mine.name, b.dataset.c, mine));
  } catch (e) { body.innerHTML = `<div class="o-alert o-alert--error">${esc(e.message)}</div><p class="o-help">Local projects keep working offline.</p>`; }
}
async function deploy() {
  const name = ($("#cloudApp")?.value || appNameFor()).trim();
  localStorage.setItem(`oumua.desk.app.${H.S.project?.id}`, name);
  await H.saveAll(true);
  const res = $("#cloudResult");
  if (res) res.innerHTML = `<div class="o-loading" role="status">Deploying ${esc(name)}…</div>`;
  try {
    const r = await api(`/api/projects/${H.S.project.id}/deploy`, { method: "POST", body: { app: name } });
    const d = r.deployment;
    const ok = d.status === "live";
    if (res) res.innerHTML = `<div class="o-alert o-alert--${ok ? "success" : "error"}" data-testid="deploy-result">${ok ? `v${d.version} is live at <a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.url)}</a>` : `Deployment failed: ${esc(d.error ?? "")}`}</div><pre class="o-code desk-log">${esc(d.log.join("\n"))}</pre>`;
    toast(ok ? `Deployed v${d.version}` : "Deployment failed", ok ? "success" : "error");
    if (ok) setTimeout(renderCloud, 1500);
  } catch (e) { if (res) res.innerHTML = `<div class="o-alert o-alert--error">${esc(e.message)}</div>`; toast(e.message, "error"); }
}
async function cloudAction(name, what, app) {
  const base = `/api/remote/cloud/apps/${encodeURIComponent(name)}`;
  try {
    if (what === "logs") { const { logs } = await api(`${base}/logs?limit=300`); const pre = Object.assign(document.createElement("pre"), { className: "o-code desk-log", textContent: logs.map((l) => `${l.ts ?? l.createdAt ?? ""} ${l.stream ?? ""} ${l.line ?? l.message ?? ""}`).join("\n") || "No logs yet." }); return dialog(`Logs: ${name}`, pre, { actions: [{ label: "Close", value: null }] }); }
    if (what === "deployments") {
      const { deployments } = await api(`${base}/deployments`);
      const box = document.createElement("div");
      box.innerHTML = `<table class="o-table"><thead><tr><th>Version</th><th>Status</th><th>Source</th><th></th></tr></thead><tbody>${deployments.map((d) => `<tr><td>v${d.version}</td><td>${esc(d.status)}</td><td>${esc(d.source)}</td><td>${d.status === "superseded" ? `<button class="o-btn o-btn--sm" data-rb="${d.version}">Roll back to this</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
      box.querySelectorAll("[data-rb]").forEach((b) => b.onclick = async () => { try { const r = await api(`${base}/rollback`, { method: "POST", body: { version: Number(b.dataset.rb) } }); toast(r.deployment?.status === "live" ? `Rolled back (now v${r.deployment.version})` : "Rollback failed", r.deployment?.status === "live" ? "success" : "error"); b.closest(".o-dialog").close(null); renderCloud(); } catch (e) { toast(e.message, "error"); } });
      return dialog(`Deployments: ${name}`, box, { actions: [{ label: "Close", value: null }] });
    }
    if (what === "env") {
      const box = document.createElement("div"); box.className = "o-stack";
      box.innerHTML = `<p class="o-help">One NAME=value per line. Values are visible to collaborators; use secrets for credentials. Changes apply on the next deploy.</p><textarea class="o-textarea" rows="8" style="font-family:var(--o-mono)">${esc(Object.entries(app.env).map(([k, v]) => `${k}=${v}`).join("\n"))}</textarea><p class="o-help">Secrets: ${app.secrets.map(esc).join(", ") || "none"}</p>`;
      if (await dialog(`Environment: ${name}`, box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) !== "ok") return;
      const vars = Object.fromEntries(box.querySelector("textarea").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
      await api(`${base}/env`, { method: "PUT", body: { vars } }); toast("Environment saved", "success"); return renderCloud();
    }
    if (what === "secret") {
      const box = document.createElement("div"); box.className = "o-stack";
      box.innerHTML = `<label class="o-field"><span class="o-label">Name</span><input class="o-input" name="n" placeholder="API_TOKEN"></label><label class="o-field"><span class="o-label">Value</span><input class="o-input" name="v" type="password" autocomplete="off"></label><p class="o-help">Secrets are encrypted on the server and can't be read back.</p>`;
      if (await dialog(`Add secret to ${name}`, box, { actions: [{ label: "Cancel", value: null }, { label: "Save", value: "ok", primary: true }] }) !== "ok") return;
      await api(`${base}/secrets/${encodeURIComponent(box.querySelector("[name=n]").value.trim())}`, { method: "PUT", body: { value: box.querySelector("[name=v]").value } }); toast("Secret saved", "success"); return renderCloud();
    }
    if (what === "workflows") {
      const { workflows } = await api(`${base}/workflows`);
      const box = document.createElement("div");
      box.innerHTML = workflows.length ? `<table class="o-table"><thead><tr><th>Workflow</th><th>Schedule</th><th></th></tr></thead><tbody>${workflows.map((w) => `<tr><td>${esc(w.name)}</td><td>${esc(w.schedule ?? "manual")}</td><td><button class="o-btn o-btn--sm" data-run="${esc(w.name)}">Run now</button></td></tr>`).join("")}</tbody></table>` : `<p class="o-muted">No workflows. Define them in the web dashboard or with <code>oumua cloud workflow</code>.</p>`;
      box.querySelectorAll("[data-run]").forEach((b) => b.onclick = async () => { try { const r = await api(`${base}/workflows/${encodeURIComponent(b.dataset.run)}/run`, { method: "POST", body: {} }); toast(`Run ${r.run?.status ?? "started"}`, "success"); } catch (e) { toast(e.message, "error"); } });
      return dialog(`Workflows: ${name}`, box, { actions: [{ label: "Close", value: null }] });
    }
  } catch (e) { toast(e.message, "error"); }
}
async function sync(dir, force = false) {
  if (!H.S.project) return;
  await H.saveAll(true);
  try {
    const r = await api(`/api/projects/${H.S.project.id}/sync/${dir}`, { method: "POST", body: force ? { force: true } : {} });
    toast(dir === "push" ? `Pushed: ${r.uploaded} uploaded, ${r.deleted} deleted` : `Pulled: ${r.written} updated, ${r.deleted} deleted`, "success");
    if (dir === "pull") await H.reopen();
    renderCloud();
  } catch (e) {
    if (e.status === 409 && e.data?.conflicts) {
      const p = document.createElement("div");
      p.innerHTML = `<p>These files changed in both places since the last sync:</p><ul>${e.data.conflicts.map((c) => `<li><code>${esc(c)}</code></li>`).join("")}</ul><p>${dir === "push" ? "Overwrite the copies in your account with this computer's versions?" : "Overwrite this computer's copies with the versions from your account?"}</p>`;
      if (await dialog("Sync conflict", p, { actions: [{ label: "Cancel", value: null }, { label: "Overwrite", value: "yes", danger: true }] }) === "yes") return sync(dir, true);
    } else toast(e.message, "error");
  }
}
